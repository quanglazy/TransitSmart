import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

import { BASE_URL, PROJECT_DIR, CHROME, outDir, ADMIN_EMAIL, ADMIN_PASSWORD, TEST_PNG, requireAdmin } from '../lib/env.mjs';
requireAdmin();

const DIR = outDir('i18n_walk');
const PROFILE = DIR + '/profile';
const SHOTS = DIR + '/shots';
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });
const PNG = DIR + '/avatar.png';
fs.writeFileSync(PNG, TEST_PNG);
const APP = BASE_URL;
const PORT = 9340;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
  '--window-size=1400,1000', '--no-first-run', '--no-default-browser-check', 'about:blank',
], { stdio: 'ignore' });

let targets;
for (let i = 0; i < 40; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (targets.find((t) => t.type === 'page')) break; } catch {}
  await sleep(250);
}
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map(); const consoleErrors = []; const dialogs = [];
let currentStep = '';
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(`[${currentStep}] ` + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 200));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push(`[${currentStep}] ` + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 200));
  if (m.method === 'Page.javascriptDialogOpening') { dialogs.push(m.params.message); send('Page.handleJavaScriptDialog', { accept: true }); }
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const goto = async (url, wait = 2500) => { await send('Page.navigate', { url }); await sleep(wait); };
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(r.result.data, 'base64')); };
const text = () => evaluate('document.body.innerText');
const waitFor = async (expr, ms = 15000) => { for (let t = 0; t < ms; t += 250) { if (await evaluate(expr)) return true; await sleep(250); } return false; };
const J = JSON.stringify;
const setInput = (selector, value, index = 0) => evaluate(`(() => { const el = document.querySelectorAll(${J(selector)})[${index}]; if (!el) return false;
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${J(value)});
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
const click = (selector, txt = '', index = 0) => evaluate(`(() => { const els = [...document.querySelectorAll(${J(selector)})].filter(x => x.offsetParent !== null && x.innerText.trim().includes(${J(txt)})); const b = els[${index}]; if (!b) return false; b.click(); return true; })()`);
const clickTitle = (title, index = 0) => evaluate(`(() => { const b = [...document.querySelectorAll('[title]')].filter(x => x.getAttribute('title') === ${J(title)})[${index}]; if (!b) return false; b.click(); return true; })()`);
const overflow = () => evaluate(`document.documentElement.scrollWidth - window.innerWidth`);
const viewport = async (width, height, mobile) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
};

const results = [];
const check = (group, name, ok, detail = '') => {
  results.push({ group, name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} [${group}] ${name}${detail ? ' — ' + String(detail).slice(0, 300) : ''}`);
};

await send('Page.enable'); await send('Runtime.enable');
await send('Browser.grantPermissions', { permissions: ['geolocation'], origin: APP });
await send('Emulation.setGeolocationOverride', { latitude: 21.0064, longitude: 105.8431, accuracy: 20 });
await viewport(1400, 1000, false);

const API = APP + '/api';
const LOC = {};
for (const l of ['vi', 'en', 'ja']) LOC[l] = JSON.parse(fs.readFileSync(`${PROJECT_DIR}/TransitSmart_Frontend/public/locales/${l}/translation.json`, 'utf8'));
const flat = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? flat(v, p + k + '.') : [[p + k, v]]));
const VI = new Map(flat(LOC.vi).map(([k, v]) => [v, k]));
const get = (o, k) => k.split('.').reduce((a, x) => a?.[x], o);
const tr = (lang, viText) => get(LOC[lang], VI.get(viText)) || viText;
const vnRe = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i;
const allVi = new Set(flat(LOC.vi).map(([, v]) => String(v).replace(/\{\{[^}]+\}\}/g, '').trim()).filter((s) => s.length > 3));

const json = async (method, path, body, token) => {
  const r = await fetch(API + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => null) };
};
const stamp = Date.now();
const email = `test-i18n-${stamp}@example.com`;
const reg = (await json('POST', '/auth/register', { name: 'I18n Walk', email, password: 'I18n-' + stamp.toString(36) })).data;
const fp = (await json('POST', '/path/find', { from: { lat: 21.0064, lng: 105.8431 }, to: { lat: 21.018, lng: 105.807 }, time: '08:00', fromLabel: 'BK', toLabel: 'Lang' }, reg.token)).data;
const route = fp.routes[0];
const fav = (await json('POST', '/user/favorites', { routeId: route.route_id, route: { id: route.route_id, title: route.summary, from: { name: 'ĐH Bách khoa' }, to: { name: 'Lancaster' }, segments: route.segments, summary: { totalDuration: 26, totalCost: 7000 }, details: route.details } }, reg.token)).data;
const admin = (await json('POST', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD })).data;

