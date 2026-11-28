"""Resumable channel metadata archive, creator identities and source artwork."""
import asyncio
from collections import Counter, defaultdict
from datetime import datetime, timezone
from difflib import SequenceMatcher
import hashlib
import html
import io
import json
from pathlib import Path
import re
import sqlite3
import unicodedata

from aiohttp import ClientSession, ClientTimeout, web
from PIL import Image, ImageOps
from telethon import errors, types

VIDEO_CHANNEL = 'lihaibili'
COVER_CHANNEL = 'lihaicloud'
NON_CREATORS = {'B站付费', 'B站下架'}


def now():
    return datetime.now(timezone.utc).isoformat()


def tags(text):
    return list(dict.fromkeys(re.findall(r'#([^\W#]\w*)', text or '', re.UNICODE)))


def normalize(text):
    return ''.join(c.lower() for c in unicodedata.normalize('NFKC', html.unescape(text)) if c.isalnum())


def identity(name):
    return hashlib.sha256(name.encode()).hexdigest()[:20]


def title_of(text, names=(), filename=''):
    lines = []
    for line in (text or '').splitlines():
        line = line.strip().lstrip('▎📺☁️ ').strip()
        if re.match(r'^(标签|该视频充电|视频充电|合作/投稿|网盘自行|夸克|百度|阿里|TG\s*在线|✈|https?://)', line, re.I):
            break
        if not line:
            if lines:
                break
            continue
        line = re.sub(r'[【\[(]?20\d{2}[-/.年]\d{1,2}[-/.月]\d{1,2}[日】\])]?','',line).strip()
        for name in sorted(names, key=len, reverse=True):
            line=re.sub(r'^[【\[]?'+re.escape(name)+r'[】\]]?','',line).lstrip(' -—–:：丨|·')
        if line:
            lines.append(line)
        if len(lines) >= 3:
            break
    return ' '.join(lines) or re.sub(r'\.[^.]+$', '', filename or '') or '未命名视频'


def serialize_message(message):
    text = message.raw_text or ''
    links = list(re.findall(r'https?://[^\s<>]+', text))
    links += [e.url for e in message.entities or [] if isinstance(e, types.MessageEntityTextUrl)]
    doc = message.document
    attributes = doc.attributes if doc else []
    video = next((a for a in attributes if isinstance(a, types.DocumentAttributeVideo)), None)
    filename = next((a.file_name for a in attributes if isinstance(a, types.DocumentAttributeFilename)), None)
    dimensions = [(s.w, s.h) for s in (message.photo.sizes if message.photo else [])
                  if getattr(s, 'w', 0) and getattr(s, 'h', 0)]
    width, height = max(dimensions, key=lambda p: p[0] * p[1]) if dimensions else (None, None)
    return {
        'message_id': message.id, 'date': message.date.isoformat(),
        'edit_date': message.edit_date.isoformat() if message.edit_date else None,
        'text': text, 'hashtags': tags(text), 'urls': list(dict.fromkeys(links)),
        'grouped_id': str(message.grouped_id) if message.grouped_id else None,
        'reply_to_id': getattr(message.reply_to, 'reply_to_msg_id', None),
        'document_id': str(doc.id) if doc else None,
        'is_video': bool(doc and (video or (doc.mime_type or '').startswith('video/'))),
        'filename': filename, 'mime_type': doc.mime_type if doc else None,
        'size': doc.size if doc else None, 'duration': video.duration if video else None,
        'video_width': video.w if video else None, 'video_height': video.h if video else None,
        'photo_id': str(message.photo.id) if message.photo else None,
        'photo_width': width, 'photo_height': height,
        'raw_json': message.to_json(),
    }


