import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

import { BASE_URL, API, avatarExists, CHROME, outDir, ADMIN_EMAIL, ADMIN_PASSWORD, TEST_PNG, requireAdmin, nearbyAt } from '../lib/env.mjs';
requireAdmin();

const DIR = outDir('multistop_ui');
const PROFILE = DIR + '/profile';
const SHOTS = DIR + '/shots';
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });
const PNG = DIR + '/avatar.png';
fs.writeFileSync(PNG, TEST_PNG);
const APP = BASE_URL;
const PORT = 9337;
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
// Có kết quả thì form thu gọn: mở lại bằng "Chỉnh sửa hành trình" như người dùng
const openForm = async () => { await click('[data-testid=journey-summary] button', 'Chỉnh sửa hành trình'); await sleep(300); };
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

// ===== 1. A → B như trước =====
currentStep = 'ab';
const AB = 'A → B (hồi quy)';
await seedHome([]);
let card = await cardText();
check(AB, 'Không có điểm trung gian: tìm A → B như trước', card.includes('Đi lúc 08:03 → Đến lúc 08:29') && card.includes('26p'), card.slice(0, 200));
check(AB, 'Bộ lọc 3 tiêu chí vẫn hiển thị', (await text()).includes('Ít đổi xe') && (await text()).includes('Ít đi bộ'));

// ===== 2. Thêm / xoá / kiểm tra thiếu địa điểm =====
currentStep = 'edit';
const E = 'Thêm, xoá, đổi thứ tự';
await openForm();
await click('button', 'Thêm điểm trung gian');
await sleep(300);
check(E, 'Bấm "Thêm điểm trung gian" hiện ô Điểm trung gian 1 kèm chọn thời gian dừng', (await text()).includes('Điểm trung gian 1') && (await evaluate(`[...document.querySelectorAll('select option')].map(o => o.textContent).join(',')`)) === '0 phút,15 phút,30 phút');
await click('button', 'Tìm lộ trình');
await sleep(500);
check(E, 'Chưa chọn điểm trung gian mà bấm tìm → báo lỗi, không gọi API', (await text()).includes('Vui lòng chọn đầy đủ điểm đi, điểm đến và các điểm trung gian.'));
await click('button', 'Thêm điểm trung gian');
await sleep(300);
check(E, 'Thêm tối đa 2 điểm, nút chuyển thành "Tối đa 2 điểm trung gian" và bị khoá', (await text()).includes('Điểm trung gian 2') && await evaluate(`[...document.querySelectorAll('button')].find(b => b.innerText.includes('Tối đa 2 điểm trung gian'))?.disabled === true`));
await clickTitle('Xoá điểm trung gian', 1);
await sleep(300);
check(E, 'Nút X xoá điểm trung gian', !(await text()).includes('Điểm trung gian 2') && (await text()).includes('Điểm trung gian 1'));

currentStep = 'mapclick';
await evaluate(`[...document.querySelectorAll('span')].find(s => s.innerText.startsWith('Điểm trung gian 1'))?.click()`);
await sleep(300);
check(E, 'Chọn ô điểm trung gian → bản đồ hướng dẫn chạm để chọn', (await text()).includes('Chạm vào bản đồ để chọn điểm trung gian 1'));
const mapBox = await evaluate(`(() => { const r = document.querySelector('.leaflet-container').getBoundingClientRect(); return { x: r.left + r.width * 0.6, y: r.top + r.height * 0.4 }; })()`);
for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: mapBox.x, y: mapBox.y, button: 'left', clickCount: 1 });
await waitFor(`[...document.querySelectorAll('input')].some(i => i.placeholder === 'Nhập điểm trung gian...' && i.value)`, 8000);
check(E, 'Chạm bản đồ điền toạ độ/địa chỉ cho điểm trung gian', (await waypointInputs())[0]?.length > 0, (await waypointInputs())[0]);

