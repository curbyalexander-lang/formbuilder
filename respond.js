// Respondent page: index.html?f=<formId>  (private edit link: &e=<token>)
import { db, fs, configured, $, esc, rand, sha, opts, parseDate, fmtDay, slotText, timeText, fmtTime, sortedSlots, answerText, siteName, applyTheme } from './lib.js';

const params = new URLSearchParams(location.search);
const FID = params.get('f') || '';
const KEY = 'signup:' + FID;
const store = {
  get() { try { return localStorage.getItem(KEY); } catch { return null; } },
  set(v) { try { localStorage.setItem(KEY, v); } catch {} },
  del() { try { localStorage.removeItem(KEY); } catch {} },
};

let form = null, formReady = false, seats = {}, token = null, mine = null, mineReady = false;
let editing = false, answers = {}, pick = '', errs = {}, busy = false, notice = '', justSaved = false, armedCancel = false;
let lastKey = '';
let viewMonth = null, selDay = null; // month calendar picker: 'YYYY-MM' and 'YYYY-MM-DD'

const nowMinutes = () => { const t = new Date(); return t.getHours() * 60 + t.getMinutes(); };
function slotPast(s) {
  const d = parseDate(s.date); if (!d) return false;
  const t = new Date(), today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
  if (d < today) return true;
  if (d > today) return false;
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.time || '');
  return !!m && +m[1] * 60 + +m[2] <= nowMinutes();
}

const seatRef = id => fs.doc(db, 'forms', FID, 'seats', id);
const respRef = t => fs.doc(db, 'forms', FID, 'responses', t);
const hasSlots = () => !!form && Object.keys(form.slots || {}).length > 0;
const mySeat = () => (mine ? Object.keys(mine.seats || {})[0] : null) || null;
const mySlot = () => mySeat()?.split('_')[0] || null;
const takenIn = id => seats[id] || [];
const spotsLeft = s => (s.cap || 1) - takenIn(s.id).length + (mySlot() === s.id ? 1 : 0);
const pubQs = () => (form?.questions || []).filter(q => q.public);
const editLink = () => `${location.origin}${location.pathname}?f=${encodeURIComponent(FID)}&e=${encodeURIComponent(token)}`;
const available = s => mySlot() === s.id || (spotsLeft(s) > 0 && !slotPast(s));
const useCal = () => form?.picker === 'calendar' && sortedSlots(form).some(s => parseDate(s.date));
const fillable = () => form && form.open && !busy && (!mine || editing);

/* ---------------- rendering ---------------- */
function head() {
  $('#title').textContent = form?.title || (formReady ? 'Form not found' : 'Loading…');
  $('#desc').textContent = form?.description || '';
  document.title = form?.title ? `${form.title} · ${siteName}` : siteName;
}

function slotPicker() { return useCal() ? calPicker() : listPicker(sortedSlots(form)); }

function listPicker(slots) {
  const list = slots.filter(available);
  if (!list.length) return '<p class="err">Every slot is full.</p>';
  let lastDate = null;
  return list.map(s => {
    const d = parseDate(s.date), left = spotsLeft(s);
    const sub = [timeText(s), s.label].filter(Boolean).join(' · ');
    const group = d && sub && s.date !== lastDate ? `<div class="daygroup">${esc(fmtDay(d))}</div>` : '';
    lastDate = d && sub ? s.date : null;
    const text = d ? (sub || fmtDay(d)) : slotText(s);
    const extra = mySlot() === s.id ? 'your current slot' : (s.cap || 1) > 1 ? `${left} of ${s.cap} spots left` : '';
    return `${group}<label class="opt"><input type="radio" name="slot" id="slot-${esc(s.id)}" value="${esc(s.id)}" ${pick === s.id ? 'checked' : ''}><span>${esc(text)} ${extra ? `<small>· ${esc(extra)}</small>` : ''}</span></label>`;
  }).join('');
}

