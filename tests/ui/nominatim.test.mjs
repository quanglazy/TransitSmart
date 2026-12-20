import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

import { BASE_URL, API, CHROME, outDir, TEST_PNG } from '../lib/env.mjs';

const DIR = outDir('nominatim');
const PROFILE = DIR + '/profile';
const SHOTS = DIR + '/shots';
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });
const PNG = DIR + '/avatar.png';
fs.writeFileSync(PNG, TEST_PNG);
const APP = BASE_URL;
const PORT = 9338;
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

const nominatim = []; const nomiReq = new Map(); const nomiLog = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.method === 'Network.requestWillBeSent' && m.params.request.url.includes('nominatim.openstreetmap.org')) { nominatim.push(m.params.request.url); nomiReq.set(m.params.requestId, m.params.request.method); }
  if (m.method === 'Network.responseReceived' && nomiReq.has(m.params.requestId)) nomiLog.push(nomiReq.get(m.params.requestId) + ' ' + m.params.response.status);
  if (m.method === 'Network.loadingFailed' && nomiReq.has(m.params.requestId)) nomiLog.push(nomiReq.get(m.params.requestId) + ' failed ' + m.params.errorText + ' ' + (m.params.corsErrorStatus?.corsError || ''));
});
await send('Network.enable');
const BK = { label: 'Đại học Bách khoa Hà Nội, Đường Đại Cồ Việt', fullName: 'Đại học Bách khoa Hà Nội', coords: { lat: 21.0064, lng: 105.8431 } };
const LANG = { label: 'Lancaster Luminaire, Đường Láng', fullName: 'Lancaster Luminaire', coords: { lat: 21.018, lng: 105.807 } };
const N = 'Nominatim';
currentStep = 'nominatim';
await goto(APP + '/', 800);
await evaluate(`(() => {
  localStorage.setItem('has-visited-transit-smart', 'true');
  localStorage.setItem('i18nextLng', 'vi');
  sessionStorage.setItem('home-map-search-state', ${J(JSON.stringify({ from: BK, to: LANG, waypoints: [], routes: [], departureTime: '08:00' }))});
})()`);
await goto(APP + '/', 1500);
await waitFor(`document.querySelector('article')`, 20000);
// Có kết quả thì form thu gọn: mở lại bằng "Chỉnh sửa hành trình" như người dùng
await click('[data-testid=journey-summary] button', 'Chỉnh sửa hành trình');
await sleep(300);
await click('button', 'Thêm điểm trung gian');
await sleep(300);
const before = nominatim.length;
await setInput('input[placeholder="Nhập điểm trung gian..."]', 'Hồ Hoàn Kiếm');
const shown = await waitFor(`document.querySelectorAll('ul.z-50 li').length > 0 && [...document.querySelectorAll('ul.z-50 li')].some(li => /Hoàn Kiếm/.test(li.innerText))`, 20000);
await sleep(1500);
const sent = nominatim.length - before;
check(N, 'Gõ "Hồ Hoàn Kiếm" vào ô điểm trung gian → hiện gợi ý từ Nominatim', shown, await evaluate(`[...document.querySelectorAll('ul.z-50 li')].slice(0,3).map(li => li.innerText.replace(/\\n/g,' ')).join(' / ')`));
check(N, 'Chỉ gửi 1 request đến Nominatim cho một lần gõ (không gửi hàng loạt)', sent === 1, `${sent} request`);
await shot('suggestions');
await evaluate(`[...document.querySelectorAll('ul.z-50 li')].find(li => /Hoàn Kiếm/.test(li.innerText))?.click()`);
await sleep(500);
const wpValue = await evaluate(`document.querySelector('input[placeholder="Nhập điểm trung gian..."]')?.value`);
check(N, 'Chọn gợi ý → ô điểm trung gian được điền và danh sách gợi ý đóng', /Hoàn Kiếm/.test(wpValue || '') && !(await evaluate(`!!document.querySelector('ul.z-50')`)), wpValue);
const findReq = [];
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.method === 'Network.responseReceived' && m.params.response.url.includes('/api/path/find-multi')) findReq.push(m.params.response.status + ' ' + m.params.response.url); });
await click('button', 'Tìm lộ trình');
await waitFor(`document.querySelector('article') && document.body.innerText.includes('Điểm trung gian')`, 20000);
await sleep(1000);
const card = await evaluate(`document.querySelector('article')?.innerText.replace(/\\n+/g, ' | ') || ''`);
check(N, 'Tìm đường A → điểm trung gian (Nominatim) → B qua Nginx /api/path/find-multi', findReq.some((r) => r.startsWith('200 ' + API + '/path/find-multi')) && card.length > 0, findReq.join(', ') + ' | ' + card.slice(0, 160));
await shot('result');
console.log('nominatim log', nomiLog.join(', '));
check(N, 'Tổng số request đến Nominatim trong phiên', nominatim.length <= 2, `${nominatim.length} request`);
check('Console', 'Không có lỗi JavaScript', consoleErrors.length === 0, consoleErrors.join(' || '));
await evaluate(`localStorage.clear(); sessionStorage.clear()`);
const pass = results.filter((r) => r.ok).length;
console.log(`\nTỔNG: ${pass}/${results.length} PASS`);
ws.close(); chrome.kill(); process.exit(0);
