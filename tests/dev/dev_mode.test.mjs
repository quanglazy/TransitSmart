import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

import path from 'node:path';
import { PROJECT_DIR, CHROME, outDir, ADMIN_EMAIL, ADMIN_PASSWORD, DEV_APP_URL, DEV_API_URL, TEST_PNG, requireAdmin, createBystander, deleteUser } from '../lib/env.mjs';
requireAdmin();

const DIR = outDir('dev_mode');
const PROFILE = DIR + '/profile';
const SHOTS = DIR + '/shots';
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });
const PNG = DIR + '/avatar.png';
fs.writeFileSync(PNG, TEST_PNG);
const APP = DEV_APP_URL;
const PORT = 9343;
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

await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
let multiResponses = 0;
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.method === 'Network.responseReceived' && new URL(m.params.response.url).pathname === '/api/path/find-multi') multiResponses++; });
const waitUntil = async (fn, ms = 15000) => { for (let t = 0; t < ms; t += 100) { if (fn()) return true; await sleep(100); } return false; };
await send('Browser.grantPermissions', { permissions: ['geolocation'], origin: APP });
await send('Emulation.setGeolocationOverride', { latitude: 21.0064, longitude: 105.8431, accuracy: 20 });
await viewport(1400, 1000, false);

const DEV_API = DEV_API_URL;
const AVATAR_DIR = path.join(PROJECT_DIR, 'TransitSmart_Backend', 'uploads', 'avatar');
// Người dùng khác kèm ảnh đại diện thử nghiệm do bộ test tự tạo
const bystander = await createBystander(DEV_API, 'dev-other');
const bystanderFile = AVATAR_DIR + '/' + String(bystander.avatarUrl).split('/').pop();
const D = 'Chế độ dev';
const net = [];
await send('Network.enable');
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.method === 'Network.responseReceived' && m.params.response.url.includes('/api/')) net.push(`${m.params.response.status} ${new URL(m.params.response.url).pathname}`); });
const stamp = Date.now();
const email = `test-dev-${stamp}@example.com`;
const reg = await (await fetch(DEV_API + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Dev Test', email, password: 'DevTest-' + stamp.toString(36) }) })).json();
await goto(APP + '/', 800);
await evaluate(`localStorage.setItem('has-visited-transit-smart','true'); localStorage.setItem('i18nextLng','vi'); localStorage.setItem('transit-auth', ${J(JSON.stringify({ user: reg.user, token: reg.token }))}); localStorage.setItem('transit-auth-refresh', ${J(reg.refreshToken)});`);

currentStep = 'reload-profile';
net.length = 0;
await goto(APP + '/profile', 3000);
let t = await text();
check(D, 'Mở thẳng /profile (tải lại trang) với token hợp lệ: không có request 401, không báo cần đăng nhập', !net.some((x) => x.startsWith('401')) && t.includes(email) && !t.includes('Bạn cần đăng nhập'), net.join(', '));

currentStep = 'expired-token';
await evaluate(`localStorage.setItem('transit-auth', ${J(JSON.stringify({ user: reg.user, token: 'expired-token' }))})`);
net.length = 0;
await goto(APP + '/profile', 3500);
t = await text();
const tokenAfter = await evaluate(`JSON.parse(localStorage.getItem('transit-auth')).token`);
check(D, 'Tải lại /profile với access token hỏng: tự gọi /auth/refresh, trang vẫn tải dữ liệu', net.includes('200 /api/auth/refresh') && tokenAfter !== 'expired-token' && t.includes(email) && !t.includes('Bạn cần đăng nhập'), net.join(', '));
net.length = 0;
await goto(APP + '/profile', 3000);
check(D, 'Tải lại lần nữa sau khi refresh: dùng token mới, không còn 401', !net.some((x) => x.startsWith('401')), net.join(', '));

currentStep = 'avatar';
const before = new Set(fs.readdirSync(AVATAR_DIR));
const doc = await send('DOM.getDocument', {});
const node = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: '#avatar-upload' });
await send('DOM.setFileInputFiles', { nodeId: node.result.nodeId, files: [PNG] });
await sleep(2500);
const src = await evaluate(`[...document.querySelectorAll('img')].map(i => i.getAttribute('src')).find(s => s && s.startsWith('/assets/avatar/'))`);
const added = fs.readdirSync(AVATAR_DIR).filter((f) => !before.has(f));
check(D, 'Upload ảnh qua giao diện dev: file nằm trong TransitSmart_Backend/uploads/avatar', !!src && added.length === 1 && src.endsWith(added[0]), `${src} | mới: ${added.join(',')}`);
const shown = await evaluate(`(() => { const i = [...document.querySelectorAll('img')].find(i => i.getAttribute('src') === ${J(src || '')}); return !!i && i.complete && i.naturalWidth > 0; })()`);
const viaVite = await evaluate(`fetch(${J(src || '')}).then(r => r.status + ' ' + r.headers.get('content-type'))`);
check(D, 'Ảnh hiển thị được trên trang (Vite proxy /assets/avatar → Backend)', shown && viaVite === '200 image/png', viaVite);
await goto(APP + '/profile', 3000);
const shownAfterReload = await evaluate(`(() => { const i = [...document.querySelectorAll('img')].find(i => (i.getAttribute('src') || '').startsWith('/assets/avatar/')); return !!i && i.complete && i.naturalWidth > 0; })()`);
check(D, 'Tải lại trang: ảnh đại diện vẫn hiển thị ở header và trang cá nhân', shownAfterReload);
const headerImg = await evaluate(`!!document.querySelector('header img[src^="/assets/avatar/"]')`);
check(D, 'Header hiển thị ảnh đại diện', headerImg);
await shot('profile_dev');

currentStep = 'cleanup';
const admin = await (await fetch(DEV_API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }) })).json();
const del = await fetch(DEV_API + '/admin/users/' + reg.user.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + admin.token } });
check(D, 'Xoá tài khoản → ảnh trong uploads/avatar bị xoá, ảnh khác giữ nguyên', del.status === 204 && !fs.existsSync(AVATAR_DIR + '/' + added[0]) && fs.existsSync(bystanderFile));
check(D, 'Dọn dẹp người dùng khác và ảnh của họ', (await deleteUser(DEV_API, admin.token, bystander.id)) === 204 && !fs.existsSync(bystanderFile));
check('Console', 'Không có lỗi JavaScript', consoleErrors.length === 0, consoleErrors.join(' || '));
const pass = results.filter((r) => r.ok).length;
console.log(`\nTỔNG: ${pass}/${results.length} PASS`);
ws.close(); chrome.kill(); process.exit(0);
