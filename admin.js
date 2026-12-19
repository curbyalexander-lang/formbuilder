// Admin page: sign in with Google, build forms, read responses.
import { app, db, fs, configured, $, esc, rand, TYPES, LISTY, opts, parseDate, ymd, fmtDay, slotText, sortedSlots, fmtStamp, answerText, siteName } from './lib.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';

const auth = configured ? getAuth(app) : null;
let user = null, isAdmin = null, forms = [], unsubs = [], route = '', draft = null, dirty = false, takenBySlot = {}, msg = '';
let resp = { id: null, form: null, rows: [], seats: [] };

const qid = () => 'q' + rand(6);
const sid = () => 's' + rand(6);
const shareLink = id => new URL(`./?f=${encodeURIComponent(id)}`, location.href).href;
const stop = () => { unsubs.forEach(u => u()); unsubs = []; };
document.title = `${siteName} admin`;
$('#title').textContent = siteName;

/* ---------------- templates ---------------- */
const Q = (type, label, extra = {}) => ({ id: qid(), type, label, required: false, options: [], ...extra });
const TEMPLATES = {
  office: { name: 'Appointments / office hours', blurb: 'Time slots, one person each. Names stay private.', make: () => ({ title: 'Office hours', description: 'Pick a time that works for you.', slotQuestion: 'Pick a time', showNames: false, questions: [Q('short', 'Name', { required: true }), Q('email', 'Email', { required: true }), Q('long', 'What would you like to talk about?')] }) },
  present: { name: 'Presentation sign-up', blurb: 'Dates with one or more presenters each. Names and topics shown.', make: () => ({ title: 'Presentation sign-up', description: 'Choose the day you’ll present.', slotQuestion: 'Pick your presentation date', showNames: true, questions: [Q('short', 'Name', { required: true, public: true }), Q('short', 'Topic', { public: true })] }) },
  event: { name: 'Event RSVP', blurb: 'Sessions with a capacity, like a workshop with 30 seats.', make: () => ({ title: 'Event RSVP', description: '', slotQuestion: 'Which session will you attend?', showNames: false, slots: [{ id: sid(), date: '', time: '', end: '', label: 'Session', cap: 30 }], questions: [Q('short', 'Name', { required: true }), Q('email', 'Email', { required: true })] }) },
  days: { name: 'Day sign-up / meal train', blurb: 'One person per day; the calendar shows who’s bringing what.', make: () => ({ title: 'Meal sign-up', description: '', slotQuestion: 'Which day can you help?', showNames: true, questions: [Q('short', 'Name', { required: true, public: true }), Q('short', 'What are you planning to bring?', { required: true, public: true }), Q('long', 'Anything else we should know?')] }) },
  survey: { name: 'Survey', blurb: 'Questions only, no slots.', make: () => ({ title: 'Survey', description: '', slotQuestion: '', showNames: false, questions: [Q('short', 'Name'), Q('scale', 'How useful was this?', { low: 'Not useful', high: 'Very useful' }), Q('long', 'Comments')] }) },
  blank: { name: 'Blank form', blurb: 'Start from nothing.', make: () => ({ title: 'Untitled form', description: '', slotQuestion: '', showNames: false, questions: [Q('short', '')] }) },
};
const fresh = t => { const d = { id: null, open: true, slotRequired: true, thanks: 'Thanks — you’re signed up.', slots: [], ...t }; d.slotsOn = !!d.slotQuestion || d.slots.length > 0; return d; };

