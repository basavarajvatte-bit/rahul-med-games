// Original schematic diagrams for "Label It", drawn from simple SVG shapes (no copied images).
// They are simplified teaching schematics, not to scale.
// Each part: { id, name, lx, ly (label position), svg (visible shapes), hit (optional invisible tap area) }

const RIGHT = '#5b8def', RIGHT2 = '#3b6fd1', LEFT = '#ef6b6b', LEFT2 = '#d94848', NERVE = '#f5c542';
const line = (d, color, w) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const hitLine = (d, w = 20) => `<path class="hit" d="${d}" fill="none" stroke-width="${w}" stroke-linecap="round"/>`;
const mirrorX = (d, W = 360) => d.replace(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g, (_, x, y) => `${W - +x} ${y}`);
const both = (d) => `${d} ${mirrorX(d)}`;

// ---------- Heart: four-chamber schematic, front view (patient's right is on YOUR left) ----------
const heart = {
  title: 'The heart (four-chamber schematic)', viewBox: '0 0 360 380',
  note: 'Front view: the patient\'s right side is on your left. Blue = deoxygenated, red = oxygenated.',
  parts: [
    { id: 'svc', name: 'Superior vena cava', lx: 108, ly: 30, svg: `<rect x="90" y="18" width="34" height="110" rx="6" fill="${RIGHT}"/>` },
    { id: 'ivc', name: 'Inferior vena cava', lx: 100, ly: 362, svg: `<rect x="88" y="222" width="34" height="126" rx="6" fill="${RIGHT}"/>` },
    { id: 'ra', name: 'Right atrium', lx: 92, ly: 175, svg: `<ellipse cx="110" cy="175" rx="52" ry="60" fill="${RIGHT}"/>` },
    { id: 'rv', name: 'Right ventricle', lx: 162, ly: 272, svg: `<path d="M120 230 Q160 214 204 222 L214 300 Q208 338 178 332 Q138 300 120 230Z" fill="${RIGHT2}"/>` },
    { id: 'la', name: 'Left atrium', lx: 262, ly: 140, svg: `<ellipse cx="250" cy="150" rx="46" ry="40" fill="${LEFT}"/>` },
    { id: 'lv', name: 'Left ventricle', lx: 266, ly: 262, svg: `<path d="M206 222 Q250 204 294 214 Q314 272 266 356 Q234 336 216 300 Z" fill="${LEFT2}"/>` },
    { id: 'aorta', name: 'Aorta', lx: 300, ly: 40, svg: line('M236 214 C228 150 214 98 228 64 C246 26 300 26 316 64 L318 160', LEFT2, 18), hit: hitLine('M236 214 C228 150 214 98 228 64 C246 26 300 26 316 64 L318 160', 26) },
    { id: 'pt', name: 'Pulmonary trunk', lx: 150, ly: 80, svg: line('M170 224 C168 172 176 130 196 106', '#7c8cf5', 16) + line('M196 106 L156 90 M196 106 L238 98', '#7c8cf5', 10), hit: hitLine('M170 224 C168 172 176 130 196 106 L156 90 M196 106 L238 98', 24) },
    { id: 'tricuspid', name: 'Tricuspid valve', lx: 128, ly: 210, svg: line('M118 228 L162 220', '#fff', 6), hit: hitLine('M118 228 L162 220', 22) },
    { id: 'mitral', name: 'Mitral valve', lx: 250, ly: 196, svg: line('M216 214 L266 206', '#fff', 6), hit: hitLine('M216 214 L266 206', 22) },
    { id: 'septum', name: 'Interventricular septum', lx: 230, ly: 322, svg: line('M206 222 L216 300 Q222 322 236 338', '#2b1d2f', 7), hit: hitLine('M206 222 L216 300 Q222 322 236 338', 22) }
  ]
};

// ---------- Brachial plexus: roots → trunks → divisions → cords → branches ----------
const R = { c5: 40, c6: 90, c7: 150, c8: 210, t1: 262 };
const plexusPath = {
  c5: 'M18 40 L70 40', c6: 'M18 90 L70 90', c7: 'M18 150 L70 150', c8: 'M18 210 L70 210', t1: 'M18 262 L70 262',
  upper: 'M70 40 L120 70 M70 90 L120 70 M120 70 L165 70', middle: 'M70 150 L165 150', lower: 'M70 210 L120 236 M70 262 L120 236 M120 236 L165 236',
  divisions: 'M165 70 L205 98 M165 70 L205 165 M165 150 L205 98 M165 150 L205 165 M165 236 L205 236 M165 236 L205 165',
  lateral: 'M205 98 L255 98', posterior: 'M205 165 L255 165', medial: 'M205 236 L255 236',
  musculo: 'M255 98 L345 44', median: 'M255 98 L296 126 M255 236 L296 126 M296 126 L345 126', axillary: 'M255 165 L345 172', radial: 'M255 165 L345 214', ulnar: 'M255 236 L345 292'
};
const nervePart = (id, name, lx, ly, w = 7) => ({ id, name, lx, ly, svg: line(plexusPath[id], NERVE, w), hit: hitLine(plexusPath[id], 22) });
const plexus = {
  title: 'Brachial plexus (schematic)', viewBox: '0 0 360 320',
  note: 'Roots C5–T1 on the left, branches on the right. Divisions are shown as thin lines.',
  fixed: line(plexusPath.divisions, '#b8962c', 4) + Object.entries(R).map(([k, y]) => `<text x="2" y="${y - 6}" class="dg-fixed">${k.toUpperCase()}</text>`).join(''),
  parts: [
    nervePart('c5', 'C5 root', 40, 30), nervePart('c6', 'C6 root', 40, 80), nervePart('c7', 'C7 root', 40, 140), nervePart('c8', 'C8 root', 40, 200), nervePart('t1', 'T1 root', 40, 252),
    nervePart('upper', 'Upper trunk', 140, 58, 9), nervePart('middle', 'Middle trunk', 118, 140, 9), nervePart('lower', 'Lower trunk', 140, 252, 9),
    nervePart('lateral', 'Lateral cord', 230, 86, 9), nervePart('posterior', 'Posterior cord', 222, 184, 9), nervePart('medial', 'Medial cord', 230, 252, 9),
    nervePart('musculo', 'Musculocutaneous nerve', 300, 40), nervePart('median', 'Median nerve', 318, 116), nervePart('axillary', 'Axillary nerve', 318, 162),
    nervePart('radial', 'Radial nerve', 318, 228), nervePart('ulnar', 'Ulnar nerve', 318, 304)
  ]
};

