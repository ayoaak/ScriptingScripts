"""Supplement missing episode images using public Bilibili metadata and duration."""
import argparse
import asyncio
from datetime import datetime, timezone
from difflib import SequenceMatcher
import hashlib
import html
import io
import json
from pathlib import Path
import re
import time
from urllib.parse import urlencode, urlparse

from aiohttp import ClientSession, ClientTimeout
from PIL import Image
from yarl import URL
from catalog import Catalog, normalize, now

PERMUTATION = [46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52]
PRIVATE = Path(__file__).resolve().parent/'.local'


def clean_title(value):
    return html.unescape(re.sub(r'<[^>]+>','',value or ''))


def duration_seconds(value):
    if isinstance(value,(int,float)):return float(value)
    parts=str(value or '').strip().split(':')
    try:
        seconds=0
        for part in parts:seconds=seconds*60+float(part)
        return seconds
    except ValueError:return None


def part_marker(title):
    found=re.findall(r'[【\[(（](上|中|下)(?:集|篇|部)?[】\])）]',title)
    return found[-1] if found else None


def score_candidate(episode, candidate, allowed_uids):
    """Duration alone is insufficient; require identity, title and version agreement."""
    uid=str(candidate.get('mid',''))
    if uid not in allowed_uids:return None
    target=float(episode['duration'] or 0)
    duration=duration_seconds(candidate.get('duration'))
    if target<=0 or not duration or duration<=0:return None
    delta=abs(target-duration)
    tolerance=max(6,min(30,target*0.01))
    if delta>tolerance:return None
    title=clean_title(candidate.get('title',''))
    a,b=normalize(episode['title']),normalize(title)
    if len(a)<4 or len(b)<4:return None
    marker_a,marker_b=part_marker(episode['title']),part_marker(title)
    if marker_a and marker_b and marker_a!=marker_b:return None
    # Repeated series templates must not hide a different subject or episode.
    subject=lambda value:re.findall(r'(?:一个视频看懂|一口气看懂)(.+?)(?:的一生|的一辈子)',value)
    subjects_a,subjects_b=subject(episode['title']),subject(title)
    if subjects_a and subjects_b and normalize(subjects_a[-1])!=normalize(subjects_b[-1]):return None
    number=lambda value:re.findall(r'(?:第\s*(\d+)\s*[集期篇部]|(?:历史调研室|话饼|党史当中的内部问题)\s*(\d+))',value)
    nums_a,nums_b=number(episode['title']),number(title)
    if nums_a and nums_b and nums_a[-1]!=nums_b[-1]:return None
    similarity=SequenceMatcher(None,a,b).ratio()
    if (a in b or b in a) and min(len(a),len(b))/max(len(a),len(b))>=0.45:
        similarity=max(similarity,0.92)
    method='author_title_duration'
    if similarity>=0.82:
        score=0.8*similarity+0.2*(1-delta/tolerance)
        if score<0.86:return None
    else:
        # Titles can be rewritten between Telegram and the original upload.
        # A near-identical duration is accepted only with additional lexical
        # evidence and the exact verified author; never on duration alone.
        grams=lambda s:{s[i:i+2] for i in range(len(s)-1)}
        shared=len(grams(a)&grams(b))
        numbers_a,numbers_b=re.findall(r'\d+',a),re.findall(r'\d+',b)
        lexical=(similarity>=0.4 and shared>=3) or (similarity>=0.28 and shared>=4 and bool(numbers_a) and numbers_a==numbers_b)
        if target<90 or delta>2 or not lexical:return None
        method='author_precise_duration_title_tokens'
        score=0.88+0.08*similarity+0.04*(1-delta/2)
    return {'bvid':candidate.get('bvid'),'uid':uid,'title':title,'duration':duration,
            'title_score':round(similarity,4),'duration_delta':round(delta,3),
            'score':round(score,4),'method':method,'pic_url':candidate.get('pic') or candidate.get('pic_url')}


def search_keywords(title,author):
    text=re.sub(r'【[^】]*】|\[[^\]]*\]','',title)
    fragments=[s.strip() for s in re.split(r'[，,。！？!?：:、]',text) if len(normalize(s))>=4]
    topic=(fragments[0] if fragments else text)[:16].strip()
    return list(dict.fromkeys([author+' '+topic,author]))


class SearchUnavailable(RuntimeError):pass


