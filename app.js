// ThayiSakhi app (Kannada + English): bilingual speech parser + Sarvam 16kHz WAV / Web Speech + modern healthcare UI
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const stored = JSON.parse(localStorage.getItem('ts') || 'null');
const S = {
  lang: (stored && stored.lang === 'en') ? 'en' : 'kn',
  mothers: [],
  user: null,
  screen: 'home',
  requestDraft: null,
  complaintDraft: null,
  lastRequestId: null,
  createdCredentials: null,
  mr: null,
  sr: null,
  busy: false,
  sec: 0,
  fails: 0,
  hasServerStt: null,
  hasServerTts: false,
  cur: null,
  vs: [],
  v: { temp: '', wt: '', bp: '', txt: '', motherCondition: '', babyCondition: '', actions: '', recommendation: '', requestId: '' },
  addForm: null,
  filter: 'all',
  q: '',
  showAdd: false,
  confirmLogout: false
};
L = STRINGS[S.lang] || STRINGS.kn;

const getLocale = () => LOCALES[S.lang] || 'kn-IN';
const t = (k, vars) => {
  const text = (STRINGS[S.lang] && STRINGS[S.lang][k]) || STRINGS.kn[k] || '';
  return vars ? text.replace(/\{(\w+)\}/g, (_match, name) => vars[name] ?? '') : text;
};
const dispName = m => (S.lang === 'en' && m.nameEn) ? m.nameEn : m.name;
const stageSummary = m => m.stage === 'pregnant'
  ? t('stagePregnancySummary', { months: m.pregnancyMonths ?? 0, days: m.pregnancyDays ?? 0 })
  : t('stagePostpartumSummary', { days: m.deliveryDays ?? m.day ?? 0, months: m.babyMonths ?? 0, babyDays: m.babyDays ?? 0 });
const FACILITY_KEYS = ['facilityPhc', 'facilityTaluk', 'facilityDistrict', 'facilityDiscuss'];
const facilityName = value => {
  const key = FACILITY_KEYS.find(k => value === k || value === STRINGS.kn[k] || value === STRINGS.en[k]);
  return key ? t(key) : String(value || '');
};
const fmtDay = d => S.lang === 'en' ? String(d).replace(/^ದಿನ\s*/i, 'Day ') : String(d).replace(/^Day\s*/i, 'ದಿನ ');
const save = () => {
  localStorage.setItem('ts', JSON.stringify({ lang: S.lang }));
};
async function apiRequest(url, options = {}) {
  const headers = { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) };
  const response = await fetch(url, { ...options, headers, credentials: 'same-origin' });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return body;
}
window.setLang = lang => {
  const next = lang === 'en' ? 'en' : 'kn';
  if (S.lang === next) return;
  stopVoice(true);
  S.lang = next;
  L = STRINGS[next];
  if (document.documentElement) document.documentElement.lang = next;
  document.title = t('docTitle');
  save();
  draw();
};
const toast = m => {
  const e = $('#toast');
  e.textContent = m;
  e.style.display = 'block';
  clearTimeout(toast.h);
  toast.h = setTimeout(() => (e.style.display = 'none'), 3500);
};
const go = s => {
  if (S.user && S.user.role === 'mother' && !['portal', 'request', 'requestSent', 'complaint'].includes(s)) s = 'portal';
  if (S.user && S.user.role === 'asha' && ['home', 'motherLogin', 'ashaLogin'].includes(s)) s = 'asha';
  if (!S.user && s === 'asha') s = 'ashaLogin';
  if (!S.user && ['portal', 'request', 'requestSent', 'complaint', 'mother'].includes(s)) s = 'motherLogin';
  stopVoice(true);
  stopSpeaking();
  S.screen = s;
  draw();
  if (window.scrollTo) window.scrollTo(0, 0);
};
// ---------- Speech output: pre-recorded Sarvam clips -> live Sarvam TTS -> browser voice (only if it has a matching voice) ----------
let manifest = {}, player = null, ttsToken = 0;
fetch('/assets/audio/manifest.json').then(r => (r.ok ? r.json() : {})).then(j => { manifest = j || {}; }).catch(() => {});
const stopSpeaking = () => {
  ttsToken++;
  try { speechSynthesis.cancel(); } catch (e) {}
  if (player) { try { player.pause(); } catch (e) {} player = null; }
};
const playUrl = url => { player = new Audio(url); const p = player.play(); if (p && p.catch) p.catch(() => {}); };
const kannadaVoice = () => {
  try { return speechSynthesis.getVoices().find(v => /^kn\b/i.test(String(v.lang).replace('_', '-'))) || null; } catch (e) { return null; }
};
const browserSpeak = x => {
  try {
    const u = new SpeechSynthesisUtterance(x);
    u.lang = getLocale();
    u.rate = 0.88;
    if (S.lang === 'kn') { const v = kannadaVoice(); if (!v) return false; u.voice = v; } // never read Kannada with a non-Kannada voice
    speechSynthesis.speak(u);
    return true;
  } catch (e) { return false; }
};
const speak = async x => {
  stopSpeaking();
  const mine = ttsToken;
  const file = manifest[S.lang] && manifest[S.lang][x];
  if (file) return playUrl('/assets/audio/' + file);
  if (S.hasServerTts) {
    try {
      const r = await fetch('/api/tts', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: x, lang: S.lang }) });
      if (r.ok) { const j = await r.json(); if (mine === ttsToken && j.audio) return playUrl('data:' + (j.mime || 'audio/mpeg') + ';base64,' + j.audio); }
    } catch (e) {}
  }
  if (mine !== ttsToken) return;
  if (!browserSpeak(x) && S.lang === 'kn') toast(t('noVoice'));
};
const lastTri = m => m.hist.length ? m.hist[m.hist.length - 1].tri : 'grn';
const ord = { red: 0, yel: 1, grn: 2 };

// ---------- Crisp Custom Healthcare SVG Icons ----------
const SVG = {
  logo: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M12 20.5s-7.5-4.7-7.5-10.1C4.5 7.4 6.8 5 9.5 5c1.5 0 2.4.7 2.5 1.2.1-.5 1-1.2 2.5-1.2 2.7 0 5 2.4 5 5.4 0 5.4-7.5 10.1-7.5 10.1z" fill="#F4A236"/><path d="M12 9.5v5M9.5 12h5" stroke="#0A4244" stroke-width="2" stroke-linecap="round"/></svg>`,
  back: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>`,
  chev: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>`,
  mic: `<svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3" fill="rgba(255,255,255,0.22)"/><path d="M5 10v2a7 7 0 0 0 14 0v-2"/><path d="M12 19v3M8 22h8"/></svg>`,
  stop: `<svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="3"/></svg>`,
  busy: `<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 3a9 9 0 1 0 9 9"/></svg>`,
  check: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>`,
  checkLg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>`,
  xLg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6L6 18M6 6l12 12"/></svg>`,
  speaker: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 6a8.5 8.5 0 0 1 0 12"/></svg>`,
  shield: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0F5C5E" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>`,
  phone: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z"/></svg>`,
  search: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>`,
  plus: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
  doc: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>`,
  print: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>`,
  dl: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5M12 15V3"/></svg>`,
  info: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>`,
  temp: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#D97706" stroke-width="2.1" stroke-linecap="round"><path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z"/></svg>`,
  wt: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#0F5C5E" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="4"/><path d="M8 9a4 4 0 0 1 8 0"/><path d="M12 10l2-2"/></svg>`,
  bp: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#D92D20" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-4l-3 7-4-14-3 7H2"/></svg>`
};

// Custom duotone medical icons for each of the 7 danger signs
const SVG_SIGN = {
  bleed: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><path d="M12 2.5C12 2.5 6 9.5 6 14a6 6 0 0 0 12 0c0-4.5-6-11.5-6-11.5z" fill="#FEE2E2" stroke="#D92D20" stroke-width="2" stroke-linejoin="round"/><path d="M9.5 14.5a2.5 2.5 0 0 0 2.5 2.5" stroke="#D92D20" stroke-width="2" stroke-linecap="round"/></svg>`,
  fever: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><path d="M14 14.76V4a2 2 0 0 0-4 0v10.76a4 4 0 1 0 4 0z" fill="#FEF3C7" stroke="#D97706" stroke-width="2"/><circle cx="12" cy="17.5" r="1.5" fill="#D92D20"/><path d="M12 10v6" stroke="#D92D20" stroke-width="2" stroke-linecap="round"/></svg>`,
  head: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8" fill="#FEF2F2" stroke="#B91C1C" stroke-width="2"/><path d="M9 10l2 2-2 2M15 10l-2 2 2 2" stroke="#B91C1C" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 2v2M4.9 4.9l1.4 1.4M19.1 4.9l-1.4 1.4" stroke="#D97706" stroke-width="2" stroke-linecap="round"/></svg>`,
  feed: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><path d="M10 3h4v2l2 2.5V19a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V7.5L10 5V3z" fill="#E6F4F1" stroke="#0F5C5E" stroke-width="2" stroke-linejoin="round"/><path d="M9 12h6M9 15h3" stroke="#0F5C5E" stroke-width="1.8" stroke-linecap="round"/><path d="M17 5l3 3M20 5l-3 3" stroke="#D92D20" stroke-width="2" stroke-linecap="round"/></svg>`,
  breath: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><path d="M12 4v6M12 10c-2 0-6 1.2-7 5.5-.5 2.2 1 3.5 2.8 3.5 1.8 0 3.2-1.2 3.2-3.5V10zM12 10c2 0 6 1.2 7 5.5.5 2.2-1 3.5-2.8 3.5-1.8 0-3.2-1.2-3.2-3.5V10z" fill="#E0F2FE" stroke="#0369A1" stroke-width="1.9" stroke-linejoin="round"/></svg>`,
  fits: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" fill="#FEF2F2" stroke="#D92D20" stroke-width="2"/><path d="M13 6l-4 7h4l-2 5 5-7h-4l1-5z" fill="#F59E0B" stroke="#B45309" stroke-width="1.3" stroke-linejoin="round"/></svg>`,
  jaun: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="6" fill="#FEF08A" stroke="#CA8A04" stroke-width="2"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" stroke="#CA8A04" stroke-width="2" stroke-linecap="round"/></svg>`
};