// ===== 3. Hai điểm trung gian, kết quả theo chặng =====
currentStep = 'two';
const T = 'Hai điểm trung gian';
await seedHome([{ id: 1, place: HG, stopMinutes: 15 }, { id: 2, place: KM, stopMinutes: 0 }]);
card = await cardText();
check(T, 'Hiện hành trình ghép 3 chặng, đúng thứ tự', card.includes('Chặng 1: Đại học Bách khoa Hà Nội, Đường Đại Cồ Việt → Hồ Gươm') && card.includes('Chặng 2: Hồ Gươm → Hàng Mã') && card.includes('Chặng 3: Hàng Mã → Lancaster Luminaire, Đường Láng'), card);
check(T, 'Hiện thời gian dừng, giá vé ước tính và ghi chú không tối ưu toàn cục', card.includes('Dừng 15 phút') && card.includes('Dừng 15p') && card.includes('Giá vé ước tính: 28,000đ') && card.includes('không phải phương án tối ưu'));
check(T, 'Tổng thời gian trên thẻ khớp với giờ đi/giờ đến', consistent(card), card.slice(0, 160));
check(T, 'Ẩn bộ lọc 3 tiêu chí cho hành trình nhiều điểm', !(await text()).includes('Ít đi bộ'));
check(T, 'Bản đồ có 4 điểm đánh dấu (đi, 2 trung gian, đến) và đường các chặng', (await evaluate(`document.querySelectorAll('.custom-marker-icon').length`)) === 4 && (await evaluate(`document.querySelectorAll('path.leaflet-interactive').length`)) > 3);
await shot('d_multi_home');

currentStep = 'reorder';
await openForm();
await clickTitle('Đưa xuống', 0);
await sleep(300);
check(E, 'Nút "Đưa xuống" đổi thứ tự hai điểm trung gian', (await waypointInputs()).join('|') === 'Hàng Mã|Hồ Gươm', (await waypointInputs()).join('|'));
check(E, 'Nút "Đưa lên" của điểm đầu và "Đưa xuống" của điểm cuối bị khoá', await evaluate(`[...document.querySelectorAll('[title="Đưa lên"]')][0].disabled && [...document.querySelectorAll('[title="Đưa xuống"]')][1].disabled`));
await setInput('select', '30', 1);
await click('button', 'Tìm lộ trình');
await waitFor(`document.querySelector('article')?.innerText.includes('Chặng 1: Đại học Bách khoa Hà Nội, Đường Đại Cồ Việt → Hàng Mã')`, 20000);
card = await cardText();
check(E, 'Tìm lại sau khi đổi thứ tự và đổi thời gian dừng 30 phút', card.includes('Chặng 2: Hàng Mã → Hồ Gươm') && card.includes('Dừng 30p') && consistent(card), card.slice(0, 300));

// ===== 4. Trang chi tiết =====
currentStep = 'detail';
const D = 'Chi tiết hành trình';
await click('article button', 'Xem chi tiết');
await waitFor(`location.pathname === '/route-detail'`);
await sleep(2500);
const detail = await text();
check(D, 'Tiêu đề liệt kê đi → trung gian → đến', detail.includes('Đại học Bách khoa Hà Nội, Đường Đại Cồ Việt → Hàng Mã → Hồ Gươm → Lancaster Luminaire, Đường Láng'));
check(D, 'Các bước có tiêu đề chặng và bước dừng tại điểm trung gian', detail.includes('CHẶNG 1:') && detail.includes('CHẶNG 3:') && detail.includes('Dừng tại Hồ Gươm') && detail.includes('Dừng 30 phút'), detail.match(/CHẶNG \d:[^\n]*/g)?.join(' | '));
check(D, 'Hiện tổng thời gian dừng và ghi chú đường ước tính', detail.includes('Tổng thời gian dừng tại các điểm trung gian: 30 phút') && detail.includes('đường ước tính'));
check(D, 'Bản đồ chi tiết có 4 điểm đánh dấu', (await evaluate(`document.querySelectorAll('.custom-marker-icon').length`)) === 4);
await shot('d_multi_detail');