class PublicBili:
    def __init__(self,http,delay=2):
        self.http,self.delay=http,delay
        self.key=None
        self.last_call=0

    async def get_json(self,url,params=None):
        await asyncio.sleep(max(0,self.delay-(time.monotonic()-self.last_call)))
        self.last_call=time.monotonic()
        async with self.http.get(url,params=params) as response:
            if response.status in (403,412,429):raise SearchUnavailable('http_%s'%response.status)
            response.raise_for_status()
            data=await response.json(content_type=None)
        if data.get('code') in (-352,-412,-403):raise SearchUnavailable('code_%s'%data['code'])
        return data

    async def initialize(self):
        data=await self.get_json('https://api.bilibili.com/x/web-interface/nav')
        images=data.get('data',{}).get('wbi_img',{})
        origin=''.join(images[k].split('/')[-1].split('.')[0] for k in ('img_url','sub_url'))
        self.key=''.join(origin[i] for i in PERMUTATION)[:32]
        data=await self.get_json('https://api.bilibili.com/x/frontend/finger/spi')
        values=data.get('data',{})
        if data.get('code')!=0:raise SearchUnavailable('anonymous_session_unavailable')
        self.http.cookie_jar.update_cookies({'buvid3':values['b_3'],'buvid4':values['b_4']},response_url=URL('https://api.bilibili.com'))

    def sign(self,params):
        params={**params,'wts':str(int(time.time()))}
        params={k:re.sub(r"[!'()*]",'',str(v)) for k,v in sorted(params.items())}
        params['w_rid']=hashlib.md5((urlencode(params)+self.key).encode()).hexdigest()
        return params

    async def search(self,keyword):
        if self.key is None:await self.initialize()
        data=await self.get_json('https://api.bilibili.com/x/web-interface/wbi/search/type',self.sign({'search_type':'video','keyword':keyword,'page':1}))
        if data.get('code')!=0:raise SearchUnavailable('search_code_%s'%data.get('code'))
        return data.get('data',{}).get('result') or []

    async def view(self,bvid):
        data=await self.get_json('https://api.bilibili.com/x/web-interface/view',{'bvid':bvid})
        return data.get('data') if data.get('code')==0 else None


def save_result(catalog,eid,status,keyword,match=None,candidates=None,error=None):
    match=match or {}
    row={'episode_id':eid,'status':status,'keyword':keyword,'checked_at':now(),
         'evidence_json':json.dumps(candidates or [],ensure_ascii=False),'error':error}
    for key in ('bvid','uid','title','duration','title_score','duration_delta','pic_url','cover_path'):
        row[key]=match.get(key)
    with catalog.db:
        catalog.db.execute('INSERT INTO bili_matches (%s) VALUES (%s) ON CONFLICT(episode_id) DO UPDATE SET %s'%(
            ','.join(row),','.join('?' for _ in row),','.join(k+'=excluded.'+k for k in row if k!='episode_id')),list(row.values()))


