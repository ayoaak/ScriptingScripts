import asyncio
from datetime import datetime, timezone
import json
from pathlib import Path
from types import SimpleNamespace
import tempfile
import unittest
from urllib.parse import urlsplit

from aiohttp.test_utils import TestClient, TestServer
from PIL import Image
from telethon import types
from catalog import Catalog, identity, sync_channel, title_of
from telegram_probe import create_app


def message(mid,text='',video=False,photo=False,group=None,reply=None,urls=()):
    doc=SimpleNamespace(id=mid*10,size=1024,mime_type='video/mp4',attributes=[
        types.DocumentAttributeVideo(duration=60,w=1920,h=1080),
        types.DocumentAttributeFilename('sample.mp4')]) if video else None
    return SimpleNamespace(id=mid,raw_text=text,date=datetime(2024,1,1,tzinfo=timezone.utc),
        edit_date=None,document=doc,photo=SimpleNamespace(id=mid*100,sizes=[SimpleNamespace(w=672,h=378)]) if photo else None,
        grouped_id=group,reply_to=SimpleNamespace(reply_to_msg_id=reply) if reply else None,
        entities=[types.MessageEntityTextUrl(offset=0,length=1,url=url) for url in urls],
        to_json=lambda:json.dumps({'id':mid,'message':text,'original':True}))


def populate(c):
    c.ensure_channel(SimpleNamespace(id=1,title='videos'),'lihaibili')
    c.ensure_channel(SimpleNamespace(id=2,title='covers'),'lihaicloud')
    c.put_page('1',[
        message(16,'置顶必看！\n#B站付费 #B站下架 #食贫道 #小约翰可汗'),
        message(20,'食贫道 - 何 以 当 归 2\n2026-11-27\n\n标签：#食贫道 #B站付费',video=True,urls=['https://space.bilibili.com/39627524']),
        message(21,'小约翰可汗\n不同标题\n\n标签：#小约翰可汗',video=True),
        message(22,'食贫道\n系列分段\n\n#食贫道',group=77),
        message(23,'',video=True,group=77),
        message(24,'未归类独立视频',video=True),
    ],cursor=16,newest=24,complete=True)
    c.put_page('2',[
        message(80,'食贫道 - 何以当归2\n\n#食贫道',photo=True,urls=['https://t.me/lihaibili/20']),
        message(81,'小约翰可汗\n不是同一作品\n\n#小约翰可汗',photo=True),
    ],cursor=80,newest=81,complete=True)
    c.derive()


class DatabaseTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.catalog=Catalog(Path(self.temp.name)/'catalog.sqlite3')

    def tearDown(self):
        self.catalog.close();self.temp.cleanup()

    def test_identity_caption_and_evidence(self):
        c=self.catalog;populate(c);s=c.summary()
        self.assertEqual((s['creators'],s['episodes'],s['unclassified_videos']),(2,4,1))
        row=c.db.execute('SELECT * FROM episodes WHERE message_id=20').fetchone()
        self.assertEqual((row['cover_message_id'],row['cover_method']),(80,'telegram_permalink'))
        row=c.db.execute('SELECT * FROM episodes WHERE message_id=21').fetchone()
        self.assertIsNone(row['cover_message_id'])
        row=c.db.execute('SELECT * FROM episodes WHERE message_id=23').fetchone()
        self.assertEqual(row['caption_source_id'],22)
        self.assertEqual(row['title'],'系列分段')
        author=c.db.execute('SELECT * FROM creators WHERE name=?',('食贫道',)).fetchone()
        self.assertEqual(author['bili_uid'],'39627524')
        raw=c.db.execute('SELECT raw_json FROM messages WHERE channel_id=? AND message_id=?',('1',20)).fetchone()[0]
        self.assertTrue(json.loads(raw)['original'])
        c.derive()
        self.assertEqual(c.summary()['episodes'],4)

    def test_cover_title_prefix_and_part_identity(self):
        self.assertEqual(title_of('▎📺 食贫道—神 鬼 传 奇 【上】\n\n#食贫道',['食贫道']),'神 鬼 传 奇 【上】')
        self.assertNotEqual(title_of('食贫道—神鬼传奇【上】',['食贫道']),title_of('食贫道—神鬼传奇【下】',['食贫道']))


class ResumeTests(unittest.IsolatedAsyncioTestCase):
    async def test_interrupted_backfill_resumes_committed_cursor(self):
        with tempfile.TemporaryDirectory() as directory:
            c=Catalog(Path(directory)/'catalog.sqlite3')
            class FakeClient:
                failed=False
                seen=[]
                async def get_entity(self,name):return types.Channel(id=10,title='channel',photo=types.ChatPhotoEmpty(),date=datetime.now(timezone.utc),broadcast=True)
                async def get_messages(self,entity,limit,offset_id=0,min_id=0):
                    self.seen.append(offset_id)
                    if offset_id==0:return [message(1000),message(900)]
                    if offset_id==900 and not self.failed:
                        self.failed=True;raise RuntimeError('interrupted')
                    if offset_id==900:return [message(100),message(1)]
                    return []
            client=FakeClient()
            with self.assertRaises(RuntimeError):await sync_channel(client,c,'lihaibili',lambda *a,**k:None)
            self.assertEqual(c.channel('lihaibili')['cursor'],900)
            self.assertFalse(c.channel('lihaibili')['complete'])
            await sync_channel(client,c,'lihaibili',lambda *a,**k:None)
            self.assertTrue(c.channel('lihaibili')['complete'])
            self.assertEqual(client.seen,[0,900,900,1])
            self.assertEqual(len(c.rows('10')),4)
            c.close()


class RouteTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp=tempfile.TemporaryDirectory();self.root=Path(self.temp.name)
        self.catalog=Catalog(self.root/'catalog.sqlite3');populate(self.catalog)
        cid=identity('食贫道');rel='artwork/avatars/'+cid+'.jpg'
        path=self.root/rel;path.parent.mkdir(parents=True);Image.new('RGB',(512,512),'white').save(path)
        with self.catalog.db:
            self.catalog.db.execute("UPDATE creators SET bili_name='食贫道',avatar_path=?,profile_status='verified' WHERE id=?",(rel,cid))
        class FakeClient:
            downloads=0
            async def get_messages(self,entity,ids):return SimpleNamespace(photo=True)
            async def download_media(self,photo,file):
                self.downloads+=1
                await asyncio.sleep(0.01)
                import io
                data=io.BytesIO();Image.new('RGB',(672,378),'blue').save(data,format='JPEG');return data.getvalue()
        from unittest.mock import patch
        self.telegram=FakeClient()
        with patch('telegram_probe.PRIVATE',self.root):
            app=await create_app(self.telegram,SimpleNamespace(id=1),{'channel_id':'1','video_samples':[]},'test-token',catalog=self.catalog)
        self.http=TestClient(TestServer(app));await self.http.start_server()

    async def asyncTearDown(self):
        await self.http.close();self.catalog.close();self.temp.cleanup()

    async def test_series_artwork_people_and_search(self):
        response=await self.http.get('/api/creators?token=test-token')
        creators=await response.json();self.assertEqual(len(creators),2)
        first=creators[0];self.assertEqual(first['coverRatio'],1)
        self.assertEqual(first['peoples'][0]['avatar'],first['posterPath'])
        url=urlsplit(first['link'])
        response=await self.http.get(url.path+'?'+url.query);series=await response.json()
        self.assertEqual(len(series['episodeItems']),2)
        episode=series['episodeItems'][0];self.assertEqual(episode['coverRatio'],16/9)
        url=urlsplit(episode['coverUrl'])
        response=await self.http.get(url.path+'?'+url.query);self.assertEqual(response.status,200)
        import io
        image=Image.open(io.BytesIO(await response.read()));self.assertEqual(image.size,(672,378))
        response=await self.http.get('/api/search?token=test-token&keyword=食贫道')
        self.assertEqual(len(await response.json()),2)
        response=await self.http.get('/api/creators?token=test-token&page=2')
        self.assertEqual(await response.json(),[])
        response=await self.http.get('/api/sync/status');self.assertEqual(response.status,401)

    async def test_concurrent_cover_requests_share_one_download(self):
        async def fetch():
            response=await self.http.get('/art/cover/80?token=test-token')
            self.assertEqual(response.status,200)
            return await response.read()
        a,b=await asyncio.gather(fetch(),fetch())
        self.assertEqual(a,b)
        self.assertEqual(self.telegram.downloads,1)


    async def test_version_detail_subtitle_and_public_origin(self):
        from unittest.mock import patch, AsyncMock
        import os
        a=message(30,'食贫道 - 测试版本\n\n#食贫道',video=True,group=9)
        a.document.attributes[0]=types.DocumentAttributeVideo(duration=600,w=3840,h=2160)
        b=message(31,'',video=True,group=9)
        b.document.attributes[0]=types.DocumentAttributeVideo(duration=601,w=1920,h=1080)
        sub=message(32,reply=30)
        sub.document=SimpleNamespace(id=320,size=20,mime_type='application/x-subrip',
            attributes=[types.DocumentAttributeFilename('subtitle.srt')])
        self.catalog.put_page('1',[a,b,sub]);self.catalog.derive()
        with patch.dict(os.environ,{'REX_PUBLIC_BASE_URL':'https://rex.example.com'}):
            response=await self.http.get('/api/detail/30?token=test-token');detail=await response.json()
        self.assertTrue(detail['videoUrl'].startswith('https://rex.example.com/'))
        self.assertEqual([x['id'] for x in detail['relatedItems']],['1:30','1:31'])
        self.assertTrue(detail['externalSubtitles'][0]['url'].startswith('https://rex.example.com/subtitle/32'))
        response=await self.http.get('/api/detail/31?token=test-token')
        self.assertEqual((await response.json())['id'],'1:31')
        response=await self.http.get('/api/search?token=test-token&keyword=测试版本')
        self.assertEqual(len(await response.json()),1)
        with patch.object(self.telegram,'get_messages',AsyncMock(return_value=SimpleNamespace(document=SimpleNamespace(size=20)))), patch.object(self.telegram,'download_media',AsyncMock(return_value=b'1\n00:00:00,000 --> 00:00:01,000\nhello')):
            response=await self.http.get('/subtitle/32?token=test-token')
            self.assertIn(b'hello',await response.read())
        response=await self.http.get('/subtitle/32');self.assertEqual(response.status,401)
        response=await self.http.get('/api/organization/review?token=test-token')
        result=await response.json();self.assertEqual(result['source_videos']-result['display_episodes'],1)