// ===== 5. Lưu, lịch sử, mở lại =====
currentStep = 'save';
const S = 'Lưu & lịch sử';
await click('button', 'Lưu lộ trình');
await waitFor(`document.body.innerText.includes('Đã lưu')`, 6000);
check(S, 'Lưu hành trình nhiều điểm vào yêu thích', (await text()).includes('Đã lưu'));
await goto(APP + '/profile', 3000);
let prof = await text();
check(S, 'Trang tài khoản hiện lịch sử A → C → D → B', prof.includes('Đại học Bách khoa Hà Nội, Đường Đại Cồ Việt → Hàng Mã → Hồ Gươm → Lancaster Luminaire, Đường Láng'));
await click('a button', 'Xem lại');
await waitFor(`location.pathname.startsWith('/saved-route/')`);
await sleep(2500);
const saved = await text();
check(S, 'Mở lại hành trình đã lưu: đủ các chặng và điểm dừng', saved.includes('CHẶNG 2:') && saved.includes('Dừng tại Hồ Gươm') && (await evaluate(`document.querySelectorAll('.custom-marker-icon').length`)) === 4);
await goto(APP + '/profile', 2500);
console.log('HISTORY ITEMS:', await evaluate(`[...document.querySelectorAll('li[title]')].map(li => li.getAttribute('title') + ': ' + li.innerText.split('\\n')[0]).join(' || ')`));
const multiBefore = multiResponses;
await evaluate(`[...document.querySelectorAll('li[title]')].find(li => li.innerText.includes('→ Hàng Mã → Hồ Gươm →'))?.click()`);
const multiDone = await waitUntil(() => multiResponses > multiBefore, 20000);
await waitFor(`location.pathname === '/' && !document.querySelector('.animate-spin') && document.querySelector('article')?.innerText.includes('Chặng 3')`, 20000);
check(S, 'Bấm lịch sử → trang chủ khôi phục 2 điểm trung gian và tìm lại', multiDone && (await waypointInputs()).join('|') === 'Hàng Mã|Hồ Gươm' && (await cardText()).includes('Dừng 30p'), (await evaluate('location.href')) + ' | ' + (await waypointInputs()).join('|') + ' | ' + (await cardText()).slice(0, 200) + ' | ' + (await evaluate(`document.querySelector('.bg-red-50')?.innerText || ''`)));
await goto(APP + '/profile', 2500);
await clickTitle('Xoá lộ trình yêu thích');
await sleep(1000);
const histTitle = await evaluate(`[...new Set([...document.querySelectorAll('[title]')].map(x => x.getAttribute('title')))].find(x => /lịch sử/i.test(x) && /xo/i.test(x))`);
while (await clickTitle(histTitle)) await sleep(800);
prof = await text();
check(S, 'Xoá yêu thích và lịch sử thử nghiệm', !prof.includes('Xem lại') && !prof.includes('→ Hàng Mã → Hồ Gươm →'));

// ===== 6. Chặng lỗi =====
currentStep = 'fail';
const F = 'Chặng lỗi';
await seedHome([{ id: 1, place: HG, stopMinutes: 0 }, { id: 2, place: NOWHERE, stopMinutes: 0 }]);
const errText = await evaluate(`document.querySelector('.bg-red-50')?.innerText || ''`);
check(F, 'Thông báo chỉ rõ chặng bị lỗi, không hiện hành trình', errText.startsWith('Chặng 2 (Hồ Gươm → Ngoài vùng phủ):') && !(await evaluate(`!!document.querySelector('article')`)), errText);