class Catalog:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.db = sqlite3.connect(str(self.path))
        self.db.row_factory = sqlite3.Row
        self.db.execute('PRAGMA journal_mode=WAL')
        self.db.execute('PRAGMA foreign_keys=ON')
        self.db.executescript('''
        CREATE TABLE IF NOT EXISTS channels (
          id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, title TEXT,
          cursor INTEGER NOT NULL DEFAULT 0, newest_id INTEGER NOT NULL DEFAULT 0,
          complete INTEGER NOT NULL DEFAULT 0, started_at TEXT, completed_at TEXT,
          last_sync_at TEXT, error TEXT);
        CREATE TABLE IF NOT EXISTS messages (
          channel_id TEXT NOT NULL REFERENCES channels(id), message_id INTEGER NOT NULL,
          date TEXT NOT NULL, edit_date TEXT, text TEXT NOT NULL, hashtags TEXT NOT NULL,
          urls TEXT NOT NULL, grouped_id TEXT, reply_to_id INTEGER, document_id TEXT,
          is_video INTEGER NOT NULL, filename TEXT, mime_type TEXT, size INTEGER,
          duration REAL, video_width INTEGER, video_height INTEGER,
          photo_id TEXT, photo_width INTEGER, photo_height INTEGER, raw_json TEXT NOT NULL,
          fetched_at TEXT NOT NULL, PRIMARY KEY(channel_id,message_id));
        CREATE INDEX IF NOT EXISTS message_group ON messages(channel_id,grouped_id);
        CREATE TABLE IF NOT EXISTS creators (
          id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, position INTEGER NOT NULL,
          index_message_id INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1,
          bili_uid TEXT, bili_name TEXT, avatar_url TEXT, avatar_path TEXT,
          profile_source TEXT, profile_status TEXT NOT NULL DEFAULT 'pending',
          profile_checked_at TEXT, profile_error TEXT);
        CREATE TABLE IF NOT EXISTS episodes (
          id TEXT PRIMARY KEY, channel_id TEXT NOT NULL, message_id INTEGER NOT NULL,
          title TEXT NOT NULL, normalized_title TEXT NOT NULL, caption_source_id INTEGER,
          cover_channel_id TEXT, cover_message_id INTEGER, cover_method TEXT,
          cover_score REAL, UNIQUE(channel_id,message_id),
          FOREIGN KEY(channel_id,message_id) REFERENCES messages(channel_id,message_id));
        CREATE TABLE IF NOT EXISTS episode_creators (
          episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
          creator_id TEXT NOT NULL REFERENCES creators(id), PRIMARY KEY(episode_id,creator_id));
        CREATE TABLE IF NOT EXISTS artwork_candidates (
          episode_id TEXT NOT NULL, cover_channel_id TEXT NOT NULL,
          cover_message_id INTEGER NOT NULL, score REAL, reason TEXT,
          PRIMARY KEY(episode_id,cover_channel_id,cover_message_id));
        CREATE TABLE IF NOT EXISTS attachments (
          channel_id TEXT NOT NULL, message_id INTEGER NOT NULL,
          episode_id TEXT REFERENCES episodes(id), kind TEXT NOT NULL, status TEXT NOT NULL,
          PRIMARY KEY(channel_id,message_id));
        CREATE TABLE IF NOT EXISTS bili_matches (
          episode_id TEXT PRIMARY KEY REFERENCES episodes(id), status TEXT NOT NULL,
          keyword TEXT, bvid TEXT, uid TEXT, title TEXT, duration REAL,
          title_score REAL, duration_delta REAL, pic_url TEXT, cover_path TEXT,
          checked_at TEXT NOT NULL, evidence_json TEXT, error TEXT);
        CREATE TABLE IF NOT EXISTS bili_search_cache (
          keyword TEXT PRIMARY KEY, checked_at TEXT NOT NULL, result_json TEXT NOT NULL);
        ''')
        self.db.commit()
        self.path.chmod(0o600)

    def close(self):
        self.db.close()

    def channel(self, username):
        return self.db.execute('SELECT * FROM channels WHERE lower(username)=?', (username.lower(),)).fetchone()

    def ensure_channel(self, entity, username):
        with self.db:
            self.db.execute('''INSERT INTO channels(id,username,title,started_at) VALUES(?,?,?,?)
              ON CONFLICT(id) DO UPDATE SET username=excluded.username,title=excluded.title''',
                            (str(entity.id), username.lower(), entity.title, now()))
        return self.channel(username)

    def put_page(self, cid, messages, cursor=None, newest=None, complete=False):
        with self.db:
            for message in messages:
                if isinstance(message, types.MessageEmpty):
                    continue
                data = serialize_message(message)
                data['channel_id'], data['fetched_at'] = str(cid), now()
                for key in ('hashtags', 'urls'):
                    data[key] = json.dumps(data[key], ensure_ascii=False)
                columns = list(data)
                self.db.execute('INSERT INTO messages (%s) VALUES (%s) ON CONFLICT(channel_id,message_id) DO UPDATE SET %s' %
                    (','.join(columns), ','.join('?' for _ in columns),
                     ','.join(c+'=excluded.'+c for c in columns if c not in ('channel_id','message_id'))),
                    [data[c] for c in columns])
            if cursor is not None:
                self.db.execute('UPDATE channels SET cursor=?,last_sync_at=?,error=NULL WHERE id=?', (cursor, now(), str(cid)))
            if newest is not None:
                self.db.execute('UPDATE channels SET newest_id=MAX(newest_id,?),last_sync_at=?,error=NULL WHERE id=?', (newest, now(), str(cid)))
            if complete:
                self.db.execute('UPDATE channels SET complete=1,completed_at=?,last_sync_at=?,error=NULL WHERE id=?',(now(),now(),str(cid)))

    def rows(self, cid):
        return self.db.execute('SELECT * FROM messages WHERE channel_id=? ORDER BY message_id', (str(cid),)).fetchall()

    def derive(self):
        video = self.channel(VIDEO_CHANNEL)
        covers = self.channel(COVER_CHANNEL)
        if not video:
            return
        rows = self.rows(video['id'])
        indices = [r for r in rows if r['text'].lstrip().startswith('置顶必看')]
        if not indices:
            raise RuntimeError('完整历史中未找到“置顶必看”，保留原始数据，停止作者归集。')
        index = max(indices, key=lambda r: r['edit_date'] or r['date'])
        names = [name for name in json.loads(index['hashtags']) if name not in NON_CREATORS]
        with self.db:
            self.db.execute('UPDATE creators SET active=0')
            for position, name in enumerate(names):
                self.db.execute('''INSERT INTO creators(id,name,position,index_message_id) VALUES(?,?,?,?)
                    ON CONFLICT(name) DO UPDATE SET position=excluded.position,
                    index_message_id=excluded.index_message_id,active=1''',
                    (identity(name), name, position, index['message_id']))
        name_ids = {r['name']: r['id'] for r in self.db.execute('SELECT * FROM creators WHERE active=1')}
        groups = defaultdict(list)
        for r in rows:
            if r['grouped_id']:
                groups[r['grouped_id']].append(r)
        uid_votes = defaultdict(Counter)
        with self.db:
            for row in rows:
                if not row['is_video']:
                    continue
                caption = row
                if not row['text'].strip() and row['grouped_id']:
                    candidates = [r for r in groups[row['grouped_id']] if set(json.loads(r['hashtags'])) & set(names)]
                    author_sets = {tuple(sorted(set(json.loads(r['hashtags'])) & set(names))) for r in candidates}
                    if len(author_sets) == 1:
                        caption = candidates[0]
                authors = [name for name in json.loads(caption['hashtags']) if name in name_ids]
                title = title_of(caption['text'], authors, row['filename'])
                eid = '%s:%s' % (video['id'], row['message_id'])
                self.db.execute('''INSERT INTO episodes(id,channel_id,message_id,title,normalized_title,caption_source_id)
                  VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,
                  normalized_title=excluded.normalized_title,caption_source_id=excluded.caption_source_id''',
                  (eid,video['id'],row['message_id'],title,normalize(title),caption['message_id']))
                self.db.execute('DELETE FROM episode_creators WHERE episode_id=?',(eid,))
                for author in authors:
                    self.db.execute('INSERT INTO episode_creators VALUES(?,?)',(eid,name_ids[author]))
                uids = {uid for url in json.loads(caption['urls'])
                        for uid in re.findall(r'https?://space\.bilibili\.com/(\d+)',url,re.I)}
                if len(authors) == 1 and len(uids) == 1:
                    uid_votes[authors[0]].update(uids)
            # Subtitles are recorded independently. Only explicit reply/group evidence links them.
            for row in rows:
                if not row['filename'] or not re.search(r'\.(ass|ssa|srt|vtt|ttml)$', row['filename'], re.I):
                    continue
                candidates = [r for r in groups.get(row['grouped_id'],[]) if r['is_video']] if row['grouped_id'] else []
                if row['reply_to_id']:
                    candidates += [r for r in rows if r['message_id']==row['reply_to_id'] and r['is_video']]
                eids = {'%s:%s'%(video['id'],r['message_id']) for r in candidates}
                self.db.execute('INSERT OR REPLACE INTO attachments VALUES(?,?,?,?,?)',
                    (video['id'],row['message_id'],next(iter(eids)) if len(eids)==1 else None,'subtitle','linked' if len(eids)==1 else 'review'))
            for name, votes in uid_votes.items():
                if len(votes) == 1:
                    uid = next(iter(votes))
                    self.db.execute('''UPDATE creators SET bili_uid=?,profile_source=?,profile_status=
                      CASE WHEN bili_uid=? AND avatar_path IS NOT NULL THEN profile_status ELSE 'pending' END
                      WHERE name=?''',(uid,'telegram_author_link',uid,name))
                else:
                    self.db.execute("UPDATE creators SET profile_status='uid_conflict',profile_error=? WHERE name=?",
                                    (json.dumps(dict(votes)),name))
        if covers:
            self.match_covers(video['id'], covers['id'], names)
        from organization import rebuild
        rebuild(self)

    def match_covers(self, video_cid, cover_cid, names):
        cover_rows = self.rows(cover_cid)
        groups = defaultdict(list)
        for r in cover_rows:
            if r['grouped_id']:
                groups[r['grouped_id']].append(r)
        photos = []
        direct = defaultdict(list)
        for row in cover_rows:
            photo = row
            if not self.landscape(photo) and row['grouped_id']:
                photo = next((p for p in groups[row['grouped_id']] if self.landscape(p)), row)
            if not self.landscape(photo):
                continue
            author_names = set(json.loads(row['hashtags'])) & set(names)
            norm = normalize(title_of(row['text'],author_names))
            photos.append((row,photo,author_names,norm))
            for url in json.loads(row['urls']):
                for mid in re.findall(r'https?://(?:t\.me|telegram\.me)/(?:s/)?lihaibili/(\d+)',url,re.I):
                    direct[int(mid)].append(photo)
        episodes = self.db.execute('SELECT * FROM episodes WHERE channel_id=?',(video_cid,)).fetchall()
        with self.db:
            self.db.execute('DELETE FROM artwork_candidates')
            for episode in episodes:
                self.db.execute('UPDATE episodes SET cover_channel_id=NULL,cover_message_id=NULL,cover_method=NULL,cover_score=NULL WHERE id=?',(episode['id'],))
                exact = {p['message_id']:p for p in direct.get(episode['message_id'],[])}
                if exact:
                    photo = exact[max(exact)]
                    self.set_cover(episode['id'],cover_cid,photo['message_id'],'telegram_permalink',1.0)
                    continue
                authors = {r['name'] for r in self.db.execute('SELECT c.name FROM creators c JOIN episode_creators ec ON ec.creator_id=c.id WHERE ec.episode_id=?',(episode['id'],))}
                scored = {}
                for row,photo,cover_authors,norm in photos:
                    if not authors or not (authors & cover_authors) or len(norm)<5 or len(episode['normalized_title'])<5:
                        continue
                    score = SequenceMatcher(None,episode['normalized_title'],norm).ratio()
                    if score >= 0.72:
                        scored[photo['message_id']] = max(scored.get(photo['message_id'],0),score)
                ordered = sorted(scored.items(), key=lambda p:p[1], reverse=True)
                for mid, score in ordered[:3]:
                    self.db.execute('INSERT INTO artwork_candidates VALUES(?,?,?,?,?)',(episode['id'],cover_cid,mid,score,'same_creator_title'))
                if ordered and ordered[0][1] >= 0.94 and (len(ordered)==1 or ordered[0][1]-ordered[1][1]>=0.08):
                    mid, score = ordered[0]
                    self.set_cover(episode['id'],cover_cid,mid,'same_creator_title',score)

    @staticmethod
    def landscape(row):
        return row['photo_id'] and row['photo_width'] and row['photo_height'] and row['photo_width']/row['photo_height']>=1.2

    def set_cover(self, eid, cid, mid, method, score):
        self.db.execute('UPDATE episodes SET cover_channel_id=?,cover_message_id=?,cover_method=?,cover_score=? WHERE id=?',(cid,mid,method,score,eid))

    def summary(self):
        channels = []
        for channel in self.db.execute('SELECT * FROM channels ORDER BY username'):
            stats = dict(self.db.execute('''SELECT COUNT(*) messages,SUM(is_video) videos,
              MIN(date) earliest,MAX(date) latest FROM messages WHERE channel_id=?''',(channel['id'],)).fetchone())
            channels.append({**dict(channel),**stats})
        scalar = lambda sql: self.db.execute(sql).fetchone()[0]
        return {'channels':channels,'history_complete':{c['username'] for c in channels}=={VIDEO_CHANNEL,COVER_CHANNEL} and all(c['complete'] for c in channels),
                'creators':scalar('SELECT COUNT(*) FROM creators WHERE active=1'),
                'episodes':scalar('SELECT COUNT(*) FROM episodes'),
                'unclassified_videos':scalar('SELECT COUNT(*) FROM episodes e WHERE NOT EXISTS(SELECT 1 FROM episode_creators ec WHERE ec.episode_id=e.id)'),
                'matched_episode_covers':scalar('SELECT COUNT(*) FROM episodes WHERE cover_message_id IS NOT NULL'),
                'missing_telegram_covers':scalar('SELECT COUNT(*) FROM episodes WHERE cover_message_id IS NULL'),
                'missing_episode_covers':scalar("SELECT COUNT(*) FROM episodes e WHERE cover_message_id IS NULL AND NOT EXISTS(SELECT 1 FROM bili_matches b WHERE b.episode_id=e.id AND b.status='matched')"),
                'bilibili_episode_covers':scalar("SELECT COUNT(*) FROM episodes e JOIN bili_matches b ON b.episode_id=e.id WHERE e.cover_message_id IS NULL AND b.status='matched'"),
                'bilibili_search_statuses':dict(self.db.execute('SELECT status,COUNT(*) FROM bili_matches GROUP BY status').fetchall()),
                'creator_avatars':scalar("SELECT COUNT(*) FROM creators WHERE active=1 AND avatar_path IS NOT NULL AND profile_status='verified'"),
                'subtitle_attachments':scalar('SELECT COUNT(*) FROM attachments'),
                'scope':'available metadata only; no full video downloads'}

    def export_review(self,private):
        rows=[]
        for row in self.db.execute('''SELECT e.id,e.message_id,e.title,m.duration,b.status,b.evidence_json
          FROM episodes e JOIN messages m ON m.channel_id=e.channel_id AND m.message_id=e.message_id
          LEFT JOIN bili_matches b ON b.episode_id=e.id
          WHERE e.cover_message_id IS NULL AND (b.status IS NULL OR b.status!='matched')
          ORDER BY e.message_id DESC'''):
            item=dict(row)
            item['status']=item['status'] or 'not_searched'
            item['evidence']=json.loads(item.pop('evidence_json') or '{}')
            rows.append(item)
        from telegram_probe import save_json
        save_json(Path(private)/'artwork-review.json',{'checked_at':now(),'summary':self.summary(),'missing':rows})
        from organization import snapshot
        save_json(Path(private)/'organization-review.json',snapshot(self))


