/**
 * Confirmation emails for the sign-up tool.
 *
 * This runs in your Google account at script.google.com, not on GitHub Pages.
 * Setup steps: see "Confirmation emails" in README.md.
 *
 * The form page sends only a form id and the respondent's private code. This script then reads
 * the saved response from Firestore and emails the address in it, so nobody can use the script's
 * web address to send a message that isn't a real, just-saved response to one of your forms.
 */

const PROJECT_ID = 'formbuilder-349e8';                                   // projectId in config.js
const SITE_URL = 'https://curbyalexander-lang.github.io/formbuilder/';    // where index.html lives

const FRESH_MINUTES = 15;     // only email responses saved within this time
const MAX_PER_ADDRESS = 5;    // most emails to one address in 6 hours, so nobody can be flooded
const SIX_HOURS = 21600;      // seconds; the longest Apps Script remembers a value in its cache

/** Run this once from the editor. It asks for permission, then emails you a test message. */
function testSetup() {
  const res = fetchDoc_('forms/setup-test');
  if (res.code !== 404 && res.code !== 200) throw new Error('Could not reach Firestore (code ' + res.code + '). Check PROJECT_ID.');
  MailApp.sendEmail({
    to: Session.getEffectiveUser().getEmail(),
    subject: 'Test: sign-up confirmation emails are ready',
    body: 'The script can reach your forms and send email. Next step: deploy it as a web app.',
  });
  console.log('Test email sent. Emails left today: ' + MailApp.getRemainingDailyQuota());
}

/** Opening the web app's address in a browser shows this, to confirm that it's deployed. */
function doGet() {
  return ContentService.createTextOutput('Confirmation emails are on.');
}

/** Called by the form page right after a response is saved. */
function doPost(e) {
  let status;
  try {
    const req = JSON.parse(e.postData.contents);
    status = sendCopy_(String(req.f || ''), String(req.e || ''));
  } catch (err) {
    console.error(err);
    status = 'error';
  }
  return ContentService.createTextOutput(JSON.stringify({ status: status })).setMimeType(ContentService.MimeType.JSON);
}

function sendCopy_(formId, token) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(formId) || !/^[A-Za-z0-9]{24,64}$/.test(token)) return 'invalid';
  const form = readDoc_('forms/' + formId);
  if (!form || !form.emailCopy) return 'off';
  const resp = readDoc_('forms/' + formId + '/responses/' + token);
  if (!resp) return 'missing';
  const saved = Date.parse(resp.updatedAt);
  if (!(Date.now() - saved < FRESH_MINUTES * 60000)) return 'old';
  const to = address_(form, resp);
  if (!to) return 'noaddress';

  // One email per save, and a limit per address. The lock stops two requests passing at once.
  const cache = CacheService.getScriptCache();
  const onceKey = 'sent:' + token + ':' + saved, countKey = 'to:' + hash_(to.toLowerCase());
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (cache.get(onceKey)) return 'sent';
    const count = Number(cache.get(countKey) || 0);
    if (count >= MAX_PER_ADDRESS || MailApp.getRemainingDailyQuota() < 1) return 'limit';
    const mail = buildEmail_(form, resp, SITE_URL + '?f=' + encodeURIComponent(formId) + '&e=' + encodeURIComponent(token));
    MailApp.sendEmail({ to: to, subject: mail.subject, body: mail.text, htmlBody: mail.html, name: mail.from });
    cache.put(onceKey, '1', SIX_HOURS);
    cache.put(countKey, String(count + 1), SIX_HOURS);
    return 'sent';
  } finally {
    lock.releaseLock();
  }
}

/* ---------------- reading Firestore ---------------- */
// Uses the same public read access as the form page: a response can be read only by its private code.
function fetchDoc_(path) {
  const url = 'https://firestore.googleapis.com/v1/projects/' + PROJECT_ID + '/databases/(default)/documents/' + path;
  const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  return { code: r.getResponseCode(), text: r.getContentText() };
}
function readDoc_(path) {
  const r = fetchDoc_(path);
  if (r.code === 404) return null;
  if (r.code !== 200) throw new Error('Firestore answered ' + r.code + ' for a ' + (path.includes('/responses/') ? 'response' : 'form'));
  return plain_({ mapValue: JSON.parse(r.text) });
}
// Firestore's REST format wraps every value in its type, e.g. { stringValue: 'x' }.
function plain_(v) {
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, plain_(x)]));
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(plain_);
  if ('nullValue' in v) return null;
  if ('integerValue' in v) return Number(v.integerValue);
  return Object.values(v)[0];
}