// ---------- Cranial nerves: ventral (front) view of the brainstem ----------
const cn = (id, name, lx, ly, d, w = 5, dash = '') => ({
  id, name, lx, ly,
  svg: `<path d="${both(d)}" fill="none" stroke="${NERVE}" stroke-width="${w}" stroke-linecap="round" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`,
  hit: hitLine(both(d), 18)
});
const cranial = {
  title: 'Cranial nerves (brainstem, front view)', viewBox: '0 0 360 400',
  note: 'Front (ventral) view. Midbrain at the top, then pons, then medulla. Nerves are shown on both sides.',
  fixed: `
    <path d="M118 96 L242 96 L222 158 L138 158 Z" fill="#8b8fa3"/>
    <ellipse cx="180" cy="196" rx="72" ry="42" fill="#9aa0b5"/>
    <path d="M144 234 L216 234 L206 342 L154 342 Z" fill="#8b8fa3"/>
    <path d="M160 342 L200 342 L196 396 L164 396 Z" fill="#7d8296"/>
    <ellipse cx="158" cy="272" rx="8" ry="20" fill="#a9aec2"/><ellipse cx="202" cy="272" rx="8" ry="20" fill="#a9aec2"/>
    <path d="M180 238 L180 340" stroke="#6b7086" stroke-width="2"/>
    <text x="180" y="128" class="dg-fixed" text-anchor="middle">midbrain</text>
    <text x="180" y="200" class="dg-fixed" text-anchor="middle">pons</text>
    <text x="180" y="320" class="dg-fixed" text-anchor="middle">medulla</text>`,
  parts: [
    cn('i', 'Olfactory nerve (I)', 252, 12, 'M150 14 L162 60', 5),
    { id: 'ii', name: 'Optic nerve / chiasm (II)', lx: 96, ly: 40,
      svg: `<path d="${both('M124 34 L172 68')}" fill="none" stroke="${NERVE}" stroke-width="7" stroke-linecap="round"/><rect x="170" y="62" width="20" height="14" rx="4" fill="${NERVE}"/><path d="${both('M172 76 L136 94')}" fill="none" stroke="${NERVE}" stroke-width="5" stroke-linecap="round"/>`,
      hit: hitLine(both('M124 34 L172 68 M172 76 L136 94') + ' M170 69 L190 69', 18) },
    cn('iii', 'Oculomotor nerve (III)', 262, 122, 'M168 150 L112 128', 5),
    cn('iv', 'Trochlear nerve (IV)', 64, 140, 'M130 152 C112 154 96 148 82 138', 3, '4 3'),
    cn('v', 'Trigeminal nerve (V)', 304, 176, 'M112 196 L58 184', 9),
    cn('vi', 'Abducens nerve (VI)', 232, 236, 'M172 238 L150 256', 4),
    cn('vii', 'Facial nerve (VII)', 60, 226, 'M132 234 L80 236', 5),
    cn('viii', 'Vestibulocochlear nerve (VIII)', 300, 264, 'M128 244 L74 256', 5),
    cn('ix', 'Glossopharyngeal nerve (IX)', 62, 274, 'M148 258 L96 270', 4),
    cn('x', 'Vagus nerve (X)', 300, 298, 'M148 272 L92 290', 5),
    cn('xi', 'Accessory nerve (XI)', 64, 352, 'M149 290 L98 316 L90 360', 4),
    cn('xii', 'Hypoglossal nerve (XII)', 250, 352, 'M167 288 L130 336', 4)
  ]
};

export const DIAGRAMS = { heart, plexus, cranial };

export function diagramSvg(key, { labels = false } = {}) {
  const d = DIAGRAMS[key];
  return `<svg class="diagram" viewBox="${d.viewBox}" role="img" aria-label="${d.title}">
    ${d.fixed || ''}
    ${d.parts.map((p) => `<g class="part" data-part="${p.id}" tabindex="0" role="button" aria-label="Diagram part">${p.svg}${p.hit || ''}</g>`).join('')}
    <g class="dg-labels">${labels ? d.parts.map((p) => labelSvg(p)).join('') : ''}</g>
  </svg>`;
}

export function labelSvg(p, kind = '') {
  const w = Math.max(40, p.name.length * 6.4 + 12);
  const x = Math.min(360 - w / 2 - 2, Math.max(w / 2 + 2, p.lx));
  return `<g class="dg-label ${kind}"><rect x="${x - w / 2}" y="${p.ly - 11}" width="${w}" height="20" rx="6"/><text x="${x}" y="${p.ly + 3}" text-anchor="middle">${p.name}</text></g>`;
}