// ---------- Audio Meters & Voice Input (Sarvam 16kHz WAV or live kn-IN Web Speech) ----------
let meterTimer = null, secTimer = null, audioCtx = null, liveStream = null;

function stopMeters() {
  clearInterval(meterTimer); meterTimer = null;
  clearInterval(secTimer); secTimer = null;
  if (audioCtx) { audioCtx.close().catch(() => {}); audioCtx = null; }
  if (liveStream) { liveStream.getTracks().forEach(x => x.stop()); liveStream = null; }
}

function startTimers(stream) {
  S.sec = 0;
  clearInterval(secTimer);
  secTimer = setInterval(() => {
    S.sec++;
    const tm = $('#vtimer');
    if (tm) tm.textContent = `0:${String(S.sec).padStart(2, '0')}`;
  }, 1000);

  if (!stream) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try {
    audioCtx = new AC();
    const src = audioCtx.createMediaStreamSource(stream);
    const an = audioCtx.createAnalyser();
    an.fftSize = 256;
    src.connect(an);
    const buf = new Uint8Array(an.frequencyBinCount);
    meterTimer = setInterval(() => {
      an.getByteTimeDomainData(buf);
      let peak = 0;
      for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i] - 128));
      const pct = Math.min(100, Math.max(10, Math.round((peak / 64) * 100)));
      const bar = $('#vbar');
      if (bar) bar.style.width = pct + '%';
    }, 65);
  } catch (e) {}
}

function stopVoice(silent = false) {
  stopMeters();
  if (S.mr) {
    if (silent) S.mr.onstop = null;
    try { S.mr.stop(); } catch (e) {}
    S.mr = null;
  }
  if (S.sr) {
    if (silent) { S.sr.onresult = null; S.sr.onerror = null; S.sr.onend = null; }
    try { S.sr.stop(); } catch (e) {}
    S.sr = null;
  }
  if (silent) S.busy = false;
}

function pickKannadaAlt(result) {
  let best = result[0]?.transcript || '';
  let bestScore = -1;
  for (let i = 0; i < result.length; i++) {
    const tx = (result[i].transcript || '').trim();
    if (!tx) continue;
    let score = 0;
    if (/[\u0C80-\u0CFF]/.test(tx)) score += 10;
    if (SIGNS.some(s => KW[s].test(tx)) || EMERG.test(tx)) score += 20;
    score += (result[i].confidence || 0);
    if (score > bestScore) { bestScore = score; best = tx; }
  }
  return best;
}

function webSR(cb, draftTargetId) {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!R) { fail(); return; }
  const r = new R();
  S.sr = r;
  r.lang = getLocale();
  r.interimResults = true;
  r.maxAlternatives = 3;
  let finalTx = '';
  startTimers(null);
  draw();
  r.onresult = e => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) finalTx += ' ' + pickKannadaAlt(e.results[i]);
      else interim += e.results[i][0].transcript;
    }
    const live = (finalTx + ' ' + interim).trim();
    const box = draftTargetId ? $('#' + draftTargetId) : null;
    if (box && live) box.value = live;
  };
  r.onerror = () => { stopMeters(); S.sr = null; fail(); };
  r.onend = () => {
    stopMeters();
    const wasActive = !!S.sr;
    S.sr = null;
    const tx = finalTx.trim();
    if (tx) { S.fails = 0; draw(); cb(tx); }
    else if (wasActive) fail();
    else draw();
  };
  try { r.start(); } catch (e) { stopMeters(); S.sr = null; fail(); }
}

function fail() {
  S.busy = false;
  S.fails++;
  toast(t('noasr'));
  draw();
}

async function toWav16k(blob) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!AC || !OAC) return { blob, type: blob.type || 'audio/webm' };
  const ctx = new AC();
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    const targetRate = 16000;
    const len = Math.max(1, Math.ceil(buf.duration * targetRate));
    const off = new OAC(1, len, targetRate);
    const src = off.createBufferSource();
    src.buffer = buf;
    src.connect(off.destination);
    src.start(0);
    const rendered = await off.startRendering();
    const ch = rendered.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < ch.length; i++) sum += ch[i] * ch[i];
    const rms = Math.sqrt(sum / ch.length);
    if (ch.length < 4000 || rms < 0.002) return null;
    const wav = new ArrayBuffer(44 + ch.length * 2);
    const v = new DataView(wav);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + ch.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, targetRate, true); v.setUint32(28, targetRate * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, ch.length * 2, true);
    for (let i = 0; i < ch.length; i++) {
      const s = Math.max(-1, Math.min(1, ch[i]));
      v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
    }
    return { blob: new Blob([wav], { type: 'audio/wav' }), type: 'audio/wav' };
  } catch (e) {
    return { blob, type: blob.type || 'audio/webm' };
  } finally {
    ctx.close().catch(() => {});
  }
}

