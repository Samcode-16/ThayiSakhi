// Bilingual (Kannada + English) UI strings, symptom regexes, and natural-speech parser (symptoms + vitals)
const LOCALES = { kn: 'kn-IN', en: 'en-IN' };
const SIGNS = ['bleed', 'fever', 'head', 'feed', 'breath', 'fits', 'jaun'];
const ICON = { bleed: '🩸', fever: '🌡️', head: '🤕', feed: '🍼', breath: '😮‍💨', fits: '⚡', jaun: '💛' };
const RED = ['bleed', 'head', 'feed', 'breath', 'fits'];

const KW = {
  bleed: /ರಕ್ತಸ್ರಾವ|ರಕ್ತ\s*(?:ಹೋಗ|ಬರ್|ಬೀಳ|ಸುರಿ|ಜಾಸ್ತಿ|ಹೆಚ್ಚು)|ರಕ್ತ(?!ದೊತ್ತಡ)|ಬ್ಲೀಡಿಂಗ್|ಬ್ಲೀಡ್|ಮೈಲಿಗೆ|bleed(?:ing)?|blood(?!\s*pressure)|hemorrhage|rakta(?:srava)?/i,
  fever: /ಜ್ವರ|ಫೀವರ್|ಮೈ\s*(ಕಾಯ|ಬಿಸಿ)|ಬಿಸಿ\s*ಇದೆ|ತಾಪ|ಚಳಿ\s*ಜ್ವರ|fever|high\s*temp|chills|jwara|jvara|bisiyagide/i,
  head: /ತಲೆ\s*(ನೋವು|ಸಿಡಿತ|ಸುತ್ತು|ತಿರುಗ)|ಕಣ್ಣು\s*(ಮಂಜು|ಕತ್ತಲೆ|ತಿರುಗ)|ಮಂಜಾಗ|ತಲೆನೋವು|head\s*ache|headache|blur(?:red)?\s*(?:vision)?|dizz(?:y|iness)|tale\s*novu|tale\s*suttu|kannu\s*manju/i,
  feed: /(?:ಎದೆ\s*|ಮೊಲೆ\s*)?ಹಾಲು\s*(?:ಕುಡಿತಿಲ್ಲ|ಕುಡಿಯುತ್ತಿಲ್ಲ|ಕುಡಿಯಲ್ಲ|ಕುಡೀತಿಲ್ಲ|ಕುಡಿತಾ\s*ಇಲ್ಲ|ಕುಡಿಯೋದಿಲ್ಲ|ಕುಡಿಯುವುದಿಲ್ಲ|ಕುಡಿಲಿಲ್ಲ|ಕುಡೀಲಿಲ್ಲ|ಸೇರುತ್ತಿಲ್ಲ|ಸೇರ್ತಿಲ್ಲ|ಬಿಟ್ಟಿದೆ|ಬಿಟ್ಟಿದ್ದಾಳೆ|ಬಿಟ್ಟಿದ್ದಾನೆ|ಬರುತ್ತಿಲ್ಲ|ಬರ್ತಿಲ್ಲ)|ಮಗು\s*(?:ಹಾಲು\s*)?ಕುಡಿ(?:ತಿಲ್ಲ|ಯುತ್ತಿಲ್ಲ|ಯಲ್ಲ|ತಾ\s*ಇಲ್ಲ)|ಹಾಲು\s*ಕುಡಿಯದೇ|(?:baby\s*(?:is\s*)?)?(?:not|no|refus(?:ing|es)?|stop(?:ped)?)\s*(?:feeding|breastfeeding|drinking|milk)|haalu\s*kudi(?:tilla|yuttilla|yalla)/i,
  breath: /ಉಸಿರಾಟ|ಉಸಿರು\s*(?:ಕಟ್ಟ|ತೊಂದರೆ|ಕಷ್ಟ|ವೇಗ|ಜೋರು|ನಿಂತ)|ಉಸಿರು|ದಮ್ಮು|ಉಬ್ಬಸ|ಆಯಾಸ|breath(?:ing|less)?|fast\s*breath|shortness\s*of\s*breath|usiraata|usirata|usiru|dammu/i,
  fits: /ಸೆಳೆತ|ಮೂರ್ಛೆ|ಕಂಪನ|ನಡುಕ|ಬಿದ್ದು\s*ಹೋಗ|ಜೋಳ|fits|seizure|convuls(?:ion)?|seleta|moorche/i,
  jaun: /ಹಳದಿ|ಕಾಮಾಲೆ|ಕಾಮಲೆ|ಮೈ\s*ಹಳದಿ|ಕಣ್ಣು\s*ಹಳದಿ|ಚರ್ಮ\s*ಹಳದಿ|yellow(?:ish)?|jaundice|haladi|kamale/i
};

