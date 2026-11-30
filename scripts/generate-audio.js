// One-time helper: pre-records every spoken Kannada prompt with Sarvam Bulbul so the app sounds natural
// for everyone, even with no API key. Run once, then commit assets/audio/.
//   1) put SARVAM_API_KEY in .env     2) node scripts/generate-audio.js   (add --lang both, or --force)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.join(__dirname, '..');

try { // tiny .env loader (same as server.js)
  const envPath = path.join(root, '.env');
  if (fs.existsSync(envPath)) for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
} catch {}

const { synthesize } = require('../lib/sarvam-tts');
const code = fs.readFileSync(path.join(root, 'i18n.js'), 'utf8') + '\n;module.exports={STRINGS};';
const mod = { exports: {} };
new Function('module', 'exports', code)(mod, mod.exports);
const { STRINGS } = mod.exports;

const args = process.argv.slice(2);
const force = args.includes('--force');
const li = args.indexOf('--lang');
const langArg = li >= 0 ? args[li + 1] : 'kn';
const langs = langArg === 'both' ? ['kn', 'en'] : [langArg];

// Exactly the strings app.js passes to speak()
function phrases(lang) {
  const S = STRINGS[lang];
  return [...new Set([
    S.whoNeedsHelp,
    S.symptomsTitle + ' ' + S.symptomsHint,
    S.facilityTitle + ' ' + S.facilityHint,
    S.requestReceivedBody + ' ' + S.followUpBody,
    S.complaintTitle + ' ' + S.complaintPrompt
  ])];
}

(async () => {
  const dir = path.join(root, 'assets', 'audio');
  const manPath = path.join(dir, 'manifest.json');
  fs.mkdirSync(dir, { recursive: true });
  const manifest = fs.existsSync(manPath) ? JSON.parse(fs.readFileSync(manPath, 'utf8')) : {};
  for (const lang of langs) {
    manifest[lang] = manifest[lang] || {};
    const list = phrases(lang);
    for (const old of Object.keys(manifest[lang])) { // drop clips for prompts that no longer exist
      if (!list.includes(old)) {
        try { fs.unlinkSync(path.join(dir, manifest[lang][old])); } catch {}
        delete manifest[lang][old];
      }
    }
    let n = 0;
    for (const text of list) {
      n++;
      const file = `${lang}-${crypto.createHash('sha1').update(text).digest('hex').slice(0, 10)}.mp3`;
      if (!force && manifest[lang][text] && fs.existsSync(path.join(dir, file))) { console.log(`[${lang} ${n}/${list.length}] have it`); continue; }
      const out = await synthesize(text, lang);
      fs.writeFileSync(path.join(dir, file), Buffer.from(out.base64, 'base64'));
      manifest[lang][text] = file;
      fs.writeFileSync(manPath, JSON.stringify(manifest, null, 2));
      console.log(`[${lang} ${n}/${list.length}] ${file}  ${text.slice(0, 40)}`);
    }
  }
  console.log('Done. Commit assets/audio/ (mp3 files + manifest.json).');
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
