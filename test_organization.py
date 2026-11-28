import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from telethon import types
from catalog import Catalog
from organization import ordered, snapshot
from test_catalog import message, populate

class OrganizationTests(unittest.TestCase):
    def test_versions_duplicates_conflicts_and_stable_identity(self):
        with TemporaryDirectory() as directory:
            c=Catalog(Path(directory)/'db');populate(c)
            a=message(30,'食贫道 - 同作品\n\n#食贫道 #B站下架',video=True,group=9)
            a.document.attributes[0]=types.DocumentAttributeVideo(duration=600,w=3840,h=2160)
            b=message(31,'',video=True,group=9)
            b.document.attributes[0]=types.DocumentAttributeVideo(duration=602,w=1920,h=1080)
            other=message(32,'食贫道 - 同作品\n\n#食贫道',video=True)
            other.document.attributes[0]=types.DocumentAttributeVideo(duration=300,w=1920,h=1080)
            c.put_page('1',[a,b,other]);c.derive()
            s=snapshot(c);self.assertEqual(s['source_videos']-s['display_episodes'],1)
            self.assertEqual(s['grouped_sources'][0]['episode_id'],'1:31')
            self.assertTrue(any(r['reason']=='same_title_unconfirmed' for r in s['review']))
            self.assertEqual(c.db.execute("SELECT property FROM episode_properties WHERE episode_id='1:31'").fetchone()[0],'B站下架')
            # Later discovery of an older duplicate retains the existing published representative.
            duplicate=message(25,'食贫道 - 同作品\n\n#食贫道',video=True)
            duplicate.document.id=a.document.id
            c.put_page('1',[duplicate]);c.derive()
            self.assertEqual(c.db.execute("SELECT representative_id FROM work_members WHERE episode_id='1:25'").fetchone()[0],'1:30')
            self.assertEqual(c.db.execute('PRAGMA foreign_key_check').fetchall(),[])
            c.close()

    def test_parts_subtitles_and_ambiguous_caption(self):
        self.assertEqual([x['id'] for x in ordered([
            {'id':'lower','title':'作品【下】'}, {'id':'other','title':'另一作品'},
            {'id':'upper','title':'作品【上】'}])],['upper','other','lower'])
        with TemporaryDirectory() as directory:
            c=Catalog(Path(directory)/'db');populate(c)
            sub=message(40,reply=20)
            sub.document=message(41,video=True).document
            sub.document.mime_type='text/plain'
            sub.document.attributes=[types.DocumentAttributeFilename('zh-Hans.srt')]
            c.put_page('1',[sub,message(50,'#食贫道',group=10),message(51,'#小约翰可汗',group=10),message(52,video=True,group=10)])
            c.derive()
            self.assertEqual(c.db.execute('SELECT episode_id,status FROM attachments WHERE message_id=40').fetchone()[:],('1:20','linked'))
            self.assertIsNone(c.db.execute("SELECT creator_id FROM episode_creators WHERE episode_id='1:52'").fetchone())
            self.assertEqual(c.db.execute('SELECT COUNT(*) FROM messages WHERE message_id=40').fetchone()[0],1)
            c.close()
