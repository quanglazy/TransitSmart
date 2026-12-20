import { spawn } from 'node:child_process';
import fs from 'node:fs';

import { BASE_URL, CHROME, outDir, TEST_PNG } from '../lib/env.mjs';

const DIR = outDir('routing_down_core_ui');
const PROFILE = DIR + '/profile';
const SHOTS = DIR + '/shots';
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });
const PNG = DIR + '/avatar.png';
fs.writeFileSync(PNG, TEST_PNG);
const APP = BASE_URL;
const PORT = 9334 + 20;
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

currentStep='down';
await goto(APP + '/', 1500); await evaluate(`localStorage.setItem('has-visited-transit-smart','true'); localStorage.setItem('i18nextLng','vi'); sessionStorage.clear()`);
await goto(APP + '/', 6000);
const t = await text();
const i = t.indexOf('Dịch vụ tìm đường');
check('FastAPI dừng', 'Trang chủ hiện thông báo dịch vụ tìm đường không khả dụng', i >= 0, i >= 0 ? t.slice(i, i + 120).replace(/\n+/g, ' | ') : t.slice(0, 600).replace(/\n+/g, ' | '));
await shot('d_fastapi_down');
await goto(APP + '/lines', 2000);
await setInput('main input', '01'); await click('main button', 'Tìm kiếm'); await sleep(2000);
check('FastAPI dừng', 'Tra cứu tuyến vẫn hoạt động', (await text()).includes('Tuyến 01'));
console.log('console errors:', consoleErrors.join(' || '));
ws.close(); chrome.kill(); process.exit(0);
