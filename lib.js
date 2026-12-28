// Shared helpers for the respondent page (index.html) and the admin page (admin.html).
import * as config from './config.js?v=20261228a';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import * as fs from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

const { firebaseConfig, siteName } = config;
export { fs, siteName };
// Empty until the Apps Script is set up (or if config.js is older than this setting).
export const emailScriptUrl = /^https:\/\/script\.google\.com\/\S+\/exec$/.test((config.emailScriptUrl || '').trim()) ? config.emailScriptUrl.trim() : '';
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
export const TYPES = { short: 'Short answer', long: 'Paragraph', email: 'Email', choice: 'Multiple choice', checks: 'Checkboxes', dropdown: 'Dropdown', scale: 'Scale 1–5', grid: 'Grid (matrix)', rank: 'Ranking', date: 'Date' };
export const LISTY = ['choice', 'checks', 'dropdown', 'grid', 'rank'];
const uniq = a => [...new Set(a)];
export const opts = q => uniq((q.options || []).map(o => String(o).trim()).filter(Boolean));
export const gridRows = q => uniq((q.rows || []).map(o => String(o).trim()).filter(Boolean));

// The question whose answer is the address for confirmation emails.
export function emailQuestion(form) {
  const qs = (form?.questions || []).filter(q => q.type === 'email');
  return qs.find(q => q.id === form.emailQuestion) || qs[0] || null;
}

// Grid answers are { row: column }. Ranking answers are the options in the person's order.
// Both are checked against the question so a stale or tampered answer can't slip through.
export function cleanAnswer(q, v) {
  if (q.type === 'grid') {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    const cols = opts(q), out = {};
    for (const r of gridRows(q)) if (cols.includes(v[r])) out[r] = v[r];
    return Object.keys(out).length ? out : null;
  }
  if (q.type === 'rank') {
    if (!Array.isArray(v)) return null;
    const all = opts(q), seen = uniq(v.filter(o => all.includes(o)));
    return seen.length ? [...seen, ...all.filter(o => !seen.includes(o))] : null;
  }
  return v;
}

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
/* ---------------- looks (per-form themes) ---------------- */
export const PRESETS = [['Teal', '#0b5d63'], ['TCU purple', '#4d1979'], ['Navy', '#1f3a68'], ['Sky', '#2b7bd3'], ['Crimson', '#9b1c31'], ['Forest', '#2f6b3a'], ['Orange', '#c2410c'], ['Gold', '#e3a21a'], ['Pink', '#c0267a'], ['Charcoal', '#2b2f36']];
export const FONTS = {
  modern: { name: 'Modern (Inter)', h: 'Inter, system-ui, sans-serif', b: 'Inter, system-ui, sans-serif', w: 700, css: 'Inter:wght@400;500;600;700' },
  simple: { name: 'Simple (Arial)', h: 'Arial, Helvetica, sans-serif', b: 'Arial, Helvetica, sans-serif', w: 700 },
  classic: { name: 'Classic (Libre Baskerville)', h: '"Libre Baskerville", Georgia, serif', b: '"Source Sans 3", Arial, sans-serif', w: 700, css: 'Libre+Baskerville:wght@400;700&family=Source+Sans+3:wght@400;600' },
  friendly: { name: 'Friendly (Nunito)', h: 'Nunito, Arial, sans-serif', b: 'Nunito, Arial, sans-serif', w: 800, css: 'Nunito:wght@400;600;800' },
  bold: { name: 'Bold (Archivo)', h: 'Archivo, Arial, sans-serif', b: 'Archivo, Arial, sans-serif', w: 800, css: 'Archivo:wght@400;600;800' },
  elegant: { name: 'Elegant (Playfair Display)', h: '"Playfair Display", Georgia, serif', b: 'Lato, Arial, sans-serif', w: 700, css: 'Playfair+Display:wght@600;700&family=Lato:wght@400;700' },
};
export const HEADERS = { solid: 'Solid color', gradient: 'Gradient', light: 'Light', minimal: 'Minimal', image: 'Photo' };
export const BGS = { auto: 'Match the device (light or dark)', white: 'Always white', tint: 'Tinted with the color', dark: 'Always dark' };
export const CORNERS = { rounded: 'Rounded', square: 'Square', pill: 'Extra round' };
export const DEFAULT_THEME = { accent: '#0b5d63', header: 'solid', font: 'modern', bg: 'auto', corners: 'rounded', image: '' };

export function cleanTheme(t = {}) {
  const x = { ...DEFAULT_THEME, ...(t || {}) };
  return {
    accent: /^#[0-9a-f]{6}$/i.test(x.accent) ? x.accent.toLowerCase() : DEFAULT_THEME.accent,
    header: x.header in HEADERS ? x.header : 'solid',
    font: x.font in FONTS ? x.font : 'modern',
    bg: x.bg in BGS ? x.bg : 'auto',
    corners: x.corners in CORNERS ? x.corners : 'rounded',
    image: /^https:\/\/[^\s"'()\\]{4,800}$/.test(x.image || '') ? x.image : '',
  };
}
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const hex = c => '#' + c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); };
const lum = h => { const [r, g, b] = rgb(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const toward = (a, b, ok) => { for (let t = 0; t <= 1; t += 0.05) { const c = mix(a, b, t); if (ok(c)) return c; } return b; };
const better = (bg, a, b) => contrast(bg, a) >= contrast(bg, b) ? a : b;
const loaded = new Set();
export function loadFont(key) {
  const f = FONTS[key];
  if (!f?.css || loaded.has(key)) return;
  loaded.add(key);
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = `https://fonts.googleapis.com/css2?family=${f.css}&display=swap`;
  document.head.appendChild(l);
}
// Sets the color, font, header, background and corner variables on an element (the page root or a preview box).
export function applyTheme(el, theme) {
  const t = cleanTheme(theme), A = t.accent, DARK = '#0d1416', INK = '#14161a';
  const aDark = toward(A, '#ffffff', c => contrast(c, DARK) >= 4.5);
  const v = {
    '--accent': `light-dark(${A}, ${aDark})`,
    '--on-accent': `light-dark(${better(A, '#ffffff', INK)}, ${better(aDark, '#ffffff', DARK)})`,
    '--accent-ink': `light-dark(${toward(A, '#000000', c => contrast(c, '#ffffff') >= 4.5)}, ${aDark})`,
    '--accent-deep': `light-dark(${mix(A, '#000000', 0.38)}, ${mix(A, DARK, 0.45)})`,
    '--soft': `light-dark(${mix(A, '#ffffff', 0.92)}, ${mix(A, DARK, 0.8)})`,
    '--tint': mix(A, '#ffffff', 0.955),
    '--font-h': FONTS[t.font].h, '--font-b': FONTS[t.font].b, '--wh': String(FONTS[t.font].w),
    '--hero': t.image ? `url("${t.image}")` : 'none',
  };
  for (const [k, val] of Object.entries(v)) el.style.setProperty(k, val);
  el.dataset.header = t.header === 'image' && !t.image ? 'solid' : t.header;
  el.dataset.bg = t.bg; el.dataset.corners = t.corners;
  loadFont(t.font);
  return t;
}

export function answerText(v, q) {
  if (v == null) return '';
  if (q?.type === 'rank' && Array.isArray(v)) return v.map((o, i) => `${i + 1}. ${o}`).join('; ');
  if (Array.isArray(v)) return v.join(', ');
  if (typeof v === 'object') return Object.entries(v).map(([r, c]) => `${r}: ${c}`).join('; ');
  return String(v);
}