// Month calendar: highlighted days have open slots; choosing a day shows its times.
const ymdKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function calData() {
  const all = sortedSlots(form), byDay = {};
  all.filter(s => parseDate(s.date)).forEach(s => (byDay[s.date] ??= []).push(s));
  const days = Object.keys(byDay).sort();
  return { all, byDay, days, openDays: days.filter(k => byDay[k].some(available)), months: [...new Set(days.map(k => k.slice(0, 7)))] };
}
function calPicker() {
  const { all, byDay, days, openDays, months } = calData();
  const pickDate = pick && form.slots?.[pick]?.date;
  if (!viewMonth || !months.includes(viewMonth)) {
    const start = pickDate || openDays[0] || days[0];
    viewMonth = start.slice(0, 7);
    selDay = pickDate || openDays.find(k => k.startsWith(viewMonth)) || null;
  }
  const [y, m] = viewMonth.split('-').map(Number), first = new Date(y, m - 1, 1), count = new Date(y, m, 0).getDate();
  const today = ymdKey(new Date()), mi = months.indexOf(viewMonth);
  const cells = Array.from({ length: first.getDay() }, () => '<div class="mc pad"></div>');
  for (let n = 1; n <= count; n++) {
    const k = `${viewMonth}-${String(n).padStart(2, '0')}`, its = byDay[k];
    if (!its) { cells.push(`<div class="mc${k === today ? ' today' : ''}"><span class="n">${n}</span></div>`); continue; }
    const open = its.filter(s => available(s) && mySlot() !== s.id).length, mine = its.some(s => s.id === mySlot());
    const state = open ? 'open' : mine ? 'open' : 'full';
    const word = open ? `${open} open` : mine ? 'yours' : 'Full';
    cells.push(`<button type="button" class="mc has ${state}${k === today ? ' today' : ''}" data-day="${k}" aria-pressed="${selDay === k}" aria-label="${esc(fmtDay(parseDate(k)))}: ${esc(word)}"><span class="n">${n}</span><span class="c">${esc(word)}</span>${pick && its.some(s => s.id === pick) ? '<span class="dotpick" aria-hidden="true"></span>' : ''}</button>`);
  }
  const monthOpen = openDays.some(k => k.startsWith(viewMonth));
  const nextOpen = openDays.find(k => k.slice(0, 7) > viewMonth);
  let panel;
  if (selDay && byDay[selDay]) {
    const its = byDay[selDay];
    panel = `<h4>${esc(parseDate(selDay).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }))}</h4><div class="times">${its.map(s => {
      const t = fmtTime(s.time) || s.label || 'All day', sub = [s.end && s.time ? `to ${fmtTime(s.end)}` : '', s.time ? s.label : ''].filter(Boolean).join(' · '), left = spotsLeft(s), cap = s.cap || 1;
      if (!available(s)) {
        const who = form.showNames ? takenIn(s.id).map(x => pubQs().map(q => x.pub?.[q.id]).filter(Boolean).join(' · ')).filter(Boolean).join(', ') : '';
        return `<span class="tp off"><b>${esc(t)}</b><small>${esc(slotPast(s) ? 'Past' : who || 'Taken')}</small></span>`;
      }
      const note = [sub, mySlot() === s.id ? 'your current slot' : cap > 1 ? `${left} of ${cap} left` : ''].filter(Boolean).join(' · ');
      return `<label class="tp"><input type="radio" name="slot" id="slot-${esc(s.id)}" value="${esc(s.id)}" ${pick === s.id ? 'checked' : ''}><b>${esc(t)}</b>${note ? `<small>${esc(note)}</small>` : ''}</label>`;
    }).join('')}</div>`;
  } else panel = `<p class="note" style="margin:0">${monthOpen ? 'Choose a highlighted day to see its open times.' : 'No open times this month.'}${!monthOpen && nextOpen ? ` <button type="button" class="link" data-jump="${nextOpen}">Go to the next open day</button>` : ''}</p>`;
  const undated = all.filter(s => !parseDate(s.date));
  return `<div class="mcal">
    <div class="mhead"><button type="button" data-mon="-1" ${mi <= 0 ? 'disabled' : ''} aria-label="Previous month">‹</button><h3 aria-live="polite">${esc(first.toLocaleDateString([], { month: 'long', year: 'numeric' }))}</h3><button type="button" data-mon="1" ${mi >= months.length - 1 ? 'disabled' : ''} aria-label="Next month">›</button></div>
    <div class="mgrid">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => `<div class="mdow" aria-hidden="true">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][i]}</div>`).join('')}${cells.join('')}</div>
    <div class="mpanel">${panel}</div>
    ${undated.length ? `<div class="daygroup">Other options</div>${listPicker(undated)}` : ''}
  </div>`;
}
function setMonth(k, focusSel) {
  const box = $('#slotbox'); if (!box) return;
  box.innerHTML = slotPicker();
  if (focusSel) box.querySelector(focusSel)?.focus();
}

