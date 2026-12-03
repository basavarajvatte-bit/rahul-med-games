"""Builds a DUMMY two-column 'medicine textbook' PDF for testing Harrison Brain (no real book text).
Written for MedQuest tests: running headers with printed page numbers (offset 3400), a spanning chapter title,
headings, a table with a caption, a figure caption, a hyphenated line break, and one image-only (scanned) page.
Usage: python3 tools/hb_dummy_pdf.py out.pdf   (also writes out.expected.json)"""
import json, sys, io
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
from reportlab.pdfbase.pdfmetrics import stringWidth

OUT = sys.argv[1] if len(sys.argv) > 1 else 'dummy.pdf'
W, H = letter
M, GAP = 54, 18
COLW = (W - 2 * M - GAP) / 2
BODY, LEAD = 'Times-Roman', 11.5

SECTIONS = [
 ('h1', 'GENERAL APPROACH'),
 ('p', 'Dummy text one. Poisoned patients first need attention to the airway, breathing and circulation before any specific treatment is chosen. A quick bedside glucose check is part of the first look in every drowsy patient.'),
 ('p', 'Dummy text two. The history should record the substance, the amount, the time of exposure and whether it was swallowed, inhaled or splashed on the skin. Containers brought by relatives are very useful.'),
 ('h2', 'Toxidromes'),
 ('p', 'Dummy text three. A toxidrome is a group of signs that points towards a class of poison. Pinpoint pupils with heavy secretions and a slow pulse suggest a cholinergic poison, while dilated pupils with dry hot skin suggest an anticholinergic one.'),
 ('table', ('TABLE 457-1 Selected Antidotes (dummy)', [('Poison', 'Antidote', 'Dose (dummy)'), ('Opioids', 'Naloxone', '0.4–2 mg IV'), ('Paracetamol', 'Acetylcysteine', '150 mg/kg IV'), ('Benzodiazepines', 'Flumazenil', '0.2 mg IV')])),
 ('h2', 'Decontamination'),
 ('p', 'Dummy text four. Gastrointestinal decon-|tamination is considered only when the airway is protected and the poison is still likely to be in the stomach. Activated charcoal 50 g is the usual adult dose in this dummy book.'),
 ('p', 'Dummy text five. Skin decontamination means removing soaked clothes and washing the skin with soap and water, while staff protect themselves with gloves.'),
 ('figure', 'FIGURE 457-1 Dummy flow chart of the first hour of care.'),
 ('h2', 'Enhanced Elimination'),
 ('p', 'Dummy text six. Urinary alkalinisation and haemodialysis remove some poisons faster. Haemodialysis is useful for small, water-soluble molecules such as methanol and lithium in this dummy chapter.'),
 ('p', 'Dummy text seven. Multiple doses of charcoal may help for drugs that pass through the gut wall again. The decision always depends on the poison and the patient.'),
 ('h1', 'SPECIFIC POISONS'),
 ('p', 'Dummy text eight. Organophosphate insecticides block acetylcholinesterase. Atropine is given in doubling doses until the chest is clear, and an oxime may be added in this dummy protocol.'),
 ('p', 'Dummy text nine. Paracetamol overdose damages the liver after a quiet first day. A blood level taken four hours after ingestion guides the use of acetylcysteine.'),
 ('p', 'Dummy text ten. Methanol causes a high anion gap metabolic acidosis and can damage the optic nerve. Fomepizole blocks alcohol dehydrogenase in this dummy book.'),
 ('p', 'Dummy text eleven. Carbon monoxide binds haemoglobin tightly; high-flow oxygen shortens its half-life. Pulse oximetry can look falsely normal.'),
 ('p', 'Dummy text twelve. Iron poisoning causes vomiting, bleeding from the gut and later liver failure. Desferrioxamine binds iron in this dummy chapter.'),
]
PRINT_OFFSET = 3400

def wrap(text, font, size, width):
    lines, line = [], ''
    parts = text.split('|')
    for pi, part in enumerate(parts):
        for w in part.split(' '):
            t = (line + ' ' + w).strip()
            if stringWidth(t, font, size) <= width: line = t
            else: lines.append(line); line = w
        if pi < len(parts) - 1: lines.append(line); line = ''      # forced break after a hyphen
    if line: lines.append(line)
    return lines