const EMERG = /ಪ್ರಜ್ಞೆ\s*(?:ಇಲ್ಲ|ತಪ್ಪಿ|ಹೋಯ್ತು|ಹೋಗಿದೆ)|ಎಚ್ಚರ\s*(?:ಇಲ್ಲ|ತಪ್ಪಿ)|ಮಾತಾಡ್ತಿಲ್ಲ|ಮಾತನಾಡುತ್ತಿಲ್ಲ|ಅಲುಗಾಡ್ತಿಲ್ಲ|ಸಾಯುತ್ತಿ|unconscious|faint(?:ed|ing)?|not\s*responding|pragne\s*illa/i;

const KN_DIG = {
  'ಸೊನ್ನೆ': '0', 'ಒಂದು': '1', 'ಎರಡು': '2', 'ಮೂರು': '3', 'ನಾಲ್ಕು': '4',
  'ಐದು': '5', 'ಆರು': '6', 'ಏಳು': '7', 'ಎಂಟು': '8', 'ಒಂಬತ್ತು': '9'
};

// Normalize Kannada numerals, spoken single digits, decimal words, and "by" separators for parsing
function normNumbers(text) {
  return (text || '')
    .replace(/[೦-೯]/g, c => String(c.charCodeAt(0) - 0xCE6))
    .replace(/(?:^|\s)(ಸೊನ್ನೆ|ಒಂದು|ಎರಡು|ಮೂರು|ನಾಲ್ಕು|ಐದು|ಆರು|ಏಳು|ಎಂಟು|ಒಂಬತ್ತು)(?=\s|$|[.,/])/g, (_, w) => ' ' + KN_DIG[w])
    .replace(/\s*(?:ಪಾಯಿಂಟ್|ಬಿಂದು|ದಶಮಾಂಶ|point)\s*/gi, '.')
    .replace(/\s*(?:ಬೈ|by|over)\s*/gi, '/')
    .replace(/(\d)\s*\.\s*(\d)/g, '$1.$2')
    .replace(/(\d)\s*\/\s*(\d)/g, '$1/$2');
}

