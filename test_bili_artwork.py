import unittest
import io
import json
from pathlib import Path
import tempfile
from unittest.mock import patch
from PIL import Image
from catalog import Catalog
from bili_artwork import duration_seconds,score_candidate,search_keywords


class MatchingTests(unittest.TestCase):
    def test_author_title_and_duration(self):
        episode={'title':'何以当归2','duration':7174.666}
        candidate={'mid':39627524,'title':'何 以 当 归 2','duration':'119:35','bvid':'BVtest','pic':'https://i0.hdslb.com/example.jpg'}
        self.assertIsNotNone(score_candidate(episode,candidate,{'39627524'}))
        self.assertIsNone(score_candidate(episode,{**candidate,'mid':123},{'39627524'}))
        self.assertIsNone(score_candidate(episode,{**candidate,'duration':'10:00'},{'39627524'}))

    def test_rewritten_title_requires_more_than_duration(self):
        episode={'title':'我嗑药6年，朋友嗑死了6个，自己也已彻底失控，整日徘徊在死亡边缘','duration':1935.816}
        candidate={'mid':123,'title':'过量用药6年，痛失6位好友，生活已彻底失控，人生跌入至暗时刻。','duration':'32:16','bvid':'BVtest'}
        match=score_candidate(episode,candidate,{'123'})
        self.assertIsNotNone(match)
        self.assertEqual(match['method'],'author_precise_duration_title_tokens')
        self.assertIsNone(score_candidate(episode,{**candidate,'title':'今天的旅游非常开心'}, {'123'}))

    def test_part_and_time(self):
        self.assertIsNone(score_candidate({'title':'同一个故事【上】','duration':600},
            {'mid':1,'title':'同一个故事【下】','duration':'10:00'}, {'1'}))
        self.assertEqual(duration_seconds('1:02:03'),3723)
        self.assertEqual(duration_seconds('119:35'),7175)
        self.assertIsNone(duration_seconds('unknown'))
        self.assertEqual(search_keywords('一些主题，很多补充【专题】','作者')[-1],'作者')

    def test_same_duration_does_not_override_different_subject(self):
        self.assertIsNone(score_candidate({'title':'一个视频看懂陈平的一生','duration':1800},
            {'mid':1,'title':'一个视频看懂韩信的一生','duration':'30:00'},{'1'}))
        self.assertIsNone(score_candidate({'title':'同样的开场【历史调研室110】','duration':1800},
            {'mid':1,'title':'同样的开场【历史调研室108】','duration':'30:00'},{'1'}))


class CachedCandidateTests(unittest.IsolatedAsyncioTestCase):
    async def test_cross_query_cache_requires_detail_and_never_searches(self):
        from test_catalog import populate
        from bili_artwork import supplement
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory);c=Catalog(root/'catalog.sqlite3');populate(c)
            candidate={'mid':456,'title':'不同标题','duration':'1:00','bvid':'BVcached','pic':'https://i0.hdslb.com/test.jpg'}
            with c.db:
                c.db.execute("UPDATE creators SET bili_uid='456' WHERE name='小约翰可汗'")
                c.db.execute('INSERT INTO bili_search_cache VALUES(?,?,?)',('another query','now',json.dumps([candidate])))
            image=io.BytesIO();Image.new('RGB',(672,378),'green').save(image,format='JPEG')
            class Response:
                async def __aenter__(self):return self
                async def __aexit__(self,*args):pass
                def raise_for_status(self):pass
                async def read(self):return image.getvalue()
            class Http:
                async def __aenter__(self):return self
                async def __aexit__(self,*args):pass
                def get(self,url):return Response()
            class Api:
                def __init__(self,*args):pass
                async def search(self,*args):raise AssertionError('cache-only must not search')
                async def view(self,bvid):
                    return {'owner':{'mid':456},'title':'不同标题','duration':60,'bvid':bvid,'pic':candidate['pic']}
            with patch('bili_artwork.ClientSession',return_value=Http()),patch('bili_artwork.PublicBili',Api):
                result=await supplement(c,root,cached_candidates=True)
            self.assertEqual(result['matched'],1)
            self.assertTrue((root/'artwork/bilibili/BVcached.jpg').exists())
            c.close()


if __name__=='__main__':unittest.main()