function field(q) {
  const v = answers[q.id], n = esc(q.id);
  if (q.type === 'long') return `<textarea id="a-${n}" data-q="${n}">${esc(v || '')}</textarea>`;
  if (q.type === 'choice') return opts(q).map((o, i) => `<label class="opt"><input type="radio" id="a-${n}-${i}" name="${n}" data-q="${n}" value="${esc(o)}" ${v === o ? 'checked' : ''}>${esc(o)}</label>`).join('');
  if (q.type === 'checks') return opts(q).map((o, i) => `<label class="opt"><input type="checkbox" id="a-${n}-${i}" data-q="${n}" value="${esc(o)}" ${(v || []).includes(o) ? 'checked' : ''}>${esc(o)}</label>`).join('');
  if (q.type === 'dropdown') return `<select id="a-${n}" data-q="${n}"><option value="">Choose…</option>${opts(q).map(o => `<option value="${esc(o)}" ${v === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  if (q.type === 'scale') return `<div class="scale">${q.low ? `<small>${esc(q.low)}</small>` : ''}${[1, 2, 3, 4, 5].map(k => `<label><input type="radio" id="a-${n}-${k}" name="${n}" data-q="${n}" value="${k}" ${String(v) === String(k) ? 'checked' : ''} aria-label="${k}"><span>${k}</span></label>`).join('')}${q.high ? `<small>${esc(q.high)}</small>` : ''}</div>`;
  const t = q.type === 'email' ? 'email' : q.type === 'date' ? 'date' : 'text';
  return `<input type="${t}" id="a-${n}" data-q="${n}" value="${esc(v || '')}" ${q.type === 'email' ? 'autocomplete="email"' : ''}>`;
}

function signedUpPanel() {
  const seat = mySeat(), slot = seat && form.slots?.[mySlot()];
  return `<div class="panel">
    <h2>${justSaved ? 'You’re signed up' : 'Your sign-up'}</h2>
    ${justSaved ? `<p>${esc(form.thanks || 'Thanks — your response has been recorded.')}</p>` : ''}
    ${slot ? `<p><b>${esc(form.slotQuestion || 'Slot')}:</b> ${esc(slotText(slot))}</p>` : ''}
    <p class="note" style="margin-top:10px">Your private link to change or cancel this sign-up. This browser remembers it; save it if you might use another device.</p>
    <div class="copy"><input type="text" id="elink" readonly value="${esc(editLink())}" aria-label="Your private edit link"><button id="copyLink">Copy</button></div>
    ${form.open ? `<div class="bar"><button id="edit">Change my sign-up</button><button id="cancel">${armedCancel ? 'Yes, cancel it' : 'Cancel my sign-up'}</button></div>` : '<p class="note">This form is closed, so sign-ups can no longer be changed.</p>'}
  </div>`;
}

function draw(force) {
  head();
  const key = JSON.stringify([formReady, !!form, form?.updatedAt?.seconds, form?.open, mineReady, !!mine, mySeat(), editing, busy, errs, notice, justSaved, armedCancel]);
  if (!force && key === lastKey) { patchSlots(); return; }
  lastKey = key;
  const el = $('#app');
  if (!configured) { el.innerHTML = '<div class="panel"><h2>Almost ready</h2><p>Paste your Firebase settings into <code>config.js</code> to turn this page on.</p></div>'; return; }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(FID)) { el.innerHTML = '<div class="panel"><h2>No form selected</h2><p>Use the link you were sent, which ends in <code>?f=</code> and a code.</p></div>'; return; }
  if (!formReady || (token && !mineReady)) { el.innerHTML = '<p class="note">Loading…</p>'; return; }
  if (!form) { el.innerHTML = '<div class="panel"><h2>Form not found</h2><p>Check that you used the full link.</p></div>'; return; }
  const top = notice ? `<p class="note" role="status" style="margin:0 0 12px">${esc(notice)}</p>` : '';
  if (mine && !editing) { el.innerHTML = top + signedUpPanel(); return; }
  if (!form.open) { el.innerHTML = top + '<div class="panel"><h2>This form is closed</h2><p>It isn’t taking sign-ups right now.</p></div>'; return; }
  const qs = form.questions || [];
  el.innerHTML = top + `<form id="f" novalidate>
    ${hasSlots() ? `<div class="q"><span class="l" id="slot-l">${esc(form.slotQuestion || 'Pick a slot')} ${form.slotRequired !== false ? '<span class="req" aria-label="required">*</span>' : ''}</span>
      <div id="slotbox" role="radiogroup" aria-labelledby="slot-l">${slotPicker()}</div>${errs.slot ? `<p class="err">${esc(errs.slot)}</p>` : ''}</div>` : ''}
    ${qs.map(q => `<div class="q" data-qid="${esc(q.id)}"><label class="l" ${['choice', 'checks', 'scale'].includes(q.type) ? '' : `for="a-${esc(q.id)}"`}>${esc(q.label || 'Untitled question')} ${q.required ? '<span class="req" aria-label="required">*</span>' : ''}</label>${q.help ? `<p class="help">${esc(q.help)}</p>` : ''}${field(q)}${q.public && form.showNames ? '<p class="note" style="margin-top:6px">Shown on the public calendar.</p>' : ''}${errs[q.id] ? `<p class="err">${esc(errs[q.id])}</p>` : ''}</div>`).join('')}
    <div class="bar"><button class="pri" type="submit" ${busy ? 'disabled' : ''}>${busy ? 'Saving…' : mine ? 'Save changes' : 'Sign up'}</button>${mine ? '<button type="button" id="back">Keep my current sign-up</button>' : ''}</div>
    ${errs._ ? `<p class="err">${esc(errs._)}</p>` : ''}
  </form>`;
}