// Parse any natural spoken Kannada or English sentence into symptoms + vitals automatically
function parseSpeech(raw) {
  const text = (raw || '').trim();
  const n = normNumbers(text);
  const signs = SIGNS.filter(s => KW[s].test(text));
  const emerg = EMERG.test(text);

  // Blood pressure: e.g. "ಬಿಪಿ 120/80", "bp 130/80", "120/80"
  let bp = '';
  const bpExplicit = n.match(/(?:ಬಿಪಿ|ಬಿ\.?ಪಿ\.?|ರಕ್ತದೊತ್ತಡ|ಪ್ರೆಶರ್|bp|blood\s*pressure)[^0-9]{0,18}(\d{2,3})\s*(?:\/|\s+|ಮತ್ತು\s+|to\s+)\s*(\d{2,3})/i)
    || n.match(/\b(9\d|1\d\d|2\d\d)\s*\/\s*([4-9]\d|1[0-3]\d)\b/);
  if (bpExplicit) {
    const sys = Number(bpExplicit[1]), dia = Number(bpExplicit[2]);
    if (sys >= 70 && sys <= 240 && dia >= 40 && dia <= 150) bp = `${sys}/${dia}`;
  }

  // Temperature (°F): explicit keyword (before or after) or natural body-temp range (94.0–108.0 °F)
  let temp = '';
  const tempExplicit = n.match(/(?:ಜ್ವರ|ಫೀವರ್|ತಾಪ|ಟೆಂಪರೇಚರ್|ಡಿಗ್ರಿ|temp(?:erature)?|fever)[^0-9]{0,18}(\d{2,3}(?:\.\d{1,2})?)/i)
    || n.match(/(\d{2,3}(?:\.\d{1,2})?)\s*(?:ಡಿಗ್ರಿ|°?\s*[fc]|deg(?:rees?)?|fever|temp|ಜ್ವರ|ತಾಪ)/i);
  if (tempExplicit) {
    const val = Number(tempExplicit[1]);
    if (val >= 94 && val <= 108) temp = String(val);
    else if (val >= 34 && val <= 43) temp = (val * 9 / 5 + 32).toFixed(1);
  }
  if (!temp) {
    const bareTemp = n.match(/\b(9[5-9](?:\.\d)?|10[0-7](?:\.\d)?)\b/);
    if (bareTemp && (!bp || !bp.includes(bareTemp[1]))) temp = bareTemp[1];
  }
  if (temp && Number(temp) >= 99.5 && !signs.includes('fever')) signs.push('fever');
  if (temp && Number(temp) < 99.5) {
    const withoutTempReading = n.replace(/(?:ಜ್ವರ|ತಾಪ|ಟೆಂಪರೇಚರ್|temp(?:erature)?|fever)[^0-9]{0,18}\d{2,3}(?:\.\d{1,2})?/gi, '');
    if (!KW.fever.test(withoutTempReading)) {
      const idx = signs.indexOf('fever');
      if (idx >= 0) signs.splice(idx, 1);
    }
  }

  // Weight (kg): explicit keyword match
  let wt = '';
  const wtMatch = n.match(/(?:ತೂಕ|ವೆಯ್ಟ್|ಬರು|weight|wt)[^0-9]{0,16}(\d{1,3}(?:\.\d{1,2})?)/i)
    || n.match(/(\d{1,3}(?:\.\d{1,2})?)\s*(?:ಕೆಜಿ|ಕಿಲೋ|kg|kgs)/i);
  if (wtMatch) {
    const val = Number(wtMatch[1]);
    if (val >= 1.5 && val <= 150) wt = String(val);
  }

  return { text, signs, emerg, temp, wt, bp };
}