/* ---------------- shell ---------------- */
function shell() {
  $('#tabs').hidden = !isAdmin;
  $('#who').innerHTML = user ? `Signed in as ${esc(user.email)} · <button class="link" id="out" style="color:inherit;text-decoration:underline">Sign out</button>` : '';
  const base = route.split('-')[0];
  document.querySelectorAll('#tabs a').forEach(a => a.dataset.r === (base === 'edit' || base === 'responses' ? 'forms' : base) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
}

function go() {
  route = (location.hash || '#forms').slice(1);
  stop();
  if (!configured) { $('#app').innerHTML = '<div class="panel"><h2>Almost ready</h2><p>Paste your Firebase settings into <code>config.js</code>, then reload.</p></div>'; return; }
  if (!user) { shell(); $('#app').innerHTML = `<div class="panel"><h2>Admin sign-in</h2><p>Sign in with the Google account listed as an admin.</p><div class="bar"><button class="pri" id="in">Sign in with Google</button></div>${msg ? `<p class="err">${esc(msg)}</p>` : ''}</div>`; return; }
  if (isAdmin === null) { $('#app').innerHTML = '<p class="note">Checking access…</p>'; return; }
  if (!isAdmin) { shell(); $('#app').innerHTML = `<div class="panel"><h2>Not an admin</h2><p>${esc(user.email)} isn’t on the admin list. Ask an admin to add it, or sign out and use another account.</p></div>`; return; }
  shell();
  const [r, id] = [route.split('-')[0], route.slice(route.indexOf('-') + 1)];
  if (r === 'new' && route.includes('-') && TEMPLATES[id]) { draft = fresh(TEMPLATES[id].make()); dirty = true; takenBySlot = {}; drawEdit(); return; }
  if (r === 'new') return drawNew();
  if (r === 'edit') return openEdit(id);
  if (r === 'responses') return openResponses(id);
  if (r === 'admins') return openAdmins();
  return openForms();
}
addEventListener('hashchange', () => {
  if (dirty && !confirm('Leave without saving your changes?')) { history.replaceState(null, '', '#' + route); return; }
  dirty = false; go();
});
addEventListener('beforeunload', e => { if (dirty) e.preventDefault(); });

/* ---------------- forms list ---------------- */
function openForms() {
  $('#app').innerHTML = '<p class="note">Loading forms…</p>';
  unsubs.push(fs.onSnapshot(fs.collection(db, 'forms'), s => {
    forms = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0));
    drawForms();
  }, () => { $('#app').innerHTML = '<p class="err">Couldn’t load forms.</p>'; }));
}
function drawForms() {
  if (!forms.length) { $('#app').innerHTML = '<div class="panel"><h2>No forms yet</h2><p>Start one from a template.</p><div class="bar"><a href="#new"><button class="pri" tabindex="-1">New form</button></a></div></div>'; return; }
  $('#app').innerHTML = `<h2 style="font-size:26px">Your forms</h2>${forms.map(f => {
    const n = Object.keys(f.slots || {}).length;
    return `<div class="card"><div class="acts"><h3>${esc(f.title || 'Untitled')}</h3><span class="pill ${f.open ? 'on' : ''}">${f.open ? 'Open' : 'Closed'}</span><span class="sp"></span><span class="note" style="margin:0">${n ? `${n} slot${n === 1 ? '' : 's'}` : 'Survey'} · edited ${esc(fmtStamp(f.updatedAt))}</span></div>
      <div class="copy"><input type="text" readonly value="${esc(shareLink(f.id))}" aria-label="Link to share"><button data-copy="${esc(shareLink(f.id))}">Copy link</button></div>
      <div class="acts"><a href="#responses-${esc(f.id)}"><button class="pri" tabindex="-1">Responses</button></a><a href="#edit-${esc(f.id)}"><button tabindex="-1">Edit</button></a><button data-toggle="${esc(f.id)}">${f.open ? 'Close form' : 'Reopen form'}</button><button data-dup="${esc(f.id)}">Duplicate</button><span class="sp"></span><button data-delform="${esc(f.id)}">Delete</button></div></div>`;
  }).join('')}`;
}

function drawNew() {
  $('#app').innerHTML = `<h2 style="font-size:26px">Start a new form</h2>${Object.entries(TEMPLATES).map(([k, t]) => `<div class="card"><div class="acts"><div><h3>${esc(t.name)}</h3><p class="note" style="margin:4px 0 0">${esc(t.blurb)}</p></div><span class="sp"></span><a href="#new-${k}"><button tabindex="-1">Use this</button></a></div></div>`).join('')}`;
}