async def supplement(catalog,private,limit=0,delay=2,retry=False,cached_candidates=False):
    headers={'User-Agent':'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
             'Referer':'https://search.bilibili.com/'}
    rows=catalog.db.execute('''SELECT e.*,m.duration,b.status,b.checked_at FROM episodes e
        JOIN messages m ON m.channel_id=e.channel_id AND m.message_id=e.message_id
        LEFT JOIN bili_matches b ON b.episode_id=e.id WHERE e.cover_message_id IS NULL
        ORDER BY e.message_id DESC''').fetchall()
    processed=matched=0
    pool={}
    if cached_candidates:
        for cache in catalog.db.execute('SELECT result_json FROM bili_search_cache'):
            for value in json.loads(cache[0]):
                if value.get('bvid') and value.get('mid'):
                    pool[value['bvid']]=value
    async with ClientSession(headers=headers,timeout=ClientTimeout(total=20)) as http:
        api=PublicBili(http,delay)
        for episode in rows:
            if episode['status']=='matched':continue
            if not retry and not cached_candidates and episode['status'] and episode['status'] not in ('blocked','error'):
                continue
            if limit and processed>=limit:break
            authors=catalog.db.execute('''SELECT c.* FROM creators c JOIN episode_creators ec
                ON ec.creator_id=c.id WHERE ec.episode_id=?''',(episode['id'],)).fetchall()
            uids={c['bili_uid'] for c in authors if c['bili_uid']}
            if not uids:
                save_result(catalog,episode['id'],'no_verified_creator','')
                continue
            author=authors[0]['bili_name'] or authors[0]['name']
            keywords=search_keywords(episode['title'],author)
            if cached_candidates:keywords=['cached_verified_author_candidates']
            keyword=keywords[0]
            try:
                candidates=[];results=[];used_queries=[]
                for keyword in keywords:
                    cached=catalog.db.execute('SELECT result_json FROM bili_search_cache WHERE keyword=?',(keyword,)).fetchone()
                    if cached_candidates:batch=[v for v in pool.values() if str(v.get('mid')) in uids]
                    elif cached:batch=json.loads(cached['result_json'])
                    else:
                        batch=await api.search(keyword)
                        with catalog.db:catalog.db.execute('INSERT OR REPLACE INTO bili_search_cache VALUES(?,?,?)',(keyword,now(),json.dumps(batch,ensure_ascii=False)))
                    used_queries.append(keyword);results+=batch
                    for result in batch:
                        score=score_candidate(episode,result,uids)
                        if score and score['bvid']:candidates.append(score)
                    if candidates:break
                candidates=list({c['bvid']:c for c in candidates}.values())
                candidates.sort(key=lambda c:c['score'],reverse=True)
                evidence={'queries':used_queries,'allowed_uids':sorted(uids),'target_duration':episode['duration'],
                          'search_results':[{'bvid':v.get('bvid'),'mid':v.get('mid'),'title':clean_title(v.get('title')),'duration':v.get('duration')} for v in results],
                          'qualified_candidates':candidates}
                if not candidates:
                    if cached_candidates:continue
                    save_result(catalog,episode['id'],'no_confident_match',keyword,candidates=evidence)
                elif len(candidates)>1 and candidates[0]['score']-candidates[1]['score']<0.06:
                    save_result(catalog,episode['id'],'ambiguous',keyword,candidates=evidence)
                else:
                    chosen=candidates[0]
                    view=await api.view(chosen['bvid'])
                    verified=score_candidate(episode,{'mid':(view or {}).get('owner',{}).get('mid'),
                        'title':(view or {}).get('title'),'duration':(view or {}).get('duration'),
                        'bvid':chosen['bvid'],'pic':(view or {}).get('pic')},uids) if view else None
                    if not verified:
                        save_result(catalog,episode['id'],'detail_mismatch',keyword,candidates=evidence)
                    else:
                        url=verified['pic_url']
                        if url.startswith('//'):url='https:'+url
                        if url.startswith('http://'):url='https://'+url[7:]
                        host=urlparse(url).hostname or ''
                        if not host.endswith('.hdslb.com'):raise RuntimeError('unexpected_cover_host')
                        async with http.get(url) as response:
                            response.raise_for_status();raw=await response.read()
                        image=Image.open(io.BytesIO(raw))
                        if image.width/image.height<1.2:raise RuntimeError('cover_not_landscape')
                        rel='artwork/bilibili/%s.jpg'%verified['bvid'];path=Path(private)/rel
                        path.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
                        image.convert('RGB').save(path,format='JPEG',quality=92);path.chmod(0o600)
                        verified['cover_path']=rel;verified['pic_url']=url
                        evidence['verified_view']={'bvid':view['bvid'],'owner':view['owner'],'duration':view['duration'],'title':view['title'],'pic':view['pic']}
                        save_result(catalog,episode['id'],'matched',keyword,verified,evidence)
                        matched+=1
                processed+=1
                status=catalog.db.execute('SELECT status FROM bili_matches WHERE episode_id=?',(episode['id'],)).fetchone()[0]
                print('B站封面 %s / %s，视频 %s：%s，本次已补 %s'%(processed,len(rows),episode['message_id'],status,matched),flush=True)
            except SearchUnavailable as exc:
                save_result(catalog,episode['id'],'blocked',keyword,error=str(exc))
                print('B站返回限制，已保存进度并停止本轮：'+str(exc),flush=True)
                break
            except Exception as exc:
                save_result(catalog,episode['id'],'error',keyword,error=type(exc).__name__)
                processed+=1
                print('B站封面待重试 %s：%s'%(episode['message_id'],type(exc).__name__),flush=True)
    catalog.export_review(private)
    from telegram_probe import save_json
    save_json(Path(private)/'catalog-summary.json',catalog.summary())
    return {'processed':processed,'matched':matched,'statuses':dict(catalog.db.execute('SELECT status,COUNT(*) FROM bili_matches GROUP BY status').fetchall())}


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--limit',type=int,default=0)
    parser.add_argument('--delay',type=float,default=2)
    parser.add_argument('--retry',action='store_true')
    parser.add_argument('--cached-candidates',action='store_true',help='跨查询复核缓存中的同作者候选，不新增搜索请求')
    args=parser.parse_args()
    catalog=Catalog(PRIVATE/'catalog.sqlite3')
    try:print(json.dumps(asyncio.run(supplement(catalog,PRIVATE,args.limit,max(2,args.delay),args.retry,args.cached_candidates)),ensure_ascii=False))
    finally:catalog.close()