async function rec(cb, draftTargetId = 'tx') {
  if (S.busy) return;
  stopSpeaking(); // don't let the app's own voice leak into the microphone
  if (S.mr) { S.mr.stop(); return; }
  if (S.sr) { S.sr.stop(); return; }

  if (S.hasServerStt === false || !navigator.mediaDevices || !window.MediaRecorder) {
    return webSR(cb, draftTargetId);
  }

  try {
    const st = await navigator.mediaDevices.getUserMedia({
      audio: { noiseSuppression: true, echoCancellation: true, autoGainControl: true, channelCount: 1 }
    });
    liveStream = st;
    const ch = [], mr = new MediaRecorder(st);
    S.mr = mr;
    mr.ondataavailable = e => ch.push(e.data);
    mr.onstop = async () => {
      stopMeters();
      S.mr = null;
      const raw = new Blob(ch, { type: mr.mimeType });
      if (raw.size < 2500) { fail(); return; }
      S.busy = true;
      draw();
      const enc = await toWav16k(raw);
      if (!enc) { fail(); return; }
      try {
        const r = await fetch('/api/stt?lang=' + S.lang, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': enc.type }, body: enc.blob });
        const j = await r.json();
        S.busy = false;
        if (r.status === 501) {
          S.hasServerStt = false;
          toast(t('browserVoice'));
          return webSR(cb, draftTargetId);
        }
        if (j.text) {
          S.fails = 0;
          draw();
          cb(j.text);
        } else {
          webSR(cb, draftTargetId);
        }
      } catch (e) {
        S.busy = false;
        webSR(cb, draftTargetId);
      }
    };
    mr.start();
    startTimers(st);
    draw();
    setTimeout(() => S.mr && S.mr.stop(), 20000);
  } catch (e) {
    toast(t('micBlocked'));
    S.fails = 2;
    draw();
  }
}

const isLive = () => !!(S.mr || S.sr);

function voiceWidget(onMicFn, draftId, placeholder, value, demoKey, onApplyFn, applyLabel, autoDemo = false, onInputExpr = '') {
  const live = isLive(), busy = S.busy;
  return `<div class="voice-studio">
    <div class="mic-stage ${live ? 'is-live' : ''}">
      <div class="mic-ring"></div>
      <button class="mic-btn ${live ? 'live' : ''} ${busy ? 'busy' : ''}" aria-label="${t('speak')}" onclick="${onMicFn}">
        ${busy ? SVG.busy : (live ? SVG.stop : SVG.mic)}
      </button>
    </div>
    <p class="vstatus">${busy ? t('busy') : (live ? t('rec') : t('speak'))}</p>
    <p class="vsub">${live ? t('stopRec') : t('voiceTip')}</p>
    ${live ? `<div class="vmeter-wrap"><div class="vmeter"><i id="vbar"></i></div><span id="vtimer" class="vtimer">0:${String(S.sec).padStart(2, '0')}</span></div>` : ''}
    <textarea id="${draftId}" lang="${S.lang}" rows="2" placeholder="${placeholder}" ${onInputExpr ? `oninput="${onInputExpr}"` : ''} onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();${onApplyFn}}">${esc(value || '')}</textarea>
    <div class="row" style="margin-top:10px">
      <button class="btn n sm" onclick="$('#${draftId}').value=L['${demoKey}'];$('#${draftId}').dispatchEvent(new Event('input'))${autoDemo ? ';' + onApplyFn : ''}">${t('demo')}</button>
      <button class="btn sm" onclick="${onApplyFn}">${applyLabel} ${SVG.chev}</button>
    </div>
  </div>`;
}

// ---------- Shared UI Builders ----------
function backTarget() {
  if (S.screen === 'mother' || S.screen === 'report') return 'asha';
  if (['portal', 'request', 'requestSent', 'complaint'].includes(S.screen)) return 'portal';
  return 'home';
}

const head = () => `<header class="topbar">
  <div class="topbar-wrap">
    <div class="brand-left">
      ${S.screen !== 'home' ? `<button class="icon-btn" aria-label="${t('back')}" onclick="go('${backTarget()}')">${SVG.back}</button>` : ''}
      <button class="brand-btn" onclick="go('home')">
        <span class="brand-mark"><img src="/assets/logo.png" alt="${t('appName')}"></span>
        <span>
          <span class="brand-title">${t('appName')}</span>
          <span class="brand-sub">${t('tag')} · ${t('langName')}</span>
        </span>
      </button>
    </div>
    <div class="topbar-right">
      ${S.user ? `<span class="account-chip">${esc(dispName(S.user))}</span><button class="btn n sm" onclick="requestLogout()">${t('logout')}</button>` : ''}
      <div class="lang-switch" role="group" aria-label="Language">
        <button class="lang-btn ${S.lang === 'kn' ? 'active' : ''}" onclick="setLang('kn')">ಕನ್ನಡ</button>
        <button class="lang-btn ${S.lang === 'en' ? 'active' : ''}" onclick="setLang('en')">EN</button>
      </div>
      <span class="engine-pill" title="${S.hasServerStt ? t('engSarvam') : t('engBrowser')}"><span class="live-dot"></span><span>${S.hasServerStt ? t('engSarvam') : t('engBrowser')}</span></span>
    </div>
  </div>
</header>`;

const signCard = (s, sel) => `<button class="sign-card ${sel ? 'sel' : ''}" onclick="tog('${s}')">
  ${sel ? `<span class="sign-check">${SVG.check}</span>` : ''}
  <span class="sign-icon-box">${SVG_SIGN[s]}</span>
  <span>${t('s_' + s)}</span>
</button>`;
const requestSymptomCard = (s, sel) => `<button class="sign-card request-symptom-card ${sel ? 'selected' : ''}" onclick="tog('${s}')">
  ${sel ? `<span class="sign-check">${SVG.check}</span>` : ''}
  <span class="sign-icon-box">${SVG_SIGN[s]}</span>
  <span>${t('s_' + s)}</span>
</button>`;

function ambientBackdrop() {
  return `<div class="ambient-bg" aria-hidden="true">
    <div class="amb-orb o1"></div>
    <div class="amb-orb o2"></div>
    <div class="amb-orb o3"></div>
    <div class="amb-orb o4"></div>
    <div class="amb-kolam k1"></div>
    <div class="amb-kolam k2"></div>
    <div class="float-sticker s1">
      <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
        <path d="M18 30s-10.5-6.6-10.5-14.2C7.5 11.4 10.8 8 14.8 8c2.1 0 3.1 1 3.2 1.8.1-.8 1.1-1.8 3.2-1.8 4 0 7.3 3.4 7.3 7.8C28.5 23.4 18 30 18 30z" fill="#FB7185" stroke="#E11D48" stroke-width="1.8"/>
        <path d="M11.5 18h3.2l1.6-3.4 2.4 6.2 1.8-2.8h3.5" stroke="#FFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    </div>
    <div class="float-sticker s2">
      <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
        <path d="M6 16a10 10 0 0 1 10-10h4a10 10 0 0 1 0 20h-4l-6 4v-4.8A9.9 9.9 0 0 1 6 16z" fill="#FDE68A" stroke="#D97706" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M13 16v0M18 13v6M23 14.5v3" stroke="#B45309" stroke-width="2.4" stroke-linecap="round"/>
      </svg>
    </div>
    <div class="float-sticker s3">
      <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
        <rect x="7" y="11" width="22" height="17" rx="5" fill="#99F6E4" stroke="#0F5C5E" stroke-width="1.8"/>
        <path d="M14 11V8a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v3" stroke="#0F5C5E" stroke-width="1.8"/>
        <path d="M18 15.5v8M14 19.5h8" stroke="#0F5C5E" stroke-width="2.4" stroke-linecap="round"/>
      </svg>
    </div>
    <div class="float-sticker s4">
      <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
        <circle cx="18" cy="18" r="7" fill="#FBBF24" stroke="#D97706" stroke-width="1.6"/>
        <path d="M18 5v3M18 28v3M5 18h3M28 18h3M8.8 8.8l2.2 2.2M25 25l2.2 2.2M8.8 27.2l2.2-2.2M25 11l2.2-2.2" stroke="#4F46E5" stroke-width="2" stroke-linecap="round"/>
      </svg>
    </div>
  </div>`;
}

function logoutConfirmDialog() {
  if (!S.confirmLogout || !S.user) return '';
  return `<div class="confirm-backdrop" onclick="cancelLogout()">
    <div class="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="logout-confirm-title" onclick="event.stopPropagation()">
      <h3 id="logout-confirm-title">${t('logoutConfirmTitle')}</h3>
      <p class="note">${t('logoutConfirmBody')}</p>
      <div class="confirm-actions">
        <button type="button" class="btn n" onclick="cancelLogout()">${t('cancel')}</button>
        <button type="button" class="btn r" onclick="logout()">${t('logout')}</button>
      </div>
    </div>
  </div>`;
}

function draw() {
  if (document.documentElement) document.documentElement.lang = S.lang;
  document.title = t('docTitle');
  const v = { home, motherLogin, ashaLogin, portal, request, requestSent, complaint, asha, mother, report }[S.screen]();
  $('#app').innerHTML = ambientBackdrop() + head() + '<main class="shell">' + v + '</main>' + logoutConfirmDialog();
}

// ---------- Home Screen ----------
function home() {
  if (S.user) return S.user.role === 'mother' ? portal() : asha();
  return `<section class="hero-card">
    <div class="hero-copy">
      <div class="hero-brand-row">
        <span class="hero-logo-seal"><img src="/assets/logo.png" alt="${t('appName')}"></span>
        <span class="kicker-pill">${SVG.shield} ${t('careBadge')}</span>
      </div>
      <h2 class="hero-title">${t('heroTitle')}</h2>
      <p class="hero-sub">${t('chooseRole')}</p>
    </div>
    <div class="hero-media">
      <img src="/assets/hero-asha.jpg" alt="${t('heroAlt')}">
    </div>
  </section>

  <div class="role-grid">
    <button class="role-card mom-card" onclick="go('motherLogin')">
      <span class="role-avatar"><img src="/assets/role-mother.jpg" alt="${t('mom')}"></span>
      <div class="role-body">
        <b>${t('mom')}</b>
        <div class="role-meta-pills">
          <span class="mini-pill" style="background:var(--marigold-soft);color:#B45309">${t('motherPortal')}</span>
        </div>
      </div>
      <span class="role-cta">${t('momCta')} ${SVG.chev}</span>
    </button>

    <button class="role-card asha-card" onclick="go('ashaLogin')">
      <span class="role-avatar"><img src="/assets/role-asha.jpg" alt="${t('asha')}"></span>
      <div class="role-body">
        <b>${t('asha')}</b>
        <div class="role-meta-pills">
          <span class="mini-pill">${t('ashaSub')}</span>
        </div>
      </div>
      <span class="role-cta">${t('ashaCta')} ${SVG.chev}</span>
    </button>
  </div>

  <div class="trust-strip">
    <div class="trust-note">${SVG.shield}<span>${t('consent')}</span></div>
    <a class="emg-link" href="tel:108">${SVG.phone} ${t('call108')}</a>
  </div>`;
}

// ---------- Mother portal and care request ----------
function motherLogin() {
  return `<div class="panel auth-panel">
    <h2 class="dash-title">${t('motherLoginTitle')}</h2>
    <p class="note">${t('assignedOnly')}</p>
    <form onsubmit="motherLoginSubmit(event)">
      <label class="field-label" for="mother-username">${t('username')}</label>
      <input id="mother-username" autocomplete="username" required>
      <label class="field-label" for="mother-password">${t('password')}</label>
      <input id="mother-password" type="password" autocomplete="current-password" required>
      <button class="btn lg" style="width:100%;margin-top:16px" type="submit">${t('login')}</button>
    </form>
    <p class="demo-hint">${t('demoCredentials')}</p>
  </div>`;
}

function ashaLogin() {
  return `<div class="panel auth-panel">
    <h2 class="dash-title">${t('ashaLoginTitle')}</h2>
    <p class="note">${t('ashaAssignedOnly')}</p>
    <form onsubmit="ashaLoginSubmit(event)">
      <label class="field-label" for="asha-username">${t('username')}</label>
      <input id="asha-username" autocomplete="username" required>
      <label class="field-label" for="asha-password">${t('password')}</label>
      <input id="asha-password" type="password" autocomplete="current-password" required>
      <button class="btn lg" style="width:100%;margin-top:16px" type="submit">${t('login')}</button>
    </form>
    <p class="demo-hint">${t('ashaDemoCredentials')}</p>
  </div>`;
}

window.ashaLoginSubmit = async event => {
  event.preventDefault();
  await loginSubmit('asha');
};

window.motherLoginSubmit = async event => {
  event.preventDefault();
  await loginSubmit('mother');
};

async function loginSubmit(role) {
  const id = role === 'asha' ? 'asha-username' : 'mother-username';
  const passwordId = role === 'asha' ? 'asha-password' : 'mother-password';
  const login = $('#'+id)?.value.trim().toLowerCase() || '';
  const password = $('#'+passwordId)?.value || '';
  try {
    const result = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ role, username: login, password })
    });
    S.user = result.user;
    if (role === 'asha') {
      await loadAshaData();
      go('asha');
    } else {
      go('portal');
    }
  } catch (error) {
    toast(error.message || t('loginFailed'));
  }
}

