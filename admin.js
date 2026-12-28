// Admin page: sign in with Google, build forms, read responses.
import { app, db, fs, configured, $, esc, rand, TYPES, LISTY, opts, gridRows, cleanAnswer, parseDate, ymd, fmtDay, slotText, sortedSlots, fmtStamp, answerText, siteName, PRESETS, FONTS, HEADERS, BGS, CORNERS, DEFAULT_THEME, cleanTheme, applyTheme, emailScriptUrl, emailQuestion } from './lib.js?v=20261228a';
import { getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';

const auth = configured ? getAuth(app) : null;
let user = null, isAdmin = null, forms = [], unsubs = [], route = '', draft = null, dirty = false, takenBySlot = {}, msg = '';
let resp = { id: null, form: null, rows: [], seats: [] }, genOpen = false, watchStarted = false;

const qid = () => 'q' + rand(6);
const sid = () => 's' + rand(6);
const shareLink = id => new URL(`./?f=${encodeURIComponent(id)}`, location.href).href;
const stop = () => { unsubs.forEach(u => u()); unsubs = []; };
document.title = `${siteName} admin`;
$('#title').textContent = siteName;

/* ---------------- templates ---------------- */
const Q = (type, label, extra = {}) => ({ id: qid(), type, label, required: false, options: [], ...extra });
const TEMPLATES = {
  office: { name: 'Appointments / office hours', blurb: 'Time slots, one person each. Names stay private.', make: () => ({ theme: { accent: '#1f3a68', header: 'solid', font: 'modern' }, picker: 'calendar', title: 'Office hours', description: 'Pick a time that works for you.', slotQuestion: 'Pick a time', showNames: false, questions: [Q('short', 'Name', { required: true }), Q('email', 'Email', { required: true }), Q('long', 'What would you like to talk about?')] }) },
  present: { name: 'Presentation sign-up', blurb: 'Dates with one or more presenters each. Names and topics shown.', make: () => ({ theme: { accent: '#4d1979', header: 'gradient', font: 'modern' }, title: 'Presentation sign-up', description: 'Choose the day you’ll present.', slotQuestion: 'Pick your presentation date', showNames: true, questions: [Q('short', 'Name', { required: true, public: true }), Q('short', 'Topic', { public: true })] }) },
  event: { name: 'Event RSVP', blurb: 'Sessions with a capacity, like a workshop with 30 seats.', make: () => ({ theme: { accent: '#9b1c31', header: 'gradient', font: 'bold' }, title: 'Event RSVP', description: '', slotQuestion: 'Which session will you attend?', showNames: false, slots: [{ id: sid(), date: '', time: '', end: '', label: 'Session', cap: 30 }], questions: [Q('short', 'Name', { required: true }), Q('email', 'Email', { required: true })] }) },
  days: { name: 'Day sign-up / meal train', blurb: 'One person per day; the calendar shows who’s bringing what.', make: () => ({ theme: { accent: '#c2410c', header: 'light', font: 'friendly', bg: 'tint' }, title: 'Meal sign-up', description: '', slotQuestion: 'Which day can you help?', showNames: true, questions: [Q('short', 'Name', { required: true, public: true }), Q('short', 'What are you planning to bring?', { required: true, public: true }), Q('long', 'Anything else we should know?')] }) },
  survey: { name: 'Survey', blurb: 'Questions only, no slots.', make: () => ({ title: 'Survey', description: '', submitLabel: 'Submit survey', slotQuestion: '', showNames: false, questions: [Q('short', 'Name'), Q('scale', 'How useful was this?', { low: 'Not useful', high: 'Very useful' }), Q('grid', 'How satisfied were you with each part?', { rows: ['Content', 'Pace', 'Materials'], options: ['Not satisfied', 'Somewhat', 'Satisfied', 'Very satisfied'] }), Q('rank', 'Rank these topics for next time', { options: ['Topic A', 'Topic B', 'Topic C'] }), Q('long', 'Comments')] }) },
  blank: { name: 'Blank form', blurb: 'Start from nothing.', make: () => ({ title: 'Untitled form', description: '', slotQuestion: '', showNames: false, questions: [Q('short', '')] }) },
};
const fresh = t => { const d = { id: null, open: true, slotRequired: true, thanks: 'Thanks — you’re signed up.', slots: [], ...t }; d.theme = cleanTheme(t.theme); d.slotsOn = !!d.slotQuestion || d.slots.length > 0; return d; };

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
  if (viewing && route !== 'responses-' + viewing.id) { markSeen(viewing.id); viewing = null; }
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

/* ---------------- alerts ---------------- */
// Watches every form's responses while this page is open. Remembers, per form and per browser,
// what you had seen, so it can show "new since your last visit" badges.
const live = {};          // formId -> { rows: Map(token -> data), ready, unsub, form }
const feed = [];          // this session's activity, newest first
const selfRemoved = new Set();
let viewing = null;       // { id, prevSeen, prevKnown } while a Responses page is open
const keep = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const ms = t => t?.toMillis ? t.toMillis() : t?.seconds ? t.seconds * 1000 : 0;
function who(form, r) {
  const qs = form?.questions || [];
  const nq = qs.find(q => /name/i.test(q.label || '') && ['short', 'long'].includes(q.type)) || qs.find(q => q.type === 'short');
  const name = (nq && answerText(r?.answers?.[nq.id])) || 'Someone';
  const seat = Object.keys(r?.seats || {})[0], slot = seat && form?.slots?.[seat.split('_')[0]];
  return { name, slot: slot ? slotText(slot) : '' };
}
const label = (form, r) => { const w = who(form, r); return w.slot ? `${w.name} · ${w.slot}` : w.name; };
function saveKnown(fid) {
  const L = live[fid]; if (!L?.ready) return;
  keep.set('known:' + fid, Object.fromEntries([...L.rows].map(([t, r]) => [t, label(L.form, r)])));
}
function markSeen(fid) { keep.set('seen:' + fid, Date.now()); saveKnown(fid); }
function counts(fid) {
  const L = live[fid]; if (!L?.ready) return null;
  const seen = keep.get('seen:' + fid, Date.now()), known = keep.get('known:' + fid, {});
  let added = 0, changed = 0;
  for (const r of L.rows.values()) { if (ms(r.at) > seen) added++; else if (ms(r.updatedAt) > seen) changed++; }
  const cancelled = Object.keys(known).filter(t => !L.rows.has(t)).length;
  return { added, changed, cancelled };
}
function watchForms(list) {
  const ids = new Set(list.map(f => f.id));
  for (const f of list) {
    if (live[f.id]) { live[f.id].form = f; continue; }
    const L = live[f.id] = { rows: new Map(), ready: false, form: f, unsub: null };
    L.unsub = fs.onSnapshot(fs.collection(db, 'forms', f.id, 'responses'), snap => onResponses(f.id, snap), () => {});
  }
  for (const id of Object.keys(live)) if (!ids.has(id)) { live[id].unsub?.(); delete live[id]; }
}
function onResponses(fid, snap) {
  const L = live[fid]; if (!L) return;
  if (!L.ready) {
    snap.docs.forEach(d => L.rows.set(d.id, d.data()));
    L.ready = true;
    if (keep.get('seen:' + fid, null) == null) markSeen(fid);   // first time on this browser: start fresh
  } else {
    for (const ch of snap.docChanges()) {
      const id = ch.doc.id;
      if (ch.type === 'removed') {
        const old = L.rows.get(id) || ch.doc.data(); L.rows.delete(id);
        if (selfRemoved.delete(id)) continue;
        alertEvent(fid, 'cancel', old);
      } else {
        const was = L.rows.has(id); L.rows.set(id, ch.doc.data());
        alertEvent(fid, was ? 'change' : 'new', ch.doc.data());
      }
    }
  }
  if (viewing?.id === fid) markSeen(fid);
  refreshBadges();
}
const WORDS = { new: 'New sign-up', change: 'Sign-up changed', cancel: 'Sign-up cancelled' };
function alertEvent(fid, kind, r) {
  const form = live[fid]?.form, text = label(form, r), title = `${WORDS[kind]}: ${form?.title || 'Form'}`;
  feed.unshift({ fid, kind, text, title: form?.title || 'Form', at: Date.now() }); feed.length = Math.min(feed.length, 25);
  toast(title, text, fid);
  if (keep.get('notify', true) && 'Notification' in window && Notification.permission === 'granted') {
    try {
      const n = new Notification(title, { body: text, tag: `${fid}-${kind}-${Date.now()}` });
      n.onclick = () => { window.focus(); location.hash = '#responses-' + fid; n.close(); };
    } catch {}
  }
}
function toast(title, text, fid) {
  let box = $('#toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
  const t = document.createElement('div'); t.className = 'toast';
  t.innerHTML = `<b>${esc(title)}</b><span>${esc(text)}</span><div class="acts"><a href="#responses-${esc(fid)}">View responses</a><span class="sp"></span><button class="link" data-close>Dismiss</button></div>`;
  t.addEventListener('click', e => { if (e.target.closest('[data-close], a')) t.remove(); });
  box.prepend(t);
  setTimeout(() => t.remove(), 12000);
  while (box.children.length > 4) box.lastChild.remove();
}
function refreshBadges() {
  let total = 0;
  for (const id of Object.keys(live)) { const c = counts(id); if (c) total += c.added + c.changed + c.cancelled; }
  document.title = (total ? `(${total}) ` : '') + `${siteName} admin`;
  const a = document.querySelector('#tabs a[data-r=forms]'); if (a) a.textContent = total ? `Forms (${total} new)` : 'Forms';
  if (route === 'forms' || route === '') drawForms();
}
function badge(fid) {
  const c = counts(fid); if (!c) return '';
  const parts = [c.added && `${c.added} new`, c.changed && `${c.changed} changed`, c.cancelled && `${c.cancelled} cancelled`].filter(Boolean);
  return parts.length ? `<span class="pill alert">${esc(parts.join(' · '))}</span>` : '';
}
function alertBar() {
  const has = 'Notification' in window, perm = has ? Notification.permission : 'unsupported', on = keep.get('notify', true);
  const state = !has ? 'This browser can’t show desktop notifications, so alerts appear on this page only.'
    : perm === 'denied' ? 'Desktop notifications are blocked for this site. You can allow them in your browser’s site settings; alerts still appear on this page.'
    : perm === 'granted' && on ? 'Desktop notifications are on. Keep this page open in a tab (it can be in the background).'
    : perm === 'granted' ? 'Desktop notifications are paused. Alerts still appear on this page.'
    : 'Get a desktop notification when someone signs up, changes or cancels, even when this tab is in the background.';
  const btn = has && perm === 'default' ? '<button class="pri" data-act="notifyon">Turn on desktop notifications</button>'
    : has && perm === 'granted' ? `<button data-act="notifytoggle">${on ? 'Pause' : 'Resume'} desktop notifications</button>` : '';
  const items = feed.slice(0, 8).map(e => `<li><a href="#responses-${esc(e.fid)}">${esc(WORDS[e.kind])}</a> · ${esc(e.text)} <span class="note">· ${esc(e.title)} · ${esc(new Date(e.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}</span></li>`).join('');
  return `<div class="card alertbar"><div class="acts"><h3>Alerts</h3><span class="sp"></span>${btn}</div><p class="note" style="margin:0">${state}</p>
    ${items ? `<details open><summary>Since this page opened</summary><ul class="feed">${items}</ul></details>` : ''}</div>`;
}

/* ---------------- forms list ---------------- */
function openForms() {
  $('#app').innerHTML = '<p class="note">Loading forms…</p>';
  unsubs.push(fs.onSnapshot(fs.collection(db, 'forms'), s => {
    forms = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0));
    drawForms();
  }, () => { $('#app').innerHTML = '<p class="err">Couldn’t load forms.</p>'; }));
}
function drawForms() {
  if (!forms.length) { $('#app').innerHTML = alertBar() + '<div class="panel" style="margin-top:16px"><h2>No forms yet</h2><p>Start one from a template.</p><div class="bar"><a href="#new"><button class="pri" tabindex="-1">New form</button></a></div></div>'; return; }
  $('#app').innerHTML = `${alertBar()}<h2 style="font-size:26px;margin-top:20px">Your forms</h2>${forms.map(f => {
    const n = Object.keys(f.slots || {}).length;
    return `<div class="card"><div class="acts"><span class="dot" style="background:${cleanTheme(f.theme).accent}"></span><h3>${esc(f.title || 'Untitled')}</h3><span class="pill ${f.open ? 'on' : ''}">${f.open ? 'Open' : 'Closed'}</span>${badge(f.id)}<span class="sp"></span><span class="note" style="margin:0">${n ? `${n} slot${n === 1 ? '' : 's'}` : 'Survey'} · edited ${esc(fmtStamp(f.updatedAt))}</span></div>
      <div class="copy"><input type="text" readonly value="${esc(shareLink(f.id))}" aria-label="Link to share"><button data-copy="${esc(shareLink(f.id))}">Copy link</button></div>
      <div class="acts"><a href="#responses-${esc(f.id)}"><button class="pri" tabindex="-1">Responses</button></a><a href="#edit-${esc(f.id)}"><button tabindex="-1">Edit</button></a><button data-toggle="${esc(f.id)}">${f.open ? 'Close form' : 'Reopen form'}</button><button data-dup="${esc(f.id)}">Duplicate</button><span class="sp"></span><button data-delform="${esc(f.id)}">Delete</button></div></div>`;
  }).join('')}`;
}