// ===== 7. Ngôn ngữ =====
currentStep = 'lang';
const L = 'Ngôn ngữ';
await seedHome([{ id: 1, place: HG, stopMinutes: 15 }], 'en');
await click('[data-testid=journey-summary] button', 'Edit journey'); await sleep(300);
card = await cardText();
check(L, 'English: nút, nhãn chặng, thời gian dừng', (await text()).includes('Add intermediate stop') && (await text()).includes('Stop 1') && card.includes('Leg 1:') && card.includes('Stay 15m'), card.slice(0, 200));
await seedHome([{ id: 1, place: HG, stopMinutes: 15 }], 'ja');
await click('[data-testid=journey-summary] button', '行程を編集'); await sleep(300);
card = await cardText();
check(L, '日本語: nút, nhãn chặng, thời gian dừng', (await text()).includes('経由地を追加') && card.includes('区間1') && card.includes('滞在15分'), card.slice(0, 200));
await seedHome([{ id: 1, place: HG, stopMinutes: 0 }, { id: 2, place: NOWHERE, stopMinutes: 0 }], 'en');
check(L, 'English: thông báo chặng lỗi', (await evaluate(`document.querySelector('.bg-red-50')?.innerText || ''`)).startsWith('Leg 2 (Hồ Gươm → Ngoài vùng phủ):'), await evaluate(`document.querySelector('.bg-red-50')?.innerText || ''`));

// ===== 8. Responsive =====
currentStep = 'mobile';
const M = 'Responsive';
await viewport(390, 844, true);
await seedHome([{ id: 1, place: HG, stopMinutes: 15 }, { id: 2, place: KM, stopMinutes: 0 }]);
await openForm();
check(M, 'Điện thoại: ô điểm trung gian và kết quả hiển thị, không tràn ngang', (await overflow()) <= 1 && (await text()).includes('Điểm trung gian 2') && (await cardText()).includes('Chặng 3'), `tràn=${await overflow()}`);
const btn = await evaluate(`(() => { const b = document.querySelector('[title="Xoá điểm trung gian"]').getBoundingClientRect(); return b.right <= window.innerWidth && b.width > 0; })()`);
check(M, 'Điện thoại: nút lên/xuống/xoá nằm trong màn hình', btn);
await shot('m_multi_home');
await click('article button', 'Xem chi tiết');
await waitFor(`location.pathname === '/route-detail'`);
await sleep(2000);
check(M, 'Điện thoại: trang chi tiết không tràn ngang', (await overflow()) <= 1, `tràn=${await overflow()}`);
await shot('m_multi_detail');
await viewport(1400, 1000, false);