/* ---------------- building the email ---------------- */
// The question chosen in the form editor, or the first Email question if that one is gone.
// Exactly one plain address: a comma, semicolon or bracket could add extra recipients.
function address_(form, resp) {
  const qs = (form.questions || []).filter(q => q.type === 'email');
  const q = qs.find(x => x.id === form.emailQuestion) || qs[0];
  const v = q && (resp.answers || {})[q.id];
  const s = typeof v === 'string' ? v.trim() : '';
  return s.length <= 254 && /^[^\s@,;:<>()[\]\\"]+@[^\s@,;:<>()[\]\\"]+\.[^\s@,;:<>()[\]\\"]+$/.test(s) ? s : '';
}

function buildEmail_(form, resp, link) {
  const hasSlots = Object.keys(form.slots || {}).length > 0, noun = hasSlots ? 'sign-up' : 'response';
  const changed = resp.at !== resp.updatedAt;
  const title = String(form.title || 'Form').replace(/\s+/g, ' ').trim();
  const heading = changed ? 'Your ' + noun + ' was updated' : hasSlots ? 'You’re signed up' : 'We got your response';
  const thanks = changed ? '' : String(form.thanks || '');

  const rows = [];
  const slot = (form.slots || {})[(Object.keys(resp.seats || {})[0] || '').split('_')[0]];
  if (slot) rows.push([form.slotQuestion || 'Slot', slotText_(slot)]);
  (form.questions || []).forEach(q => {
    const t = answerText_(q, (resp.answers || {})[q.id]);
    if (t) rows.push([q.label || 'Untitled question', t]);
  });

  const change = form.open ? 'Change or cancel your ' + noun : 'View your ' + noun;
  const keep = 'This link is private to you. Anyone who has it can change or cancel your ' + noun + '.';
  const why = 'You’re getting this because this address was entered on the form “' + title + '”. If that wasn’t you, you can ignore this email.';

  const text = [heading, title, thanks, rows.map(([q, a]) => q + '\n' + a).join('\n\n'), change + ':\n' + link, keep, why].filter(Boolean).join('\n\n');

  const accent = /^#[0-9a-f]{6}$/i.test((form.theme || {}).accent || '') ? form.theme.accent : '#0b5d63';
  const on = readableOn_(accent), p = 'margin:0 0 16px;';
  const html = '<div style="background:#f3f5f6;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#14161a">'
    + '<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden">'
    + '<div style="background:' + accent + ';color:' + on + ';padding:20px 24px;font-size:20px;font-weight:bold">' + esc_(title) + '</div>'
    + '<div style="padding:24px"><p style="' + p + 'font-size:18px;font-weight:bold">' + esc_(heading) + '</p>'
    + (thanks ? '<p style="' + p + '">' + lines_(thanks) + '</p>' : '')
    + rows.map(([q, a]) => '<p style="' + p + '"><span style="font-size:14px;color:#5b6470">' + esc_(q) + '</span><br>' + lines_(a) + '</p>').join('')
    + '<p style="margin:24px 0 12px"><a href="' + esc_(link) + '" style="display:inline-block;background:' + accent + ';color:' + on + ';text-decoration:none;font-weight:bold;padding:11px 18px;border-radius:8px">' + esc_(change) + '</a></p>'
    + '<p style="margin:0;font-size:14px;color:#5b6470">' + esc_(keep) + '</p></div></div>'
    + '<p style="max-width:560px;margin:16px auto 0;font-size:13px;color:#5b6470">' + esc_(why) + '</p></div>';

  return { subject: (heading + ': ' + title).slice(0, 200), text: text, html: html, from: title.slice(0, 80) };
}

function answerText_(q, v) {
  if (v == null || v === '') return '';
  let t;
  if (q.type === 'rank' && Array.isArray(v)) t = v.map((o, i) => (i + 1) + '. ' + o).join('\n');
  else if (Array.isArray(v)) t = v.join(', ');
  else if (typeof v === 'object') {
    // Firestore doesn't keep the rows in order, so follow the question's own order.
    t = (q.rows || Object.keys(v)).filter(r => v[r] != null).map(r => r + ': ' + v[r]).join('\n');
  } else t = q.type === 'date' ? dayText_(String(v)) || String(v) : String(v);
  return t.length > 5000 ? t.slice(0, 5000) + '…' : t;
}
function dayText_(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  // Noon UTC, shown in UTC, so the day can't shift with the script's time zone.
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '';
}
function timeText_(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s || '');
  return m ? (+m[1] % 12 || 12) + ':' + m[2] + (+m[1] < 12 ? ' AM' : ' PM') : '';
}
function slotText_(s) {
  const a = timeText_(s.time), b = timeText_(s.end);
  return [dayText_(s.date), a && b ? a + '–' + b : a, s.label].filter(Boolean).join(' · ') || 'Slot';
}
function readableOn_(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#14161a' : '#ffffff';
}
function esc_(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function lines_(s) { return esc_(s).replace(/\r?\n/g, '<br>'); }
function hash_(s) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8));
}
