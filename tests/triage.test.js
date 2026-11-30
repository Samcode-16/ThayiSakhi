// Run with: npm test   (loads the browser-side i18n.js, which has no DOM dependencies)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const code = fs.readFileSync(path.join(__dirname, '..', 'i18n.js'), 'utf8') + '\n;module.exports={parseSpeech,triage,bpLevel,pickQuestions};';
const m = { exports: {} };
new Function('module', 'exports', code)(m, m.exports);
const { parseSpeech, triage, bpLevel, pickQuestions } = m.exports;
const run = txt => { const p = parseSpeech(txt); const s = [...p.signs]; if (p.emerg) s.push('bleed'); return { p, tri: triage(s, p.bp) }; };

test('Kannada: fever + baby not feeding is red', () => {
  const { p, tri } = run('ಹೊಟ್ಟೆ ನೋವು ಇದೆ, ಜ್ವರ 101.2 ಇದೆ, ಮಗು ಹಾಲು ಕುಡಿಯುತ್ತಿಲ್ಲ');
  assert.deepStrictEqual(p.signs, ['fever', 'feed']);
  assert.strictEqual(p.temp, '101.2');
  assert.strictEqual(tri, 'red');
});
test('English: vitals are extracted', () => {
  const { p } = run('Fever 101.2, weight 52 kg, BP 130/80, headache');
  assert.strictEqual(p.temp, '101.2'); assert.strictEqual(p.wt, '52'); assert.strictEqual(p.bp, '130/80');
});
test('Normal readings are green', () => assert.strictEqual(run('I feel fine, temp 98.4, bp 118/76').tri, 'grn'));
test('Unresponsive mother is red', () => assert.strictEqual(run('mother fainted and is not responding').tri, 'red'));
test('BP levels', () => {
  assert.strictEqual(bpLevel('118/76'), 'ok');
  assert.strictEqual(bpLevel('142/88'), 'high');
  assert.strictEqual(bpLevel('130/92'), 'high');
  assert.strictEqual(bpLevel('160/100'), 'severe');
  assert.strictEqual(bpLevel('150/110'), 'severe');
  assert.strictEqual(bpLevel(''), 'ok');
});
test('Raised BP alone is yellow; severe BP alone is red', () => {
  assert.strictEqual(run('BP 145/92').tri, 'yel');
  assert.strictEqual(run('BP 170/112').tri, 'red');
});
test('Jaundice alone is yellow, fast breathing is red', () => {
  assert.strictEqual(run('ಮಗುವಿಗೆ ಕಾಮಾಲೆ ಇದೆ').tri, 'yel');
  assert.strictEqual(run('ಉಸಿರು ಕಟ್ಟುತ್ತಿದೆ').tri, 'red');
});

test('Questions depend on what was said', () => {
  const q = txt => { const p = parseSpeech(txt); return pickQuestions(txt, p.signs); };
  assert.deepStrictEqual(q('baby is not sleeping'), ['feed', 'breath', 'fever']);           // about the baby
  assert.deepStrictEqual(q('I have back pain'), ['bleed', 'head', 'fever']);                // about herself
  assert.deepStrictEqual(q('not feeling well'), ['fever', 'bleed', 'feed']);                // unclear -> short general screen
  assert.deepStrictEqual(q('ಮಗು ಸರಿಯಾಗಿ ಮಲಗುತ್ತಿಲ್ಲ'), ['feed', 'breath', 'fever']);        // Kannada, baby
  assert.ok(q('baby has fever').length <= 3);
  assert.ok(!q('baby has fever').includes('fever'));                                         // never re-ask a known sign
});
test('No questions once a red flag is already known', () => {
  const txt = 'baby is not feeding';
  assert.deepStrictEqual(pickQuestions(txt, parseSpeech(txt).signs), []);
});
