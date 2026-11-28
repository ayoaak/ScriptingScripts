"""Evidence-based display grouping; archived messages and playback IDs stay intact."""
from collections import defaultdict
import json
import re

PART = re.compile(r'(?:[【\[（(]\s*([上中下])\s*[】\]）)]|([上中下])集)')

def part_key(title):
    match = PART.search(title)
    if not match:
        return title, None
    return PART.sub('', title).strip(), '上中下'.index(match.group(1) or match.group(2))

def ordered(rows):
    rows = list(rows)
    parts = defaultdict(list)
    for pos, row in enumerate(rows):
        base, part = part_key(row['title'])
        if part is not None:
            parts[base].append((pos, part, row))
    for entries in parts.values():
        # Ambiguous repeated parts retain chronological order for review.
        if len({p for _, p, _ in entries}) != len(entries):
            continue
        for pos, entry in zip(sorted(p for p, _, _ in entries), sorted(entries, key=lambda e: e[1])):
            rows[pos] = entry[2]
    return rows

def rebuild(catalog):
    db = catalog.db
    db.executescript('''
      CREATE TABLE IF NOT EXISTS work_members (
        episode_id TEXT PRIMARY KEY REFERENCES episodes(id),
        representative_id TEXT NOT NULL REFERENCES episodes(id), reason TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS work_rep ON work_members(representative_id);
      CREATE TABLE IF NOT EXISTS organization_review (
        episode_id TEXT NOT NULL REFERENCES episodes(id), reason TEXT NOT NULL,
        evidence_json TEXT NOT NULL, PRIMARY KEY(episode_id,reason));
      CREATE TABLE IF NOT EXISTS episode_properties (
        episode_id TEXT NOT NULL REFERENCES episodes(id), property TEXT NOT NULL,
        PRIMARY KEY(episode_id,property));
    ''')
    rows = db.execute('''SELECT e.*,m.document_id,m.grouped_id,m.duration,m.video_width,m.video_height,
        m.filename,m.hashtags,m.text FROM episodes e JOIN messages m
        ON m.channel_id=e.channel_id AND m.message_id=e.message_id ORDER BY m.date,e.message_id''').fetchall()
    authors = {r['id']: tuple(x[0] for x in db.execute(
        'SELECT creator_id FROM episode_creators WHERE episode_id=? ORDER BY creator_id', (r['id'],))) for r in rows}
    known = {x[0] for x in db.execute('SELECT name FROM creators WHERE active=1')}
    old = {r[0]: r[1] for r in db.execute('SELECT episode_id,representative_id FROM work_members')}
    representatives = {}
    documents, groups, titles = {}, defaultdict(list), defaultdict(list)
    with db:
        db.execute('DELETE FROM organization_review')
        db.execute('DELETE FROM episode_properties')
        def review(row, reason, evidence):
            db.execute('INSERT OR REPLACE INTO organization_review VALUES(?,?,?)',
                       (row['id'], reason, json.dumps(evidence, ensure_ascii=False)))
        for r in rows:
            eid = r['id']; representative, reason = eid, 'individual'
            key = (r['channel_id'], r['document_id'], authors[eid])
            if r['document_id'] and authors[eid] and key in documents:
                representative, reason = representatives[documents[key]], 'same_telegram_document'
            elif r['grouped_id'] and authors[eid]:
                for p in groups[(r['channel_id'], r['grouped_id'])]:
                    same_caption = r['caption_source_id'] == p['caption_source_id']
                    dimensions_differ = (r['video_width'], r['video_height']) != (p['video_width'], p['video_height'])
                    close = r['duration'] and p['duration'] and abs(r['duration']-p['duration']) <= 3
                    # Group/caption alone also describes sequential parts: require resolution and duration evidence.
                    if (same_caption and dimensions_differ and close and authors[eid] == authors[p['id']]
                            and part_key(r['filename'] or '')[1] is None and part_key(p['filename'] or '')[1] is None):
                        representative, reason = representatives[p['id']], 'same_album_caption_duration_resolution'
                        break
            representatives[eid] = representative
            db.execute('INSERT OR REPLACE INTO work_members VALUES(?,?,?)', (eid, representative, reason))
            if r['document_id']:
                documents.setdefault(key, eid)
            if r['grouped_id']:
                groups[(r['channel_id'], r['grouped_id'])].append(r)
            titles[(authors[eid], r['normalized_title'])].append(r)
            caption = db.execute('SELECT hashtags FROM messages WHERE channel_id=? AND message_id=?',
                                 (r['channel_id'], r['caption_source_id'])).fetchone()
            tags = set(json.loads(caption[0])) if caption else set()
            for prop in sorted(tags & {'B站付费', 'B站下架'}):
                db.execute('INSERT INTO episode_properties VALUES(?,?)', (eid, prop))
            if not authors[eid]:
                review(r, 'unclassified_author', {'tags': sorted(tags)})
            elif len(authors[eid]) > 1:
                review(r, 'multiple_authors', {'creators': authors[eid]})
            unknown = tags - known - {'B站付费', 'B站下架'}
            if unknown:
                review(r, 'candidate_tags', {'tags': sorted(unknown)})
        # A backfilled older message must not replace a previously published work ID.
        components = defaultdict(list)
        for eid, rep in representatives.items():
            components[rep].append(eid)
        for rep, members in components.items():
            established = sorted({old[e] for e in members if e in old and old[e] in members and old.get(old[e]) == old[e]})
            chosen = established[0] if established else rep
            for eid in members:
                representatives[eid] = chosen
                db.execute('UPDATE work_members SET representative_id=? WHERE episode_id=?',(chosen,eid))
        for entries in titles.values():
            if len({representatives[r['id']] for r in entries}) > 1:
                for r in entries:
                    review(r, 'same_title_unconfirmed', {'messages': [x['message_id'] for x in entries],
                        'filename': r['filename'], 'duration': r['duration']})
        for row in db.execute("SELECT episode_id,message_id FROM attachments WHERE status='review'").fetchall():
            # Unlinked attachments have no episode FK; exported separately below.
            if row['episode_id']:
                review({'id':row['episode_id']}, 'subtitle_ambiguous', {'message_id':row['message_id']})
    return snapshot(catalog)

def snapshot(catalog):
    db = catalog.db
    return {
        'source_videos': db.execute('SELECT COUNT(*) FROM episodes').fetchone()[0],
        'display_episodes': db.execute('SELECT COUNT(DISTINCT representative_id) FROM work_members').fetchone()[0],
        'grouped_sources': [dict(r) for r in db.execute("SELECT * FROM work_members WHERE episode_id!=representative_id")],
        'review': [dict(r) for r in db.execute('SELECT * FROM organization_review ORDER BY episode_id,reason')],
        'unlinked_subtitles': [dict(r) for r in db.execute("SELECT * FROM attachments WHERE status='review'")],
    }