async def sync_channel(client, catalog, username, progress=print):
    entity = await client.get_entity(username)
    if not isinstance(entity,types.Channel) or entity.megagroup:
        raise RuntimeError('目标不是广播频道：'+username)
    state = catalog.ensure_channel(entity,username)
    cid = str(entity.id)
    try:
        # Refresh above the previously recorded high-water mark. That mark advances
        # only after the complete forward window is persisted, never per page.
        if state['complete']:
            floor, cursor, top = state['newest_id'],0,state['newest_id']
            while True:
                page = await client.get_messages(entity,limit=100,offset_id=cursor,min_id=floor)
                if not page:
                    break
                top = max(top,max(m.id for m in page))
                catalog.put_page(cid,page)
                cursor = min(m.id for m in page)
                progress('%s 增量写入 %s 条，游标 %s'%(username,len(page),cursor),flush=True)
            catalog.put_page(cid,await client.get_messages(entity,limit=100),newest=top)
            return entity
        cursor = state['cursor']
        while True:
            try:
                page = await client.get_messages(entity,limit=100,offset_id=cursor)
            except errors.FloodWaitError as exc:
                progress('%s 需等待 %s 秒后继续'%(username,exc.seconds),flush=True)
                await asyncio.sleep(exc.seconds)
                continue
            if not page:
                catalog.put_page(cid,[],complete=True)
                break
            cursor = min(m.id for m in page)
            catalog.put_page(cid,page,cursor=cursor,newest=max(m.id for m in page))
            count=catalog.db.execute('SELECT COUNT(*) FROM messages WHERE channel_id=?',(cid,)).fetchone()[0]
            progress('%s 历史已入库 %s 条，游标 %s'%(username,count,cursor),flush=True)
        return entity
    except BaseException as exc:
        with catalog.db:
            catalog.db.execute('UPDATE channels SET error=? WHERE id=?',(type(exc).__name__,cid))
        raise