window.requestLogout = () => {
  if (!S.user) return;
  S.confirmLogout = true;
  draw();
};

window.cancelLogout = () => {
  if (!S.confirmLogout) return;
  S.confirmLogout = false;
  draw();
};

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && S.confirmLogout) window.cancelLogout();
});

window.logout = async () => {
  S.confirmLogout = false;
  try {
    await apiRequest('/api/auth/logout', { method: 'POST' });
  } catch (error) {
    toast(error.message || t('requestFailed'));
  }
  S.user = null;
  S.mothers = [];
  S.requestDraft = null;
  S.complaintDraft = null;
  S.lastRequestId = null;
  S.createdCredentials = null;
  S.cur = null;
  S.vs = [];
  S.v = { temp: '', wt: '', bp: '', txt: '', motherCondition: '', babyCondition: '', actions: '', recommendation: '', requestId: '' };
  S.addForm = null;
  S.filter = 'all';
  S.q = '';
  S.showAdd = false;
  go('home');
};

async function loadAshaData() {
  const data = await apiRequest('/api/asha/mothers');
  S.mothers = data.mothers;
}

function currentMother() {
  return S.user && S.user.role === 'mother' ? S.user : null;
}

function portal() {
  const m = currentMother();
  if (!m) return `<div class="panel"><p>${t('sessionExpired')}</p><button class="btn" onclick="go('motherLogin')">${t('login')}</button></div>`;
  const requests = m.requests || [];
  return `<section class="portal-welcome">
    <p class="eyebrow">${t('motherPortal')}</p>
    <h2>${t('welcomeMother', { name: esc(dispName(m)) })}</h2>
    <p>${t('portalIntro')}</p>
    <button class="btn lg" style="width:100%" onclick="startRequest()">${SVG.plus} ${t('newRequest')}</button>
  </section>
  <div class="panel">
    <h3 class="panel-title">${t('myRequests')}</h3>
    ${requests.length ? `<div class="request-history">${requests.slice().reverse().map(r => motherRequestRow(m, r)).join('')}</div>` : `<p class="note">${t('noRequests')}</p>`}
  </div>`;
}

function motherRequestRow(m, r) {
  const elapsed = Date.now() - new Date(r.createdAt).getTime();
  const phone = m.ashaPhone && /^\+?[0-9\s()-]{8,20}$/.test(m.ashaPhone);
  const canCall = elapsed >= 10 * 60 * 60 * 1000 && !r.visitedAt;
  const visitedOnTime = r.visitedAt && new Date(r.visitedAt).getTime() <= new Date(r.createdAt).getTime() + 24 * 60 * 60 * 1000;
  const canComplain = elapsed >= 24 * 60 * 60 * 1000 && !visitedOnTime && !r.complaintAt;
  return `<article class="request-row">
    <b>${esc(r.description)}</b>
    <span>${esc(t('target_' + r.target))} · ${esc(r.symptoms.map(s => t('s_' + s)).join(', ') || t('noSymptomsListed'))} · ${esc(facilityName(r.facility))} · ${esc(new Date(r.createdAt).toLocaleString(getLocale()))}</span>
    <span class="request-state">${r.complaintAt ? t('complaintRaised') : r.visitedAt ? t('visitRecorded') : t('requestSentStatus')}</span>
    ${r.ashaResponse ? `<span class="worker-response">${t(r.ashaResponse.status === 'on-my-way' ? 'ashaOnWay' : 'ashaWillVisit')}</span>` : ''}
    ${phone && canCall ? `<a href="tel:${esc(m.ashaPhone.replace(/[^\d+]/g, ''))}">${t('callAsha')}</a>` : ''}
    ${canComplain ? `<button class="btn n sm" onclick="raiseComplaint('${esc(r.id)}')">${t('raiseComplaint')}</button>` : ''}
  </article>`;
}

function startRequest() {
  S.requestDraft = { target: '', description: '', symptoms: [], facility: '' };
  go('request');
}

function request() {
  const d = S.requestDraft;
  if (!d || !currentMother()) return `<div class="panel"><p>${t('sessionExpired')}</p><button class="btn" onclick="go('motherLogin')">${t('login')}</button></div>`;
  if (!d.step) d.step = 1;
  const symptoms = d.target === 'mother' ? ['bleed', 'fever', 'head', 'fits']
    : d.target === 'child' ? ['fever', 'feed', 'breath', 'fits', 'jaun'] : SIGNS;
  if (d.step === 1) return `<div class="panel">
    <p class="eyebrow">${t('requestStep', { step: 1 })}</p>
    <div class="prompt-row"><h2>${t('whoNeedsHelp')}</h2><button class="speak-chip" aria-label="${t('listen')}" onclick="speak(t('whoNeedsHelp'))">${SVG.speaker}</button></div>
    <div class="choice-grid">
      ${['mother', 'child', 'both'].map(target => `<button class="choice-card ${d.target === target ? 'selected' : ''}" onclick="setRequestTarget('${target}')">${t('target_' + target)}</button>`).join('')}
    </div>
    <label class="field-label" for="request-description">${t('describeProblem')}</label>
    ${voiceWidget("rec(applyMotherProblem,'request-description')", 'request-description', t('problemPlaceholder'), d.description, 'motherProblemExample', "applyMotherProblem($('#request-description').value)", t('applyText'), false, 'S.requestDraft.description=this.value')}
    <button class="btn lg" style="width:100%;margin-top:14px" onclick="requestNext(2)">${t('next')} ${SVG.chev}</button>
  </div>`;
  if (d.step === 2) return `<div class="panel">
    <p class="eyebrow">${t('requestStep', { step: 2 })}</p>
    <div class="prompt-row"><h2>${t('symptomsTitle')}</h2><button class="speak-chip" aria-label="${t('listen')}" onclick="speak(t('symptomsTitle')+' '+t('symptomsHint'))">${SVG.speaker}</button></div>
    <p class="note">${t('symptomsHint')}</p>
    <div class="sign-grid">${symptoms.map(s => requestSymptomCard(s, d.symptoms.includes(s))).join('')}</div>
    <button class="btn lg" style="width:100%;margin-top:16px" onclick="requestNext(3)">${t('next')} ${SVG.chev}</button>
  </div>`;
  return `<div class="panel">
    <p class="eyebrow">${t('requestStep', { step: 3 })}</p>
    <div class="prompt-row"><h2>${t('facilityTitle')}</h2><button class="speak-chip" aria-label="${t('listen')}" onclick="speak(t('facilityTitle')+' '+t('facilityHint'))">${SVG.speaker}</button></div>
    <p class="note">${t('facilityHint')}</p>
    <label class="field-label" for="request-facility">${t('facilityTitle')}</label>
    <select id="request-facility" onchange="S.requestDraft.facility=this.value">
      <option value="">${t('chooseFacility')}</option>
      ${FACILITY_KEYS.map(k => `<option value="${k}" ${d.facility === k || d.facility === t(k) ? 'selected' : ''}>${t(k)}</option>`).join('')}
    </select>
    <button class="btn lg" style="width:100%;margin-top:16px" onclick="submitRequest()">${t('sendRequest')}</button>
  </div>`;
}

window.applyMotherProblem = raw => {
  const text = String(raw ?? $('#request-description')?.value ?? '').trim();
  if (!S.requestDraft) return;
  if (!text) { toast(t('problemRequired')); return; }
  S.requestDraft.description = text;
  draw();
};

window.setRequestTarget = target => {
  S.requestDraft.description = $('#request-description')?.value || S.requestDraft.description;
  S.requestDraft.target = target;
  S.requestDraft.symptoms = [];
  draw();
};

window.requestNext = step => {
  const d = S.requestDraft;
  if (step === 2) {
    d.description = ($('#request-description')?.value || '').trim();
    if (!d.target || !d.description) { toast(t('problemRequired')); return; }
  }
  if (step === 3 && !d.symptoms.length) {
    if (!window.confirm(t('noSymptomsConfirm'))) return;
  }
  d.step = step;
  draw();
};

window.submitRequest = async () => {
  const m = currentMother(), d = S.requestDraft;
  d.facility = $('#request-facility')?.value || d.facility;
  if (!m || !d.facility) { toast(t('chooseFacility')); return; }
  const inferred = parseSpeech(d.description).signs;
  const signs = [...new Set([...d.symptoms, ...inferred])];
  try {
    const result = await apiRequest('/api/mother/requests', {
      method: 'POST',
      body: JSON.stringify({ target: d.target, description: d.description, symptoms: signs, facility: d.facility })
    });
    m.requests = [...(m.requests || []), result.request];
    S.lastRequestId = result.request.id;
    S.requestDraft = null;
    go('requestSent');
  } catch (error) {
    toast(error.message || t('requestFailed'));
  }
};

