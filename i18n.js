// Bilingual (Kannada + English) UI strings, symptom regexes, and natural-speech parser (symptoms + vitals)
const LOCALES = { kn: 'kn-IN', en: 'en-IN' };
const SIGNS = ['bleed', 'fever', 'head', 'feed', 'breath', 'fits', 'jaun'];
const ICON = { bleed: '🩸', fever: '🌡️', head: '🤕', feed: '🍼', breath: '😮‍💨', fits: '⚡', jaun: '💛' };
const RED = ['bleed', 'head', 'feed', 'breath', 'fits'];

// Blood pressure level from a "sys/dia" string: severe (>=160 or >=110), high (>=140 or >=90), else ok
function bpLevel(bp) {
  const m = String(bp || '').match(/(\d{2,3})\s*\/\s*(\d{2,3})/);
  if (!m) return 'ok';
  const sys = Number(m[1]), dia = Number(m[2]);
  if (sys >= 160 || dia >= 110) return 'severe';
  if (sys >= 140 || dia >= 90) return 'high';
  return 'ok';
}

// Which follow-up questions to ask, based on what the person actually said.
// - a red-flag sign already known -> no more questions needed (result is Red anyway)
// - talking about the baby only   -> baby questions first; about herself only -> mother questions first
// - otherwise a short general screen. Never more than `max` questions.
const BABY_RE = /\b(baby|babies|child|infant|newborn|son|daughter)\b|ಮಗು|ಕೂಸು|ಮಗಳು|ಮಗನು/i;
const MOM_RE = /\b(i|i'm|im|me|my|myself|mother|mom)\b|ನನಗೆ|ನನ್ನ|ನಾನು|ತಾಯಿ/i;
function pickQuestions(text, signs, max = 3) {
  if (signs.some(s => RED.includes(s))) return [];
  const baby = BABY_RE.test(text || ''), mom = MOM_RE.test(text || '');
  const pool = baby && !mom ? ['feed', 'breath', 'fever', 'jaun']
    : mom && !baby ? ['bleed', 'head', 'fever', 'fits']
    : ['fever', 'bleed', 'feed', 'breath'];
  return pool.filter(s => !signs.includes(s)).slice(0, max);
}

// Triage: red = any red-flag sign or severe BP; yellow = any other sign or raised BP; green = nothing found
function triage(signs, bp) {
  const lvl = bpLevel(bp);
  if (signs.some(s => RED.includes(s)) || lvl === 'severe') return 'red';
  if (signs.length || lvl === 'high') return 'yel';
  return 'grn';
}

const KW = {
  bleed: /ರಕ್ತಸ್ರಾವ|ರಕ್ತ\s*(?:ಹೋಗ|ಬರ್|ಬೀಳ|ಸುರಿ|ಜಾಸ್ತಿ|ಹೆಚ್ಚು)|ಬ್ಲೀಡಿಂಗ್|ಬ್ಲೀಡ್|ಮೈಲಿಗೆ|bleed(?:ing)?|(?:heavy|excessive|vaginal|postpartum|passing|lot\s+of)\s+blood|blood\s+(?:loss|clots?|flow|coming|discharge)|hemorrhage|rakta(?:srava)?/i,
  fever: /ಜ್ವರ|ಫೀವರ್|ಮೈ\s*(ಕಾಯ|ಬಿಸಿ)|ಬಿಸಿ\s*ಇದೆ|ತಾಪ|ಚಳಿ\s*ಜ್ವರ|fever|high\s*temp|chills|jwara|jvara|bisiyagide/i,
  head: /ತಲೆ\s*(ನೋವು|ಸಿಡಿತ|ಸುತ್ತು|ತಿರುಗ)|ಕಣ್ಣು\s*(ಮಂಜು|ಕತ್ತಲೆ|ತಿರುಗ)|ಮಂಜಾಗ|ತಲೆನೋವು|head\s*ache|headache|blur(?:red)?\s*(?:vision)?|dizz(?:y|iness)|tale\s*novu|tale\s*suttu|kannu\s*manju/i,
  feed: /(?:ಎದೆ\s*|ಮೊಲೆ\s*)?ಹಾಲು\s*(?:ಕುಡಿತಿಲ್ಲ|ಕುಡಿಯುತ್ತಿಲ್ಲ|ಕುಡಿಯಲ್ಲ|ಕುಡೀತಿಲ್ಲ|ಕುಡಿತಾ\s*ಇಲ್ಲ|ಕುಡಿಯೋದಿಲ್ಲ|ಕುಡಿಯುವುದಿಲ್ಲ|ಕುಡಿಲಿಲ್ಲ|ಕುಡೀಲಿಲ್ಲ|ಸೇರುತ್ತಿಲ್ಲ|ಸೇರ್ತಿಲ್ಲ|ಬಿಟ್ಟಿದೆ|ಬಿಟ್ಟಿದ್ದಾಳೆ|ಬಿಟ್ಟಿದ್ದಾನೆ|ಬರುತ್ತಿಲ್ಲ|ಬರ್ತಿಲ್ಲ)|ಮಗು\s*(?:ಹಾಲು\s*)?ಕುಡಿ(?:ತಿಲ್ಲ|ಯುತ್ತಿಲ್ಲ|ಯಲ್ಲ|ತಾ\s*ಇಲ್ಲ)|ಹಾಲು\s*ಕುಡಿಯದೇ|(?:baby\s*(?:is\s*)?)?(?:not|no|refus(?:ing|es)?|stop(?:ped)?)\s*(?:feeding|breastfeeding|drinking|milk)|haalu\s*kudi(?:tilla|yuttilla|yalla)/i,
  breath: /ಉಸಿರಾಟ(?:ದ)?\s*(?:ತೊಂದರೆ|ಕಷ್ಟ|ವೇಗ|ಜೋರು|ನಿಂತ)|ಉಸಿರು\s*(?:ಕಟ್ಟ|ತೊಂದರೆ|ಕಷ್ಟ|ವೇಗ|ಜೋರು|ನಿಂತ|ಬರುತ್ತಿಲ್ಲ|ಆಗುತ್ತಿಲ್ಲ)|ದಮ್ಮು|ಉಬ್ಬಸ|breathless(?:ness)?|(?:fast|rapid|heavy|hard|labou?red|struggling|trouble|difficulty|problem|short(?:ness)?\s+of)\s+breath(?:ing)?|breath(?:ing)?\s+(?:fast|rapidly|hard|heavy|difficulty|problem|trouble|stopped)|can'?t\s+breathe|cannot\s+breathe|unable\s+to\s+breathe|struggling\s+to\s+breathe|usiraata\s*(?:tondare|kashta|vega)|usiru\s*(?:kattu|kashta|tondare)|dammu/i,
  fits: /ಸೆಳೆತ|ಮೂರ್ಛೆ|ಕಂಪನ|ನಡುಕ|ಬಿದ್ದು\s*ಹೋಗ|ಜೋಳ|fits|seizure|convuls(?:ion)?|seleta|moorche/i,
  jaun: /ಹಳದಿ|ಕಾಮಾಲೆ|ಕಾಮಲೆ|ಮೈ\s*ಹಳದಿ|ಕಣ್ಣು\s*ಹಳದಿ|ಚರ್ಮ\s*ಹಳದಿ|yellow(?:ish)?|jaundice|haladi|kamale/i
};

const NEGATED_SIGN = {
  bleed: /\b(?:no|not|without|never)\s+(?:any\s+)?(?:bleed(?:ing)?|blood(?:\s*loss)?)\b|ರಕ್ತಸ್ರಾವ\s*(?:ಇಲ್ಲ|ಆಗುತ್ತಿಲ್ಲ|ಆಗ್ತಿಲ್ಲ)/gi,
  breath: /\b(?:no|not|without)\s+(?:any\s+)?(?:trouble|difficulty|problem|shortness\s+of)\s+breath(?:ing)?\b|\bbreath(?:ing)?\s+(?:is\s+)?(?:fine|ok|okay|normal(?:ly)?)\b|\bnormal\s+breath(?:ing)?\b|ಉಸಿರಾಟ\s*(?:ಸರಿಯಾಗಿದೆ|ನಾರ್ಮಲ್|ತೊಂದರೆ\s*ಇಲ್ಲ)|ಉಸಿರು\s*(?:ಸರಿಯಾಗಿದೆ|ತೊಂದರೆ\s*ಇಲ್ಲ)/gi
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
    .replace(/(?<=\b\d)\s+(?=\d\b)/g, '')
    .replace(/(\d)\s*\.\s*(\d)/g, '$1.$2')
    .replace(/(\d)\s*\/\s*(\d)/g, '$1/$2');
}

// Parse any natural spoken Kannada or English sentence into symptoms + vitals automatically
function parseSpeech(raw) {
  const text = (raw || '').trim();
  const n = normNumbers(text);
  const signs = SIGNS.filter(s => {
    const cleaned = NEGATED_SIGN[s] ? text.replace(NEGATED_SIGN[s], ' ') : text;
    return KW[s].test(cleaned);
  });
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
    motherPortal: 'ತಾಯಿ ಪೋರ್ಟಲ್',
    motherLoginTitle: 'ತಾಯಿ ಪೋರ್ಟಲ್‌ಗೆ ಲಾಗಿನ್ ಆಗಿ',
    assignedOnly: 'ಆಶಾ ಕಾರ್ಯಕರ್ತೆ ನೀಡಿದ ಖಾತೆಯಿಂದ ಮಾತ್ರ ಲಾಗಿನ್ ಆಗಬಹುದು.',
    username: 'ಬಳಕೆದಾರರ ಹೆಸರು',
    password: 'ಪಾಸ್‌ವರ್ಡ್',
    login: 'ಲಾಗಿನ್',
    logout: 'ಲಾಗ್ ಔಟ್',
    logoutConfirmTitle: 'ಲಾಗ್ ಔಟ್ ಖಚಿತಪಡಿಸಿ',
    logoutConfirmBody: 'ನೀವು ಖಚಿತವಾಗಿ ಲಾಗ್ ಔಟ್ ಆಗಲು ಬಯಸುವಿರಾ?',
    ashaLoginTitle: 'ಆಶಾ ಕಾರ್ಯಕರ್ತೆ ಲಾಗಿನ್',
    ashaAssignedOnly: 'ಆಶಾ ಕಾರ್ಯಕರ್ತೆಯ ಖಾತೆಯಿಂದ ಮಾತ್ರ ತಾಯಿಯ ಖಾತೆಗಳನ್ನು ರಚಿಸಬಹುದು.',
    ashaDemoCredentials: 'ಡೆಮೊ ಖಾತೆ: saroja / 3456',
    loginFailed: 'ಬಳಕೆದಾರರ ಹೆಸರು ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ಸರಿಯಿಲ್ಲ.',
    requestFailed: 'ವಿನಂತಿ ಪೂರ್ಣಗೊಳ್ಳಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    demoCredentials: 'ಡೆಮೊ ಖಾತೆ: lakshmi / 1234',
    sessionExpired: 'ಲಾಗಿನ್ ಮಾಡಿ ಮುಂದುವರಿಸಿ.',
    welcomeMother: 'ನಮಸ್ಕಾರ, {name}',
    portalIntro: 'ನಿಮಗೆ ಅಥವಾ ಮಗುವಿಗೆ ಸಹಾಯ ಬೇಕಾದರೆ ನಿಮ್ಮ ಆಶಾ ಕಾರ್ಯಕರ್ತೆಗೆ ವಿನಂತಿ ಕಳುಹಿಸಿ.',
    newRequest: 'ಆರೋಗ್ಯ ಸಹಾಯ ಕೇಳಿ',
    myRequests: 'ನನ್ನ ವಿನಂತಿಗಳು',
    noRequests: 'ಇನ್ನೂ ಯಾವುದೇ ವಿನಂತಿ ಕಳುಹಿಸಿಲ್ಲ.',
    requestStep: 'ಹಂತ {step} / 3',
    whoNeedsHelp: 'ಯಾರಿಗೆ ತೊಂದರೆ ಇದೆ?',
    target_mother: 'ತಾಯಿ',
    target_child: 'ಮಗು',
    target_both: 'ಇಬ್ಬರಿಗೂ',
    describeProblem: 'ತೊಂದರೆಯನ್ನು ನಿಮ್ಮ ಮಾತಿನಲ್ಲಿ ವಿವರಿಸಿ',
    problemPlaceholder: 'ಏನು ತೊಂದರೆ ಎಂದು ಬರೆಯಿರಿ…',
    problemRequired: 'ಮುಂದುವರಿಯಲು ಯಾರಿಗೆ ತೊಂದರೆ ಮತ್ತು ಅದರ ವಿವರ ಬರೆಯಿರಿ.',
    symptomsTitle: 'ಇವುಗಳಲ್ಲಿ ಯಾವುದಾದರೂ ಲಕ್ಷಣಗಳಿವೆಯೇ?',
    symptomsHint: 'ಅನ್ವಯಿಸುವ ಎಲ್ಲವನ್ನೂ ಆಯ್ಕೆಮಾಡಿ. ಯಾವುದೂ ಸರಿಹೊಂದದಿದ್ದರೆ ಮುಂದುವರಿಸಬಹುದು.',
    noSymptomsConfirm: 'ಯಾವುದೇ ಲಕ್ಷಣ ಆಯ್ಕೆ ಮಾಡಿಲ್ಲ. ಹಾಗೆಯೇ ಮುಂದುವರಿಸಬೇಕೆ?',
    facilityTitle: 'ಆಸ್ಪತ್ರೆ ಅಥವಾ ಆರೋಗ್ಯ ಕೇಂದ್ರ ಆಯ್ಕೆಮಾಡಿ',
    facilityHint: 'ಇದು ನಿಮ್ಮ ಆಯ್ಕೆಯನ್ನು ಆಶಾ ಕಾರ್ಯಕರ್ತೆಗೆ ತಿಳಿಸುತ್ತದೆ; ರೆಫರಲ್ ಅಲ್ಲ.',
    chooseFacility: 'ಆರೋಗ್ಯ ಕೇಂದ್ರ ಆಯ್ಕೆಮಾಡಿ',
    facilityPhc: 'ಹತ್ತಿರದ ಪ್ರಾಥಮಿಕ ಆರೋಗ್ಯ ಕೇಂದ್ರ',
    facilityTaluk: 'ತಾಲೂಕು ಆಸ್ಪತ್ರೆ',
    facilityDistrict: 'ಜಿಲ್ಲಾ ಆಸ್ಪತ್ರೆ',
    facilityDiscuss: 'ಆಶಾ ಕಾರ್ಯಕರ್ತೆಯೊಂದಿಗೆ ಚರ್ಚಿಸಿ',
    sendRequest: 'ವಿನಂತಿ ಕಳುಹಿಸಿ',
    requestReceived: 'ನಿಮ್ಮ ವಿನಂತಿ ಆಶಾ ಕಾರ್ಯಕರ್ತೆಗೆ ಕಳುಹಿಸಲಾಗಿದೆ',
    requestReceivedBody: 'ನಿಮ್ಮ ವಿವರಗಳು ಮತ್ತು ಆಯ್ದ ಲಕ್ಷಣಗಳನ್ನು ಹಂಚಲಾಗಿದೆ. ಆಶಾ ಕಾರ್ಯಕರ್ತೆ ನಿಮ್ಮನ್ನು ಸಂಪರ್ಕಿಸುತ್ತಾರೆ.',
    followUpTitle: 'ಮುಂದಿನ ಕ್ರಮ',
    followUpBody: '10 ಗಂಟೆಗಳೊಳಗೆ ಭೇಟಿ ಅಥವಾ ಪ್ರತಿಕ್ರಿಯೆ ಸಿಗದಿದ್ದರೆ, ನಿಮ್ಮ ಆಶಾ ಕಾರ್ಯಕರ್ತೆಗೆ ಕರೆ ಮಾಡಿ.',
    callAfter10: '10 ಗಂಟೆಗಳ ನಂತರವೂ ಪ್ರತಿಕ್ರಿಯೆ ಸಿಗದಿದ್ದರೆ ಇಲ್ಲಿ ಕರೆ ಆಯ್ಕೆ ಕಾಣಿಸುತ್ತದೆ.',
    callAsha: 'ಆಶಾ ಕಾರ್ಯಕರ್ತೆಗೆ ಕರೆ ಮಾಡಿ',
    contactUnavailable: 'ಆಶಾ ಕಾರ್ಯಕರ್ತೆಯ ಫೋನ್ ಸಂಖ್ಯೆ ಇನ್ನೂ ಸೇರಿಸಿಲ್ಲ. ಸ್ಥಳೀಯ ಆರೋಗ್ಯ ಕೇಂದ್ರವನ್ನು ಸಂಪರ್ಕಿಸಿ.',
    complaintAfter24: '24 ಗಂಟೆಗಳಾದರೂ ಭೇಟಿ ಆಗದಿದ್ದರೆ, ಇಲ್ಲಿ ದೂರು ಸಲ್ಲಿಸಬಹುದು.',
    raiseComplaint: '24 ಗಂಟೆಗಳ ನಂತರ ದೂರು ಸಲ್ಲಿಸಿ',
    complaintRaised: 'ದೂರು ಸಲ್ಲಿಸಲಾಗಿದೆ',
    requestSentStatus: 'ಆಶಾ ಕಾರ್ಯಕರ್ತೆಗೆ ಕಳುಹಿಸಲಾಗಿದೆ',
    visitRecorded: 'ಆಶಾ ಕಾರ್ಯಕರ್ತೆ ಭೇಟಿ ದಾಖಲಿಸಿದ್ದಾರೆ',
    ashaOnWay: 'ಆಶಾ ಕಾರ್ಯಕರ್ತೆ ಬರುತ್ತಿದ್ದಾರೆ',
    ashaWillVisit: 'ಆಶಾ ಕಾರ್ಯಕರ್ತೆ ಶೀಘ್ರದಲ್ಲೇ ಭೇಟಿ ನೀಡುತ್ತಾರೆ',
    ashaOnWayAction: 'ನಾನು ಬರುತ್ತಿದ್ದೇನೆ',
    ashaWillVisitAction: 'ಶೀಘ್ರದಲ್ಲೇ ಭೇಟಿ ನೀಡುತ್ತೇನೆ',
    viewDetails: 'ವಿವರ ನೋಡಿ',
    linkVisitToRequest: 'ಈ ಭೇಟಿಯನ್ನು ವಿನಂತಿಗೆ ಜೋಡಿಸಿ',
    selectedRequest: 'ವಿನಂತಿ ಆಯ್ಕೆ ಮಾಡಲಾಗಿದೆ',
    noLinkedRequest: 'ವಿನಂತಿ ಆಯ್ಕೆ ಮಾಡಬೇಡಿ',
    currentConditions: 'ಪ್ರಸ್ತುತ ಸ್ಥಿತಿ',
    motherCondition: 'ತಾಯಿಯ ಸ್ಥಿತಿ',
    babyCondition: 'ಮಗುವಿನ ಸ್ಥಿತಿ',
    notRecorded: 'ಇನ್ನೂ ದಾಖಲಿಸಿಲ್ಲ',
    lastUpdated: 'ಕೊನೆಯದಾಗಿ ನವೀಕರಿಸಿದ್ದು',
    actionsTaken: 'ತೆಗೆದುಕೊಂಡ ಕ್ರಮ',
    recommendation: 'ಶಿಫಾರಸು / ಮುಂದಿನ ಕ್ರಮ',
    saveDraft: 'ಕರಡು ಉಳಿಸಿ',
    draftSavedAt: 'ಕರಡು ಉಳಿಸಿದ ಸಮಯ:',
    credentialPairRequired: 'ಬಳಕೆದಾರರ ಹೆಸರು ಮತ್ತು ಪಾಸ್‌ವರ್ಡ್ ಎರಡನ್ನೂ ನಮೂದಿಸಿ ಅಥವಾ ಎರಡನ್ನೂ ಖಾಲಿ ಬಿಡಿ.',
    autoGenerateHint: 'ಖಾಲಿ ಬಿಟ್ಟರೆ ಸ್ವಯಂಚಾಲಿತವಾಗಿ ರಚಿಸಲಾಗುತ್ತದೆ',
    credentialSetupHint: 'ತಾಯಿ ಐಡಿ ಮತ್ತು ಪಾಸ್‌ವರ್ಡ್ ನೀವೇ ಆಯ್ಕೆಮಾಡಿ; ಇಲ್ಲದಿದ್ದರೆ ಸ್ವಯಂ ಸೃಷ್ಟಿಯಾದ ವಿವರಗಳನ್ನು ಖಾಸಗಿಯಾಗಿ ನೀಡಿ.',
    backToPortal: 'ತಾಯಿ ಪೋರ್ಟಲ್‌ಗೆ ಹಿಂದಿರುಗಿ',
    screeningDisclaimer: 'ಇದು ವೈದ್ಯಕೀಯ ರೋಗನಿರ್ಣಯವಲ್ಲ. ತೊಂದರೆ ತೀವ್ರವಾದರೆ ಹತ್ತಿರದ ಆರೋಗ್ಯ ಕೇಂದ್ರಕ್ಕೆ ಹೋಗಿ ಅಥವಾ 108ಕ್ಕೆ ಕರೆ ಮಾಡಿ.',
    ashaPhone: 'ಆಶಾ ಕಾರ್ಯಕರ್ತೆಯ ಫೋನ್ ಸಂಖ್ಯೆ',
    ashaPhonePlaceholder: 'ಉದಾ: 98765 43210',
    validPhone: 'ದಯವಿಟ್ಟು ಸರಿಯಾದ ಆಶಾ ಕಾರ್ಯಕರ್ತೆ ಫೋನ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ.',
    credentialError: 'ಡೆಮೊ ಲಾಗಿನ್ ರಚಿಸಲಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    accountCreated: 'ತಾಯಿಯ ಖಾತೆ ಸಿದ್ಧವಾಗಿದೆ',
    shareCredentials: 'ಈ ಡೆಮೊ ಲಾಗಿನ್ ವಿವರಗಳನ್ನು ತಾಯಿಗೆ ಖಾಸಗಿಯಾಗಿ ನೀಡಿ.',
    dismiss: 'ಮುಚ್ಚಿ',
    incomingRequests: 'ತಾಯಂದಿರ ವಿನಂತಿಗಳು',
    noSymptomsListed: 'ಹೆಚ್ಚುವರಿ ಲಕ್ಷಣ ಆಯ್ಕೆ ಮಾಡಿಲ್ಲ',
    complaintAt: 'ದೂರು ಸಮಯ:',
    staffPriority: 'ಆಶಾ ಕಾರ್ಯಕರ್ತೆ ಅನುಸರಣೆ ಆದ್ಯತೆ',
    complaintTitle: 'ನಿಮ್ಮ ದೂರನ್ನು ವಿವರಿಸಿ',
    complaintPrompt: '24 ಗಂಟೆಗಳಾದರೂ ಭೇಟಿ ಆಗದಿದ್ದರೆ, ಏನಾಯಿತು ಎಂದು ಇಲ್ಲಿ ಬರೆಯಿರಿ ಅಥವಾ ಹೇಳಿ.',
    complaintPlaceholder: 'ನಿಮ್ಮ ದೂರಿನ ವಿವರ ಬರೆಯಿರಿ…',
    complaintExample: '24 ಗಂಟೆಗಳಾದರೂ ಆಶಾ ಕಾರ್ಯಕರ್ತೆ ಭೇಟಿ ನೀಡಿಲ್ಲ.',
    complaintRequired: 'ದೂರು ಸಲ್ಲಿಸಲು ವಿವರ ಬರೆಯಿರಿ ಅಥವಾ ಹೇಳಿ.',
    submitComplaint: 'ದೂರು ಉಳಿಸಿ',
    complaintSaved: 'ನಿಮ್ಮ ದೂರು ಉಳಿಸಲಾಗಿದೆ',
    complaintStoredOnly: 'ಈ ಡೆಮೊದಲ್ಲಿ ದೂರು ಮಾತ್ರ ಸಂಗ್ರಹಿಸಲಾಗಿದೆ. ಅದನ್ನು ಗ್ರಾಮ ಪಂಚಾಯತ್ ಅಥವಾ ಬೇರೆ ಯಾರಿಗೂ ಕಳುಹಿಸಿಲ್ಲ.',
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
    redM: 'ಇದು ಗಂಭೀರವಾಗಿರಬಹುದು. ನಿಮ್ಮ ತಪಾಸಣೆಯನ್ನು ಆಶಾ ಅವರ ಪಟ್ಟಿಯಲ್ಲಿ ಉಳಿಸಲಾಗಿದೆ. ತಕ್ಷಣ 108ಕ್ಕೆ ಕರೆ ಮಾಡಿ.',
    bpHigh: 'ರಕ್ತದೊತ್ತಡ ಹೆಚ್ಚಾಗಿದೆ',
    noVoice: 'ಈ ಸಾಧನದಲ್ಲಿ ಕನ್ನಡ ಧ್ವನಿ ಇಲ್ಲ. ಪರದೆಯ ಮೇಲಿನ ಪಠ್ಯವನ್ನು ಓದಿ.',
    qWord: 'ಪ್ರಶ್ನೆ',
    noneFound: 'ನೀವು ಹೇಳಿದ ಮಾತಿನಲ್ಲಿ ನಿರ್ದಿಷ್ಟ ಅಪಾಯದ ಲಕ್ಷಣ ಕಂಡುಬಂದಿಲ್ಲ. ಕೆಲವು ಸಣ್ಣ ಪ್ರಶ್ನೆಗಳು:',
    addMe: 'ನನ್ನ ಹೆಸರು ಸೇರಿಸಿ',
    q_bleed: 'ನಿಮಗೆ ತುಂಬಾ ರಕ್ತಸ್ರಾವ ಆಗುತ್ತಿದೆಯೇ? ಒಂದು ಗಂಟೆಯಲ್ಲಿ ಪ್ಯಾಡ್ ಪೂರ್ತಿ ನೆನೆಯುತ್ತಿದೆಯೇ?',
    q_fever: 'ನಿಮಗೆ ಅಥವಾ ಮಗುವಿಗೆ ಜ್ವರ ಇದೆಯೇ?',
    q_head: 'ನಿಮಗೆ ತೀವ್ರ ತಲೆನೋವು ಅಥವಾ ಕಣ್ಣು ಮಂಜಾಗುವುದು ಇದೆಯೇ?',
    q_feed: 'ಮಗು ಹಾಲು ಕುಡಿಯುತ್ತಿಲ್ಲವೇ, ಅಥವಾ ತುಂಬಾ ಕಡಿಮೆ ಕುಡಿಯುತ್ತಿದೆಯೇ?',
    q_breath: 'ಮಗು ವೇಗವಾಗಿ ಉಸಿರಾಡುತ್ತಿದೆಯೇ, ಅಥವಾ ಉಸಿರಾಡಲು ಕಷ್ಟಪಡುತ್ತಿದೆಯೇ?',
    q_fits: 'ನಿಮಗೆ ಅಥವಾ ಮಗುವಿಗೆ ಸೆಳೆತ ಬಂದಿದೆಯೇ?',
    q_jaun: 'ಮಗುವಿನ ಚರ್ಮ ಅಥವಾ ಕಣ್ಣುಗಳು ಹಳದಿಯಾಗಿವೆಯೇ?',
    whoAmI: 'ಯಾರ ತಪಾಸಣೆ?',
    yelM: '24 ಗಂಟೆಯೊಳಗೆ ಆಶಾ ಕಾರ್ಯಕರ್ತೆ ಮನೆಗೆ ಭೇಟಿ ನೀಡಬೇಕು.',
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
    careStage: 'ಆರೈಕೆ ಹಂತ',
    pregnant: 'ಗರ್ಭಿಣಿ',
    postpartum: 'ಹೆರಿಗೆಯ ನಂತರ',
    pregnancyMonths: 'ಗರ್ಭಧಾರಣೆಯ ತಿಂಗಳುಗಳು',
    pregnancyDays: 'ಹೆಚ್ಚುವರಿ ದಿನಗಳು',
    deliveryDays: 'ಹೆರಿಗೆಯಾಗಿ ಎಷ್ಟು ದಿನಗಳು',
    babyMonths: 'ಮಗುವಿನ ವಯಸ್ಸು (ತಿಂಗಳು)',
    babyDays: 'ಮಗುವಿನ ವಯಸ್ಸು (ಹೆಚ್ಚುವರಿ ದಿನಗಳು)',
    stagePregnancySummary: 'ಗರ್ಭಧಾರಣೆ: {months} ತಿಂಗಳು {days} ದಿನ',
    stagePostpartumSummary: 'ಹೆರಿಗೆಯಾಗಿ {days} ದಿನ · ಮಗು {months} ತಿಂಗಳು {babyDays} ದಿನ',
    ashaDashboardStats: 'ಆಶಾ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ಅಂಕಿಅಂಶಗಳು',
    visitedThisMonth: 'ಈ ತಿಂಗಳು ಭೇಟಿ ನೀಡಿದ ತಾಯಂದಿರು',
    requestedVisits: 'ಭೇಟಿ ಕೇಳಿರುವ ವಿನಂತಿಗಳು',
    emergencyVisits: 'ತುರ್ತು ಅನುಸರಣೆ ಬೇಕಿರುವ ತಾಯಂದಿರು',
    problemsReceived: 'ಸ್ವೀಕರಿಸಿದ ಸಮಸ್ಯೆ ವರದಿಗಳು',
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
    motherProblemExample: 'ನನಗೆ ಜ್ವರ ಮತ್ತು ತಲೆನೋವು ಇದೆ',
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
    motherPortal: 'Mother portal',
    motherLoginTitle: 'Log in to the mother portal',
    assignedOnly: 'Use only the account provided by your ASHA worker.',
    username: 'User ID',
    password: 'Password',
    login: 'Log in',
    logout: 'Log out',
    logoutConfirmTitle: 'Confirm log out',
    logoutConfirmBody: 'Are you sure you want to log out?',
    ashaLoginTitle: 'ASHA worker login',
    ashaAssignedOnly: 'Only an ASHA worker account can create mother accounts.',
    ashaDemoCredentials: 'Demo account: saroja / 3456',
    loginFailed: 'The user ID or password is incorrect.',
    requestFailed: 'The request could not be completed. Please try again.',
    demoCredentials: 'Demo account: lakshmi / 1234',
    sessionExpired: 'Please log in to continue.',
    welcomeMother: 'Hello, {name}',
    portalIntro: 'Send a request to your ASHA worker if you or your baby need support.',
    newRequest: 'Request health support',
    myRequests: 'My requests',
    noRequests: 'You have not sent a request yet.',
    requestStep: 'Step {step} of 3',
    whoNeedsHelp: 'Who is having the problem?',
    target_mother: 'Mother',
    target_child: 'Baby',
    target_both: 'Both',
    describeProblem: 'Describe the problem in your own words',
    problemPlaceholder: 'Write what is troubling you…',
    problemRequired: 'Select who needs help and describe the problem to continue.',
    symptomsTitle: 'Are any of these symptoms present?',
    symptomsHint: 'Select all that apply. If none fit, you can continue.',
    noSymptomsConfirm: 'No symptoms are selected. Continue anyway?',
    facilityTitle: 'Choose a health centre or hospital',
    facilityHint: 'This shares your preference with the ASHA worker; it is not a referral.',
    chooseFacility: 'Choose a health centre',
    facilityPhc: 'Nearest Primary Health Centre',
    facilityTaluk: 'Taluk hospital',
    facilityDistrict: 'District hospital',
    facilityDiscuss: 'Discuss with ASHA worker',
    sendRequest: 'Send request',
    requestReceived: 'Your request has been sent to your ASHA worker',
    requestReceivedBody: 'Your description and selected symptoms have been shared. Your ASHA worker will follow up.',
    followUpTitle: 'What happens next',
    followUpBody: 'If you have not received a visit or response within 10 hours, call your ASHA worker.',
    callAfter10: 'The call option will be available here if there is no response after 10 hours.',
    callAsha: 'Call ASHA worker',
    contactUnavailable: 'The ASHA worker’s phone number has not been added. Contact your local health centre.',
    complaintAfter24: 'If there has been no visit after 24 hours, you can raise a complaint here.',
    raiseComplaint: 'Raise a complaint after 24 hours',
    complaintRaised: 'Complaint raised',
    requestSentStatus: 'Sent to ASHA worker',
    visitRecorded: 'ASHA visit recorded',
    ashaOnWay: 'Your ASHA worker is on the way',
    ashaWillVisit: 'Your ASHA worker plans to visit soon',
    ashaOnWayAction: 'I am visiting now',
    ashaWillVisitAction: 'I will visit soon',
    viewDetails: 'View details',
    linkVisitToRequest: 'Link this visit to a request',
    selectedRequest: 'Request selected',
    noLinkedRequest: 'Do not link a request',
    currentConditions: 'Current condition',
    motherCondition: 'Mother condition',
    babyCondition: 'Baby condition',
    notRecorded: 'Not recorded yet',
    lastUpdated: 'Last updated',
    actionsTaken: 'Actions taken',
    recommendation: 'Recommendation / next step',
    saveDraft: 'Save draft',
    draftSavedAt: 'Draft saved:',
    credentialPairRequired: 'Enter both a user ID and password, or leave both blank.',
    autoGenerateHint: 'Leave blank to generate automatically',
    credentialSetupHint: 'Choose a mother ID and password, or share the generated credentials privately.',
    backToPortal: 'Return to mother portal',
    screeningDisclaimer: 'This is not a medical diagnosis. If the problem becomes severe, go to a nearby health centre or call 108.',
    ashaPhone: 'ASHA worker phone number',
    ashaPhonePlaceholder: 'e.g. 98765 43210',
    validPhone: 'Enter a valid ASHA worker phone number.',
    credentialError: 'Could not create the demo login. Please try again.',
    accountCreated: 'Mother account is ready',
    shareCredentials: 'Give these demo login details to the mother privately.',
    dismiss: 'Dismiss',
    incomingRequests: 'Mother requests',
    noSymptomsListed: 'No additional symptoms selected',
    complaintAt: 'Complaint time:',
    staffPriority: 'ASHA worker follow-up priority',
    complaintTitle: 'Describe your complaint',
    complaintPrompt: 'If there has been no visit after 24 hours, write or say what happened.',
    complaintPlaceholder: 'Write the details of your complaint…',
    complaintExample: 'The ASHA worker has not visited after 24 hours.',
    complaintRequired: 'Write or say a short description before submitting.',
    submitComplaint: 'Save complaint',
    complaintSaved: 'Your complaint has been saved',
    complaintStoredOnly: 'This prototype stored the complaint only. It has not been sent to the Gram Panchayat or anyone else.',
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
    redM: 'This may be serious. Your check-in has been saved to your ASHA worker\'s list. Please call 108 immediately.',
    bpHigh: 'Raised blood pressure',
    noVoice: 'No Kannada voice on this device. Please read the text on screen.',
    qWord: 'Question',
    noneFound: 'I did not find a specific danger sign in what you said. A few quick questions:',
    addMe: 'Add my name',
    q_bleed: 'Are you bleeding heavily, soaking a pad in about an hour?',
    q_fever: 'Do you or the baby have a fever?',
    q_head: 'Do you have a severe headache or blurred vision?',
    q_feed: 'Is the baby refusing to feed, or feeding very little?',
    q_breath: 'Is the baby breathing fast or struggling to breathe?',
    q_fits: 'Have you or the baby had a fit or seizure?',
    q_jaun: 'Is the baby\'s skin or eyes turning yellow?',
    whoAmI: 'Who is checking in?',
    yelM: 'An ASHA worker should visit your home within 24 hours for follow-up.',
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
    careStage: 'Care stage',
    pregnant: 'Pregnant',
    postpartum: 'Postpartum',
    pregnancyMonths: 'Pregnancy month',
    pregnancyDays: 'Additional days',
    deliveryDays: 'Days since delivery',
    babyMonths: 'Baby age (months)',
    babyDays: 'Baby age (additional days)',
    stagePregnancySummary: 'Pregnant: {months} months {days} days',
    stagePostpartumSummary: 'Delivered {days} days ago · baby {months} months {babyDays} days',
    ashaDashboardStats: 'ASHA dashboard statistics',
    visitedThisMonth: 'Mothers visited this month',
    requestedVisits: 'Visit requests pending',
    emergencyVisits: 'Mothers needing urgent follow-up',
    problemsReceived: 'Problem reports received',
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
    motherProblemExample: 'I have a fever and headache',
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

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { LOCALES, SIGNS, ICON, RED, STRINGS, bpLevel, pickQuestions, triage, normNumbers, parseSpeech };
}