const BK = { label: 'Đại học Bách khoa Hà Nội, Đường Đại Cồ Việt', fullName: 'Đại học Bách khoa Hà Nội', coords: { lat: 21.0064, lng: 105.8431 } };
const LANG = { label: 'Lancaster Luminaire, Đường Láng', fullName: 'Lancaster Luminaire', coords: { lat: 21.018, lng: 105.807 } };
const report = {};
const links = new Map();
async function audit(lang, name) {
  const lines = (await text()).split('\n').map((s) => s.trim()).filter(Boolean);
  const vnLines = [...new Set(lines.filter((l) => vnRe.test(l)))];
  const uiLike = vnLines.filter((l) => allVi.has(l) || [...allVi].some((v) => v.length > 8 && l.includes(v)));
  report[`${lang} ${name}`] = { vnLines: vnLines.length, uiStringsInVietnamese: uiLike, sample: vnLines.slice(0, 6) };
  for (const a of await evaluate(`[...document.querySelectorAll('a')].filter(a => a.offsetParent !== null).map(a => a.getAttribute('href') + ' | ' + a.innerText.trim().slice(0, 40))`)) links.set(a, (links.get(a) || new Set()).add(name));
  await shot(`${lang}_${name.replace(/[^a-z0-9]+/gi, '_')}`);
}
const setSession = async (auth, lang) => {
  await goto(APP + '/', 600);
  await evaluate(`localStorage.clear(); sessionStorage.clear(); localStorage.setItem('has-visited-transit-smart','true'); localStorage.setItem('i18nextLng', ${J(lang)});
    ${auth ? `localStorage.setItem('transit-auth', ${J(JSON.stringify({ user: auth.user, token: auth.token }))}); localStorage.setItem('transit-auth-refresh', ${J(auth.refreshToken)});` : ''}
    sessionStorage.setItem('home-map-search-state', ${J(JSON.stringify({ from: BK, to: LANG, waypoints: [], routes: [], departureTime: '08:00' }))});`);
};

for (const lang of ['en', 'ja']) {
  currentStep = lang + ' guest';
  await setSession(null, lang);
  await goto(APP + '/', 2500); await waitFor(`document.querySelector('article')`, 15000); await audit(lang, 'home');
  await evaluate(`[...document.querySelectorAll('article button')].find(b => b.innerText.trim() === ${J(tr(lang, 'Xem chi tiết'))})?.click()`);
  await waitFor(`location.pathname === '/route-detail'`, 8000); await sleep(1500); await audit(lang, 'route-detail');
  await goto(APP + '/map', 2500); await audit(lang, 'map');
  await goto(APP + '/lines', 2000);
  await setInput('main input', '01');
  await evaluate(`document.querySelector('main form')?.requestSubmit()`);
  await waitFor(`document.querySelectorAll('main h4').length > 0`, 8000);
  await evaluate(`document.querySelector('main h4')?.parentElement.click()`);
  await waitFor(`document.body.innerText.includes('06:30')`, 10000); await audit(lang, 'lines-detail');
  await goto(APP + '/stops', 2500); await audit(lang, 'stops');
  await goto(APP + '/stops/reviews', 2000);
  await click('button', tr(lang, 'Tìm trạm gần đây'));
  await waitFor(`document.body.innerText.includes('Bến')`, 10000); await audit(lang, 'stops-reviews');
  await goto(APP + '/results', 2000); await audit(lang, 'results');
  await goto(APP + '/register', 1500); await audit(lang, 'register');
  await click('button[type=submit]', '');
  await sleep(600); await audit(lang, 'register-empty-submit');
  await goto(APP + '/login', 1500);
  await setInput('#email', email); await setInput('#password', 'wrong-password');
  await click('button[type=submit]', ''); await sleep(1500); await audit(lang, 'login-wrong-password');
  await goto(APP + '/profile', 2000); await audit(lang, 'profile-guest-redirect');

  currentStep = lang + ' user';
  await setSession(reg, lang);
  await goto(APP + '/profile', 2500); await audit(lang, 'profile');
  await goto(APP + '/saved-route/' + (fav.favorite?.id || fav.id), 2500); await audit(lang, 'saved-route');
  await goto(APP + '/admin', 2000); await audit(lang, 'admin-as-user');

  currentStep = lang + ' admin';
  await setSession(admin, lang);
  for (const p of ['/admin', '/admin/users', '/admin/routes', '/admin/stops']) { await goto(APP + p, 2500); await audit(lang, p.slice(1).replace('/', '-')); }
}

for (const [k, v] of Object.entries(report)) console.log(k, JSON.stringify(v));
console.log('\nLINKS:'); for (const [a, pages] of links) console.log(' ', a, '←', [...pages].slice(0, 4).join(','));
await json('DELETE', '/admin/users/' + reg.user.id, null, admin.token);
console.log('console errors:', consoleErrors);
ws.close(); chrome.kill(); process.exit(0);