function requestSent() {
  const m = currentMother();
  const req = m && (m.requests || []).find(r => r.id === S.lastRequestId);
  if (!m || !req) return `<div class="panel"><p>${t('sessionExpired')}</p><button class="btn" onclick="go('portal')">${t('back')}</button></div>`;
  const phone = m.ashaPhone && /^\+?[0-9\s()-]{8,20}$/.test(m.ashaPhone);
  const elapsed = Date.now() - new Date(req.createdAt).getTime();
  const canCall = elapsed >= 10 * 60 * 60 * 1000 && !req.visitedAt;
  const visitedOnTime = req.visitedAt && new Date(req.visitedAt).getTime() <= new Date(req.createdAt).getTime() + 24 * 60 * 60 * 1000;
  const canComplain = elapsed >= 24 * 60 * 60 * 1000 && !visitedOnTime && !req.complaintAt;
  return `<section class="request-confirmation">
    <span class="confirmation-check">${SVG.checkLg}</span>
    <div class="prompt-row"><h2>${t('requestReceived')}</h2><button class="speak-chip" aria-label="${t('listen')}" onclick="speak(t('requestReceivedBody')+' '+t('followUpBody'))">${SVG.speaker}</button></div>
    <p>${t('requestReceivedBody')}</p>
  </section>
  <div class="panel followup-panel">
    <h3>${t('followUpTitle')}</h3>
    <p>${t('followUpBody')}</p>
    ${req.ashaResponse ? `<p class="worker-response">${t(req.ashaResponse.status === 'on-my-way' ? 'ashaOnWay' : 'ashaWillVisit')}</p>` : ''}
    ${req.visitedAt
      ? `<p class="note">${t('visitRecorded')}</p>`
      : phone && canCall
        ? `<a class="btn n lg call-worker" href="tel:${esc(m.ashaPhone.replace(/[^\d+]/g, ''))}">${SVG.phone} ${t('callAsha')}</a>`
        : `<p class="note">${phone ? t('callAfter10') : t('contactUnavailable')}</p>`}
    ${canComplain
      ? `<button class="btn n lg" style="width:100%;margin-top:10px" onclick="raiseComplaint('${esc(req.id)}')">${t('raiseComplaint')}</button>`
      : req.visitedAt ? `<p class="note">${t('visitRecorded')}</p>` : `<p class="note">${t('complaintAfter24')}</p>`}
  </div>
  <div class="disclaimer-box">${SVG.info}<span>${t('screeningDisclaimer')}</span></div>
  <button class="btn lg" style="width:100%" onclick="go('portal')">${t('backToPortal')}</button>`;
}

window.raiseComplaint = id => {
  const m = currentMother(), req = m && (m.requests || []).find(r => r.id === id);
  const visitedOnTime = req && req.visitedAt && new Date(req.visitedAt).getTime() <= new Date(req.createdAt).getTime() + 24 * 60 * 60 * 1000;
  if (!req || Date.now() - new Date(req.createdAt).getTime() < 24 * 60 * 60 * 1000 || visitedOnTime || req.complaintAt) {
    toast(t('complaintAfter24'));
    return;
  }
  S.complaintDraft = { requestId: id, note: '', submitted: false };
  go('complaint');
};

function complaint() {
  const draft = S.complaintDraft;
  if (!draft || !currentMother()) return `<div class="panel"><p>${t('sessionExpired')}</p><button class="btn" onclick="go('motherLogin')">${t('login')}</button></div>`;
  if (draft.submitted) return `<section class="request-confirmation">
    <span class="confirmation-check">${SVG.checkLg}</span>
    <h2>${t('complaintSaved')}</h2>
    <p>${t('complaintStoredOnly')}</p>
    <button class="btn lg" onclick="go('portal')">${t('backToPortal')}</button>
  </section>`;
  return `<div class="panel">
    <div class="prompt-row"><h2>${t('complaintTitle')}</h2><button class="speak-chip" aria-label="${t('listen')}" onclick="speak(t('complaintTitle')+' '+t('complaintPrompt'))">${SVG.speaker}</button></div>
    <p class="note">${t('complaintPrompt')}</p>
    ${voiceWidget("rec(applyComplaintNote,'complaint-note')", 'complaint-note', t('complaintPlaceholder'), draft.note, 'complaintExample', "applyComplaintNote($('#complaint-note').value)", t('applyText'), false, 'S.complaintDraft.note=this.value')}
    <button class="btn lg" style="width:100%;margin-top:14px" onclick="submitComplaint()">${t('submitComplaint')}</button>
  </div>`;
}

window.applyComplaintNote = raw => {
  const text = String(raw ?? $('#complaint-note')?.value ?? '').trim();
  if (!S.complaintDraft) return;
  if (!text) { toast(t('complaintRequired')); return; }
  S.complaintDraft.note = text;
  draw();
};

window.submitComplaint = async () => {
  const draft = S.complaintDraft;
  draft.note = ($('#complaint-note')?.value || draft.note || '').trim();
  if (!draft.note) { toast(t('complaintRequired')); return; }
  try {
    const result = await apiRequest(`/api/mother/requests/${encodeURIComponent(draft.requestId)}/complaint`, {
      method: 'POST',
      body: JSON.stringify({ note: draft.note })
    });
    const request = (S.user.requests || []).find(item => item.id === draft.requestId);
    if (request) request.complaintAt = result.complaint.createdAt;
    draft.submitted = true;
    draw();
  } catch (error) {
    toast(error.message || t('requestFailed'));
  }
};

window.tog = s => {
  if (S.screen === 'request' && S.requestDraft && S.requestDraft.step === 2) {
    const symptoms = S.requestDraft.target === 'mother' ? ['bleed', 'fever', 'head', 'fits']
      : S.requestDraft.target === 'child' ? ['fever', 'feed', 'breath', 'fits', 'jaun'] : SIGNS;
    if (!symptoms.includes(s)) return;
    const i = S.requestDraft.symptoms.indexOf(s);
    i < 0 ? S.requestDraft.symptoms.push(s) : S.requestDraft.symptoms.splice(i, 1);
    draw();
    return;
  }
  if (S.screen === 'mother') {
    S.vs = S.vs || [];
    const i = S.vs.indexOf(s);
    i < 0 ? S.vs.push(s) : S.vs.splice(i, 1);
    draw();
  }
};

// ---------- ASHA Dashboard ----------
function defaultAddForm() {
  return {
    name: '',
    ashaPhone: '',
    username: '',
    password: '',
    stage: 'postpartum',
    pregnancyMonths: '7',
    pregnancyDays: '0',
    deliveryDays: '1',
    babyMonths: '0',
    babyDays: '1',
    motherCondition: '',
    babyCondition: ''
  };
}

function findMotherById(id) {
  return S.mothers.find(item => String(item.id) === String(id));
}

function openMother(id) {
  const mother = findMotherById(id);
  S.cur = mother ? mother.id : id;
  S.vs = mother && mother.visitDraft && Array.isArray(mother.visitDraft.signs) ? [...mother.visitDraft.signs] : [];
  const pendingRequestId = mother && mother.visitDraft && (mother.requests || []).some(request =>
    request.id === mother.visitDraft.requestId && !request.visitedAt
  ) ? mother.visitDraft.requestId : '';
  S.v = {
    temp: '', wt: '', bp: '', txt: '', motherCondition: '', babyCondition: '', actions: '', recommendation: '', requestId: '',
    ...(mother && mother.visitDraft ? mother.visitDraft : {}),
    requestId: pendingRequestId
  };
  go('mother');
}

window.updateMotherStage = stage => {
  if (S.addForm) S.addForm.stage = stage;
  const pregnant = stage === 'pregnant';
  const pregnancy = $('#pregnancy-fields');
  const postpartum = $('#postpartum-fields');
  if (pregnancy) pregnancy.hidden = !pregnant;
  if (postpartum) postpartum.hidden = pregnant;
};

window.setFilter = f => {
  S.filter = f;
  draw();
};

window.toggleAddForm = () => {
  S.showAdd = !S.showAdd;
  S.addForm = S.showAdd ? (S.addForm || defaultAddForm()) : null;
  draw();
};

window.addMotherRecord = async () => {
  const name = ($('#new-name')?.value || '').trim();
  if (!name) { toast(t('motherName')); return; }
  const phone = ($('#new-asha-phone')?.value || '').trim();
  if (!/^\+?[0-9\s()-]{8,20}$/.test(phone)) { toast(t('validPhone')); return; }
  const stage = $('#new-stage')?.value || 'postpartum';
  const username = ($('#new-username')?.value || '').trim().toLowerCase();
  const password = $('#new-password')?.value || '';
  if (!!username !== !!password) { toast(t('credentialPairRequired')); return; }
  try {
    const result = await apiRequest('/api/asha/mothers', {
      method: 'POST',
      body: JSON.stringify({
        name,
        username,
        password,
        ashaPhone: phone,
        stage,
        pregnancyMonths: $('#pregnancy-months')?.value,
        pregnancyDays: $('#pregnancy-days')?.value,
        deliveryDays: $('#delivery-days')?.value,
        babyMonths: $('#baby-months')?.value,
        babyDays: $('#baby-days')?.value,
        motherCondition: $('#new-mother-condition')?.value,
        babyCondition: $('#new-baby-condition')?.value
      })
    });
    S.createdCredentials = { name, ...result.credentials };
    await loadAshaData();
    S.showAdd = false;
    S.addForm = null;
    draw();
  } catch (error) {
    toast(error.message || t('credentialError'));
  }
};

function filteredMothers() {
  const q = (S.q || '').trim().toLowerCase();
  return [...S.mothers]
    .sort((a, b) => ord[lastTri(a)] - ord[lastTri(b)])
    .filter(m => S.filter === 'all' || lastTri(m) === S.filter)
    .filter(m => !q || m.name.toLowerCase().includes(q) || (m.nameEn && m.nameEn.toLowerCase().includes(q)));
}