const STRINGS = {
  kn: {
    appName: 'ತಾಯಿಸಖಿ',
    docTitle: 'ತಾಯಿಸಖಿ · ತಾಯಿ ಮತ್ತು ಮಗುವಿನ ಆರೈಕೆ',
    langName: 'ಕನ್ನಡ',
    heroAlt: 'ಆಶಾ ಕಾರ್ಯಕರ್ತೆ ಮತ್ತು ತಾಯಿ-ಮಗು',
    tag: 'ತಾಯಿ ಮತ್ತು ಮಗುವಿನ ಆರೈಕೆ ಸಂಗಾತಿ',
    mom: 'ನಾನು ತಾಯಿ',
    momSub: 'ನಿಮ್ಮ ಆರೋಗ್ಯದ ಬಗ್ಗೆ ಸಹಜವಾಗಿ ಮಾತನಾಡಿ',
    asha: 'ನಾನು ಆಶಾ ಕಾರ್ಯಕರ್ತೆ',
    ashaSub: 'ತಾಯಂದಿರ ಪಟ್ಟಿ, ಭೇಟಿ ದಾಖಲೆ ಮತ್ತು ವರದಿ',
    speak: 'ಮೈಕ್ ಒತ್ತಿ ಸಹಜವಾಗಿ ಮಾತನಾಡಿ',
    rec: 'ಆಲಿಸುತ್ತಿದ್ದೇನೆ… ಮುಗಿದಾಗ ಒತ್ತಿ',
    busy: 'ಕನ್ನಡ ಧ್ವನಿ ಅರ್ಥೈಸಲಾಗುತ್ತಿದೆ…',
    hello: 'ನಮಸ್ಕಾರ! ಇವತ್ತು ನಿಮಗೆ ಮತ್ತು ಮಗುವಿಗೆ ಹೇಗಿದೆ? ಏನಾದರೂ ತೊಂದರೆ ಇದೆಯಾ?',
    yes: 'ಹೌದು',
    no: 'ಇಲ್ಲ',
    heard: 'ನೀವು ಹೇಳಿದ್ದು',
    parsed: 'ಸ್ವಯಂಚಾಲಿತವಾಗಿ ಗುರುತಿಸಿದ್ದು',
    ok: 'ಇದು ಸರಿಯಾಗಿದೆಯಾ?',
    none: 'ಅಪಾಯದ ಲಕ್ಷಣ ಕಂಡುಬಂದಿಲ್ಲ',
    red: 'ತುರ್ತು ಎಚ್ಚರಿಕೆ',
    yel: 'ಆಶಾ ಭೇಟಿ ಬೇಕು',
    grn: 'ಎಲ್ಲಾ ಕ್ಷೇಮವಾಗಿದೆ',
    redM: 'ಇದು ಗಂಭೀರವಾಗಿರಬಹುದು. ಆಶಾ ಅವರಿಗೆ ತಿಳಿಸಲಾಗಿದೆ. ತಕ್ಷಣ 108ಕ್ಕೆ ಕರೆ ಮಾಡಿ.',
    yelM: '24 ಗಂಟೆಯೊಳಗೆ ಆಶಾ ಕಾರ್ಯಕರ್ತೆ ಮನೆಗೆ ಭೇಟಿ ನೀಡುತ್ತಾರೆ.',
    grnM: 'ನೀವು ಮತ್ತು ಮಗು ಕ್ಷೇಮವಾಗಿದ್ದೀರಿ. ಎದೆಹಾಲು ಕೊಡುವುದನ್ನು ಮುಂದುವರಿಸಿ.',
    note: 'ಆರೋಗ್ಯ ಕಾರ್ಯಕರ್ತರು ಖುದ್ದಾಗಿ ಪರೀಕ್ಷಿಸುತ್ತಾರೆ. ಇದು ವೈದ್ಯಕೀಯ ರೋಗ ನಿರ್ಣಯ ಅಲ್ಲ.',
    back: 'ಹಿಂದೆ',
    rep: 'ಮಾಸಿಕ ವರದಿ',
    name: 'ತಾಯಿ',
    day: 'ದಿನ',
    vis: 'ಭೇಟಿಗಳು',
    signs: 'ಅಪಾಯದ ಲಕ್ಷಣಗಳು',
    stat: 'ಸ್ಥಿತಿ',
    print: 'ಮುದ್ರಿಸಿ / PDF',
    csv: 'CSV ಡೌನ್‌ಲೋಡ್',
    visit: 'ಹೊಸ ಭೇಟಿ ದಾಖಲಿಸಿ',
    voiceFillTitle: 'ಸಾಮಾನ್ಯ ಧ್ವನಿ ದಾಖಲೆ',
    voiceFillHint: 'ಒಮ್ಮೆ ಮಾತನಾಡಿ — ಜ್ವರ, ತೂಕ, ಬಿಪಿ ಮತ್ತು ಲಕ್ಷಣಗಳು ತಾನಾಗಿಯೇ ತುಂಬುತ್ತವೆ',
    voiceFillPh: 'ಉದಾ: ಜ್ವರ 101.2 ಇದೆ, ತೂಕ 52 ಕೆಜಿ, ಬಿಪಿ 130/80, ತಲೆನೋವು ಇದೆ',
    voiceFillEx: 'ಜ್ವರ 101.2 ಇದೆ, ತೂಕ 52 ಕೆಜಿ, ಬಿಪಿ 130/80, ತಲೆನೋವು ಇದೆ',
    voiceFillDemo: 'ಉದಾ ವಾಕ್ಯ',
    applyText: 'ಪಠ್ಯ ಅನ್ವಯಿಸಿ',
    temp: 'ಜ್ವರ °F',
    wt: 'ತೂಕ ಕೆಜಿ',
    bp: 'ರಕ್ತದೊತ್ತಡ (BP)',
    kgUnit: 'ಕೆಜಿ',
    notes: 'ಟಿಪ್ಪಣಿ',
    save: 'ಭೇಟಿ ಉಳಿಸಿ',
    rtitle: 'ಆಶಾ ಮಾಸಿಕ ವರದಿ',
    refer: 'PHCಗೆ ರೆಫರ್ ಮಾಡಿ',
    refd: 'ರೆಫರ್ ಆಗಿದೆ',
    noasr: 'ಸ್ಪಷ್ಟವಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಮಾತನಾಡಿ ಅಥವಾ ಕೆಳಗಿನ ಚಿತ್ರ ಒತ್ತಿ.',
    type: 'ಅಥವಾ ಕನ್ನಡದಲ್ಲಿ ಇಲ್ಲಿ ಬರೆಯಿರಿ…',
    demo: 'ಮಾದರಿ ವಾಕ್ಯ',
    ask: 'ನಿಮಗೆ ಅಥವಾ ಮಗುವಿಗೆ ಈ ತೊಂದರೆ ಇದೆಯಾ?',
    hist: 'ಹಿಂದಿನ ಭೇಟಿಗಳು',
    dash: 'ನನ್ನ ತಾಯಂದಿರು',
    pics: 'ಮಾತನಾಡಲು ಕಷ್ಟವಾದರೆ ಲಕ್ಷಣಗಳ ಚಿತ್ರ ಒತ್ತಿ',
    consent: 'ನಿಮ್ಮ ಧ್ವನಿ ನಿಮ್ಮ ಆರೈಕೆಗೆ ಮಾತ್ರ ಬಳಕೆಯಾಗುತ್ತದೆ.',
    s_bleed: 'ಹೆಚ್ಚು ರಕ್ತಸ್ರಾವ',
    s_fever: 'ಜ್ವರ',
    s_head: 'ತಲೆನೋವು / ಕಣ್ಣು ಮಂಜು',
    s_feed: 'ಮಗು ಹಾಲು ಕುಡಿತಿಲ್ಲ',
    s_breath: 'ಉಸಿರಾಟ ವೇಗ',
    s_fits: 'ಸೆಳೆತ',
    s_jaun: 'ಮಗುವಿನ ಚರ್ಮ ಹಳದಿ',
    next: 'ಮುಂದುವರಿಸಿ',
    demoT: 'ಹೊಟ್ಟೆ ನೋವು ಇದೆ, ಜ್ವರ 101.2 ಇದೆ, ಮಗು ಹಾಲು ಕುಡಿಯುತ್ತಿಲ್ಲ',
    micBlocked: 'ಮೈಕ್ ಅನುಮತಿ ಸಿಗಲಿಲ್ಲ — ಟೈಪ್ ಮಾಡಿ ಅಥವಾ ಚಿತ್ರ ಒತ್ತಿ',
    browserVoice: 'ಬ್ರೌಸರ್ ಕನ್ನಡ ಧ್ವನಿ ಬಳಸಲಾಗುತ್ತಿದೆ',
    ashaId: 'ಆಶಾ-1',
    call108: '108 ತುರ್ತು ಕರೆ',
    engSarvam: 'Sarvam AI',
    engBrowser: 'ಬ್ರೌಸರ್ ಧ್ವನಿ',
    step1: 'ಹೇಳಿ',
    step2: 'ಪರಿಶೀಲಿಸಿ',
    step3: 'ಸಲಹೆ',
    careBadge: 'ತಾಯಿ-ಮಗು ಆರೈಕೆ',
    heroTitle: 'ತಾಯಿ ಮತ್ತು ಮಗುವಿನ ಸುರಕ್ಷಿತ ಆರೈಕೆ',
    heroSub: 'ಸಹಜ ಧ್ವನಿಯಲ್ಲಿ ಆರೋಗ್ಯ ತಪಾಸಣೆ ಮತ್ತು ಆಶಾ ಮಾರ್ಗದರ್ಶನ',
    filterAll: 'ಎಲ್ಲಾ',
    searchPh: 'ತಾಯಿಯ ಹೆಸರು ಹುಡುಕಿ…',
    addMother: 'ಹೊಸ ತಾಯಿ',
    motherName: 'ತಾಯಿಯ ಹೆಸರು',
    motherNamePh: 'ಉದಾ: ಕಾವ್ಯ',
    postpartumDay: 'ಹೆರಿಗೆಯ ನಂತರದ ದಿನ',
    addSave: 'ಸೇರಿಸಿ',
    cancel: 'ರದ್ದು',
    noMatch: 'ಹೊಂದಾಣಿಕೆಯಾಗುವ ದಾಖಲೆ ಕಂಡುಬಂದಿಲ್ಲ',
    noVisits: 'ಇನ್ನೂ ಭೇಟಿ ದಾಖಲಾಗಿಲ್ಲ',
    vitalsTitle: 'ಪ್ರಮುಖ ಆರೋಗ್ಯ ಮಾಪನಗಳು',
    signsTitle: 'ಅಪಾಯದ ಲಕ್ಷಣಗಳು ಗುರುತಿಸಿ',
    totalMothers: 'ಒಟ್ಟು ತಾಯಂದಿರು',
    needVisit: 'ಭೇಟಿ / ತುರ್ತು',
    allSafe: 'ಕ್ಷೇಮ',
    newVisitBtn: 'ಭೇಟಿ ದಾಖಲಿಸಿ',
    voiceTip: 'ಕನ್ನಡದಲ್ಲಿ ಮಾತನಾಡಿ ಅಥವಾ ಕೆಳಗೆ ಟೈಪ್ ಮಾಡಿ',
    stopRec: 'ಮುಗಿಸಲು ಒತ್ತಿ',
    listen: 'ಕೇಳಿ',
    feat1T: 'ಸಹಜ ಧ್ವನಿ ತಪಾಸಣೆ',
    feat1S: 'ಕನ್ನಡ ಮತ್ತು ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಸುಲಭವಾಗಿ ಮಾತನಾಡಿ',
    feat2T: 'ತ್ವರಿತ ಅಪಾಯ ಪತ್ತೆ',
    feat2S: 'ಕೆಂಪು · ಹಳದಿ · ಹಸಿರು ಎಚ್ಚರಿಕೆ ಮಾರ್ಗದರ್ಶನ',
    feat3T: 'ಆಶಾ ವರದಿ ಮತ್ತು ಸಿಂಕ್',
    feat3S: 'ಭೇಟಿ ದಾಖಲೆ, PDF ಮತ್ತು CSV ರಫ್ತು',
    chooseRole: 'ನಿಮ್ಮ ಆಯ್ಕೆ ಒತ್ತಿ',
    momCta: 'ಪ್ರಾರಂಭಿಸಿ',
    ashaCta: 'ತೆರೆಯಿರಿ',
    momQuick: 'ಧ್ವನಿ ತಪಾಸಣೆ'
  },
  en: {
    appName: 'ThayiSakhi',
    docTitle: 'ThayiSakhi · Maternal & Infant Care',
    langName: 'English',
    heroAlt: 'ASHA health worker caring for mother and baby',
    tag: 'Maternal & Infant Care Companion',
    mom: 'I am a Mother',
    momSub: 'Speak naturally about your health & baby',
    asha: 'I am an ASHA Worker',
    ashaSub: 'Mother roster, visit logs & monthly reports',
    speak: 'Tap mic and speak naturally',
    rec: 'Listening… tap to finish',
    busy: 'Understanding your voice…',
    hello: 'Namaskara! How are you and your baby feeling today? Any discomfort?',
    yes: 'Yes',
    no: 'No',
    heard: 'What you said',
    parsed: 'Automatically detected',
    ok: 'Is this accurate?',
    none: 'No danger signs detected',
    red: 'Emergency Alert',
    yel: 'ASHA Visit Needed',
    grn: 'All Well',
    redM: 'This may be serious. Your ASHA worker has been alerted. Please call 108 immediately.',
    yelM: 'An ASHA worker will visit your home within 24 hours for follow-up.',
    grnM: 'You and your baby are doing well. Continue regular breastfeeding and rest.',
    note: 'A healthcare worker will examine in person. This is a screening aid, not a medical diagnosis.',
    back: 'Back',
    rep: 'Monthly Report',
    name: 'Mother',
    day: 'Day',
    vis: 'Visits',
    signs: 'Danger Signs',
    stat: 'Status',
    print: 'Print / PDF',
    csv: 'Download CSV',
    visit: 'Record New Visit',
    voiceFillTitle: 'Smart Voice Entry',
    voiceFillHint: 'Speak once — fever, weight, BP, and symptoms fill automatically',
    voiceFillPh: 'e.g. Fever 101.2, weight 52 kg, BP 130/80, headache',
    voiceFillEx: 'Fever 101.2, weight 52 kg, BP 130/80, headache',
    voiceFillDemo: 'Sample Note',
    applyText: 'Apply Text',
    temp: 'Temp °F',
    wt: 'Weight kg',
    bp: 'Blood Pressure',
    kgUnit: 'kg',
    notes: 'Notes',
    save: 'Save Visit',
    rtitle: 'ASHA Monthly Report',
    refer: 'Refer to PHC',
    refd: 'Referred',
    noasr: 'Could not hear clearly. Please speak again or tap the symptom cards below.',
    type: 'Or type here in English or Kannada…',
    demo: 'Sample Phrase',
    ask: 'Are you or the baby having this symptom?',
    hist: 'Past Visits',
    dash: 'My Mothers',
    pics: 'If speaking is difficult, tap the symptom cards',
    consent: 'Your voice is used solely for your maternal & infant care.',
    s_bleed: 'Heavy Bleeding',
    s_fever: 'Fever',
    s_head: 'Headache / Blurred Vision',
    s_feed: 'Baby Not Feeding',
    s_breath: 'Fast Breathing',
    s_fits: 'Fits / Seizures',
    s_jaun: 'Yellow Skin (Jaundice)',
    next: 'Continue',
    demoT: 'Stomach pain, fever 101.2, baby is not feeding',
    micBlocked: 'Microphone blocked — please type or tap symptom cards',
    browserVoice: 'Using browser speech recognition',
    ashaId: 'ASHA-1',
    call108: 'Call 108 Emergency',
    engSarvam: 'Sarvam AI',
    engBrowser: 'Browser Voice',
    step1: 'Speak',
    step2: 'Verify',
    step3: 'Guidance',
    careBadge: 'Maternal & Infant Care',
    heroTitle: 'Safe Care for Mother & Newborn',
    heroSub: 'Natural voice health check-ins and ASHA visit tracking',
    filterAll: 'All',
    searchPh: 'Search mother by name…',
    addMother: 'Add Mother',
    motherName: 'Mother Name',
    motherNamePh: 'e.g. Kavya',
    postpartumDay: 'Postpartum Day',
    addSave: 'Add',
    cancel: 'Cancel',
    noMatch: 'No matching records found',
    noVisits: 'No visits recorded yet',
    vitalsTitle: 'Key Vitals',
    signsTitle: 'Select Danger Signs',
    totalMothers: 'Total Mothers',
    needVisit: 'Visit / Urgent',
    allSafe: 'All Well',
    newVisitBtn: 'Log Visit',
    voiceTip: 'Speak naturally or type below',
    stopRec: 'Tap to stop',
    listen: 'Listen',
    feat1T: 'Natural Voice Screening',
    feat1S: 'Speak comfortably in Kannada or English',
    feat2T: 'Instant Risk Triage',
    feat2S: 'Clear Red · Yellow · Green care guidance',
    feat3T: 'ASHA Reports & Sync',
    feat3S: 'Visit timelines, PDF print & CSV export',
    chooseRole: 'Tap to begin',
    momCta: 'Start',
    ashaCta: 'Open',
    momQuick: 'Voice Check-in'
  }
};

let L = STRINGS.kn;
