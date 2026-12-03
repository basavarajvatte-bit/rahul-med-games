"""Applies a MedQuest Admin export (medquest-admin-*.json) to the question files in /data.

Usage:  python3 tools/apply_admin_export.py path/to/medquest-admin-2026-12-03.json

- verified true/false is written into each question
- "flagged" notes are kept in the question (the app hides flagged questions from games)
- edits replace the edited fields
- added questions go into data/<subject>/<topic>.json (new topic files are created and listed in data/index.json)
data/*.json is the source of truth for questions; this script only changes what the export says.
"""
import json, os, re, sys
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'data')
SKIP_ADDED = {'subjectId', 'topicId', 'added', 'adminEdited'}

def load(p):
    with open(p, encoding='utf-8') as f: return json.load(f)
def dump(p, obj):
    with open(p, 'w', encoding='utf-8') as f: json.dump(obj, f, ensure_ascii=False, indent=2); f.write('\n')

def main(path):
    exp = load(path)
    assert exp.get('format') == 'medquest-admin', 'not a MedQuest admin export'
    index = load(os.path.join(DATA, 'index.json'))
    files = {}                                     # rel path -> data
    for s in index['subjects']:
        for t in s['topics']:
            files[t['file']] = load(os.path.join(DATA, t['file']))
    by_id = {q['id']: (rel, q) for rel, d in files.items() for q in d['questions']}

    changed, missing = 0, []
    for qid, ch in exp.get('changes', {}).items():
        if qid not in by_id: missing.append(qid); continue
        _, q = by_id[qid]
        for k, v in (ch.get('edit') or {}).items():
            if k not in ('id', 'subjectId', 'topicId', 'adminEdited'): q[k] = v
        if 'verified' in ch: q['verified'] = bool(ch['verified'])
        if 'flagged' in ch:                         # a note = flagged; null = un-flagged
            if ch['flagged']: q['flagged'] = ch['flagged']; q['verified'] = False
            else: q.pop('flagged', None)
        changed += 1

    added = 0
    subjects = {s['id']: s for s in index['subjects']}
    for q in exp.get('added', []):
        sid, tid = q.get('subjectId'), q.get('topicId')
        if sid not in subjects or not tid or not re.fullmatch(r'[a-z0-9-]{1,40}', tid):
            missing.append(q.get('id')); continue
        s = subjects[sid]
        topic = next((t for t in s['topics'] if t['id'] == tid), None)
        if not topic:
            topic = {'id': tid, 'name': q.get('topic') or tid, 'file': f'{sid}/{tid}.json', 'count': 0, 'types': {}}
            s['topics'].append(topic)
            files[topic['file']] = {'subject': s['name'], 'topic': topic['name'], 'questions': []}
        d = files[topic['file']]
        if any(x['id'] == q['id'] for x in d['questions']): continue
        clean = {k: v for k, v in q.items() if k not in SKIP_ADDED}
        clean['subject'], clean['topic'] = s['name'], topic['name']
        d['questions'].append(clean); added += 1

    for s in index['subjects']:
        for t in s['topics']:
            qs = files[t['file']]['questions']
            t['count'] = len(qs); t['types'] = dict(Counter(q['type'] for q in qs))
    for rel, d in files.items():
        os.makedirs(os.path.dirname(os.path.join(DATA, rel)), exist_ok=True)
        dump(os.path.join(DATA, rel), d)
    dump(os.path.join(DATA, 'index.json'), index)
    print(f'changed {changed}, added {added}, not found {len(missing)}', missing[:10])

if __name__ == '__main__':
    main(sys.argv[1])