function drawNew() {
  $('#app').innerHTML = `<h2 style="font-size:26px">Start a new form</h2>${Object.entries(TEMPLATES).map(([k, t]) => `<div class="card"><div class="acts"><div><h3>${esc(t.name)}</h3><p class="note" style="margin:4px 0 0">${esc(t.blurb)}</p></div><span class="sp"></span><a href="#new-${k}"><button tabindex="-1">Use this</button></a></div></div>`).join('')}`;
}

/* ---------------- editor ---------------- */
async function openEdit(id) {
  genOpen = false;
  $('#app').innerHTML = '<p class="note">Loading…</p>';
  const [f, seats] = await Promise.all([fs.getDoc(fs.doc(db, 'forms', id)), fs.getDocs(fs.collection(db, 'forms', id, 'seats'))]).catch(() => [null, null]);
  if (!f?.exists()) { $('#app').innerHTML = '<p class="err">Form not found.</p>'; return; }
  const d = f.data();
  takenBySlot = {};
  seats.docs.forEach(s => { if (!s.data().vacant) { const k = s.id.split('_')[0]; takenBySlot[k] = (takenBySlot[k] || 0) + 1; } });
  draft = { ...d, id, slots: sortedSlots(d).map(({ id, date = '', time = '', end = '', label = '', cap = 1 }) => ({ id, date, time, end, label, cap })), questions: structuredClone(d.questions || []) };
  draft.slotsOn = !!d.slotQuestion || draft.slots.length > 0;
  draft.theme = cleanTheme(d.theme);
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
    <label class="fld"><span>Submit button text</span><input type="text" id="s-submit" data-s="submitLabel" maxlength="40" placeholder="${slotsOn ? 'Sign up' : 'Submit'}" value="${esc(d.submitLabel || '')}"></label>
    <p class="note" style="margin:-4px 0 0">Leave blank for “${slotsOn ? 'Sign up' : 'Submit'}”. Try “Submit survey”, “Vote” or “RSVP”.</p>
    <div class="acts"><label class="chk"><input type="checkbox" id="s-open" data-s="open" ${d.open ? 'checked' : ''}> Accepting sign-ups</label>
    <label class="chk"><input type="checkbox" id="s-names" data-s="showNames" ${d.showNames ? 'checked' : ''}> Show who signed up on the public calendar</label></div>
  </div>
${emailSection(d)}
${lookSection(d)}

  <h2 style="font-size:22px;margin-top:26px">Slots</h2>
  <div class="card">
    <label class="chk"><input type="checkbox" id="s-slotson" data-act="slotson" ${slotsOn ? 'checked' : ''}> This form has slots people pick from</label>
    ${slotsOn ? `
    <div class="row"><label class="fld"><span>Question above the slots</span><input type="text" id="s-sq" data-s="slotQuestion" value="${esc(d.slotQuestion)}"></label>
    <label class="chk"><input type="checkbox" id="s-sreq" data-s="slotRequired" ${d.slotRequired !== false ? 'checked' : ''}> Picking a slot is required</label></div>
    <label class="fld" style="max-width:520px"><span>How people pick a slot</span><select id="s-picker" data-s="picker">
      <option value="list" ${d.picker !== 'calendar' ? 'selected' : ''}>List of every slot</option>
      <option value="calendar" ${d.picker === 'calendar' ? 'selected' : ''}>Month calendar: pick a day, then a time (best for many slots)</option></select></label>
    ${d.picker !== 'calendar' && d.slots.length > 20 ? '<p class="note" style="margin:0">With this many slots, the month calendar is easier for people to use.</p>' : ''}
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
    <details ${!d.slots.length || genOpen ? 'open' : ''}><summary>Generate many slots at once</summary>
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
    ${q.type === 'grid' ? `<div class="row"><label class="fld"><span>Rows (the things being rated), one per line</span><textarea id="q-${esc(q.id)}-rw" data-f="rows" rows="${Math.max(4, (q.rows || []).length + 1)}">${esc((q.rows || []).join('\n'))}</textarea></label><label class="fld"><span>Columns (the choices), one per line</span><textarea id="q-${esc(q.id)}-o" data-f="options" rows="${Math.max(4, (q.options || []).length + 1)}">${esc((q.options || []).join('\n'))}</textarea></label></div><p class="note" style="margin:0">People pick one column for each row. Required means every row needs an answer.</p>`
      : LISTY.includes(q.type) ? `<label class="fld"><span>${q.type === 'rank' ? 'Items to rank, one per line' : 'Options, one per line'}</span><textarea id="q-${esc(q.id)}-o" data-f="options">${esc((q.options || []).join('\n'))}</textarea></label>` : ''}
    ${q.type === 'rank' ? `<label class="chk"><input type="checkbox" id="q-${esc(q.id)}-sh" data-f="shuffle" ${q.shuffle ? 'checked' : ''}> Shuffle the starting order for each person (avoids favoring the first item)</label>` : ''}
    ${q.type === 'scale' ? `<div class="row"><input type="text" id="q-${esc(q.id)}-lo" data-f="low" placeholder="Label for 1 (optional)" aria-label="Label for 1" value="${esc(q.low || '')}"><input type="text" id="q-${esc(q.id)}-hi" data-f="high" placeholder="Label for 5" aria-label="Label for 5" value="${esc(q.high || '')}"></div>` : ''}
    <input type="text" id="q-${esc(q.id)}-h" data-f="help" placeholder="Help text (optional)" aria-label="Help text" value="${esc(q.help || '')}">
    <div class="acts"><label class="chk"><input type="checkbox" id="q-${esc(q.id)}-r" data-f="required" ${q.required ? 'checked' : ''}> Required</label>
    ${d.showNames && slotsOn ? `<label class="chk"><input type="checkbox" id="q-${esc(q.id)}-p" data-f="public" ${q.public ? 'checked' : ''}> Show answer on the public calendar</label>` : ''}
    <span class="sp"></span><button data-act="up" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button><button data-act="down" ${i === d.questions.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button><button data-act="delq" ${d.questions.length < 2 ? 'disabled' : ''}>Delete</button></div>
  </div>`).join('')}
  <div class="acts"><button data-act="addq">+ Add question</button></div>
  <div class="sticky acts"><button class="pri" data-act="save">Save form</button>${d.id ? `<a href="#responses-${esc(d.id)}"><button tabindex="-1">Responses</button></a>` : ''}<a href="#forms"><button tabindex="-1">Back to forms</button></a><span class="note" id="savenote" style="margin:0">${esc(msg || (dirty ? 'Unsaved changes' : 'All changes saved'))}</span></div>`;
  msg = '';
  preview();
}
function emailSection(d) {
  const qs = d.questions.filter(q => q.type === 'email'), q = emailQuestion(d);
  return `<h2 style="font-size:22px;margin-top:26px">Confirmation email</h2>
  <div class="card">
    <label class="chk"><input type="checkbox" id="s-email" data-s="emailCopy" ${d.emailCopy ? 'checked' : ''}> Email people a copy of their response</label>
    <p class="note" style="margin:0">Includes their answers${d.slotsOn ? ', their slot' : ''} and their private link to change or cancel. They get a new copy each time they change it.</p>
    ${!d.emailCopy ? '' : `
    ${!emailScriptUrl ? '<p class="err" style="margin:0">Emails aren’t connected yet, so none will be sent. See “Confirmation emails” in the README.</p>' : ''}
    ${!qs.length ? '<div class="acts"><span class="err" style="margin:0">This form needs an Email question to know where to send it.</span><button data-act="addemail">+ Add an Email question</button></div>' : ''}
    ${qs.length > 1 ? `<label class="fld" style="max-width:520px"><span>Send it to the address in</span><select id="s-emailq" data-s="emailQuestion">${qs.map(x => `<option value="${esc(x.id)}" ${x === q ? 'selected' : ''}>${esc(x.label || 'Untitled question')}</option>`).join('')}</select></label>` : ''}
    ${q && !q.required ? `<p class="note" style="margin:0">“${esc(q.label || 'Untitled question')}” isn’t required, so anyone who skips it won’t get an email.</p>` : ''}`}
  </div>`;
}
function lookSection(d) {
  const t = d.theme, sel = (k, map) => Object.entries(map).map(([v, n]) => `<option value="${v}" ${t[k] === v ? 'selected' : ''}>${esc(typeof n === 'string' ? n : n.name)}</option>`).join('');
  return `<h2 style="font-size:22px;margin-top:26px">Look</h2>
  <div class="card"><div class="lookgrid">
    <div style="display:grid;gap:12px;align-content:start">
      <div class="fld"><span>Color</span>
        <div class="sw">${PRESETS.map(([n, h]) => `<button type="button" class="swatch" data-swatch="${h}" style="background:${h}" title="${esc(n)}" aria-label="${esc(n)}" aria-pressed="${t.accent === h}"></button>`).join('')}</div>
        <div class="acts" style="margin-top:8px"><input type="color" id="t-accent" data-t="accent" value="${esc(t.accent)}" aria-label="Pick any color"><input type="text" id="t-hex" data-t="hex" value="${esc(t.accent)}" style="max-width:120px" aria-label="Color code" spellcheck="false"><span class="note" style="margin:0">or any color</span></div></div>
      <label class="fld"><span>Header</span><select id="t-header" data-t="header">${sel('header', HEADERS)}</select></label>
      <label class="fld" id="imgfld" ${t.header === 'image' ? '' : 'hidden'}><span>Photo link (starts with https://, wide photos work best)</span><input type="text" id="t-image" data-t="image" value="${esc(t.image)}" placeholder="https://…" spellcheck="false"></label>
      <label class="fld"><span>Font</span><select id="t-font" data-t="font">${sel('font', FONTS)}</select></label>
      <label class="fld"><span>Background</span><select id="t-bg" data-t="bg">${sel('bg', BGS)}</select></label>
      <label class="fld"><span>Corners</span><select id="t-corners" data-t="corners">${sel('corners', CORNERS)}</select></label>
      <button type="button" class="link" data-act="resetlook" style="justify-self:start;padding:0">Reset to the default look</button>
    </div>
    <div><span class="note" style="margin:0 0 6px;display:block">Preview</span>
      <div id="pv" class="themed" inert>
        <header class="top"><div class="pvw"><h1 id="pv-t">${esc(d.title || 'Untitled form')}</h1><p id="pv-d">${esc(d.description || 'A short description appears here.')}</p></div></header>
        <div class="pvw" style="padding-top:8px;padding-bottom:20px">
          <div class="q"><span class="l">${esc(d.slotQuestion || 'Pick a slot')} <span class="req">*</span></span>
            <label class="opt"><input type="radio" name="pvr" checked> Mon, Jan 11 · 10:00 AM</label><label class="opt"><input type="radio" name="pvr"> Wed, Jan 13 · 10:00 AM <small>· 2 of 3 spots left</small></label></div>
          <div class="q"><span class="l">Name</span><input type="text" value="Ann Lee"></div>
          <div class="bar"><button class="pri" type="button" id="pv-b">${esc((d.submitLabel || '').trim() || (d.slotsOn ? 'Sign up' : 'Submit'))}</button><button type="button">Cancel</button></div>
          <div class="pvcal"><div class="chip full"><small>Mon</small><span>Ann Lee</span></div><div class="chip part"><small>Wed</small><span>2 of 3 open</span></div><div class="chip open"><small>Fri</small><span>Open</span></div></div>
        </div>
      </div>
    </div>
  </div></div>`;
}
const preview = () => { const pv = $('#pv'); if (pv) applyTheme(pv, draft.theme); };
function setAccent(h, from) {
  draft.theme.accent = h.toLowerCase();
  if (from !== 't-accent') $('#t-accent').value = draft.theme.accent;
  if (from !== 't-hex') $('#t-hex').value = draft.theme.accent;
  document.querySelectorAll('.swatch').forEach(b => b.setAttribute('aria-pressed', b.dataset.swatch === draft.theme.accent));
  preview(); markDirty();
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
  const keep = ['g-from', 'g-to', 'g-start', 'g-end', 'g-len', 'g-cap'].map(id => [id, $('#' + id).value]), wds = [...document.querySelectorAll('[data-wd]')].map(x => x.checked);
  draft.slots.push(...add); genOpen = true; markDirty(); drawEdit();
  keep.forEach(([id, v]) => { $('#' + id).value = v; }); document.querySelectorAll('[data-wd]').forEach((x, i) => { x.checked = wds[i]; });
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
  d.questions.forEach((q, i) => {
    const name = `Question ${i + 1}${q.label?.trim() ? ` (“${q.label.trim()}”)` : ''}`;
    if (q.type === 'grid' && (!gridRows(q).length || opts(q).length < 2)) problems.push(`${name} needs at least one row and two columns.`);
    if (q.type === 'rank' && opts(q).length < 2) problems.push(`${name} needs at least two items to rank.`);
  });
  if (d.emailCopy && !emailQuestion(d)) problems.push('To send confirmation emails, add an Email question.');
  if (d.theme.header === 'image' && d.theme.image && !cleanTheme(d.theme).image) problems.push('The photo link must be a full web address starting with https://');
  if (problems.length) { $('#savenote').textContent = problems[0]; $('#savenote').style.color = 'var(--err)'; return; }
  const slotsOn = d.slotsOn;
  const data = {
    theme: cleanTheme(d.theme), picker: d.picker === 'calendar' ? 'calendar' : 'list', title: d.title.trim(), description: d.description || '', thanks: d.thanks || '', submitLabel: (d.submitLabel || '').trim().slice(0, 40), open: !!d.open, showNames: !!d.showNames,
    emailCopy: !!d.emailCopy, emailQuestion: (d.emailCopy && emailQuestion(d)?.id) || '',
    slotQuestion: slotsOn ? ((d.slotQuestion || '').trim() || 'Pick a slot') : '', slotRequired: d.slotRequired !== false, slots: slotsOn ? slots : {},
    questions: d.questions.map(q => {
      const o = { id: q.id, type: q.type, label: (q.label || '').trim(), required: !!q.required };
      if (q.help?.trim()) o.help = q.help.trim();
      if (LISTY.includes(q.type)) o.options = opts(q);
      if (q.type === 'grid') o.rows = gridRows(q);
      if (q.type === 'rank' && q.shuffle) o.shuffle = true;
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
  viewing = { id, prevSeen: keep.get('seen:' + id, Date.now()), prevKnown: keep.get('known:' + id, {}) };
  if (live[id]?.ready) { markSeen(id); refreshBadges(); }
  $('#app').innerHTML = '<p class="note">Loading responses…</p>';
  unsubs.push(fs.onSnapshot(fs.doc(db, 'forms', id), s => { resp.form = s.exists() ? s.data() : null; drawResponses(); }));
  unsubs.push(fs.onSnapshot(fs.collection(db, 'forms', id, 'responses'), s => { resp.rows = s.docs.map(d => ({ token: d.id, ...d.data() })); drawResponses(); }, () => { $('#app').innerHTML = '<p class="err">Couldn’t load responses.</p>'; }));
  unsubs.push(fs.onSnapshot(fs.collection(db, 'forms', id, 'seats'), s => { resp.seats = s.docs.map(d => ({ id: d.id, ...d.data() })); drawResponses(); }));
}
// On screen a grid or ranking answer is one cell; in the CSV each row (grid) or item (ranking) gets its own column.
const cols = (q, wide) => !wide ? [{ head: q.label || 'Untitled', val: a => answerText(a?.[q.id], q) }]
  : q.type === 'grid' ? gridRows(q).map(r => ({ head: `${q.label || 'Untitled'} [${r}]`, val: a => a?.[q.id]?.[r] ?? '' }))
  : q.type === 'rank' ? opts(q).map(o => ({ head: `${q.label || 'Untitled'} [${o}]`, val: a => { const v = cleanAnswer(q, a?.[q.id]); return v ? v.indexOf(o) + 1 : ''; } }))
  : [{ head: q.label || 'Untitled', val: a => answerText(a?.[q.id], q) }];
function table(wide = false) {
  const f = resp.form, qs = f?.questions || [], slots = f?.slots || {}, hasSlots = Object.keys(slots).length > 0;
  const order = sortedSlots(f).map(s => s.id);
  const rows = resp.rows.map(r => {
    const seat = Object.keys(r.seats || {})[0], slotId = seat?.split('_')[0];
    return { r, slotId, seat, sortKey: slotId ? order.indexOf(slotId) : 1e9 };
  }).sort((a, b) => a.sortKey - b.sortKey || (a.r.at?.seconds || 0) - (b.r.at?.seconds || 0));
  const qc = qs.flatMap(q => cols(q, wide));
  const head = [...(hasSlots ? [f.slotQuestion || 'Slot'] : []), 'Signed up', ...qc.map(c => c.head)];
  const data = rows.map(({ r, slotId }) => [...(hasSlots ? [slotId && slots[slotId] ? slotText(slots[slotId]) : '(no slot)'] : []), fmtStamp(r.at), ...qc.map(c => c.val(r.answers))]);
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
  ${cancelledSince(rows)}
  ${summaries(f, resp.rows)}
  ${rows.length ? `<div class="scroll"><table><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}<th></th></tr></thead><tbody>${data.map((row, i) => `<tr class="${rowTag(rows[i].r)}">${row.map((c, j) => `<td>${j === 0 && rowTag(rows[i].r) ? `<span class="pill alert">${rowTag(rows[i].r) === 'is-new' ? 'New' : 'Changed'}</span> ` : ''}${esc(c)}</td>`).join('')}<td class="act"><button data-elink="${esc(rows[i].r.token)}" title="Copy this person’s private edit link to send them">Copy edit link</button> <button data-delresp="${esc(rows[i].r.token)}">Remove</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="panel" style="margin-top:16px"><p style="margin:0">No responses yet. Share the link above.</p></div>'}`;
}
// Results for grid and ranking questions, which are hard to read row by row.
function summaries(f, list) {
  const out = [];
  for (const q of f.questions || []) {
    if (q.type === 'grid') {
      const cs = opts(q), rs = gridRows(q);
      const n = (r, c) => list.filter(x => x.answers?.[q.id]?.[r] === c).length;
      out.push(`<div class="card"><h3>${esc(q.label || 'Untitled')}</h3><div class="scroll"><table><thead><tr><th></th>${cs.map(c => `<th class="n">${esc(c)}</th>`).join('')}</tr></thead><tbody>${rs.map(r => {
        const counts = cs.map(c => n(r, c)), tot = counts.reduce((a, b) => a + b, 0) || 1, top = Math.max(...counts);
        return `<tr><th>${esc(r)}</th>${counts.map(k => `<td class="heat" style="background:color-mix(in srgb, var(--accent) ${Math.round(40 * k / tot)}%, transparent)${k === top && k ? ';font-weight:700' : ''}">${k || '–'}${k === top && k ? ' ★' : ''}</td>`).join('')}</tr>`;
      }).join('')}</tbody></table></div><p class="note" style="margin:6px 0 0">Number of people choosing each column; darker = more. ★ marks the most common answer in each row.</p></div>`);
    }
    if (q.type === 'rank') {
      const items = opts(q), ranked = list.map(x => cleanAnswer(q, x.answers?.[q.id])).filter(Boolean);
      if (!ranked.length) { out.push(`<div class="card"><h3>${esc(q.label || 'Untitled')}</h3><p class="note" style="margin:0">No rankings yet.</p></div>`); continue; }
      const stats = items.map(o => { const p = ranked.map(a => a.indexOf(o) + 1); return { o, avg: p.reduce((a, b) => a + b, 0) / p.length, first: p.filter(x => x === 1).length }; }).sort((a, b) => a.avg - b.avg || b.first - a.first);
      out.push(`<div class="card"><h3>${esc(q.label || 'Untitled')}</h3><table><thead><tr><th class="n">Overall</th><th>Item</th><th class="n">Average rank</th><th class="n">Ranked #1</th></tr></thead><tbody>${stats.map((x, i) => `<tr><td class="n"><b>${i + 1}</b></td><td>${esc(x.o)}<span class="meter" style="width:${Math.round(100 * (items.length - x.avg + 1) / items.length)}%" aria-hidden="true"></span></td><td class="n">${x.avg.toFixed(1)}</td><td class="n">${x.first}</td></tr>`).join('')}</tbody></table><p class="note" style="margin:6px 0 0">From ${ranked.length} ranking${ranked.length === 1 ? '' : 's'}. Lower average = ranked higher.</p></div>`);
    }
  }
  return out.length ? `<div class="sum">${out.join('')}</div>` : '';
}
const rowTag = r => !viewing || viewing.id !== resp.id ? '' : ms(r.at) > viewing.prevSeen ? 'is-new' : ms(r.updatedAt) > viewing.prevSeen ? 'is-changed' : '';
function cancelledSince(rows) {
  if (!viewing || viewing.id !== resp.id) return '';
  const now = new Set(resp.rows.map(r => r.token));
  const gone = Object.entries(viewing.prevKnown).filter(([t]) => !now.has(t) && !selfRemoved.has(t)).map(([, l]) => l);
  return gone.length ? `<p class="note">Cancelled since your last visit: ${gone.map(esc).join('; ')}</p>` : '';
}
function csv() {
  const { head, data } = table(true), c = v => `"${String(v).replace(/"/g, '""')}"`;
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
  if (t.id === 'out') { Object.values(live).forEach(L => L.unsub?.()); Object.keys(live).forEach(k => delete live[k]); watchStarted = false; await signOut(auth); return; }
  if (t.dataset.copy) { navigator.clipboard?.writeText(t.dataset.copy).then(() => { t.textContent = 'Copied'; setTimeout(() => t.textContent = 'Copy link', 1500); }); return; }
  if (t.dataset.elink) { const l = new URL(`./?f=${encodeURIComponent(resp.id)}&e=${encodeURIComponent(t.dataset.elink)}`, location.href).href; navigator.clipboard?.writeText(l).then(() => { t.textContent = 'Copied'; setTimeout(() => t.textContent = 'Copy edit link', 1500); }); return; }
  if (await confirmTwice(t)) return;
  if (t.dataset.toggle) { const f = forms.find(x => x.id === t.dataset.toggle); await fs.setDoc(fs.doc(db, 'forms', f.id), { open: !f.open, updatedAt: fs.serverTimestamp() }, { merge: true }); return; }
  if (t.dataset.dup) { const { id, ...f } = forms.find(x => x.id === t.dataset.dup); const nid = rand(10); await fs.setDoc(fs.doc(db, 'forms', nid), { ...f, title: 'Copy of ' + f.title, open: false, createdAt: fs.serverTimestamp(), updatedAt: fs.serverTimestamp(), createdBy: user.email }); return; }
  if (t.dataset.delform) { t.disabled = true; await deleteForm(t.dataset.delform); return; }
  if (t.dataset.delresp) {
    const r = resp.rows.find(x => x.token === t.dataset.delresp); t.disabled = true; selfRemoved.add(r.token);
    const b = fs.writeBatch(db);
    Object.keys(r.seats || {}).forEach(s => b.delete(fs.doc(db, 'forms', resp.id, 'seats', s)));
    b.delete(fs.doc(db, 'forms', resp.id, 'responses', r.token));
    await b.commit().catch(() => { t.disabled = false; });
    return;
  }
  if (t.dataset.deladmin) { await fs.deleteDoc(fs.doc(db, 'admins', t.dataset.deladmin)); return; }
  if (t.dataset.swatch && draft) { setAccent(t.dataset.swatch); return; }
  const a = t.dataset.act; if (!a || (!draft && !['csv', 'orphans', 'notifyon', 'notifytoggle'].includes(a))) return;
  if (a === 'resetlook') { draft.theme = { ...DEFAULT_THEME }; markDirty(); drawEdit(); return; }
  if (a === 'notifyon') { try { await Notification.requestPermission(); } catch {} keep.set('notify', true); drawForms(); return; }
  if (a === 'notifytoggle') { keep.set('notify', !keep.get('notify', true)); drawForms(); return; }
  if (a === 'csv') { const blob = new Blob(['\ufeff' + csv()], { type: 'text/csv' }); const u = URL.createObjectURL(blob); const l = document.createElement('a'); l.href = u; l.download = (resp.form.title || 'responses').replace(/[^\w -]+/g, '').trim() + '.csv'; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); return; }
  if (a === 'orphans') { const claimed = new Set(resp.rows.flatMap(r => Object.keys(r.seats || {}))); const b = fs.writeBatch(db); resp.seats.filter(s => !s.vacant && !claimed.has(s.id)).slice(0, 450).forEach(s => b.delete(fs.doc(db, 'forms', resp.id, 'seats', s.id))); await b.commit(); return; }
  if (a === 'save') { saveForm(); return; }
  if (a === 'gen') { generate(); return; }
  if (a === 'addslot') { const last = draft.slots.at(-1); draft.slots.push({ id: sid(), date: last?.date || '', time: '', end: '', label: '', cap: last?.cap || 1 }); markDirty(); drawEdit(); return; }
  if (a === 'clearopen') { draft.slots = draft.slots.filter(s => takenBySlot[s.id]); markDirty(); drawEdit(); return; }
  if (a === 'delslot') { draft.slots.splice(+t.closest('[data-si]').dataset.si, 1); markDirty(); drawEdit(); return; }
  if (a === 'addq') { draft.questions.push(Q('short', '')); markDirty(); drawEdit(); document.querySelector('.card[data-i]:last-of-type input')?.focus(); return; }
  if (a === 'addemail') { const n = draft.questions.findIndex(q => /name/i.test(q.label || '')); draft.questions.splice(n + 1, 0, Q('email', 'Email', { required: true })); markDirty(); drawEdit(); return; }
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
  if (el.dataset.t) {
    const k = el.dataset.t;
    if (k === 'accent') return setAccent(el.value, 't-accent');
    if (k === 'hex') { const v = el.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(v)) setAccent(v.startsWith('#') ? v : '#' + v, 't-hex'); return; }
    draft.theme[k] = el.value.trim();
    if (k === 'header') $('#imgfld').hidden = el.value !== 'image';
    preview(); markDirty(); return;
  }
  if (el.dataset.s) {
    draft[el.dataset.s] = el.type === 'checkbox' ? el.checked : el.value;
    if (el.dataset.s === 'submitLabel' && $('#pv-b')) $('#pv-b').textContent = el.value.trim() || (draft.slotsOn ? 'Sign up' : 'Submit');
    if (el.dataset.s === 'title' && $('#pv-t')) $('#pv-t').textContent = el.value || 'Untitled form';
    if (el.dataset.s === 'description' && $('#pv-d')) $('#pv-d').textContent = el.value || 'A short description appears here.';
    markDirty(); if (['showNames', 'picker', 'emailCopy'].includes(el.dataset.s)) drawEdit(); return;
  }
  if (el.dataset.sf) { const s = draft.slots[+el.closest('[data-si]').dataset.si]; s[el.dataset.sf] = el.dataset.sf === 'cap' ? el.value : el.value; markDirty(); return; }
  const box = el.closest('[data-i]'); if (!box || !el.dataset.f) return;
  const q = draft.questions[+box.dataset.i], f = el.dataset.f;
  if (f === 'options' || f === 'rows') q[f] = el.value.split('\n');
  else if (f === 'required' || f === 'public' || f === 'shuffle') q[f] = el.checked;
  else q[f] = el.value;
  markDirty();
  if (f === 'required' && q.type === 'email' && draft.emailCopy) { drawEdit(); return; }
  if (f === 'type' && e.type === 'change') { if (q.type === 'grid') { if (opts(q).length < 2) q.options = ['Poor', 'Fair', 'Good', 'Excellent']; if (!gridRows(q).length) q.rows = ['Row 1', 'Row 2']; }
    else if (q.type === 'rank' && opts(q).length < 2) q.options = ['Item 1', 'Item 2', 'Item 3'];
    else if (LISTY.includes(q.type) && !opts(q).length) q.options = ['Option 1', 'Option 2'];
    drawEdit(); }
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
    if (isAdmin && !watchStarted) { watchStarted = true; fs.onSnapshot(fs.collection(db, 'forms'), s => { const list = s.docs.map(d => ({ id: d.id, ...d.data() })); watchForms(list); if (!forms.length) forms = list.sort((a, b) => (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0)); }, () => {}); }
  });
} else go();