class BiliProfiles:
    def __init__(self,catalog,private):
        self.catalog,self.private = catalog,Path(private)

    async def enrich(self):
        headers={'User-Agent':'Mozilla/5.0','Referer':'https://www.bilibili.com/'}
        seed_path=Path(__file__).parent/'creator-profiles.json'
        seeds=json.loads(seed_path.read_text()) if seed_path.exists() else {}
        async with ClientSession(headers=headers,timeout=ClientTimeout(total=20)) as http:
            for creator in self.catalog.db.execute('SELECT * FROM creators WHERE active=1 ORDER BY position').fetchall():
                if creator['profile_status']=='verified' and creator['avatar_path'] and (self.private/creator['avatar_path']).exists():
                    continue
                try:
                    seed=seeds.get(creator['name'],{})
                    uid=creator['bili_uid'] or seed.get('uid')
                    card=None
                    if uid:
                        async with http.get('https://api.bilibili.com/x/web-interface/card',params={'mid':uid}) as response:
                            if response.status!=200:
                                raise RuntimeError('profile_http_%s'%response.status)
                            payload=await response.json(content_type=None)
                        if payload.get('code')!=0:
                            raise RuntimeError('profile_code_%s'%payload.get('code'))
                        card=payload.get('data',{}).get('card',{})
                        if str(card.get('mid'))!=uid:
                            raise RuntimeError('profile_uid_mismatch')
                        if seed and normalize(card.get('name',''))!=normalize(seed['name']):
                            raise RuntimeError('profile_name_changed_requires_review')
                    elif creator['profile_status']!='uid_conflict':
                        async with http.get('https://api.bilibili.com/x/web-interface/search/type',params={'search_type':'bili_user','keyword':creator['name']}) as response:
                            if response.status!=200:
                                raise RuntimeError('search_http_%s'%response.status)
                            payload=await response.json(content_type=None)
                        if payload.get('code')!=0:
                            raise RuntimeError('search_code_%s'%payload.get('code'))
                        exact=[p for p in payload.get('data',{}).get('result',[]) if normalize(p.get('uname',''))==normalize(creator['name'])]
                        if len(exact)!=1:
                            raise RuntimeError('search_ambiguous_or_missing')
                        entry=exact[0];uid=str(entry['mid']);card={'mid':uid,'name':entry['uname'],'face':entry['upic']}
                    if not card:
                        raise RuntimeError('uid_requires_review')
                    face=card.get('face','')
                    if face.startswith('//'): face='https:'+face
                    if face.startswith('http://'):face='https://'+face[len('http://'):]
                    if not re.match(r'^https://[^/]*hdslb\.com/',face):
                        raise RuntimeError('unexpected_avatar_host')
                    async with http.get(face) as response:
                        response.raise_for_status(); raw=await response.read()
                    if len(raw)>8*1024*1024:
                        raise RuntimeError('avatar_too_large')
                    image=Image.open(io.BytesIO(raw)).convert('RGB')
                    image=ImageOps.fit(image,(512,512),method=Image.Resampling.LANCZOS)
                    rel='artwork/avatars/%s.jpg'%creator['id']; path=self.private/rel
                    path.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
                    image.save(path,format='JPEG',quality=92);path.chmod(0o600)
                    with self.catalog.db:
                        self.catalog.db.execute('''UPDATE creators SET bili_uid=?,bili_name=?,avatar_url=?,avatar_path=?,
                          profile_status='verified',profile_source=?,profile_checked_at=?,profile_error=NULL WHERE id=?''',
                          (uid,card['name'],face,rel,creator['profile_source'] or seed.get('source') or 'bilibili_exact_search',now(),creator['id']))
                    print('B站资料已确认：'+creator['name'],flush=True)
                except Exception as exc:
                    with self.catalog.db:
                        self.catalog.db.execute("UPDATE creators SET profile_error=?,profile_checked_at=? WHERE id=?",(str(exc)[:120],now(),creator['id']))
                    print('B站资料待核对：%s（%s）'%(creator['name'],type(exc).__name__),flush=True)
                await asyncio.sleep(2)


