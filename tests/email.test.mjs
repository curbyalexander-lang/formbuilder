// Runs apps-script/Code.gs with stand-ins for Google's services. No installs needed: node tests/email.test.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import vm from 'node:vm';

let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? 'ok   ' : 'FAIL ') + m); };

const T = 'A'.repeat(32), now = Date.now(), iso = d => new Date(d).toISOString();
const wrap = v => v === null ? { nullValue: null } : typeof v === 'string' ? (/^\d{4}-\d\d-\d\dT/.test(v) ? { timestampValue: v } : { stringValue: v })
  : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) }
  : Array.isArray(v) ? { arrayValue: v.length ? { values: v.map(wrap) } : {} } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, wrap(x)])) } };

function setup({ form = {}, resp = {}, answers = {}, quota = 100, sendFails = false } = {}) {
  const docs = {
    'forms/f1': { title: 'Office <hours>', open: true, emailCopy: true, emailQuestion: 'e', thanks: 'See you soon', theme: { accent: '#e3a21a' }, slotQuestion: 'Pick a time',
      slots: { s1: { date: '2027-01-11', time: '14:00', end: '14:15', label: 'Room 112', cap: 1 } },
      questions: [{ id: 'n', type: 'short', label: 'Name' }, { id: 'e', type: 'email', label: 'Email' }, { id: 'e2', type: 'email', label: 'Other email' },
        { id: 'g', type: 'grid', label: 'Rate', rows: ['Pace', 'Content'], options: ['Bad', 'Good'] }, { id: 'r', type: 'rank', label: 'Rank', options: ['A', 'B'] }, { id: 'c', type: 'checks', label: 'Pick', options: ['X', 'Y'] }, { id: 'z', type: 'long', label: 'Skipped' }], ...form },
    ['forms/f1/responses/' + T]: { answers: { n: 'Ann <b>Lee</b>', e: 'ann@example.com', e2: 'other@example.com', g: { Content: 'Good', Pace: 'Bad' }, r: ['B', 'A'], c: ['X', 'Y'], ...answers }, seats: { s1_0: 'secret-seat' }, at: iso(now), updatedAt: iso(now), ...resp },
  };
  const sent = [], cache = {}, S = { sent, docs, sendFails };
  const ctx = vm.createContext({
    console: { log() {}, error() {} },
    UrlFetchApp: { fetch: u => { const d = docs[u.split('/documents/')[1]]; return { getResponseCode: () => d ? 200 : 404, getContentText: () => JSON.stringify(d ? { name: 'x', fields: wrap(d).mapValue.fields } : {}) }; } },
    MailApp: { sendEmail: m => { if (S.sendFails) throw new Error('mail down'); sent.push(m); }, getRemainingDailyQuota: () => quota - sent.length },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'me@example.com' }) },
    Utilities: { computeDigest: (a, s) => s, base64EncodeWebSafe: s => s, DigestAlgorithm: {}, Charset: {} },
    ContentService: { MimeType: {}, createTextOutput: t => ({ t, setMimeType() { return this; } }) },
  });
  vm.runInContext(readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), ctx);
  S.post = (body = { f: 'f1', e: T }) => JSON.parse(ctx.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).t).status;
  S.ctx = ctx;
  return S;
}

let s = setup();
ok(s.post() === 'sent' && s.sent.length === 1, 'a new response gets one email');
const m = s.sent[0];
ok(m.to === 'ann@example.com', 'it goes to the chosen question’s address');
ok(m.subject === 'You’re signed up: Office <hours>', 'subject: ' + m.subject);
ok(m.body.includes('Monday, January 11, 2027 · 2:00 PM–2:15 PM · Room 112'), 'slot date and time are readable');
ok(m.body.includes('Pace: Bad\nContent: Good') && m.body.includes('1. B\n2. A') && m.body.includes('X, Y'), 'grid, ranking and checkbox answers are readable');
ok(m.body.includes(`https://curbyalexander-lang.github.io/formbuilder/?f=f1&e=${T}`), 'private link points to the site');
ok(!m.body.includes('Skipped'), 'unanswered questions are left out');
ok(m.htmlBody.includes('Ann &lt;b&gt;Lee&lt;/b&gt;') && !m.htmlBody.includes('<b>Lee') && !m.htmlBody.includes('Office <hours>'), 'answers and titles can’t inject HTML');
ok(!m.body.includes('secret-seat') && !m.htmlBody.includes('secret-seat'), 'seat secrets stay out of the email');
if (process.argv[2]) writeFileSync(process.argv[2], m.htmlBody);
ok(s.post() === 'sent' && s.sent.length === 1, 'asking again for the same save doesn’t send a second email');
s.docs['forms/f1/responses/' + T].updatedAt = iso(now + 1000);
ok(s.post() === 'sent' && s.sent[1]?.subject === 'Your sign-up was updated: Office <hours>', 'a change sends an “updated” email');
for (let i = 2; i < 9; i++) { s.docs['forms/f1/responses/' + T].updatedAt = iso(now + i * 1000); s.post(); }
ok(s.sent.length === 5, 'one address gets at most 5 in 6 hours');

s = setup({ form: { slots: {} }, resp: { seats: {} } }); s.post();
ok(s.sent[0].subject.startsWith('We got your response') && !s.sent[0].body.includes('sign-up'), 'forms without slots say “response”');
s = setup({ form: { emailQuestion: 'e2' } }); s.post();
ok(s.sent[0].to === 'other@example.com', 'the second email question can be chosen');
s = setup({ form: { emailQuestion: 'gone' } }); s.post();
ok(s.sent[0].to === 'ann@example.com', 'falls back to the first Email question');
for (const bad of ['a@b.co,c@d.co', 'a@b.co;c@d.co', 'X <a@b.co>', 'a@b.co\nBcc: c@d.co', 'nope', ['a@b.co'], '']) {
  s = setup({ answers: { e: bad } });
  ok(s.post() === 'noaddress' && !s.sent.length, 'refuses address ' + JSON.stringify(bad));
}
s = setup({ form: { emailCopy: false } }); ok(s.post() === 'off' && !s.sent.length, 'nothing sent when the switch is off');
s = setup(); ok(s.post({ f: 'f1', e: 'B'.repeat(32) }) === 'missing' && !s.sent.length, 'nothing sent for an unknown code');
s = setup(); ok(s.post({ f: 'f1/responses', e: '../../x' }) === 'invalid', 'odd ids refused');
s = setup(); ok(s.post('not json') === 'error', 'bad request handled');
s = setup({ resp: { updatedAt: iso(now - 3600e3) } }); ok(s.post() === 'old' && !s.sent.length, 'old responses can’t be re-sent');
s = setup({ quota: 0 }); ok(s.post() === 'limit' && !s.sent.length, 'stops at Google’s daily limit');
s = setup({ sendFails: true }); const first = s.post(); s.sendFails = false;
ok(first === 'error' && s.post() === 'sent' && s.sent.length === 1, 'a failed send can be retried');
s = setup(); s.ctx.testSetup(); ok(s.sent[0].to === 'me@example.com', 'testSetup emails the owner');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