// ===== 9. Hiển thị tên tuyến & đồng bộ token =====
currentStep = 'names';
const N = 'Vấn đề nhỏ';
await goto(APP + '/lines', 2000);
await setInput('main input', '01');
await click('main button', 'Tìm kiếm');
await sleep(2000);
const linesText = await text();
check(N, 'Tra cứu tuyến: hiện "Mã tuyến 01" thay vì n/a-01_1', linesText.includes('Mã tuyến 01') && !linesText.includes('n/a-'));
await send('Browser.grantPermissions', { permissions: ['geolocation'], origin: APP });
await send('Emulation.setGeolocationOverride', { latitude: 21.0064, longitude: 105.8431, accuracy: 20 });
// API /nearby lấy chuyến sắp đến theo giờ hiện tại của server và không nhận tham số giờ.
// Để kết quả không phụ thuộc lúc chạy: response được tạo bởi chính controller /nearby của Backend (dữ liệu GTFS thật)
// với giờ cố định (lib/nearby_at.cjs) rồi trả cho trình duyệt; cuối cùng kiểm tra thêm với API thật ở giờ hiện tại.
const lineLabel = (raw) => { const c = String(raw).replace(/^n\/a-/i, ''); const m = c.match(/^(.+)_([12])$/); return m ? `${m[1]} (chiều ${m[2] === '1' ? 'đi' : 'về'})` : c; };
let nearbyBody = null; let liveNearby = null;
ws.addEventListener('message', async (e) => {
  const m = JSON.parse(e.data);
  if (m.method === 'Fetch.requestPaused') {
    const { requestId } = m.params;
    if (nearbyBody) send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(J(nearbyBody)).toString('base64') });
    else send('Fetch.continueRequest', { requestId });
  }
  if (m.method === 'Network.loadingFinished' && liveNearby?.requestId === m.params.requestId) {
    const r = await send('Network.getResponseBody', { requestId: m.params.requestId });
    try { liveNearby.body = JSON.parse(r.result.body); } catch {}
  }
  if (m.method === 'Network.responseReceived' && new URL(m.params.response.url).pathname === '/api/nearby' && liveNearby) liveNearby.requestId = m.params.requestId;
});
const openNearby = async () => {
  await goto(APP + '/stops/reviews', 2000);
  await click('button', 'Tìm trạm gần đây');
  await waitFor(`[...document.querySelectorAll('main button')].some(b => b.innerText.includes('Xem chi tiết'))`, 10000);
  await sleep(500);
  return text();
};
const openNearbyDetail = async () => { await click('main button', 'Xem chi tiết'); await sleep(1200); return text(); };
const nearbyCases = [
  ['08:00', 'có chuyến'],
  ['23:50', 'hết chuyến'],
];
await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/nearby*', requestStage: 'Request' }] });
for (const [time, kind] of nearbyCases) {
  nearbyBody = nearbyAt(21.0064, 105.8431, time);
  const stops = nearbyBody.stops || [];
  const withRoutes = stops.filter((st) => st.busRoutes.length > 0);
  const listText = await openNearby();
  const stopInfoOk = stops.length > 0 && stops.every((st) => listText.includes(st.displayName || st.name) && listText.includes(st.distanceText));
  if (kind === 'có chuyến') {
    const first = stops[0];
    const labels = first.busRoutes.map((r) => lineLabel(r.name));
    check(N, `Điểm dừng gần lúc ${time} (${kind}, dữ liệu GTFS thật): API trả chuyến cho ${withRoutes.length}/${stops.length} trạm`, withRoutes.length > 0 && first.busRoutes.length > 0, J(stops.map((st) => st.id + ':' + st.busRoutes.length)));
    check(N, `Điểm dừng gần lúc ${time}: tên tuyến dạng "26 (chiều về)" (${labels.join(', ')}), không còn n/a-`, labels.length > 0 && labels.every((l) => /^\d+[A-Z]? \(chiều (đi|về)\)$/.test(l) && listText.includes(l)) && listText.includes('Chuyến sắp đến') && !listText.includes('n/a-'), (listText.match(/\S+ \(chiều (đi|về)\)/g) || []).slice(0, 6).join(', '));
    check(N, `Điểm dừng gần lúc ${time}: tên trạm và khoảng cách của ${stops.length} trạm hiển thị đúng`, stopInfoOk);
    const detail = await openNearbyDetail();
    check(N, `Điểm dừng gần lúc ${time}: chi tiết trạm ghi "Tuyến ${labels[0]}", không còn n/a-`, labels.every((l) => detail.includes('Tuyến ' + l)) && !detail.includes('n/a-') && !detail.includes('Không còn chuyến xe nào theo lịch'), labels.join(', '));
  } else {
    check(N, `Điểm dừng gần lúc ${time} (${kind}, dữ liệu GTFS thật): API trả busRoutes rỗng cho cả ${stops.length} trạm`, stops.length > 0 && withRoutes.length === 0, J(withRoutes.map((st) => st.id)));
    check(N, `Điểm dừng gần lúc ${time}: vẫn hiện tên trạm và khoảng cách, không có mục "Chuyến sắp đến", không còn n/a-`, stopInfoOk && !listText.includes('Chuyến sắp đến') && !listText.includes('n/a-'));
    const detail = await openNearbyDetail();
    check(N, `Điểm dừng gần lúc ${time}: chi tiết trạm báo "Không còn chuyến xe nào theo lịch…"`, detail.includes('Không còn chuyến xe nào theo lịch đến trạm này trong hôm nay.') && !detail.includes('n/a-'));
  }
}
nearbyBody = null;
await send('Fetch.disable');
// API thật ở giờ hiện tại: giao diện phải khớp đúng với response nhận được, dù lúc chạy còn chuyến hay không
liveNearby = {};
const liveText = await openNearby();
await waitUntil(() => liveNearby.body, 5000);
const liveStops = liveNearby.body?.stops || [];
const liveFirst = liveStops[0];
const vnNow = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false });
if (liveFirst?.busRoutes?.length) {
  const labels = liveFirst.busRoutes.map((r) => lineLabel(r.name));
  check(N, `Điểm dừng gần (API thật lúc ${vnNow}, còn chuyến): hiển thị đúng các tuyến ${labels.join(', ')}, không còn n/a-`, labels.every((l) => liveText.includes(l)) && !liveText.includes('n/a-'));
} else {
  const detail = await openNearbyDetail();
  check(N, `Điểm dừng gần (API thật lúc ${vnNow}, trạm gần nhất hết chuyến): báo "Không còn chuyến xe nào theo lịch…", không còn n/a-`, !!liveFirst && detail.includes('Không còn chuyến xe nào theo lịch đến trạm này trong hôm nay.') && !liveText.includes('n/a-'));
}
liveNearby = null;

