#!/usr/bin/env python3
"""Validates data/bank (schema, lengths, answers, duplicates, numbers, sources). Exit 1 on any failure.
Usage: python3 tools/validate_bank.py [--quiet]
Run it on every change to the bank; a failing item blocks the commit."""
import json, os, re, sys, itertools
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BANK = os.path.join(ROOT, 'data', 'bank')
FORMATS = {'options3', 'options4', 'truefalse', 'fillgap', 'pairs', 'order', 'lab', 'case'}
FACT_TYPES = {'definition', 'cause', 'mechanism', 'feature', 'investigation', 'criteria', 'drug_of_choice', 'dose', 'contraindication',
              'complication', 'management_step', 'cutoff', 'classification', 'antidote', 'eponym'}
BANNED = [r'\ball of the above\b', r'\bnone of the above\b', r'\bthe text\b', r'\bthis chapter\b', r'\bthe author\b', r'\baccording to harrison', r"\bharrison'?s?\b.*\b(says|states|book)\b", r'\bpage \d+\b']
NUM = re.compile(r'\d+(?:[.,]\d+)?')
errors, warns = [], []

def err(i, msg): errors.append(f'{i}: {msg}')
def words(s): return len(str(s).split())
def norm(s): return re.sub(r'[^a-z0-9 ]', '', str(s).lower())
def text_of(q):
    parts = [q.get('question'), q.get('statement'), q.get('vignette')] + list(q.get('options3') or []) + list(q.get('options4') or []) + [q.get('answer') if isinstance(q.get('answer'), str) else '']
    for p in q.get('pairs') or []: parts += [p.get('left'), p.get('right')]
    return ' '.join(str(x) for x in parts if x)
def sim(a, b):
    a, b = set(norm(a).split()), set(norm(b).split())
    return len(a & b) / max(1, len(a | b))

def check_item(q, chapter_file, topics):
    i = q.get('id', '?')
    for k in ('id', 'part', 'chapter', 'topic', 'topic_heading', 'format', 'explanation', 'key_fact', 'sources', 'difficulty', 'fact_type', 'confidence'):
        if q.get(k) in (None, '', []): err(i, f'missing {k}')
    f = q.get('format')
    if f not in FORMATS: return err(i, f'bad format {f}')
    if q.get('topic') not in topics: err(i, f'topic {q.get("topic")} not in index')
    if words(q.get('topic_heading', '')) > 6: err(i, 'topic_heading > 6 words')
    if q.get('difficulty') not in (1, 2, 3): err(i, 'difficulty must be 1-3')
    if q.get('fact_type') not in FACT_TYPES: err(i, f'bad fact_type {q.get("fact_type")}')
    if q.get('confidence') not in ('high', 'check'): err(i, 'confidence must be high|check')
    if not isinstance(q.get('verified'), bool): err(i, 'verified must be boolean')
    if len(str(q.get('quote', '')).split()) > 25: err(i, 'quote > 25 words')
    srcs = q.get('sources') or []
    for s in srcs:
        if not s.get('name') or not str(s.get('url', '')).startswith('https://') or not s.get('licence') or not s.get('accessed'):
            err(i, 'source needs name, https url, licence, accessed')
    if not srcs: err(i, 'needs >= 1 source')
    txt = text_of(q)
    for b in BANNED:
        if re.search(b, txt, re.I) or re.search(b, q.get('explanation', ''), re.I): err(i, f'banned phrase /{b}/')
    ans = q.get('answer')
    if f in ('options3', 'options4', 'fillgap', 'lab'):
        key = 'options4' if f == 'options4' else 'options3'
        opts = q.get(key) or q.get('options4') or q.get('options3')
        if f == 'lab' and not q.get('options4') and not q.get('options3'): err(i, 'lab needs options')
        if f == 'options3' and len(q.get('options3') or []) != 3: err(i, 'options3 must have exactly 3')
        if f == 'options4' and len(q.get('options4') or []) != 4: err(i, 'options4 must have exactly 4')
        if opts:
            if ans not in opts: err(i, 'answer not in options')
            if len({norm(o) for o in opts}) != len(opts): err(i, 'duplicate options')
            if any(words(o) > 6 for o in opts) and f == 'options3': err(i, 'option > 6 words')
            if any(re.search(r'\b(all|none) of (the )?(above|these)\b', o, re.I) for o in opts): err(i, 'all/none of the above')
            if len(opts) > 2 and len(str(ans)) > 1.8 * max(len(o) for o in opts if o != ans) and len(str(ans)) > 25: warns.append(f'{i}: answer much longer than distractors')
        if words(q.get('question', '')) > 25 and f != 'lab': err(i, 'question > 25 words')
        if not q.get('question'): err(i, 'missing question')
    elif f == 'truefalse':
        if not q.get('statement'): err(i, 'missing statement')
        if ans not in (True, False, 'True', 'False'): err(i, 'truefalse answer must be true/false')
    elif f == 'pairs':
        ps = q.get('pairs') or []
        if len(ps) < 4: err(i, 'pairs needs >= 4')
        if len({norm(p.get('left')) for p in ps}) != len(ps) or len({norm(p.get('right')) for p in ps}) != len(ps): err(i, 'pairs must be one-to-one (no repeats)')
    elif f == 'order':
        if len(q.get('steps') or []) < 3: err(i, 'order needs >= 3 steps')
    elif f == 'case':
        if not q.get('case'): err(i, 'case needs a case object (title, presenting, vitals, steps…)')
    # numbers in question/answer must appear in key_fact
    kf = set(m.replace(',', '.') for m in NUM.findall(str(q.get('key_fact', ''))))
    for n in {m.replace(',', '.') for m in NUM.findall(txt)}:
        if n not in kf and not (n in ('1', '2', '3', '4') and f == 'pairs'): err(i, f'number {n} not found in key_fact')
    if q.get('explanation') and len(str(q['explanation']).split()) > 70: err(i, 'explanation too long')

