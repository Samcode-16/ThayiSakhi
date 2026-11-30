// ThayiSakhi server: bilingual PWA, authenticated prototype records, and Sarvam voice proxy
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
const PORT = Number(process.env.PORT) || 3000;

const { synthesize } = require('./lib/sarvam-tts');
const { router: apiRouter, ready, requireAuth } = require('./lib/api');
const SARVAM_ENDPOINT = (process.env.SARVAM_BASE_URL || 'https://api.sarvam.ai') + '/speech-to-text';
const KANNADA_KEYTERMS = [
  'ತಾಯಿಸಖಿ', 'ಆಶಾ', 'ರಕ್ತಸ್ರಾವ', 'ಜ್ವರ', 'ತಲೆನೋವು', 'ಕಣ್ಣು ಮಂಜು',
  'ಎದೆಹಾಲು', 'ಮಗು ಹಾಲು ಕುಡಿಯುತ್ತಿಲ್ಲ', 'ಉಸಿರಾಟ', 'ಸೆಳೆತ', 'ಕಾಮಾಲೆ',
  'ಹಳದಿ', 'ಪ್ರಜ್ಞೆ ಇಲ್ಲ', 'ತೂಕ', 'ರಕ್ತದೊತ್ತಡ'
];

app.disable('x-powered-by');
if (process.env.TRUST_PROXY) {
  app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : process.env.TRUST_PROXY);
} else if (process.env.VERCEL) {
  app.set('trust proxy', 1);
}
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; media-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'"
  );
  next();
});
app.use(express.json({ limit: '32kb' }));

// Serve only safe frontend assets (never expose .env or server.js)
const staticFiles = {
  '/': path.join(__dirname, 'index.html'),
  '/index.html': path.join(__dirname, 'index.html'),
  '/app.js': path.join(__dirname, 'app.js'),
  '/i18n.js': path.join(__dirname, 'i18n.js'),
  '/style.css': path.join(__dirname, 'style.css'),
  '/manifest.webmanifest': path.join(__dirname, 'manifest.webmanifest')
};
for (const [route, filePath] of Object.entries(staticFiles)) {
  app.get(route, (_req, res) => res.sendFile(filePath));
}
app.use('/assets', express.static(path.join(__dirname, 'assets')));
app.use(apiRouter);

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
    stt: !!process.env.SARVAM_API_KEY,
    tts: !!process.env.SARVAM_API_KEY
  })
);

function createVoiceRateLimiter({ windowMs = 60_000, max = 30 } = {}) {
  const buckets = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.auth ? `${req.auth.role}:${req.auth.username}` : (req.ip || 'local');
    if (buckets.size > 500) {
      for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
    }
    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      return res.status(429).json({ error: 'Too many voice requests. Please wait a moment and try again.' });
    }
    next();
  };
}

const voiceRateLimit = createVoiceRateLimiter();

// Bilingual STT via Sarvam AI (falls back to browser Web Speech when key unset or on error)
app.post('/api/stt', requireAuth, voiceRateLimit, express.raw({ type: () => true, limit: '15mb' }), async (req, res) => {
  if (!process.env.SARVAM_API_KEY) return res.status(501).json({ error: 'SARVAM_API_KEY not set' });
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(400).json({ error: 'audio required' });
  try {
    const lang = req.query.lang === 'en' ? 'en' : 'kn';
    const out = await transcribeSarvam(req.body, req.headers['content-type'] || 'audio/wav', lang);
    res.json(out);
  } catch (e) {
    res.status(502).json({ error: String(e.message || e) });
  }
});

// Natural Kannada/English speech via Sarvam Bulbul (client falls back to pre-recorded clips / browser voice)
app.post('/api/tts', requireAuth, voiceRateLimit, async (req, res) => {
  if (!process.env.SARVAM_API_KEY) return res.status(501).json({ error: 'SARVAM_API_KEY not set' });
  const text = String((req.body && req.body.text) || '').trim().slice(0, 500);
  if (!text) return res.status(400).json({ error: 'text required' });
  try {
    const out = await synthesize(text, req.body.lang === 'en' ? 'en' : 'kn');
    res.json({ audio: out.base64, mime: out.mime });
  } catch (e) {
    console.error('[tts] Sarvam text-to-speech failed:', e.message || e);
    res.status(502).json({ error: String(e.message || e) });
  }
});

app.use((err, _req, res, _next) => {
  if (err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError)) {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload is too large.' });
  }
  console.error('[server] Unhandled error:', err && err.message ? err.message : err);
  res.status(500).json({ error: 'Internal server error.' });
});

if (require.main === module) {
  ready.then(() => {
    const storeLabel = process.env.SUPABASE_URL
      ? 'Supabase'
      : (process.env.DYNAMODB_TABLE ? `DynamoDB (${process.env.AWS_REGION || 'ap-south-1'})` : 'local file');
    app.listen(PORT, () =>
      console.log(`ThayiSakhi (kn/en) on :${PORT}; data store: ${storeLabel}`)
    );
  }).catch(error => {
    console.error('ThayiSakhi data store failed to initialize:', error.message || error);
    process.exitCode = 1;
  });
}

app.app = app;
app.ready = ready;
app.transcribeSarvam = transcribeSarvam;
module.exports = app;