/* ---------------- editor ---------------- */
async function openEdit(id) {
  $('#app').innerHTML = '<p class="note">Loading…</p>';
  const [f, seats] = await Promise.all([fs.getDoc(fs.doc(db, 'forms', id)), fs.getDocs(fs.collection(db, 'forms', id, 'seats'))]).catch(() => [null, null]);
  if (!f?.exists()) { $('#app').innerHTML = '<p class="err">Form not found.</p>'; return; }
  const d = f.data();
  takenBySlot = {};
  seats.docs.forEach(s => { if (!s.data().vacant) { const k = s.id.split('_')[0]; takenBySlot[k] = (takenBySlot[k] || 0) + 1; } });
  draft = { ...d, id, slots: sortedSlots(d).map(({ id, date = '', time = '', end = '', label = '', cap = 1 }) => ({ id, date, time, end, label, cap })), questions: structuredClone(d.questions || []) };
  draft.slotsOn = !!d.slotQuestion || draft.slots.length > 0;
  dirty = false; drawEdit();
}

function drawEdit() {
  const d = draft, slotsOn = d.slotsOn;
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  $('#app').innerHTML = `
  <h2 style="font-size:26px">${d.id ? 'Edit form' : 'New form'}</h2>
  <div class="card">
    <label class="fld"><span>Title</span><input type="text" id="s-title" data-s="title" value="${esc(d.title)}"></label>
    <label class="fld"><span>Description (shown at the top)</span><textarea id="s-desc" data-s="description" style="min-height:70px">${esc(d.description)}</textarea></label>
    <label class="fld"><span>Message after someone signs up</span><input type="text" id="s-thanks" data-s="thanks" value="${esc(d.thanks)}"></label>
    <div class="acts"><label class="chk"><input type="checkbox" id="s-open" data-s="open" ${d.open ? 'checked' : ''}> Accepting sign-ups</label>
    <label class="chk"><input type="checkbox" id="s-names" data-s="showNames" ${d.showNames ? 'checked' : ''}> Show who signed up on the public calendar</label></div>
  </div>

  <h2 style="font-size:22px;margin-top:26px">Slots</h2>
  <div class="card">
    <label class="chk"><input type="checkbox" id="s-slotson" data-act="slotson" ${slotsOn ? 'checked' : ''}> This form has slots people pick from</label>
    ${slotsOn ? `
    <div class="row"><label class="fld"><span>Question above the slots</span><input type="text" id="s-sq" data-s="slotQuestion" value="${esc(d.slotQuestion)}"></label>
    <label class="chk"><input type="checkbox" id="s-sreq" data-s="slotRequired" ${d.slotRequired !== false ? 'checked' : ''}> Picking a slot is required</label></div>
    <p class="note" style="margin:0">Capacity is how many people can take a slot. Full slots disappear from the list.</p>
    <div class="slotrow" style="font-size:13px;color:var(--mute);font-weight:600"><span>Date</span><span>Start</span><span>End</span><span class="lab">Label (optional)</span><span>Capacity</span><span></span></div>
    ${d.slots.map((s, i) => `<div class="slotrow" data-si="${i}">
      <input type="date" id="sl-${esc(s.id)}-d" data-sf="date" value="${esc(s.date)}" aria-label="Date">
      <input type="time" id="sl-${esc(s.id)}-t" data-sf="time" value="${esc(s.time)}" aria-label="Start time">
      <input type="time" id="sl-${esc(s.id)}-e" data-sf="end" value="${esc(s.end)}" aria-label="End time">
      <input type="text" class="lab" id="sl-${esc(s.id)}-l" data-sf="label" value="${esc(s.label)}" placeholder="e.g. Room 112" aria-label="Label">
      <input type="number" id="sl-${esc(s.id)}-c" data-sf="cap" min="1" max="500" value="${esc(s.cap)}" aria-label="Capacity">
      <span>${takenBySlot[s.id] ? `<small>${takenBySlot[s.id]} taken</small>` : `<button data-act="delslot" aria-label="Remove slot">✕</button>`}</span>
    </div>`).join('') || '<p class="note">No slots yet. Add one, or generate a batch below.</p>'}
    <div class="acts"><button data-act="addslot">+ Add a slot</button>${d.slots.length ? '<button data-act="clearopen">Remove all empty slots</button>' : ''}</div>
    <details ${d.slots.length ? '' : 'open'}><summary>Generate many slots at once</summary>
      <div class="row" style="margin-top:8px">
        <label class="fld"><span>From</span><input type="date" id="g-from"></label>
        <label class="fld"><span>To</span><input type="date" id="g-to"></label>
        <label class="fld"><span>Start time (optional)</span><input type="time" id="g-start"></label>
        <label class="fld"><span>End time</span><input type="time" id="g-end"></label>
        <label class="fld"><span>Minutes each</span><input type="number" id="g-len" min="5" max="600" value="15"></label>
        <label class="fld"><span>Capacity each</span><input type="number" id="g-cap" min="1" max="500" value="1"></label>
      </div>
      <div class="days" style="margin-top:10px">${wd.map((w, i) => `<label><input type="checkbox" id="g-wd${i}" data-wd="${i}" ${i > 0 && i < 6 ? 'checked' : ''}> ${w}</label>`).join('')}</div>
      <p class="note">Leave the times blank for one slot per day (good for meal trains or presentation days). With times, the window is cut into back-to-back slots.</p>
      <div class="acts"><button data-act="gen">Add these slots</button><span class="note" id="gnote" style="margin:0"></span></div>
    </details>` : ''}
  </div>

  <h2 style="font-size:22px;margin-top:26px">Questions</h2>
  ${d.questions.map((q, i) => `<div class="card" data-i="${i}">
    <div class="row" style="grid-template-columns:minmax(0,1fr) minmax(0,190px)">
      <input type="text" id="q-${esc(q.id)}-l" data-f="label" placeholder="Question ${i + 1}" aria-label="Question text" value="${esc(q.label)}">
      <select id="q-${esc(q.id)}-t" data-f="type" aria-label="Question type">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}" ${q.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    ${LISTY.includes(q.type) ? `<label class="fld"><span>Options, one per line</span><textarea id="q-${esc(q.id)}-o" data-f="options">${esc((q.options || []).join('\n'))}</textarea></label>` : ''}
    ${q.type === 'scale' ? `<div class="row"><input type="text" id="q-${esc(q.id)}-lo" data-f="low" placeholder="Label for 1 (optional)" aria-label="Label for 1" value="${esc(q.low || '')}"><input type="text" id="q-${esc(q.id)}-hi" data-f="high" placeholder="Label for 5" aria-label="Label for 5" value="${esc(q.high || '')}"></div>` : ''}
    <input type="text" id="q-${esc(q.id)}-h" data-f="help" placeholder="Help text (optional)" aria-label="Help text" value="${esc(q.help || '')}">
    <div class="acts"><label class="chk"><input type="checkbox" id="q-${esc(q.id)}-r" data-f="required" ${q.required ? 'checked' : ''}> Required</label>
    ${d.showNames && slotsOn ? `<label class="chk"><input type="checkbox" id="q-${esc(q.id)}-p" data-f="public" ${q.public ? 'checked' : ''}> Show answer on the public calendar</label>` : ''}
    <span class="sp"></span><button data-act="up" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button><button data-act="down" ${i === d.questions.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button><button data-act="delq" ${d.questions.length < 2 ? 'disabled' : ''}>Delete</button></div>
  </div>`).join('')}
  <div class="acts"><button data-act="addq">+ Add question</button></div>
  <div class="sticky acts"><button class="pri" data-act="save">Save form</button>${d.id ? `<a href="#responses-${esc(d.id)}"><button tabindex="-1">Responses</button></a>` : ''}<a href="#forms"><button tabindex="-1">Back to forms</button></a><span class="note" id="savenote" style="margin:0">${esc(msg || (dirty ? 'Unsaved changes' : 'All changes saved'))}</span></div>`;
  msg = '';
}
const markDirty = () => { dirty = true; const n = $('#savenote'); if (n) { n.textContent = 'Unsaved changes'; n.style.color = ''; } };

