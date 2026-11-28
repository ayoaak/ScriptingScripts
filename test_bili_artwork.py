import unittest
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


if __name__=='__main__':unittest.main()
