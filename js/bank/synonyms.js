// Hinglish / abbreviation synonyms for topic search. Keys are lower-case search words;
// values are extra words that also count as a match. Add more whenever a search misses.
export const SYNONYMS = {
  cvs: ['cardiovascular', 'cardiac', 'heart'],
  cvd: ['cardiovascular', 'cardiac'],
  heart: ['cardiac', 'cardiovascular', 'heart failure'],
  dil: ['heart', 'cardiac'],
  dka: ['diabetic', 'ketoacidosis'],
  hhs: ['hyperosmolar', 'diabetic'],
  sugar: ['diabetes', 'glucose', 'diabetic', 'insulin'],
  madhumeh: ['diabetes'],
  dm: ['diabetes'],
  op: ['organophosphate', 'poisoning'],
  opc: ['organophosphate', 'poisoning'],
  zeher: ['poisoning', 'poison', 'toxicity'],
  zehar: ['poisoning', 'poison', 'toxicity'],
  vish: ['poisoning', 'poison'],
  saanp: ['snake', 'snakebite', 'envenomation'],
  sanp: ['snake', 'snakebite', 'envenomation'],
  bukhar: ['fever', 'infection'],
  fever: ['dengue', 'malaria', 'typhoid', 'infection'],
  tb: ['tuberculosis'],
  koch: ['tuberculosis'],
  mi: ['myocardial', 'infarction', 'acs', 'coronary'],
  acs: ['coronary', 'myocardial', 'infarction'],
  heartattack: ['myocardial', 'infarction', 'acs'],
  bp: ['hypertension', 'blood pressure'],
  htn: ['hypertension'],
  hf: ['heart failure'],
  chf: ['heart failure'],
  aki: ['acute kidney injury', 'renal'],
  ckd: ['chronic kidney disease', 'renal'],
  kidney: ['renal', 'ckd', 'aki'],
  gurda: ['kidney', 'renal'],
  copd: ['chronic obstructive', 'lung', 'respiratory'],
  lung: ['respiratory', 'pneumonia', 'copd', 'asthma'],
  fefda: ['lung', 'respiratory'],
  dama: ['asthma'],
  abg: ['arterial blood gas', 'acid base'],
  ecg: ['electrocardiogram'],
  ekg: ['ecg', 'electrocardiogram'],
  na: ['sodium', 'hyponatraemia', 'hyponatremia'],
  k: ['potassium', 'hyperkalaemia', 'hyperkalemia'],
  hyponatremia: ['hyponatraemia', 'sodium'],
  hyperkalemia: ['hyperkalaemia', 'potassium'],
  anemia: ['anaemia'],
  khoon: ['anaemia', 'blood', 'haematology'],
  thyroid: ['hypothyroidism', 'hyperthyroidism'],
  jaundice: ['cirrhosis', 'liver', 'hepatic'],
  liver: ['cirrhosis', 'hepatic', 'jaundice'],
  jigar: ['liver', 'cirrhosis'],
  gi: ['gastrointestinal', 'bleed', 'cirrhosis'],
  stroke: ['cerebrovascular'],
  lakwa: ['stroke'],
  paralysis: ['stroke'],
  sepsis: ['septic shock', 'infection'],
  meningitis: ['csf', 'infection'],
  dengu: ['dengue']
};

export const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);

// edit distance <= 1 (for 5+ letter words), so "dengeu" still finds "dengue"
function near(a, b) {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, miss = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++miss > 1) return false;
    if (a.length > b.length) i++; else if (a.length < b.length) j++; else { i++; j++; }
  }
  return miss + (a.length - i) + (b.length - j) <= 1;
}

// does a query match this text? every query word (or one of its synonyms) must appear (fuzzy).
export function matches(query, text) {
  const words = norm(query);
  if (!words.length) return false;
  const hay = norm(text);
  const has = (w) => hay.some((h) => h === w || h.startsWith(w) && w.length >= 3 || near(h, w));
  return words.every((w) => has(w) || (SYNONYMS[w] || []).some((s) => norm(s).every(has)));
}