function generate() {
  const from = parseDate($('#g-from').value), to = parseDate($('#g-to').value || $('#g-from').value);
  const st = $('#g-start').value, en = $('#g-end').value, len = Math.max(5, +$('#g-len').value || 15), cap = Math.min(500, Math.max(1, +$('#g-cap').value || 1));
  const days = new Set([...document.querySelectorAll('[data-wd]')].filter(x => x.checked).map(x => +x.dataset.wd));
  if (!from || !to || to < from) { $('#gnote').textContent = 'Pick a start and end date.'; return; }
  if (st && (!en || en <= st)) { $('#gnote').textContent = 'End time must be after the start time.'; return; }
  const toM = t => +t.slice(0, 2) * 60 + +t.slice(3), toT = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const add = [];
  for (let d = new Date(from); d <= to && add.length < 400; d.setDate(d.getDate() + 1)) {
    if (!days.has(d.getDay())) continue;
    if (!st) { add.push({ id: sid(), date: ymd(d), time: '', end: '', label: '', cap }); continue; }
    for (let m = toM(st); m + len <= toM(en); m += len) add.push({ id: sid(), date: ymd(d), time: toT(m), end: toT(m + len), label: '', cap });
  }
  if (!add.length) { $('#gnote').textContent = 'No slots matched those days and times.'; return; }
  const total = draft.slots.length + add.length;
  if (total > 400) { $('#gnote').textContent = `That would make ${total} slots; keep it under 400 per form.`; return; }
  draft.slots.push(...add); markDirty(); drawEdit();
  $('#savenote').textContent = `Added ${add.length} slots. Unsaved changes`;
}