// Live seat changes only redraw the slot list, so nothing the person typed is lost.
function patchSlots() {
  const box = $('#slotbox');
  if (!box || !hasSlots()) return;
  if (pick && !sortedSlots(form).some(s => s.id === pick && available(s)) && !busy) {
    pick = ''; errs.slot = 'That slot just filled up. Please pick another.'; draw(true); return;
  }
  const had = box.contains(document.activeElement);
  box.innerHTML = slotPicker();
  const day = document.activeElement?.dataset?.day;
  if (had) (day ? box.querySelector(`[data-day="${day}"]`) : box.querySelector('input:checked, input'))?.focus();
}

function drawCal() {
  const el = $('#cal');
  if (!form || !hasSlots() || useCal()) { el.innerHTML = ''; return; }
  const all = sortedSlots(form), dated = all.filter(s => parseDate(s.date)), undated = all.filter(s => !parseDate(s.date));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const can = fillable();
  const chip = s => {
    const t = takenIn(s.id), cap = s.cap || 1, left = cap - t.length;
    const when = parseDate(s.date) ? [timeText(s), s.label].filter(Boolean).join(' · ') : slotText(s);
    const who = form.showNames ? t.map(x => (pubQs().map(q => x.pub?.[q.id]).filter(Boolean).join(' · ') || 'Signed up') + (x.id === mySeat() ? ' (you)' : '')) : [];
    const mineHere = mySlot() === s.id;
    const status = left <= 0 ? (cap === 1 && !who.length ? (mineHere ? 'Taken (you)' : 'Taken') : cap > 1 ? 'Full' : '') : cap > 1 ? `${left} of ${cap} open` : 'Open';
    const past = parseDate(s.date) && parseDate(s.date) < today;
    const cls = left <= 0 ? 'full' : t.length ? 'part' : 'open';
    const inner = `${when ? `<small>${esc(when)}</small>` : ''}${status ? `<span>${esc(status)}${mineHere && !who.length && left > 0 ? ' · you' : ''}</span>` : ''}${who.map(w => `<span class="who">${esc(w)}</span>`).join('')}`;
    return left > 0 && can && !past
      ? `<button type="button" class="chip ${cls}" data-pick="${esc(s.id)}">${inner}</button>`
      : `<div class="chip ${cls}">${inner}</div>`;
  };
  const filled = all.reduce((n, s) => n + Math.min(takenIn(s.id).length, s.cap || 1), 0), total = all.reduce((n, s) => n + (s.cap || 1), 0);
  let grid = '', agenda = '';
  if (dated.length) {
    const byDay = {};
    dated.forEach(s => (byDay[s.date] ??= []).push(s));
    const weeks = new Map();
    for (const s of dated) { const d = parseDate(s.date); const w = new Date(d); w.setDate(d.getDate() - d.getDay()); weeks.set(w.getTime(), w); }
    const heads = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    let prev = null;
    grid = `<div class="grid">${heads.map(h => `<div class="dow">${h}</div>`).join('')}${[...weeks.values()].map(w => {
      const gap = prev && (w - prev) > 8 * 864e5 ? '<div class="gap">…</div>' : '';
      prev = w;
      return gap + Array.from({ length: 7 }, (_, i) => {
        const d = new Date(w); d.setDate(w.getDate() + i);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const its = byDay[key] || [];
        return `<div class="day${its.length ? ' has' : ''}${d < today ? ' gone' : ''}${d.getTime() === today.getTime() ? ' now' : ''}"><div class="dn">${i === 0 || d.getDate() === 1 ? esc(d.toLocaleDateString([], { month: 'short' })) + ' ' : ''}${d.getDate()}</div>${its.map(chip).join('')}</div>`;
      }).join('');
    }).join('')}</div>`;
    agenda = `<div class="agenda">${Object.entries(byDay).map(([k, its]) => `<div class="ag"><div class="agd">${esc(fmtDay(parseDate(k)))}</div><div>${its.map(chip).join('')}</div></div>`).join('')}</div>`;
  }
  const rest = undated.length ? `<div class="agenda" style="display:block;margin-top:${dated.length ? 16 : 0}px">${undated.map(s => `<div class="ag"><div class="agd">${dated.length ? 'Other' : ''}</div><div>${chip(s)}</div></div>`).join('')}</div>` : '';
  el.innerHTML = `<div class="calhead"><h2>${form.showNames ? 'Who’s signed up' : 'Availability'}</h2><span class="note" style="margin:0">${filled} of ${total} spots filled · updates live</span></div>${grid}${agenda}${rest}`;
}