function renderMotherCards() {
  const ms = filteredMothers();
  if (!ms.length) return `<div class="empty-state">${t('noMatch')}</div>`;
  return ms.map(m => {
    const tri = lastTri(m);
    const last = m.hist[m.hist.length - 1];
    const signsTxt = last?.signs?.length ? last.signs.map(s => t('s_' + s)).join(', ') : '';
    const extra = [stageSummary(m), m.motherCondition || m.babyCondition || '', last?.temp ? last.temp + '°F' : '', last?.bp || '', signsTxt].filter(Boolean).join(' · ');
    const name = dispName(m);
    const initial = (name || '?').trim().charAt(0);
    return `<div class="patient-card" onclick="openMother('${esc(String(m.id))}')">
      <span class="patient-avatar av-${tri}">${esc(initial)}</span>
      <div class="patient-main">
        <div class="patient-row1">
          <b>${esc(name)}</b>
          <span class="day-pill">${esc(stageSummary(m))}</span>
          ${m.ref ? `<span class="ref-pill">${t('refd')}</span>` : ''}
        </div>
        <div class="patient-sub">${extra ? esc(extra) : t('noVisits')}</div>
      </div>
      <span class="status-pill sp-${tri}">${t(tri)}</span>
    </div>`;
  }).join('');
}

window.onSearchInput = val => {
  S.q = val;
  const el = $('#mother-list');
  if (el) el.innerHTML = renderMotherCards();
};