async function saveForm() {
  const d = draft;
  const slots = {}, problems = [];
  d.slots.forEach((s, i) => {
    const cap = Math.round(+s.cap);
    if (!(cap >= 1 && cap <= 500)) problems.push(`Slot ${i + 1}: capacity must be 1–500.`);
    if ((takenBySlot[s.id] || 0) > cap) problems.push(`Slot ${i + 1} already has ${takenBySlot[s.id]} sign-ups; capacity can’t be lower.`);
    if (s.end && s.time && s.end <= s.time) problems.push(`Slot ${i + 1}: end time is before the start.`);
    slots[s.id] = { date: s.date || '', time: s.time || '', end: s.end || '', label: (s.label || '').trim(), cap: Math.min(500, Math.max(1, cap || 1)), order: i };
  });
  for (const k in takenBySlot) if (takenBySlot[k] && !slots[k]) problems.push('A slot with sign-ups was removed. Remove those sign-ups in Responses first.');
  if (!d.title.trim()) problems.push('Give the form a title.');
  if (problems.length) { $('#savenote').textContent = problems[0]; $('#savenote').style.color = 'var(--err)'; return; }
  const slotsOn = d.slotsOn;
  const data = {
    title: d.title.trim(), description: d.description || '', thanks: d.thanks || '', open: !!d.open, showNames: !!d.showNames,
    slotQuestion: slotsOn ? ((d.slotQuestion || '').trim() || 'Pick a slot') : '', slotRequired: d.slotRequired !== false, slots: slotsOn ? slots : {},
    questions: d.questions.map(q => {
      const o = { id: q.id, type: q.type, label: (q.label || '').trim(), required: !!q.required };
      if (q.help?.trim()) o.help = q.help.trim();
      if (LISTY.includes(q.type)) o.options = opts(q);
      if (q.type === 'scale') { if (q.low) o.low = q.low; if (q.high) o.high = q.high; }
      if (q.public && d.showNames) o.public = true;
      return o;
    }),
    updatedAt: fs.serverTimestamp(), createdAt: d.createdAt || fs.serverTimestamp(), createdBy: d.createdBy || user.email,
  };
  if (data.questions.filter(q => q.public).length > 3) { $('#savenote').textContent = 'Show at most 3 answers on the calendar.'; return; }
  const id = d.id || rand(10);
  try {
    await fs.setDoc(fs.doc(db, 'forms', id), data);
    dirty = false; msg = 'Saved.';
    if (!d.id) { location.hash = '#edit-' + id; return; }
    openEdit(id);
  } catch (e) { $('#savenote').textContent = 'Couldn’t save: ' + (e?.code || 'error'); }
}