const drawAll = () => { draw(); drawCal(); };

/* ---------------- saving ---------------- */
function validate() {
  errs = {};
  if (hasSlots() && form.slotRequired !== false && !pick) errs.slot = 'Please pick a slot.';
  for (const q of form.questions || []) {
    const v = answers[q.id], empty = v == null || v === '' || (Array.isArray(v) && !v.length);
    if (q.required && empty) errs[q.id] = 'This question is required.';
    else if (q.type === 'email' && !empty && !/^\S+@\S+\.\S+$/.test(v)) errs[q.id] = 'Enter a valid email address.';
  }
  return !Object.keys(errs).length;
}

function freeIndex(slotId) {
  const cap = form.slots?.[slotId]?.cap || 1, used = new Set(takenIn(slotId).map(x => x.k));
  for (let k = 0; k < cap; k++) if (!used.has(k)) return k;
  return -1;
}

async function refreshSeats() {
  const s = await fs.getDocs(fs.collection(db, 'forms', FID, 'seats'));
  applySeats(s);
}

async function save() {
  if (!validate()) { draw(true); document.querySelector('.err')?.closest('.q')?.scrollIntoView({ block: 'center' }); return; }
  busy = true; notice = ''; draw(true);
  const clean = {};
  for (const q of form.questions || []) { const v = answers[q.id]; if (v != null && v !== '' && !(Array.isArray(v) && !v.length)) clean[q.id] = typeof v === 'string' ? v.slice(0, 5000) : v; }
  const pub = {};
  if (form.showNames) for (const q of pubQs().slice(0, 4)) if (clean[q.id] != null) pub[q.id] = answerText(clean[q.id]).slice(0, 120);
  const pubPart = Object.keys(pub).length ? { pub } : {};
  const T = token || rand(32);
  const oldSeat = mySeat(), oldSecret = oldSeat ? mine.seats[oldSeat] : null, oldSlot = mySlot();
  const newSlot = hasSlots() ? (pick || null) : null;
  let ok = false;
  for (let attempt = 0; attempt < 5 && !ok; attempt++) {
    const b = fs.writeBatch(db);
    let seatMap = {};
    if (newSlot && newSlot === oldSlot) {
      // Same slot: rotate the seat's secret so the public calendar text can be updated.
      const S = rand(32);
      b.set(seatRef(oldSeat), { h: await sha(S), at: fs.serverTimestamp(), vacant: false, ...pubPart, proof: oldSecret });
      seatMap = { [oldSeat]: S };
    } else {
      if (oldSeat) b.set(seatRef(oldSeat), { vacant: true, proof: oldSecret });
      if (newSlot) {
        const k = freeIndex(newSlot);
        if (k < 0) { errs.slot = 'That slot just filled up. Please pick another.'; pick = ''; break; }
        const S = rand(32), id = `${newSlot}_${k}`;
        b.set(seatRef(id), { h: await sha(S), at: fs.serverTimestamp(), vacant: false, ...pubPart });
        seatMap = { [id]: S };
      }
    }
    b.set(respRef(T), { answers: clean, seats: seatMap, at: mine?.at ?? fs.serverTimestamp(), updatedAt: fs.serverTimestamp() });
    try {
      await b.commit();
      ok = true;
    } catch (e) {
      // Most likely someone took that seat a moment earlier: reload seats and try the next one.
      if (e?.code === 'permission-denied' && newSlot && newSlot !== oldSlot && attempt < 4) { await refreshSeats().catch(() => {}); continue; }
      errs._ = e?.code === 'permission-denied' ? (form.open ? 'That didn’t save. The slot may have just filled up. Please try again.' : 'This form just closed.') : 'Couldn’t save. Check your connection and try again.';
      break;
    }
  }
  if (ok) {
    token = T; store.set(T); mineReady = true;
    const snap = await fs.getDoc(respRef(T)).catch(() => null);
    mine = snap?.exists() ? snap.data() : { answers: clean, seats: {} };
    editing = false; justSaved = true; answers = {}; pick = ''; errs = {};
    window.scrollTo({ top: 0 });
  }
  busy = false; draw(true); drawCal();
}

