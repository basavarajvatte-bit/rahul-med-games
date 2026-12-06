// Admin changes made on this device: verify / flag / edit built-in questions, and newly added questions.
// They apply instantly on this device. "Export" makes a file the developer merges into the app for everyone.
const KEY = 'medquest.admin';
const EMPTY = () => ({ changes: {}, added: [] });
let state = load();
let version = 0;                       // bumps on every change so content caches refresh

function load() {
  try { return { ...EMPTY(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return EMPTY(); }
}
function save() { version++; try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full */ } }

export const admin = {
  version: () => version,
  get: () => state,
  change: (id) => state.changes[id],
  count: () => Object.keys(state.changes).length + state.added.length,
  setVerified(id, v) { patch(id, { verified: v }); },
  setFlag(id, note) { patch(id, { flagged: note || null }); },
  setEdit(id, fields) { patch(id, { edit: { ...(state.changes[id]?.edit || {}), ...fields } }); },
  reset(id) {
    delete state.changes[id];
    state.added = state.added.filter((q) => q.id !== id);
    save();
  },
  add(items) { state.added.push(...items); save(); },
  updateAdded(id, fields) { const q = state.added.find((x) => x.id === id); if (q) Object.assign(q, fields); save(); },
  clear() { state = EMPTY(); save(); },
  exportData() {
    let reports = {};
    try { reports = JSON.parse(localStorage.getItem('medquest.bankReports') || '{}'); } catch { /* none */ }
    return { format: 'medquest-admin', version: 1, exported: new Date().toISOString(), changes: state.changes, added: state.added, reports };
  },
  importData(data) {
    if (data?.format !== 'medquest-admin') throw new Error('This is not a MedQuest admin file.');
    let n = 0;
    for (const [id, ch] of Object.entries(data.changes || {})) { state.changes[id] = { ...(state.changes[id] || {}), ...ch }; n++; }
    const have = new Set(state.added.map((q) => q.id));       // (reports are read by tools/apply_admin_export.py, not imported)
    for (const q of data.added || []) if (q?.id && !have.has(q.id)) { state.added.push(q); n++; }
    save();
    return n;
  }
};

function patch(id, fields) {
  const added = state.added.find((q) => q.id === id);
  if (added) {                                  // added questions are edited in place
    if ('edit' in fields) Object.assign(added, fields.edit);
    if ('verified' in fields) added.verified = fields.verified;
    if ('flagged' in fields) added.flagged = fields.flagged;
    return save();
  }
  state.changes[id] = { ...(state.changes[id] || {}), ...fields, at: new Date().toISOString() };
  save();
}

// Returns the question with this device's admin changes applied
export function applyChanges(q) {
  const ch = state.changes[q.id];
  if (!ch) return q;
  const out = { ...q, ...(ch.edit || {}) };
  if ('verified' in ch) out.verified = ch.verified;
  if (ch.flagged) out.flagged = ch.flagged;
  out.adminEdited = !!ch.edit;
  return out;
}

export const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'topic';
