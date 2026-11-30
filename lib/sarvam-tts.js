// Sarvam AI text-to-speech (Bulbul). Used by the /api/tts route and by scripts/generate-audio.js.
// Docs: https://docs.sarvam.ai/api/getting-started/models/bulbul
async function synthesize(text, lang = 'kn', opts = {}) {
  const key = opts.key || process.env.SARVAM_API_KEY;
  if (!key) throw Object.assign(new Error('SARVAM_API_KEY not set'), { status: 501 });
  const base = opts.base || process.env.SARVAM_BASE_URL || 'https://api.sarvam.ai';
  const body = {
    text,
    target_language_code: lang === 'en' ? 'en-IN' : 'kn-IN',
    model: process.env.SARVAM_TTS_MODEL || 'bulbul:v3',
    speaker: process.env.SARVAM_TTS_SPEAKER || 'priya',
    output_audio_codec: 'mp3',
    speech_sample_rate: 24000
  };
  const r = await fetch(base + '/text-to-speech', {
    method: 'POST',
    headers: { 'api-subscription-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.message || j.message || `Sarvam TTS HTTP ${r.status}`);
  const b64 = Array.isArray(j.audios) ? j.audios[0] : j.audio;
  if (!b64) throw new Error('Sarvam TTS returned no audio: ' + JSON.stringify(j).slice(0, 200));
  return { base64: b64, mime: 'audio/mpeg' };
}
module.exports = { synthesize };
