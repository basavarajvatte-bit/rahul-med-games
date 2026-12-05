// AI question maker. Sends ONE text chunk at a time to the student's own AI provider key.
// The key lives only in this device's localStorage and goes only to the provider's API.
const KEY_STORE = 'medquest.aikey';           // kept apart from progress data on purpose
const CFG_STORE = 'medquest.aicfg';

// ---- provider adapters (add more providers here later) ----
export const PROVIDERS = {
  gemini: {
    name: 'Google Gemini',
    models: [
      { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (more free requests)', waitMs: 5000 },
      { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (smarter, fewer free requests)', waitMs: 13000 }
    ],
    async generate({ key, model, prompt, signal }) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.3, responseMimeType: 'application/json' } })
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        const err = new Error(res.status === 429 ? 'Free limit reached for now (429).' : res.status === 400 || res.status === 403 ? 'The API key was not accepted.' : `AI error ${res.status}`);
        err.status = res.status; err.detail = body.slice(0, 300);
        throw err;
      }
      const data = await res.json();
      return (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    },
    // plain-text reply, delivered piece by piece (onText gets the whole text so far)
    async stream({ key, model, prompt, signal, onText, temperature = 0.4 }) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
        method: 'POST', signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature } })
      });
      if (!res.ok) {
        const err = new Error(res.status === 429 ? 'limit' : res.status === 400 || res.status === 403 ? 'key' : 'server');
        err.status = res.status; throw err;
      }
      const reader = res.body.getReader(), dec = new TextDecoder();
      let buf = '', text = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line.startsWith('data:')) continue;
          try {
            const d = JSON.parse(line.slice(5));
            text += (d.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
            onText?.(text);
          } catch { /* partial line */ }
        }
      }
      return text;
    }
  }
};

// Asks Gemini to pick one tool (function calling). Returns { name, args } or null.
export async function pickTool(prompt, decls, { signal } = {}) {
  const cfg = aiConfig.get(), key = aiKey.get();
  if (!key || cfg.provider !== 'gemini') return null;
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`, {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], tools: [{ functionDeclarations: decls }], toolConfig: { functionCallingConfig: { mode: 'AUTO' } }, generationConfig: { temperature: 0 } })
  });
  if (!res.ok) return null;
  const data = await res.json();
  return (data.candidates?.[0]?.content?.parts || []).find((p) => p.functionCall)?.functionCall || null;
}

// Streaming chat reply with plain-language errors: err.kind = 'nokey' | 'key' | 'limit' | 'offline' | 'server' | 'stopped'
export async function streamAI(prompt, { signal, onText } = {}) {
  const cfg = aiConfig.get(), p = PROVIDERS[cfg.provider], key = aiKey.get();
  const fail = (kind) => Object.assign(new Error(kind), { kind });
  if (!key) throw fail('nokey');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw fail('offline');
  try { return await p.stream({ key, model: cfg.model, prompt, signal, onText }); }
  catch (e) {
    if (signal?.aborted) throw fail('stopped');
    if (e.status === 429) throw fail('limit');
    if (e.status === 400 || e.status === 403) throw fail('key');
    if (e.status) throw fail('server');
    throw fail('offline');
  }
}

export const aiKey = {
  get: () => { try { return localStorage.getItem(KEY_STORE) || ''; } catch { return ''; } },
  set: (k) => { try { localStorage.setItem(KEY_STORE, k.trim()); } catch { /* blocked */ } },
  clear: () => { try { localStorage.removeItem(KEY_STORE); } catch { /* blocked */ } }
};
export const aiConfig = {
  get: () => { try { return { provider: 'gemini', model: PROVIDERS.gemini.models[0].id, privacyOk: false, ...JSON.parse(localStorage.getItem(CFG_STORE) || '{}') }; } catch { return { provider: 'gemini', model: PROVIDERS.gemini.models[0].id }; } },
  set: (patch) => { try { localStorage.setItem(CFG_STORE, JSON.stringify({ ...aiConfig.get(), ...patch })); } catch { /* blocked */ } }
};

let template = null;
export async function buildPrompt(chunk, { subject, n }) {
  template ||= await (await fetch('prompts/pdf_questions.txt')).text();
  return template.replaceAll('{heading}', chunk.heading).replaceAll('{subject}', subject)
    .replaceAll('{page}', String(chunk.page)).replaceAll('{n}', String(n)).replaceAll('{chunk}', chunk.text);
}

// Calls the provider with up to 3 tries (longer wait after a 429). quick = one try only, no sleeping (the caller handles waiting).
export async function askAI(prompt, { signal, onWait, quick = false } = {}) {
  const cfg = aiConfig.get(), p = PROVIDERS[cfg.provider], key = aiKey.get();
  if (!key) throw new Error('No AI key saved. Add it in Settings.');
  const tries = quick ? 1 : 3;
  let lastErr;
  for (let attempt = 0; attempt < tries; attempt++) {
    try { return await p.generate({ key, model: cfg.model, prompt, signal }); }
    catch (e) {
      if (signal?.aborted || e.status === 400 || e.status === 403) throw e;
      lastErr = e;
      if (attempt === tries - 1) break;                       // never sleep after the last try
      const wait = e.status === 429 ? 30000 * (attempt + 1) : 4000 * (attempt + 1);
      onWait?.(wait, e);
      await sleep(wait, signal);
    }
  }
  throw lastErr;
}

export const waitBetweenCalls = () => (PROVIDERS[aiConfig.get().provider].models.find((m) => m.id === aiConfig.get().model)?.waitMs) || 6000;

export function sleep(ms, signal) {
  return new Promise((res, rej) => {
    const t = setTimeout(res, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('Cancelled', 'AbortError')); }, { once: true });
  });
}