async function cancelSignup() {
  busy = true; draw(true);
  try {
    const b = fs.writeBatch(db), seat = mySeat();
    if (seat) b.set(seatRef(seat), { vacant: true, proof: mine.seats[seat] });
    b.delete(respRef(token));
    await b.commit();
    mine = null; token = null; store.del(); justSaved = false; armedCancel = false;
    notice = 'Your sign-up was cancelled.';
    if (params.has('e')) history.replaceState(null, '', `${location.pathname}?f=${encodeURIComponent(FID)}`);
  } catch { notice = 'Couldn’t cancel. Please try again.'; }
  busy = false; draw(true); drawCal();
}

/* ---------------- events ---------------- */
document.addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.id === 'copyLink') { navigator.clipboard?.writeText(editLink()).then(() => { t.textContent = 'Copied'; }, () => { $('#elink').select(); }); return; }
  if (t.id === 'edit') { viewMonth = null; selDay = null; editing = true; justSaved = false; notice = ''; answers = structuredClone(mine.answers || {}); pick = form.slots?.[mySlot()] ? mySlot() : ''; draw(true); drawCal(); return; }
  if (t.id === 'back') { editing = false; errs = {}; draw(true); drawCal(); return; }
  if (t.id === 'cancel') { if (!armedCancel) { armedCancel = true; draw(true); setTimeout(() => { if (armedCancel) { armedCancel = false; draw(true); } }, 5000); return; } cancelSignup(); return; }
  if (t.dataset.day) { selDay = t.dataset.day; setMonth(selDay, `[data-day="${selDay}"]`); return; }
  if (t.dataset.mon) {
    const { months, openDays } = calData(), i = months.indexOf(viewMonth) + +t.dataset.mon;
    if (i < 0 || i >= months.length) return;
    viewMonth = months[i]; selDay = (pick && form.slots?.[pick]?.date?.startsWith(viewMonth) && form.slots[pick].date) || openDays.find(k => k.startsWith(viewMonth)) || null;
    setMonth(viewMonth, `[data-mon="${t.dataset.mon}"]`); return;
  }
  if (t.dataset.jump) { viewMonth = t.dataset.jump.slice(0, 7); selDay = t.dataset.jump; setMonth(selDay, `[data-day="${selDay}"]`); return; }
  if (t.dataset.pick) {
    pick = t.dataset.pick; delete errs.slot; draw(true);
    const r = document.getElementById('slot-' + pick); r?.scrollIntoView({ behavior: 'smooth', block: 'center' }); r?.focus({ preventScroll: true });
  }
});
document.addEventListener('submit', e => { if (e.target.id === 'f') { e.preventDefault(); save(); } });
document.addEventListener('change', e => {
  const el = e.target;
  if (el.name === 'slot') { pick = el.value; if (errs.slot) { delete errs.slot; el.closest('.q')?.querySelector('.err')?.remove(); } return; }
  readAnswer(el);
});
document.addEventListener('input', e => readAnswer(e.target));
function readAnswer(el) {
  const id = el.dataset?.q; if (!id) return;
  const q = (form?.questions || []).find(x => x.id === id); if (!q) return;
  answers[id] = q.type === 'checks' ? [...document.querySelectorAll('#app input[type=checkbox]')].filter(x => x.dataset.q === id && x.checked).map(x => x.value) : el.value;
  if (errs[id]) { delete errs[id]; el.closest('.q')?.querySelector('.err')?.remove(); }
}

