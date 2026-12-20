import { spawn } from 'node:child_process';
import fs from 'node:fs';

import { BASE_URL, API, CHROME, outDir, ADMIN_EMAIL, ADMIN_PASSWORD, TEST_PNG, requireAdmin } from '../lib/env.mjs';
requireAdmin();

const DIR = outDir('routing_down_multistop_ui');
const PROFILE = DIR + '/profile';
const SHOTS = DIR + '/shots';
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });
const PNG = DIR + '/avatar.png';
fs.writeFileSync(PNG, TEST_PNG);
const APP = BASE_URL;
const PORT = 9335 + 20;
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

const BK = { label: 'Đại học Bách khoa Hà Nội, Đường Đại Cồ Việt', fullName: 'Đại học Bách khoa Hà Nội', coords: { lat: 21.0064, lng: 105.8431 } };
const LANG = { label: 'Lancaster Luminaire, Đường Láng', fullName: 'Lancaster Luminaire', coords: { lat: 21.018, lng: 105.807 } };
const HG = { label: 'Hồ Gươm', fullName: 'Hồ Gươm', coords: { lat: 21.0285, lng: 105.8542 } };
const KM = { label: 'Hàng Mã', fullName: 'Hàng Mã', coords: { lat: 21.0313, lng: 105.8516 } };
const NOWHERE = { label: 'Ngoài vùng phủ', fullName: 'Ngoài vùng phủ', coords: { lat: 20.5, lng: 105.0 } };

const stamp = Date.now();
const email = `test-p5ui-${stamp}@example.com`;
const reg = await (await fetch(API + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Người dùng UI P5', email, password: 'P5ui-' + stamp.toString(36) }) })).json();

const seedHome = async (waypoints, lang = 'vi') => {
  await goto(APP + '/', 800);
  await evaluate(`(() => {
    localStorage.setItem('has-visited-transit-smart', 'true');
    localStorage.setItem('i18nextLng', ${J(lang)});
    sessionStorage.setItem('home-map-search-state', ${J(JSON.stringify({ from: BK, to: LANG, waypoints, routes: [], departureTime: '08:00' }))});
  })()`);
  await goto(APP + '/', 1500);
  await waitFor(`document.querySelector('article') || document.querySelector('.bg-red-50')`, 20000);
  await sleep(500);
};
const cardText = () => evaluate(`document.querySelector('article')?.innerText.replace(/\\n+/g, ' | ') || ''`);
const waypointInputs = () => evaluate(`[...document.querySelectorAll('input')].filter(i => i.placeholder === 'Nhập điểm trung gian...').map(i => i.value)`);
const consistent = (text) => {
  const m = text.match(/Đi lúc (\d\d):(\d\d) → Đến lúc (\d\d):(\d\d)/);
  const total = text.match(/(\d+)p \|/);
  if (!m || !total) return false;
  return (Number(m[3]) * 60 + Number(m[4])) - (Number(m[1]) * 60 + Number(m[2])) === Number(total[1]);
};

await send('Page.enable'); await send('Runtime.enable');
await viewport(1400, 1000, false);

await goto(APP + '/', 800);
await evaluate(`localStorage.setItem('transit-auth', ${J(JSON.stringify({ user: reg.user, token: reg.token }))}); localStorage.setItem('transit-auth-refresh', ${J(reg.refreshToken)});`);

currentStep = 'down';
await seedHome([{ id: 1, place: HG, stopMinutes: 15 }]);
const errText = await evaluate(`document.querySelector('.bg-red-50')?.innerText || ''`);
check('FastAPI dừng', 'Tìm nhiều điểm khi FastAPI dừng → báo lỗi rõ chặng và dịch vụ', errText.startsWith('Chặng 1 (') && errText.includes('Dịch vụ tìm đường đang không hoạt động'), errText);
await shot('d_multi_fastapi_down');
const adminLogin = await (await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }) })).json();
const users = await (await fetch(API + '/admin/users', { headers: { Authorization: 'Bearer ' + adminLogin.token } })).json();
const me = users.users.find((u) => u.email === email);
await fetch(API + '/admin/users/' + me.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + adminLogin.token } });
check('Console', 'Không có lỗi JavaScript', consoleErrors.length === 0, consoleErrors.join(' || '));
ws.close(); chrome.kill(); process.exit(0);
