// Shared helpers for the respondent page (index.html) and the admin page (admin.html).
import { firebaseConfig, siteName } from './config.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import * as fs from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

export { fs, siteName };
export const configured = !String(firebaseConfig.apiKey || '').startsWith('PASTE');
export const app = configured ? initializeApp(firebaseConfig) : null;
export const db = configured ? fs.getFirestore(app) : null;

export const $ = s => document.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Random ids and secrets from the browser's cryptographic generator.
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
export function rand(n = 32) {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(b, x => ALPHA[x % ALPHA.length]).join('');
}
export async function sha(s) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(h), b => b.toString(16).padStart(2, '0')).join('');
}

// Question types offered in the form builder.
export const TYPES = { short: 'Short answer', long: 'Paragraph', email: 'Email', choice: 'Multiple choice', checks: 'Checkboxes', dropdown: 'Dropdown', scale: 'Scale 1–5', date: 'Date' };
export const LISTY = ['choice', 'checks', 'dropdown'];
export const opts = q => (q.options || []).map(o => String(o).trim()).filter(Boolean);

// Dates are stored as "YYYY-MM-DD" and times as "HH:MM" (24-hour); both are shown in the viewer's locale.
export function parseDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return null;
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const fmtDay = d => d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
export function fmtTime(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t || '');
  return m ? new Date(2000, 0, 1, +m[1], +m[2]).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
}
const mins = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : -1; };
export function timeText(s) {
  const a = fmtTime(s.time), b = fmtTime(s.end);
  return a && b ? `${a}–${b}` : a;
}
export function slotText(s, withDay = true) {
  const d = parseDate(s.date);
  return [withDay && d ? fmtDay(d) : '', timeText(s), s.label || ''].filter(Boolean).join(' · ') || 'Slot';
}
export function sortedSlots(form) {
  return Object.entries(form?.slots || {}).map(([id, s]) => ({ id, ...s }))
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || mins(a.time) - mins(b.time) || (a.order ?? 0) - (b.order ?? 0));
}
export const fmtStamp = t => {
  const d = t?.toDate ? t.toDate() : t ? new Date(t) : null;
  return d ? d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
};
export const answerText = v => Array.isArray(v) ? v.join(', ') : v == null ? '' : String(v);