def install_routes(app,catalog,client,private,token):
    private=Path(private)
    art_locks=defaultdict(asyncio.Lock)
    def base(request):return __import__('os').environ.get('REX_PUBLIC_BASE_URL','').rstrip('/') or str(request.url.origin())
    def protected(request,path):return base(request)+path+'?token='+token
    def people(request,c):
        value={'id':c['id'],'title':c['bili_name'] or c['name'],'role':'UP主'}
        if c['avatar_path']:value['avatar']=protected(request,'/art/avatar/'+c['id'])
        return value
    def episode(request,row,number=None,with_versions=True):
        authors=catalog.db.execute('SELECT c.* FROM creators c JOIN episode_creators ec ON ec.creator_id=c.id WHERE ec.episode_id=? ORDER BY c.position',(row['id'],)).fetchall()
        item={'id':row['id'],'type':'url','mediaType':'movie','title':row['title'],
              'description':row['text'],'duration':row['duration'],'releaseDate':row['date'][:10],
              'link':protected(request,'/api/detail/'+str(row['message_id'])),
              'videoUrl':protected(request,'/media/'+str(row['message_id'])),
              'peoples':[people(request,c) for c in authors]}
        if number is not None:item['episode']=number
        properties=[r[0] for r in catalog.db.execute('SELECT property FROM episode_properties WHERE episode_id=?',(row['id'],))]
        if properties:item['genreTitle']=' / '.join(properties)
        subtitles=catalog.db.execute('''SELECT a.message_id,m.filename FROM attachments a JOIN messages m
            ON m.channel_id=a.channel_id AND m.message_id=a.message_id
            WHERE a.episode_id=? AND a.status='linked' ''',(row['id'],)).fetchall()
        if subtitles:item['externalSubtitles']=[{'url':protected(request,'/subtitle/'+str(s['message_id'])),
            'title':s['filename'],'language':'und','isDefault':False} for s in subtitles]
        if row['cover_message_id']:
            url=protected(request,'/art/cover/'+str(row['cover_message_id']))
            item.update(coverUrl=url,posterPath=url,backdropPath=url,coverRatio=16/9)
        elif row['bili_cover_path']:
            url=protected(request,'/art/bili/'+str(row['message_id']))
            item.update(coverUrl=url,posterPath=url,backdropPath=url,coverRatio=16/9)
        if with_versions:
            versions=catalog.db.execute(query+'''JOIN work_members wm ON wm.episode_id=e.id
                WHERE wm.representative_id=(SELECT representative_id FROM work_members WHERE episode_id=?)
                ORDER BY e.message_id''',(row['id'],)).fetchall()
            if len(versions)>1:
                item['relatedItems']=[]
                for version in versions:
                    variant=episode(request,version,with_versions=False)
                    variant['subtitle']='%s×%s · %s'%(version['video_width'],version['video_height'],version['filename'] or '原视频')
                    item['relatedItems'].append(variant)
                item['description']+='\n\n播放版本及来源：'+', '.join(str(v['message_id']) for v in versions)
        return item
    query='''SELECT e.*,m.text,m.date,m.duration,m.filename,m.video_width,m.video_height,b.cover_path bili_cover_path FROM episodes e
        JOIN messages m ON m.channel_id=e.channel_id AND m.message_id=e.message_id
        LEFT JOIN bili_matches b ON b.episode_id=e.id AND b.status='matched' '''
    def creator_item(request,c,detail=False):
        count=catalog.db.execute('''SELECT COUNT(DISTINCT wm.representative_id) FROM episode_creators ec
            JOIN work_members wm ON wm.episode_id=ec.episode_id WHERE creator_id=?''',(c['id'],)).fetchone()[0]
        item={'id':'creator:'+c['id'],'type':'url','mediaType':'tv','title':c['name'],
              'subtitle':'%s 集'%count,'description':'UP主：'+(c['bili_name'] or c['name']),
              'link':protected(request,'/api/creators/'+c['id']), 'coverRatio':1,
              'peoples':[people(request,c)]}
        if c['avatar_path']:
            image=protected(request,'/art/avatar/'+c['id'])
            item.update(posterPath=image,coverUrl=image,detailPoster=image)
        if detail:
            rows=catalog.db.execute(query+'''JOIN episode_creators ec ON ec.episode_id=e.id
                JOIN work_members wm ON wm.episode_id=e.id WHERE ec.creator_id=? AND wm.episode_id=wm.representative_id
                ORDER BY m.date,e.message_id''',(c['id'],)).fetchall()
            from organization import ordered
            rows=ordered(rows)
            item['episodeItems']=[episode(request,r,i+1) for i,r in enumerate(rows)]
        return item
    def page(request):
        try:p=int(request.query.get('page','1'))
        except ValueError:raise web.HTTPBadRequest(text='页码无效')
        if p<1:raise web.HTTPBadRequest(text='页码无效')
        return (p-1)*30
    async def creators(request):
        person=request.query.get('peopleId')
        if person:
            c=catalog.db.execute('SELECT * FROM creators WHERE id=?',(person,)).fetchone()
            return web.json_response([creator_item(request,c)] if c else [])
        rows=catalog.db.execute('SELECT * FROM creators WHERE active=1 ORDER BY position LIMIT 30 OFFSET ?',(page(request),)).fetchall()
        return web.json_response([creator_item(request,c) for c in rows])
    async def creator_detail(request):
        c=catalog.db.execute('SELECT * FROM creators WHERE id=?',(request.match_info['cid'],)).fetchone()
        if not c:raise web.HTTPNotFound()
        return web.json_response(creator_item(request,c,True))
    async def recent(request):
        rows=catalog.db.execute(query+'''JOIN work_members wm ON wm.episode_id=e.id
            WHERE wm.episode_id=wm.representative_id ORDER BY m.date DESC,e.message_id DESC LIMIT 30 OFFSET ?''',(page(request),)).fetchall()
        return web.json_response([episode(request,r) for r in rows])
    async def search(request):
        keyword=request.query.get('keyword','').strip()
        if not keyword:return web.json_response([])
        pattern='%'+keyword.replace('\\','\\\\').replace('%','\\%').replace('_','\\_')+'%'
        rows=catalog.db.execute(query+'''JOIN work_members wm ON wm.episode_id=e.id
           WHERE wm.episode_id=wm.representative_id AND (e.title LIKE ? ESCAPE '\\' OR EXISTS(
           SELECT 1 FROM episode_creators ec JOIN creators c ON c.id=ec.creator_id
           WHERE ec.episode_id=e.id AND (c.name LIKE ? ESCAPE '\\' OR c.bili_name LIKE ? ESCAPE '\\')))
           ORDER BY m.date DESC,e.message_id DESC LIMIT 30 OFFSET ?''',(pattern,pattern,pattern,page(request))).fetchall()
        return web.json_response([episode(request,r) for r in rows])
    async def status(request):return web.json_response(catalog.summary())
    async def organization(request):
        from organization import snapshot
        return web.json_response(snapshot(catalog))
    async def subtitle(request):
        row=catalog.db.execute("SELECT * FROM attachments WHERE message_id=? AND kind='subtitle' AND status='linked'",(int(request.match_info['mid']),)).fetchone()
        if not row:raise web.HTTPNotFound()
        message=await client.get_messages(VIDEO_CHANNEL,ids=row['message_id'])
        if not message or not message.document:raise web.HTTPNotFound()
        if message.document.size>10*1024*1024:raise web.HTTPRequestEntityTooLarge(max_size=10*1024*1024,actual_size=message.document.size)
        raw=await client.download_media(message.document,file=bytes)
        return web.Response(body=raw,content_type='application/octet-stream',headers={'Cache-Control':'private, max-age=3600'})
    async def avatar(request):
        row=catalog.db.execute('SELECT avatar_path FROM creators WHERE id=?',(request.match_info['cid'],)).fetchone()
        if not row or not row['avatar_path']:raise web.HTTPNotFound()
        path=private/row['avatar_path']
        if not path.exists():raise web.HTTPNotFound()
        return web.FileResponse(path,headers={'Cache-Control':'private, max-age=86400'})
    async def bili_cover(request):
        row=catalog.db.execute('''SELECT b.cover_path FROM bili_matches b JOIN episodes e ON e.id=b.episode_id
          WHERE e.message_id=? AND b.status='matched' ''',(int(request.match_info['mid']),)).fetchone()
        if not row or not row['cover_path']:raise web.HTTPNotFound()
        path=private/row['cover_path']
        if not path.exists():raise web.HTTPNotFound()
        return web.FileResponse(path,headers={'Cache-Control':'private, max-age=86400'})
    async def cover(request):
        mid=int(request.match_info['mid'])
        row=catalog.db.execute('SELECT cover_channel_id FROM episodes WHERE cover_message_id=? LIMIT 1',(mid,)).fetchone()
        if not row:raise web.HTTPNotFound()
        path=private/'artwork'/'covers'/('%s-%s.jpg'%(row['cover_channel_id'],mid))
        async with art_locks[mid]:
            if not path.exists():
                message=await client.get_messages(COVER_CHANNEL,ids=mid)
                if not message or not message.photo:raise web.HTTPNotFound()
                raw=await client.download_media(message.photo,file=bytes)
                image=Image.open(io.BytesIO(raw))
                if image.width/image.height<1.2:raise web.HTTPNotFound(text='原帖图片不是横版')
                path.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
                temp=path.with_suffix('.tmp')
                temp.write_bytes(raw);temp.chmod(0o600);temp.replace(path)
        return web.FileResponse(path,headers={'Cache-Control':'private, max-age=86400'})
    app.router.add_get('/api/creators',creators)
    app.router.add_get('/api/creators/{cid:[a-f0-9]+}',creator_detail)
    app.router.add_get('/api/recent',recent)
    app.router.add_get('/api/search',search)
    app.router.add_get('/api/sync/status',status)
    app.router.add_get('/api/organization/review',organization)
    app.router.add_get('/subtitle/{mid:\\d+}',subtitle)
    app.router.add_get('/art/avatar/{cid:[a-f0-9]+}',avatar)
    app.router.add_get('/art/bili/{mid:\\d+}',bili_cover)
    app.router.add_get('/art/cover/{mid:\\d+}',cover)
    return query,episode