/* ---------------- responses ---------------- */
function openResponses(id) {
  resp = { id, form: null, rows: [], seats: [] };
  $('#app').innerHTML = '<p class="note">Loading responses…</p>';
  unsubs.push(fs.onSnapshot(fs.doc(db, 'forms', id), s => { resp.form = s.exists() ? s.data() : null; drawResponses(); }));
  unsubs.push(fs.onSnapshot(fs.collection(db, 'forms', id, 'responses'), s => { resp.rows = s.docs.map(d => ({ token: d.id, ...d.data() })); drawResponses(); }, () => { $('#app').innerHTML = '<p class="err">Couldn’t load responses.</p>'; }));
  unsubs.push(fs.onSnapshot(fs.collection(db, 'forms', id, 'seats'), s => { resp.seats = s.docs.map(d => ({ id: d.id, ...d.data() })); drawResponses(); }));
}
function table() {
  const f = resp.form, qs = f?.questions || [], slots = f?.slots || {}, hasSlots = Object.keys(slots).length > 0;
  const order = sortedSlots(f).map(s => s.id);
  const rows = resp.rows.map(r => {
    const seat = Object.keys(r.seats || {})[0], slotId = seat?.split('_')[0];
    return { r, slotId, seat, sortKey: slotId ? order.indexOf(slotId) : 1e9 };
  }).sort((a, b) => a.sortKey - b.sortKey || (a.r.at?.seconds || 0) - (b.r.at?.seconds || 0));
  const head = [...(hasSlots ? [f.slotQuestion || 'Slot'] : []), 'Signed up', ...qs.map(q => q.label || 'Untitled')];
  const data = rows.map(({ r, slotId }) => [...(hasSlots ? [slotId && slots[slotId] ? slotText(slots[slotId]) : '(no slot)'] : []), fmtStamp(r.at), ...qs.map(q => answerText(r.answers?.[q.id]))]);
  return { head, data, rows };
}
function drawResponses() {
  const f = resp.form;
  if (!f) { $('#app').innerHTML = '<p class="note">Loading…</p>'; return; }
  const { head, data, rows } = table();
  const slots = sortedSlots(f), capTotal = slots.reduce((n, s) => n + (s.cap || 1), 0);
  const held = new Set(resp.seats.filter(s => !s.vacant).map(s => s.id));
  const claimed = new Set(resp.rows.flatMap(r => Object.keys(r.seats || {})));
  const orphans = [...held].filter(id => !claimed.has(id));
  $('#app').innerHTML = `<div class="acts"><h2 style="font-size:26px">${esc(f.title)}</h2><span class="pill ${f.open ? 'on' : ''}">${f.open ? 'Open' : 'Closed'}</span><span class="sp"></span><a href="#edit-${esc(resp.id)}"><button tabindex="-1">Edit form</button></a></div>
  <div class="copy"><input type="text" readonly value="${esc(shareLink(resp.id))}" aria-label="Link to share"><button data-copy="${esc(shareLink(resp.id))}">Copy link</button></div>
  <p style="font-size:18px;margin:18px 0 0"><b style="font-size:34px;color:var(--accent)">${rows.length}</b> response${rows.length === 1 ? '' : 's'}${slots.length ? ` · ${held.size} of ${capTotal} spots filled` : ''}</p>
  ${orphans.length ? `<p class="note">${orphans.length} spot${orphans.length === 1 ? ' is' : 's are'} held without a response (an interrupted sign-up or spam). <button class="link" data-act="orphans">Free ${orphans.length === 1 ? 'it' : 'them'}</button></p>` : ''}
  <div class="bar">${rows.length ? '<button class="pri" data-act="csv">Download CSV</button>' : ''}</div>
  ${rows.length ? `<div class="scroll"><table><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}<th></th></tr></thead><tbody>${data.map((row, i) => `<tr>${row.map(c => `<td>${esc(c)}</td>`).join('')}<td class="act"><button data-elink="${esc(rows[i].r.token)}" title="Copy this person’s private edit link to send them">Copy edit link</button> <button data-delresp="${esc(rows[i].r.token)}">Remove</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="panel" style="margin-top:16px"><p style="margin:0">No responses yet. Share the link above.</p></div>'}`;
}
function csv() {
  const { head, data } = table(), c = v => `"${String(v).replace(/"/g, '""')}"`;
  return [head, ...data].map(r => r.map(c).join(',')).join('\r\n');
}

/* ---------------- admins ---------------- */
function openAdmins() {
  $('#app').innerHTML = '<p class="note">Loading…</p>';
  unsubs.push(fs.onSnapshot(fs.collection(db, 'admins'), s => {
    const list = s.docs.map(d => d.id).sort();
    $('#app').innerHTML = `<h2 style="font-size:26px">Admins</h2>
    <p class="note">Admins can create forms and read every response. The email in your security rules is always an admin; add co-admins here by their Google account email.</p>
    <div class="card">${list.map(e => `<div class="acts"><span>${esc(e)}</span><span class="sp"></span><button data-deladmin="${esc(e)}">Remove</button></div>`).join('') || '<p class="note" style="margin:0">No co-admins yet.</p>'}</div>
    <form id="addadmin" class="acts"><input type="email" id="newadmin" placeholder="colleague@tcu.edu" aria-label="Google account email" style="max-width:340px" required><button class="pri" type="submit">Add admin</button></form>`;
  }, () => { $('#app').innerHTML = '<p class="err">Couldn’t load admins.</p>'; }));
}

/* ---------------- events ---------------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.id === 'in') { msg = ''; try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch (err) { msg = err?.code === 'auth/unauthorized-domain' ? 'This web address isn’t on Firebase’s authorized domains yet (see the README).' : 'Sign-in didn’t finish. Try again.'; go(); } return; }
  if (t.id === 'out') { await signOut(auth); return; }
  if (t.dataset.copy) { navigator.clipboard?.writeText(t.dataset.copy).then(() => { t.textContent = 'Copied'; setTimeout(() => t.textContent = 'Copy link', 1500); }); return; }
  if (t.dataset.elink) { const l = new URL(`./?f=${encodeURIComponent(resp.id)}&e=${encodeURIComponent(t.dataset.elink)}`, location.href).href; navigator.clipboard?.writeText(l).then(() => { t.textContent = 'Copied'; setTimeout(() => t.textContent = 'Copy edit link', 1500); }); return; }
  if (await confirmTwice(t)) return;
  if (t.dataset.toggle) { const f = forms.find(x => x.id === t.dataset.toggle); await fs.setDoc(fs.doc(db, 'forms', f.id), { open: !f.open, updatedAt: fs.serverTimestamp() }, { merge: true }); return; }
  if (t.dataset.dup) { const { id, ...f } = forms.find(x => x.id === t.dataset.dup); const nid = rand(10); await fs.setDoc(fs.doc(db, 'forms', nid), { ...f, title: 'Copy of ' + f.title, open: false, createdAt: fs.serverTimestamp(), updatedAt: fs.serverTimestamp(), createdBy: user.email }); return; }
  if (t.dataset.delform) { t.disabled = true; await deleteForm(t.dataset.delform); return; }
  if (t.dataset.delresp) {
    const r = resp.rows.find(x => x.token === t.dataset.delresp); t.disabled = true;
    const b = fs.writeBatch(db);
    Object.keys(r.seats || {}).forEach(s => b.delete(fs.doc(db, 'forms', resp.id, 'seats', s)));
    b.delete(fs.doc(db, 'forms', resp.id, 'responses', r.token));
    await b.commit().catch(() => { t.disabled = false; });
    return;
  }
  if (t.dataset.deladmin) { await fs.deleteDoc(fs.doc(db, 'admins', t.dataset.deladmin)); return; }
  const a = t.dataset.act; if (!a || (!draft && !['csv', 'orphans'].includes(a))) return;
  if (a === 'csv') { const blob = new Blob(['\ufeff' + csv()], { type: 'text/csv' }); const u = URL.createObjectURL(blob); const l = document.createElement('a'); l.href = u; l.download = (resp.form.title || 'responses').replace(/[^\w -]+/g, '').trim() + '.csv'; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); return; }
  if (a === 'orphans') { const claimed = new Set(resp.rows.flatMap(r => Object.keys(r.seats || {}))); const b = fs.writeBatch(db); resp.seats.filter(s => !s.vacant && !claimed.has(s.id)).slice(0, 450).forEach(s => b.delete(fs.doc(db, 'forms', resp.id, 'seats', s.id))); await b.commit(); return; }
  if (a === 'save') { saveForm(); return; }
  if (a === 'gen') { generate(); return; }
  if (a === 'addslot') { const last = draft.slots.at(-1); draft.slots.push({ id: sid(), date: last?.date || '', time: '', end: '', label: '', cap: last?.cap || 1 }); markDirty(); drawEdit(); return; }
  if (a === 'clearopen') { draft.slots = draft.slots.filter(s => takenBySlot[s.id]); markDirty(); drawEdit(); return; }
  if (a === 'delslot') { draft.slots.splice(+t.closest('[data-si]').dataset.si, 1); markDirty(); drawEdit(); return; }
  if (a === 'addq') { draft.questions.push(Q('short', '')); markDirty(); drawEdit(); document.querySelector('.card[data-i]:last-of-type input')?.focus(); return; }
  const i = +t.closest('[data-i]')?.dataset.i, qs = draft.questions;
  if (a === 'up') [qs[i - 1], qs[i]] = [qs[i], qs[i - 1]];
  if (a === 'down') [qs[i + 1], qs[i]] = [qs[i], qs[i + 1]];
  if (a === 'delq') qs.splice(i, 1);
  markDirty(); drawEdit();
});

// Destructive buttons need a second click within 4 seconds.
async function confirmTwice(t) {
  if (!(t.dataset.delform || t.dataset.delresp || t.dataset.deladmin || t.dataset.act === 'clearopen')) return false;
  if (t.dataset.armed === '1') return false;
  t.dataset.armed = '1'; const was = t.textContent; t.textContent = 'Click again to confirm';
  setTimeout(() => { if (t.isConnected) { t.dataset.armed = ''; t.textContent = was; } }, 4000);
  return true;
}

async function deleteForm(id) {
  for (const sub of ['seats', 'responses']) {
    const s = await fs.getDocs(fs.collection(db, 'forms', id, sub));
    for (let i = 0; i < s.docs.length; i += 450) { const b = fs.writeBatch(db); s.docs.slice(i, i + 450).forEach(d => b.delete(d.ref)); await b.commit(); }
  }
  await fs.deleteDoc(fs.doc(db, 'forms', id));
}

document.addEventListener('submit', async e => {
  if (e.target.id !== 'addadmin') return;
  e.preventDefault();
  const v = $('#newadmin').value.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(v)) return;
  await fs.setDoc(fs.doc(db, 'admins', v), { addedBy: user.email, addedAt: fs.serverTimestamp() });
});

const onEdit = e => {
  const el = e.target; if (!draft || !el.closest('#app')) return;
  if (el.dataset.act === 'slotson') {
    if (el.checked) { draft.slotsOn = true; draft.slotQuestion = draft.slotQuestion || 'Pick a slot'; }
    else { if (Object.values(takenBySlot).some(Boolean)) { el.checked = true; $('#savenote').textContent = 'This form has sign-ups, so slots can’t be turned off.'; return; } draft.slotsOn = false; draft.slots = []; }
    markDirty(); drawEdit(); return;
  }
  if (el.dataset.s) {
    draft[el.dataset.s] = el.type === 'checkbox' ? el.checked : el.value;
    markDirty(); if (el.dataset.s === 'showNames') drawEdit(); return;
  }
  if (el.dataset.sf) { const s = draft.slots[+el.closest('[data-si]').dataset.si]; s[el.dataset.sf] = el.dataset.sf === 'cap' ? el.value : el.value; markDirty(); return; }
  const box = el.closest('[data-i]'); if (!box || !el.dataset.f) return;
  const q = draft.questions[+box.dataset.i], f = el.dataset.f;
  if (f === 'options') q.options = el.value.split('\n');
  else if (f === 'required' || f === 'public') q[f] = el.checked;
  else q[f] = el.value;
  markDirty();
  if (f === 'type' && e.type === 'change') { if (LISTY.includes(q.type) && !opts(q).length) q.options = ['Option 1', 'Option 2']; drawEdit(); }
};
document.addEventListener('input', onEdit);
document.addEventListener('change', e => { if (['checkbox', 'radio', 'select-one'].includes(e.target.type)) onEdit(e); });

/* ---------------- start ---------------- */
if (configured) {
  onAuthStateChanged(auth, async u => {
    user = u; isAdmin = null; go();
    if (!u) return;
    try { await fs.getDocs(fs.query(fs.collection(db, 'forms'), fs.limit(1))); isAdmin = true; }
    catch { isAdmin = false; }
    go();
  });
} else go();