currentStep = 'token';
await evaluate(`(() => { const a = JSON.parse(localStorage.getItem('transit-auth')); a.token = 'expired-token'; localStorage.setItem('transit-auth', JSON.stringify(a)); })()`);
await goto(APP + '/profile', 3000);
const tokenAfter = await evaluate(`JSON.parse(localStorage.getItem('transit-auth')).token`);
check(N, 'Token hết hạn → tự refresh, trang tài khoản vẫn tải được', tokenAfter !== 'expired-token' && (await text()).includes(email), tokenAfter?.slice(0, 12));
const doc = await send('DOM.getDocument', {});
const node = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: '#avatar-upload' });
await send('DOM.setFileInputFiles', { nodeId: node.result.nodeId, files: [PNG] });
await sleep(2500);
const tokenFinal = await evaluate(`JSON.parse(localStorage.getItem('transit-auth')).token`);
const meStatus = await evaluate(`fetch('${API}/auth/me', { headers: { Authorization: 'Bearer ' + JSON.parse(localStorage.getItem('transit-auth')).token } }).then(r => r.status)`);
check(N, 'Sau khi state cập nhật (upload ảnh), token trong state không bị ghi đè bằng token cũ', tokenFinal === tokenAfter && meStatus === 200, `token giữ nguyên=${tokenFinal === tokenAfter}, /auth/me=${meStatus}`);
const avatarSrc = await evaluate(`[...document.querySelectorAll('img')].map(i => i.getAttribute('src')).find(s => s && s.startsWith('/assets/avatar/'))`);
const avatarBeforeDelete = avatarExists(avatarSrc);

// ===== Dọn dẹp =====
const adminLogin = await (await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }) })).json();
const users = await (await fetch(API + '/admin/users', { headers: { Authorization: 'Bearer ' + adminLogin.token } })).json();
const me = users.users.find((u) => u.email === email);
const del = await fetch(API + '/admin/users/' + me.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + adminLogin.token } });
check('Dọn dẹp', 'Xoá tài khoản thử', del.status === 204 || del.status === 200);
check('Dọn dẹp', 'Ảnh đại diện của tài khoản thử bị xoá khỏi volume cùng tài khoản', avatarBeforeDelete && !avatarExists(avatarSrc), avatarSrc);
await evaluate(`localStorage.clear(); sessionStorage.clear()`);

check('Console', 'Không có lỗi JavaScript trong toàn bộ phiên', consoleErrors.length === 0, consoleErrors.join(' || '));
const pass = results.filter((r) => r.ok).length;
console.log(`\nTỔNG: ${pass}/${results.length} PASS`);
ws.close(); chrome.kill(); process.exit(0);
