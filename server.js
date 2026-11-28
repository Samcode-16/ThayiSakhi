// ThayiSakhi server: Kannada-only PWA + Sarvam AI (saaras:v4) speech-to-text proxy + sync store
const express = require('express');
const fs = require('fs');
const path = require('path');

// Load .env when running directly with `node server.js` without overriding container env vars
try {
  const envPath = path.join(__dirname, '.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
} catch {}

const app = express();
const store = {}; // in-memory sync store (prototype)

const SARVAM_ENDPOINT = 'https://api.sarvam.ai/speech-to-text';
const KANNADA_KEYTERMS = [
  'ತಾಯಿಸಖಿ', 'ಆಶಾ', 'ರಕ್ತಸ್ರಾವ', 'ಜ್ವರ', 'ತಲೆನೋವು', 'ಕಣ್ಣು ಮಂಜು',
  'ಎದೆಹಾಲು', 'ಮಗು ಹಾಲು ಕುಡಿಯುತ್ತಿಲ್ಲ', 'ಉಸಿರಾಟ', 'ಸೆಳೆತ', 'ಕಾಮಾಲೆ',
  'ಹಳದಿ', 'ಪ್ರಜ್ಞೆ ಇಲ್ಲ', 'ತೂಕ', 'ರಕ್ತದೊತ್ತಡ'
];

app.use(express.json({ limit: '2mb' }));

// Serve only safe frontend assets (never expose .env or server.js)
for (const file of ['index.html', 'app.js', 'i18n.js', 'style.css']) {
  app.get('/' + file, (_req, res) => res.sendFile(path.join(__dirname, file)));
}
app.use('/assets', express.static(path.join(__dirname, 'assets')));
app.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'index.html')));

async function transcribeSarvam(body, ctype, lang = 'kn') {
  const model = process.env.SARVAM_MODEL || 'saaras:v4';
  const ext = ctype.includes('wav') ? 'audio.wav' : 'audio.webm';
  const langCode = lang === 'en' ? 'en-IN' : (process.env.SARVAM_LANGUAGE || 'kn-IN');
  const fd = new FormData();
  fd.append('file', new Blob([body], { type: ctype }), ext);
  fd.append('model', model);
  fd.append('mode', process.env.SARVAM_MODE || 'transcribe');
  fd.append('language_code', langCode);
  if (model === 'saaras:v4' && langCode === 'kn-IN') fd.append('keyterms', JSON.stringify(KANNADA_KEYTERMS));

  const r = await fetch(SARVAM_ENDPOINT, {
    method: 'POST',
    headers: { 'api-subscription-key': process.env.SARVAM_API_KEY },
    body: fd
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message || j.message || `Sarvam HTTP ${r.status}`);
  return { text: (j.transcript || '').trim(), provider: 'sarvam', model, lang: lang === 'en' ? 'en' : 'kn' };
}

app.get('/api/health', (_req, res) =>
  res.json({
    ok: true,
    lang: 'kn',
    provider: process.env.SARVAM_API_KEY ? 'sarvam' : null,
    model: process.env.SARVAM_MODEL || 'saaras:v4',
    stt: !!process.env.SARVAM_API_KEY
  })
);

// Bilingual STT via Sarvam AI (falls back to browser Web Speech when key unset or on error)
app.post('/api/stt', express.raw({ type: () => true, limit: '15mb' }), async (req, res) => {
  if (!process.env.SARVAM_API_KEY) return res.status(501).json({ error: 'SARVAM_API_KEY not set' });
  try {
    const lang = req.query.lang === 'en' ? 'en' : 'kn';
    const out = await transcribeSarvam(req.body, req.headers['content-type'] || 'audio/wav', lang);
    res.json(out);
  } catch (e) {
    res.status(502).json({ error: String(e.message || e) });
  }
});

// Offline-first sync: phone pushes its records when online
app.post('/api/sync', (req, res) => { store[req.body.asha || 'asha1'] = req.body; res.json({ saved: true }); });
app.get('/api/sync/:id', (req, res) => res.json(store[req.params.id] || {}));

if (require.main === module) {
  app.listen(3000, () =>
    console.log('ThayiSakhi (kn) on :3000, Sarvam STT:', process.env.SARVAM_API_KEY ? 'ON' : 'not set (browser kn-IN fallback)')
  );
}

module.exports = { app, transcribeSarvam };