def main():
    quiet = '--quiet' in sys.argv
    ipath = os.path.join(BANK, 'index.json')
    idx = json.load(open(ipath, encoding='utf-8'))
    seen_ids, all_items, topics = {}, [], set()
    for p in idx.get('parts', []):
        for c in p.get('chapters', []):
            for t in c.get('topics', []): topics.add(t['id'])
    for p in idx.get('parts', []):
        for c in p.get('chapters', []):
            fp = os.path.join(BANK, c['file'])
            if not os.path.exists(fp): err(c['id'], f'file missing {c["file"]}'); continue
            data = json.load(open(fp, encoding='utf-8'))
            items = data.get('items', [])
            counts = {}
            for q in items:
                if q['id'] in seen_ids: err(q['id'], 'duplicate id')
                seen_ids[q['id']] = c['file']
                check_item(q, c['file'], topics)
                counts[(q.get('topic'), q.get('format'))] = counts.get((q.get('topic'), q.get('format')), 0) + 1
                all_items.append(q)
            for t in c['topics']:                      # index counts must match the file
                want = {f: n for (tp, f), n in counts.items() if tp == t['id']}
                if want != {k: v for k, v in t.get('counts', {}).items() if v}: err(t['id'], f'index counts {t.get("counts")} != file {want}')
                nver = sum(1 for q in items if q.get('topic') == t['id'] and q.get('verified'))
                if nver != t.get('verified_count', 0): err(t['id'], f'verified_count {t.get("verified_count")} != {nver}')
    # near-duplicate detection (same topic)
    by_topic = {}
    for q in all_items: by_topic.setdefault(q.get('topic'), []).append(q)
    for tp, qs in by_topic.items():
        for a, b in itertools.combinations(qs, 2):
            if a.get('format') == b.get('format') and sim(text_of(a), text_of(b)) > 0.85: err(a['id'], f'near-duplicate of {b["id"]}')
    # EXCEPT questions <= 10 % per topic
    for tp, qs in by_topic.items():
        neg = sum(1 for q in qs if re.search(r'\bexcept\b|\bnot\b.*\bfeature\b', q.get('question', '') or '', re.I))
        if qs and neg / len(qs) > 0.10: err(tp, f'EXCEPT/negative questions {neg}/{len(qs)} > 10 %')
    # progress.json sanity
    try:
        prog = json.load(open(os.path.join(BANK, 'progress.json'), encoding='utf-8'))
        for p in prog.get('plan', []):
            if p.get('status') not in ('not_started', 'in_progress', 'done'): err(p.get('topic'), 'bad status in progress.json')
    except Exception as e: err('progress.json', str(e))
    if not quiet:
        for w in warns: print('warn', w)
    if errors:
        print(f'FAILED: {len(errors)} problem(s)'); [print(' -', e) for e in errors[:80]]; sys.exit(1)
    print(f'OK: {len(all_items)} items in {sum(len(p.get("chapters", [])) for p in idx.get("parts", []))} chapter file(s), {len(warns)} warning(s)')

if __name__ == '__main__': main()