c = canvas.Canvas(OUT, pagesize=letter)
expected = {'pages': [], 'order': [], 'printed_offset': PRINT_OFFSET, 'headings': [], 'tables': [], 'figures': [], 'scanned_pdf_page': None}
page = 0
def header():
    p = page + 1 + PRINT_OFFSET
    c.setFont('Helvetica', 8)
    if page % 2 == 0: c.drawString(M, H - 30, 'Poisoning and Drug Overdose (dummy)'); c.drawRightString(W - M, H - 30, str(p))
    else: c.drawString(M, H - 30, str(p)); c.drawRightString(W - M, H - 30, 'CHAPTER 457')
def new_page():
    global page
    c.showPage(); page += 1; header()
header()
top = H - 60
# spanning chapter title on the first page
c.setFont('Helvetica-Bold', 20); c.drawString(M, top - 20, '457  Poisoning and Drug Overdose (Dummy Chapter)')
c.setFont('Helvetica', 9); c.drawString(M, top - 36, 'Written only for software tests. Not a real textbook.')
expected['headings'].append({'text': '457 Poisoning and Drug Overdose (Dummy Chapter)', 'pdf_page': 1, 'level': 1})
col, y, ytop = 0, top - 60, top - 60
def colx(): return M + col * (COLW + GAP)
def need(h):
    global col, y
    if y - h < 60:
        if col == 0: col = 1; y = ytop
        else: new_page(); col = 0; y = H - 60
        return True
    return False
ROUNDS = []
for r in range(1, 7):            # six rounds of the same dummy material so the book has several pages
    for kind, item in SECTIONS:
        if kind == 'p': item = item.replace('Dummy text ', f'Dummy text R{r} ')
        elif kind in ('h1', 'h2'): item = item if r == 1 else f'{item} {r}'
        elif kind == 'table': item = (item[0].replace('457-1', f'457-{r}'), item[1])
        elif kind == 'figure': item = item.replace('457-1', f'457-{r}')
        ROUNDS.append((kind, item))
for kind, item in ROUNDS:
    if kind in ('h1', 'h2'):
        size = 11 if kind == 'h1' else 10
        need(LEAD * 2.4)
        y -= LEAD * 0.8
        c.setFont('Helvetica-Bold', size); c.drawString(colx(), y, item); y -= LEAD * 1.2
        expected['headings'].append({'text': item, 'pdf_page': page + 1, 'level': 2 if kind == 'h1' else 3})
        expected['order'].append(item)
    elif kind == 'p':
        lines = wrap(item, BODY, 9.5, COLW)
        expected['order'].append(item.split('.')[0] + '.')
        for i, ln in enumerate(lines):
            need(LEAD)
            c.setFont(BODY, 9.5); c.drawString(colx(), y, ln); y -= LEAD
        y -= 4
    elif kind == 'table':
        cap, rows = item
        need(LEAD * (len(rows) + 2))
        c.setFont('Helvetica-Bold', 8.5); c.drawString(colx(), y, cap); y -= LEAD
        cw = COLW / 3
        for r, row in enumerate(rows):
            c.setFont('Helvetica-Bold' if r == 0 else 'Helvetica', 8)
            for k, cell in enumerate(row): c.drawString(colx() + k * cw, y, cell)
            y -= LEAD * 0.95
        y -= 6
        expected['tables'].append({'caption': cap, 'pdf_page': page + 1, 'rows': [list(r) for r in rows]})
        expected['order'].append(cap)
    elif kind == 'figure':
        need(90)
        c.rect(colx(), y - 60, COLW, 56)
        c.setFont('Helvetica', 7); c.drawString(colx() + 6, y - 30, 'ABC  →  glucose  →  history  →  antidote')
        y -= 72
        c.setFont('Helvetica-Bold', 8.5); c.drawString(colx(), y, item); y -= LEAD * 1.4
        expected['figures'].append({'caption': item, 'pdf_page': page + 1})
        expected['order'].append(item)
total_text_pages = page + 1
# one image-only page (like a scan)
new_page()
from PIL import Image, ImageDraw
img = Image.new('L', (1275, 1650), 255); d = ImageDraw.Draw(img)
d.text((120, 200), 'SCANNED DUMMY PAGE - no text layer', fill=0)
buf = io.BytesIO(); img.save(buf, format='PNG'); buf.seek(0)
from reportlab.lib.utils import ImageReader
c.drawImage(ImageReader(buf), 0, 0, W, H)
expected['scanned_pdf_page'] = page + 1
c.save()
expected['pages'] = page + 1
json.dump(expected, open(OUT.replace('.pdf', '.expected.json'), 'w'), indent=1)
print('pages', page + 1, 'text pages', total_text_pages)