/* ---------------- data ---------------- */
function applySeats(snap) {
  seats = {};
  snap.docs.forEach(d => {
    const v = d.data(); if (v.vacant) return;
    const [slot, k] = d.id.split('_');
    (seats[slot] ??= []).push({ id: d.id, k: +k, pub: v.pub || null });
  });
  Object.values(seats).forEach(a => a.sort((x, y) => x.k - y.k));
}

if (configured && /^[A-Za-z0-9_-]{1,64}$/.test(FID)) {
  token = params.get('e') || store.get();
  if (params.get('e')) store.set(params.get('e'));
  // Show the form's look right away from the last visit, then from the live form.
  try { const t = JSON.parse(localStorage.getItem('theme:' + FID) || 'null'); if (t) applyTheme(document.documentElement, t); } catch {}
  fs.onSnapshot(fs.doc(db, 'forms', FID), s => {
    form = s.exists() ? s.data() : null; formReady = true;
    if (form) { const t = applyTheme(document.documentElement, form.theme); try { localStorage.setItem('theme:' + FID, JSON.stringify(t)); } catch {} }
    drawAll();
  }, () => { formReady = true; drawAll(); });
  fs.onSnapshot(fs.collection(db, 'forms', FID, 'seats'), s => { applySeats(s); drawAll(); }, () => {});
  if (token) {
    fs.getDoc(respRef(token)).then(s => {
      if (s.exists()) mine = s.data();
      else { token = null; store.del(); if (params.has('e')) notice = 'That edit link doesn’t match a sign-up. It may have been cancelled.'; }
      mineReady = true; drawAll();
    }, () => { mineReady = true; drawAll(); });
  }
}
drawAll();