function asha() {
  const all = S.mothers;
  const cnt = k => all.filter(m => lastTri(m) === k).length;
  const requests = all.flatMap(m => (m.requests || []).map(r => ({ mother: m, request: r })))
    .sort((a, b) => Number(b.request.severity === 'red' && !b.request.visitedAt) - Number(a.request.severity === 'red' && !a.request.visitedAt) || new Date(a.request.createdAt) - new Date(b.request.createdAt));
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const visitedThisMonth = all.filter(m => (m.hist || []).some(visit => {
    if (!visit.createdAt) return false;
    const date = new Date(visit.createdAt);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}` === month;
  })).length;
  const pendingRequests = requests.filter(({ request }) => !request.visitedAt);
  const emergencyMothers = new Set(pendingRequests.filter(({ request }) => request.severity === 'red').map(({ mother }) => mother.username)).size;
  return `<div class="dash-top">
    <h2 class="dash-title">${t('dash')}</h2>
    <div class="dash-actions">
      <button class="btn n sm" onclick="toggleAddForm()">${SVG.plus} ${t('addMother')}</button>
      <button class="btn sm" onclick="go('report')">${SVG.doc} ${t('rep')}</button>
    </div>
  </div>

  <section class="dashboard-metrics" aria-label="${t('ashaDashboardStats')}">
    <article class="metric-card"><b>${visitedThisMonth}</b><span>${t('visitedThisMonth')}</span></article>
    <article class="metric-card"><b>${pendingRequests.length}</b><span>${t('requestedVisits')}</span></article>
    <article class="metric-card metric-urgent"><b>${emergencyMothers}</b><span>${t('emergencyVisits')}</span></article>
    <article class="metric-card"><b>${requests.length}</b><span>${t('problemsReceived')}</span></article>
  </section>

  ${S.showAdd ? (() => {
    const f = S.addForm || (S.addForm = defaultAddForm());
    const pregnant = f.stage === 'pregnant';
    return `<div class="panel" style="border-color:var(--teal-border)">
    <p class="hint">${t('addMother')}</p>
    <div class="profile-form-grid">
      <label class="profile-field"><span>${t('motherName')}</span><input id="new-name" value="${esc(f.name)}" oninput="S.addForm.name=this.value" placeholder="${t('motherNamePh')}" required></label>
      <label class="profile-field"><span>${t('ashaPhone')}</span><input id="new-asha-phone" type="tel" inputmode="tel" value="${esc(f.ashaPhone)}" oninput="S.addForm.ashaPhone=this.value" placeholder="${t('ashaPhonePlaceholder')}" required></label>
      <label class="profile-field"><span>${t('username')}</span><input id="new-username" autocomplete="off" minlength="3" maxlength="48" pattern="[a-zA-Z0-9_-]+" value="${esc(f.username)}" oninput="S.addForm.username=this.value" placeholder="${t('autoGenerateHint')}"></label>
      <label class="profile-field"><span>${t('password')}</span><input id="new-password" type="password" autocomplete="new-password" minlength="8" maxlength="128" value="${esc(f.password)}" oninput="S.addForm.password=this.value" placeholder="${t('autoGenerateHint')}"></label>
      <label class="profile-field"><span>${t('careStage')}</span>
        <select id="new-stage" onchange="updateMotherStage(this.value)">
          <option value="postpartum" ${!pregnant ? 'selected' : ''}>${t('postpartum')}</option>
          <option value="pregnant" ${pregnant ? 'selected' : ''}>${t('pregnant')}</option>
        </select>
      </label>
    </div>
    <div id="pregnancy-fields" class="profile-form-grid" ${pregnant ? '' : 'hidden'}>
      <label class="profile-field"><span>${t('pregnancyMonths')}</span><input id="pregnancy-months" type="number" min="1" max="9" value="${esc(f.pregnancyMonths)}" oninput="S.addForm.pregnancyMonths=this.value"></label>
      <label class="profile-field"><span>${t('pregnancyDays')}</span><input id="pregnancy-days" type="number" min="0" max="30" value="${esc(f.pregnancyDays)}" oninput="S.addForm.pregnancyDays=this.value"></label>
    </div>
    <div id="postpartum-fields" class="profile-form-grid" ${pregnant ? 'hidden' : ''}>
      <label class="profile-field"><span>${t('deliveryDays')}</span><input id="delivery-days" type="number" min="0" max="3650" value="${esc(f.deliveryDays)}" oninput="S.addForm.deliveryDays=this.value"></label>
      <label class="profile-field"><span>${t('babyMonths')}</span><input id="baby-months" type="number" min="0" max="60" value="${esc(f.babyMonths)}" oninput="S.addForm.babyMonths=this.value"></label>
      <label class="profile-field"><span>${t('babyDays')}</span><input id="baby-days" type="number" min="0" max="30" value="${esc(f.babyDays)}" oninput="S.addForm.babyDays=this.value"></label>
    </div>
    <div class="profile-form-grid">
      <label class="profile-field"><span>${t('motherCondition')}</span><textarea id="new-mother-condition" rows="2" oninput="S.addForm.motherCondition=this.value">${esc(f.motherCondition)}</textarea></label>
      <label class="profile-field"><span>${t('babyCondition')}</span><textarea id="new-baby-condition" rows="2" oninput="S.addForm.babyCondition=this.value">${esc(f.babyCondition)}</textarea></label>
    </div>
    <p class="note">${t('credentialSetupHint')}</p>
    <div class="row">
      <button class="btn sm y" onclick="addMotherRecord()">${t('addSave')}</button>
      <button class="btn sm n" onclick="toggleAddForm()">${t('cancel')}</button>
    </div>
  </div>`;
  })() : ''}
  ${S.createdCredentials ? `<div class="credential-card">
    <h3>${t('accountCreated')}</h3>
    <p>${t('shareCredentials')}</p>
    <p><b>${t('name')}:</b> ${esc(S.createdCredentials.name)}<br>
      <b>${t('username')}:</b> <code>${esc(S.createdCredentials.username)}</code><br>
      <b>${t('password')}:</b> <code>${esc(S.createdCredentials.password)}</code></p>
    <button class="btn n sm" onclick="S.createdCredentials=null;draw()">${t('dismiss')}</button>
  </div>` : ''}

  <section class="panel">
    <h3 class="panel-title">${t('incomingRequests')}</h3>
    ${requests.length ? `<div class="request-history">${requests.map(({ mother: m, request: r }) => `
      <article class="request-row ${r.complaintAt ? 'complaint-row' : ''}">
        <div class="request-row-head"><b>${esc(dispName(m))}</b><span class="request-state">${r.complaintAt ? t('complaintRaised') : t('requestReceived')}</span></div>
        <span>${esc(t('target_' + r.target))}: ${esc(r.description)}</span>
        <span>${esc(r.symptoms.map(s => t('s_' + s)).join(', ') || t('noSymptomsListed'))} · ${esc(facilityName(r.facility))}</span>
        <span>${esc(new Date(r.createdAt).toLocaleString(getLocale()))}${r.complaintAt ? ` · ${t('complaintAt')} ${esc(new Date(r.complaintAt).toLocaleString(getLocale()))}` : ''}</span>
        ${r.severity === 'red' ? `<strong class="staff-priority">${t('staffPriority')}</strong>` : ''}
        ${r.ashaResponse ? `<span class="request-state">${t(r.ashaResponse.status === 'on-my-way' ? 'ashaOnWay' : 'ashaWillVisit')}</span>` : ''}
        ${r.visitedAt ? `<span class="request-state">${t('visitRecorded')}: ${esc(new Date(r.visitedAt).toLocaleString(getLocale()))}</span>` : ''}
        <div class="row request-actions">
          <button class="btn sm" onclick="viewRequestDetails('${esc(String(m.id))}','${esc(r.id)}')">${t('viewDetails')}</button>
          ${!r.visitedAt ? `<button class="btn n sm" onclick="respondToRequest('${esc(r.id)}','on-my-way')">${t('ashaOnWayAction')}</button>
          <button class="btn n sm" onclick="respondToRequest('${esc(r.id)}','scheduled')">${t('ashaWillVisitAction')}</button>` : ''}
        </div>
      </article>`).join('')}</div>` : `<p class="note">${t('noRequests')}</p>`}
  </section>

  <div class="filter-grid">
    <button class="kpi-btn ${S.filter === 'all' ? 'active' : ''}" onclick="setFilter('all')">
      <b style="color:var(--teal-dark)">${all.length}</b>
      <span>${t('filterAll')}</span>
    </button>
    <button class="kpi-btn k-red ${S.filter === 'red' ? 'active' : ''}" onclick="setFilter('red')">
      <b style="color:var(--red)">${cnt('red')}</b>
      <span>${t('red')}</span>
    </button>
    <button class="kpi-btn k-yel ${S.filter === 'yel' ? 'active' : ''}" onclick="setFilter('yel')">
      <b style="color:var(--amber)">${cnt('yel')}</b>
      <span>${t('yel')}</span>
    </button>
    <button class="kpi-btn k-grn ${S.filter === 'grn' ? 'active' : ''}" onclick="setFilter('grn')">
      <b style="color:var(--leaf)">${cnt('grn')}</b>
      <span>${t('allSafe')}</span>
    </button>
  </div>

  <div class="search-wrap">
    ${SVG.search}
    <input type="search" value="${esc(S.q)}" placeholder="${t('searchPh')}" oninput="onSearchInput(this.value)">
  </div>

  <div id="mother-list">${renderMotherCards()}</div>`;
}

// ---------- Mother Detail & Unified Speech Visit ----------
window.applyVisitVoice = raw => {
  const txt = (raw ?? $('#vtxt')?.value ?? '').trim();
  if (!txt) { toast(t('voiceFillPh')); return; }
  const p = parseSpeech(txt);
  S.v.txt = txt;
  if (p.temp) S.v.temp = p.temp;
  if (p.wt) S.v.wt = p.wt;
  if (p.bp) S.v.bp = p.bp;
  S.vs = S.vs || [];
  p.signs.forEach(s => !S.vs.includes(s) && S.vs.push(s));
  if (p.emerg && !S.vs.includes('bleed')) S.vs.push('bleed');
  draw();
};

window.viewRequestDetails = (id, requestId) => {
  openMother(id);
  if (requestId) {
    S.v.requestId = requestId;
    draw();
  }
};

window.selectVisitRequest = id => {
  S.v.requestId = id;
  draw();
};

window.respondToRequest = async (id, status) => {
  try {
    await apiRequest(`/api/asha/requests/${encodeURIComponent(id)}/response`, {
      method: 'POST',
      body: JSON.stringify({ status })
    });
    await loadAshaData();
    draw();
    toast('✔ ' + t(status === 'on-my-way' ? 'ashaOnWay' : 'ashaWillVisit'));
  } catch (error) {
    toast(error.message || t('requestFailed'));
  }
};

function mother() {
  const m = findMotherById(S.cur);
  if (!m) return `<div class="panel"><p>${t('noMatch')}</p><button class="btn" onclick="go('asha')">${t('back')}</button></div>`;
  const tri = lastTri(m);
  const name = dispName(m);
  const initial = (name || '?').trim().charAt(0);
  const pendingRequests = (m.requests || []).filter(request => !request.visitedAt);
  const parsedChips = [
    S.v.temp ? `${SVG.temp} ${esc(S.v.temp)}°F` : '',
    S.v.wt ? `${SVG.wt} ${esc(S.v.wt)} ${t('kgUnit')}` : '',
    S.v.bp ? `${SVG.bp} ${esc(S.v.bp)}` : '',
    ...(S.vs || []).map(s => `${t('s_' + s)}`)
  ].filter(Boolean);

  return `<div class="patient-hero">
    <div style="display:flex;align-items:center;gap:12px">
      <span class="patient-avatar av-${tri}">${esc(initial)}</span>
      <div>
        <div class="patient-row1">
          <b>${esc(name)}</b>
          <span class="day-pill">${esc(stageSummary(m))}</span>
          ${m.ref ? `<span class="ref-pill">${t('refd')}</span>` : ''}
        </div>
        <span class="patient-sub">${m.hist.length} ${t('vis')}</span>
      </div>
    </div>
    <span class="status-pill sp-${tri}">${t(tri)}</span>
  </div>

  <div class="panel profile-summary">
    <h3 class="panel-title">${t('currentConditions')}</h3>
    <p><b>${t('motherCondition')}:</b> ${esc(m.motherCondition || t('notRecorded'))}</p>
    ${m.stage !== 'pregnant' ? `<p><b>${t('babyCondition')}:</b> ${esc(m.babyCondition || t('notRecorded'))}</p>` : ''}
    ${m.currentConditionUpdatedAt ? `<p class="note">${t('lastUpdated')}: ${esc(new Date(m.currentConditionUpdatedAt).toLocaleString(getLocale()))}</p>` : ''}
  </div>

  ${(m.requests || []).length ? `<div class="panel">
    <h3 class="panel-title">${t('incomingRequests')}</h3>
    <div class="request-history">${m.requests.slice().reverse().map(r => `<article class="request-row ${r.severity === 'red' ? 'complaint-row' : ''}">
      <div class="request-row-head"><b>${esc(t('target_' + r.target))}</b><span class="request-state">${r.visitedAt ? t('visitRecorded') : r.ashaResponse ? t(r.ashaResponse.status === 'on-my-way' ? 'ashaOnWay' : 'ashaWillVisit') : t('requestReceived')}</span></div>
      <span>${esc(r.description)}</span>
      <span>${esc(r.symptoms.map(s => t('s_' + s)).join(', ') || t('noSymptomsListed'))} · ${esc(facilityName(r.facility))}</span>
      ${r.severity === 'red' ? `<strong class="staff-priority">${t('staffPriority')}</strong>` : ''}
      ${r.complaintAt ? `<span class="request-state">${t('complaintRaised')}: ${esc(new Date(r.complaintAt).toLocaleString(getLocale()))}</span>` : ''}
      <div class="row request-actions">
        <button class="btn sm ${S.v.requestId === r.id ? 'y' : 'n'}" onclick="selectVisitRequest('${esc(r.id)}')">${S.v.requestId === r.id ? t('selectedRequest') : t('linkVisitToRequest')}</button>
        ${!r.visitedAt ? `<button class="btn n sm" onclick="respondToRequest('${esc(r.id)}','on-my-way')">${t('ashaOnWayAction')}</button>
        <button class="btn n sm" onclick="respondToRequest('${esc(r.id)}','scheduled')">${t('ashaWillVisitAction')}</button>` : ''}
      </div>
    </article>`).join('')}</div>
  </div>` : ''}

  <div class="panel">
    <p class="hint">${t('hist')}</p>
    ${m.hist.length ? `<div class="tl">${m.hist.slice().reverse().map(h => `<div class="tl-item">
      <span class="tl-node ${h.tri}"></span>
      <div class="tl-head">
        <span>${esc(fmtDay(h.d))}</span>
        <span class="status-pill sp-${h.tri}">${t(h.tri)}</span>
      </div>
      <div class="tl-body">
        ${h.signs.map(s => t('s_' + s)).join(', ') || t('none')}
        ${h.temp ? ` · ${esc(h.temp)}°F` : ''}${h.bp ? ` · ${esc(h.bp)}` : ''}${h.wt ? ` · ${esc(h.wt)} ${t('kgUnit')}` : ''}
        ${h.motherCondition ? `<p><b>${t('motherCondition')}:</b> ${esc(h.motherCondition)}</p>` : ''}
        ${h.babyCondition ? `<p><b>${t('babyCondition')}:</b> ${esc(h.babyCondition)}</p>` : ''}
        ${h.actions ? `<p><b>${t('actionsTaken')}:</b> ${esc(h.actions)}</p>` : ''}
        ${h.recommendation ? `<p><b>${t('recommendation')}:</b> ${esc(h.recommendation)}</p>` : ''}
      </div>
    </div>`).join('')}</div>` : `<p class="note">${t('noVisits')}</p>`}
  </div>

  <div class="panel">
    <p class="hint">${t('visit')}</p>
    ${m.visitDraft ? `<p class="draft-status">${t('draftSavedAt')} ${esc(new Date(m.visitDraft.updatedAt).toLocaleString(getLocale()))}</p>` : ''}
    ${pendingRequests.length ? `<label class="profile-field visit-request-field"><span>${t('linkVisitToRequest')}</span>
      <select id="visit-request" onchange="S.v.requestId=this.value">
        <option value="">${t('noLinkedRequest')}</option>
        ${pendingRequests.map(request => `<option value="${esc(request.id)}" ${S.v.requestId === request.id ? 'selected' : ''}>${esc(request.description)}</option>`).join('')}
      </select>
    </label>` : ''}
    <p class="note" style="margin-top:0">${t('voiceFillHint')}</p>
    ${voiceWidget("rec(applyVisitVoice,'vtxt')", 'vtxt', t('voiceFillPh'), S.v.txt, 'voiceFillEx', "applyVisitVoice($('#vtxt').value)", t('applyText'), true, 'S.v.txt=this.value')}
    ${parsedChips.length ? `<div class="tags" style="margin-bottom:14px">${parsedChips.map(c => `<span class="tag">${c}</span>`).join('')}</div>` : ''}
    <p class="hint" style="font-size:14.5px;margin-bottom:4px">${t('vitalsTitle')}</p>
    <div class="vitals-grid">
      <div class="vf"><label>${SVG.temp} ${t('temp')}</label><input id="tmp" inputmode="decimal" value="${esc(S.v.temp)}" oninput="S.v.temp=this.value" placeholder="98.6"></div>
      <div class="vf"><label>${SVG.wt} ${t('wt')}</label><input id="wgt" inputmode="decimal" value="${esc(S.v.wt)}" oninput="S.v.wt=this.value" placeholder="52"></div>
      <div class="vf"><label>${SVG.bp} ${t('bp')}</label><input id="bpr" value="${esc(S.v.bp)}" oninput="S.v.bp=this.value" placeholder="120/80"></div>
    </div>
    <div class="visit-notes-grid">
      <label class="profile-field"><span>${t('motherCondition')}</span><textarea id="visit-mother-condition" rows="2" oninput="S.v.motherCondition=this.value">${esc(S.v.motherCondition)}</textarea></label>
      ${m.stage !== 'pregnant' ? `<label class="profile-field"><span>${t('babyCondition')}</span><textarea id="visit-baby-condition" rows="2" oninput="S.v.babyCondition=this.value">${esc(S.v.babyCondition)}</textarea></label>` : ''}
      <label class="profile-field"><span>${t('actionsTaken')}</span><textarea id="visit-actions" rows="2" oninput="S.v.actions=this.value">${esc(S.v.actions)}</textarea></label>
      <label class="profile-field"><span>${t('recommendation')}</span><textarea id="visit-recommendation" rows="2" oninput="S.v.recommendation=this.value">${esc(S.v.recommendation)}</textarea></label>
    </div>
    <p class="hint" style="font-size:14.5px;margin-bottom:8px">${t('signsTitle')}</p>
    <div class="sign-grid" style="margin-bottom:16px">${SIGNS.map(s => signCard(s, (S.vs || []).includes(s))).join('')}</div>
    <div class="row">
      <button class="btn n lg" onclick="saveVisitDraft()">${t('saveDraft')}</button>
      <button class="btn y lg" onclick="saveVisit()">${SVG.checkLg} ${t('save')}</button>
      <button class="btn soft-r lg" onclick="refer()">${t('refer')}</button>
    </div>
  </div>`;
}

function collectVisit(m) {
  const bp = $('#bpr')?.value ?? S.v.bp ?? '';
  return {
    requestId: $('#visit-request')?.value ?? S.v.requestId ?? '',
    d: m.stage === 'pregnant'
      ? stageSummary(m).slice(0, 40)
      : `${t('day')} ${m.deliveryDays ?? m.day ?? ''}`.trim(),
    signs: [...(S.vs || [])],
    tri: triage(S.vs || [], bp),
    txt: $('#vtxt')?.value ?? S.v.txt ?? '',
    temp: $('#tmp')?.value ?? S.v.temp ?? '',
    wt: $('#wgt')?.value ?? S.v.wt ?? '',
    bp,
    motherCondition: $('#visit-mother-condition')?.value ?? S.v.motherCondition ?? '',
    babyCondition: $('#visit-baby-condition')?.value ?? S.v.babyCondition ?? '',
    actions: $('#visit-actions')?.value ?? S.v.actions ?? '',
    recommendation: $('#visit-recommendation')?.value ?? S.v.recommendation ?? ''
  };
}

window.saveVisitDraft = async () => {
  const m = findMotherById(S.cur);
  if (!m) return;
  const draft = collectVisit(m);
  try {
    const result = await apiRequest(`/api/asha/mothers/${encodeURIComponent(m.username)}/visit-draft`, {
      method: 'PUT',
      body: JSON.stringify(draft)
    });
    m.visitDraft = result.visitDraft;
    S.v = { ...draft, updatedAt: result.visitDraft.updatedAt };
    draw();
    toast('✔ ' + t('saveDraft'));
  } catch (error) {
    toast(error.message || t('requestFailed'));
  }
};

window.saveVisit = async () => {
  const m = findMotherById(S.cur);
  if (!m) return;
  const visit = collectVisit(m);
  try {
    await apiRequest(`/api/asha/mothers/${encodeURIComponent(m.username)}/visits`, {
      method: 'POST',
      body: JSON.stringify(visit)
    });
    S.vs = [];
    S.v = { temp: '', wt: '', bp: '', txt: '', motherCondition: '', babyCondition: '', actions: '', recommendation: '', requestId: '' };
    await loadAshaData();
    toast('✔ ' + t('save'));
    go('asha');
  } catch (error) {
    toast(error.message || t('requestFailed'));
  }
};

window.refer = async () => {
  const mother = findMotherById(S.cur);
  if (!mother) return;
  try {
    await apiRequest(`/api/asha/mothers/${encodeURIComponent(mother.username)}/refer`, { method: 'POST' });
    await loadAshaData();
    toast('✔ ' + t('refd'));
    go('asha');
  } catch (error) {
    toast(error.message || t('requestFailed'));
  }
};

// ---------- Monthly Report ----------
function rows() {
  return S.mothers.map(m => ({
    n: dispName(m),
    d: stageSummary(m),
    v: m.hist.length,
    s: [...new Set(m.hist.flatMap(h => h.signs))].map(x => t('s_' + x)).join(', ') || t('none'),
    tri: lastTri(m),
    st: t(lastTri(m)) + (m.ref ? ' (' + t('refd') + ')' : '')
  }));
}

function report() {
  const r = rows(), mo = new Date().toLocaleDateString(getLocale(), { month: 'long', year: 'numeric' });
  return `<div class="panel">
    <div class="panel-head">
      <div class="report-brand">
        <span class="report-logo"><img src="/assets/logo.png" alt="${t('appName')}"></span>
        <div>
          <h2 style="margin:0 0 4px;font-size:21px">${t('rtitle')}</h2>
          <p class="note" style="margin:0">${mo} · ${t('ashaId')} · ${r.length} ${t('name')}</p>
        </div>
      </div>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>${t('name')}</th><th>${t('day')}</th><th>${t('vis')}</th><th>${t('signs')}</th><th>${t('stat')}</th></tr></thead>
        <tbody>${r.map(x => `<tr>
          <td><b>${esc(x.n)}</b></td>
          <td>${esc(x.d)}</td>
          <td>${x.v}</td>
          <td>${esc(x.s)}</td>
          <td><span class="status-pill sp-${x.tri}">${esc(x.st)}</span></td>
        </tr>`).join('')}</tbody>
      </table>
    </div>
    <div class="row noprint" style="margin-top:16px">
      <button class="btn" onclick="print()">${SVG.print} ${t('print')}</button>
      <button class="btn y" onclick="csv()">${SVG.dl} ${t('csv')}</button>
    </div>
  </div>
  <div class="disclaimer-box">${SVG.info}<span>${t('note')}</span></div>`;
}

window.csv = () => {
  const safeCell = v => {
    const s = String(v ?? '');
    return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  };
  const h = [t('name'), t('day'), t('vis'), t('signs'), t('stat')], q = v => '"' + safeCell(v).replace(/"/g, '""') + '"';
  const txt = '\ufeff' + [h, ...rows().map(x => [x.n, x.d, x.v, x.s, x.st])].map(r => r.map(q).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `asha-report-${S.lang}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

async function refreshMotherRequests() {
  if (!S.user || S.user.role !== 'mother') return;
  const result = await apiRequest('/api/mother/requests');
  const previous = new Map((S.user.requests || []).map(request => [request.id, request.ashaResponse && request.ashaResponse.sentAt]));
  const notified = result.requests.find(request =>
    request.ashaResponse && request.ashaResponse.sentAt !== previous.get(request.id)
  );
  const changed = JSON.stringify(S.user.requests || []) !== JSON.stringify(result.requests);
  S.user.requests = result.requests;
  if (notified) {
    toast(t(notified.ashaResponse.status === 'on-my-way' ? 'ashaOnWay' : 'ashaWillVisit'));
  }
  if (changed && ['portal', 'requestSent'].includes(S.screen)) draw();
}

async function restoreSession() {
  try {
    const result = await apiRequest('/api/auth/session');
    S.user = result.user;
    if (S.user.role === 'asha') await loadAshaData();
    go(S.user.role === 'mother' ? 'portal' : 'asha');
  } catch (error) {
    if (error.status !== 401) toast(error.message || t('requestFailed'));
    draw();
  }
}

let lastMotherRefreshError = 0;
setInterval(() => {
  refreshMotherRequests().catch(error => {
    if (error.status === 401) {
      S.user = null;
      S.requestDraft = null;
      S.complaintDraft = null;
      S.lastRequestId = null;
      toast(t('sessionExpired'));
      go('motherLogin');
      return;
    }
    if (Date.now() - lastMotherRefreshError > 60000) {
      toast(error.message || t('requestFailed'));
      lastMotherRefreshError = Date.now();
    }
  });
}, 15000);

fetch('/api/health').then(r => r.json()).then(j => { S.hasServerStt = !!j.stt; S.hasServerTts = !!j.tts; draw(); }).catch(() => { S.hasServerStt = false; });
draw();
restoreSession();
