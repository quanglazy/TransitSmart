import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

import { BASE_URL, API, avatarExists, CHROME, outDir, ADMIN_EMAIL, ADMIN_PASSWORD, TEST_PNG, requireAdmin, createBystander, deleteUser } from '../lib/env.mjs';
requireAdmin();
// Người dùng khác kèm ảnh đại diện thử nghiệm do bộ test tự tạo
const bystander = await createBystander(API, 'ui-other');

const DIR = outDir('core_ui');
const PROFILE = DIR + '/profile';
const SHOTS = DIR + '/shots';
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });
const PNG = DIR + '/avatar.png';
fs.writeFileSync(PNG, TEST_PNG);
const APP = BASE_URL;
const PORT = 9336;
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
// Gồm cả phần đang ẩn (form tìm đường thu gọn sau khi có kết quả)
const allText = () => evaluate('document.body.textContent');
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
let findResponses = 0;
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.method === 'Network.responseReceived' && /\/api\/path\/find(\?|$)/.test(new URL(m.params.response.url).pathname + (new URL(m.params.response.url).search ? '?' : ''))) findResponses++; });
const waitUntil = async (fn, ms = 15000) => { for (let t = 0; t < ms; t += 100) { if (fn()) return true; await sleep(100); } return false; };
await send('Browser.grantPermissions', { permissions: ['geolocation'], origin: APP });
await send('Emulation.setGeolocationOverride', { latitude: 21.0064, longitude: 105.8431, accuracy: 20 });
await viewport(1400, 1000, false);

// ===== A. Chuyển ngôn ngữ bằng nút trên giao diện =====
currentStep = 'lang';
const L = 'Ngôn ngữ';
await goto(APP + '/', 1500);
await evaluate(`localStorage.setItem('has-visited-transit-smart','true')`);
await goto(APP + '/', 2500);
check(L, 'Lần đầu truy cập là tiếng Việt', (await evaluate('document.documentElement.lang')) === 'vi' && (await allText()).includes('Tra cứu lộ trình'));
await click('header button', 'Tiếng Việt');
await sleep(300);
check(L, 'Bấm nút ngôn ngữ mở danh sách vi/en/ja', await evaluate(`['Tiếng Việt','English','日本語'].every(l => [...document.querySelectorAll('header button')].some(b => b.innerText.includes(l)))`));
await click('header button', 'English');
await sleep(1200);
check(L, 'Chọn English → giao diện tiếng Anh', (await evaluate('document.documentElement.lang')) === 'en' && (await text()).includes('Find Route') && (await evaluate(`localStorage.getItem('i18nextLng')`)) === 'en');
await goto(APP + '/', 2500);
check(L, 'Tải lại trang vẫn giữ English', (await evaluate('document.documentElement.lang')) === 'en' && (await allText()).includes('Departure time'));
await click('header button', 'English');
await sleep(300);
await click('header button', '日本語');
await sleep(1200);
check(L, 'Chọn 日本語 → giao diện tiếng Nhật', (await evaluate('document.documentElement.lang')) === 'ja' && (await allText()).includes('出発時刻'));
await goto(APP + '/lines', 2500);
check(L, 'Chuyển trang vẫn giữ 日本語', (await evaluate('document.documentElement.lang')) === 'ja');
await click('header button', '日本語');
await sleep(300);
await click('header button', 'Tiếng Việt');
await sleep(1200);
check(L, 'Chọn lại Tiếng Việt', (await evaluate('document.documentElement.lang')) === 'vi' && (await evaluate(`localStorage.getItem('i18nextLng')`)) === 'vi');

// ===== B/C. Các trang trên máy tính và điện thoại =====
const pages = [
  ['/', 'Tra cứu lộ trình'], ['/login', 'Đăng nhập'], ['/register', 'Đăng ký'], ['/lines', 'Tra cứu'],
  ['/stops', 'điểm dừng'], ['/stops/reviews', 'đánh giá'], ['/map', 'Tìm đường trên bản đồ'], ['/results', 'Vui lòng nhập điểm đi'],
];
for (const [label, w, h, mobile] of [['Máy tính', 1400, 1000, false], ['Điện thoại', 390, 844, true]]) {
  await viewport(w, h, mobile);
  for (const [path, mustContain] of pages) {
    currentStep = `${label} ${path}`;
    const before = consoleErrors.length;
    await goto(APP + path, 2500);
    const body = await allText();
    const ov = await overflow();
    check(`Giao diện ${label}`, `${path} hiển thị, không tràn ngang, không lỗi JS`, body.toLowerCase().includes(mustContain.toLowerCase()) && ov <= 1 && consoleErrors.length === before, `tràn=${ov}px${consoleErrors.length > before ? ' lỗi=' + consoleErrors.slice(before).join(' | ') : ''}`);
    await shot(`${mobile ? 'm' : 'd'}_${path.replace(/\//g, '_') || 'home'}`);
  }
  if (mobile) {
    await goto(APP + '/', 2000);
    await evaluate(`document.querySelector('header button.md\\\\:hidden')?.click()`);
    await sleep(500);
    check('Giao diện Điện thoại', 'Menu di động mở được và có các mục điều hướng', (await text()).includes('Tra cứu tuyến') && (await text()).includes('Tra cứu điểm dừng'));
    await shot('m_menu');
  }
}
await viewport(1400, 1000, false);

// ===== D. Đăng ký / đăng xuất / đăng nhập qua giao diện =====
currentStep = 'auth';
const A = 'Tài khoản';
const stamp = Date.now();
const email = `test-p4ui-${stamp}@example.com`;
const pw = 'UiTest-' + stamp.toString(36);
await goto(APP + '/register', 2000);
await setInput('#name', 'Người dùng UI P4');
await setInput('#email', 'khong-co-a-cong');
await setInput('#password', pw);
await click('form button[type=submit]');
await sleep(800);
check(A, 'Đăng ký email thiếu @ → form bị chặn, không gửi', (await evaluate('location.pathname')) === '/register' && !(await evaluate('document.querySelector(\'#email\').checkValidity()')), await evaluate('document.querySelector(\'#email\').validationMessage'));
await setInput('#email', email);
await click('form button[type=submit]');
await waitFor(`location.pathname !== '/register'`, 8000);
await sleep(1000);
check(A, 'Đăng ký thành công → đã đăng nhập', (await evaluate(`!!localStorage.getItem('transit-auth')`)) && !(await text()).includes('Đăng ký\n'), await evaluate('location.pathname'));
await goto(APP + '/', 2500);
const loggedOut = await click('header button', 'Đăng xuất');
await sleep(1500);
check(A, 'Đăng xuất qua nút trên header', loggedOut && !(await evaluate(`localStorage.getItem('transit-auth')`)) && (await text()).includes('Đăng nhập'));
await goto(APP + '/profile', 2000);
check(A, 'Chưa đăng nhập vào /profile → chuyển tới /login', (await evaluate('location.pathname')) === '/login');
await setInput('#email', email);
await setInput('#password', 'sai-mat-khau');
await click('form button[type=submit]');
await sleep(1500);
check(A, 'Đăng nhập sai mật khẩu → thông báo lỗi', (await text()).includes('không chính xác'));
await setInput('#password', pw);
await click('form button[type=submit]');
await waitFor(`location.pathname !== '/login'`, 8000);
check(A, 'Đăng nhập đúng', !!(await evaluate(`localStorage.getItem('transit-auth')`)));
await goto(APP + '/admin', 2000);
check(A, 'User thường vào /admin → bị chuyển về trang chủ', (await evaluate('location.pathname')) === '/');

// ===== E. Tìm đường, lưu yêu thích, lịch sử =====
currentStep = 'route';
const R = 'Tìm đường';
await evaluate(`sessionStorage.clear()`);
await goto(APP + '/', 1000);
await waitFor(`document.querySelectorAll('article').length > 0`, 15000);
// Có kết quả thì form thu gọn: mở lại bằng "Chỉnh sửa hành trình" như người dùng
await click('[data-testid=journey-summary] button', 'Chỉnh sửa hành trình');
await setInput('input[type=time]', '08:00');
await click('button', 'Tìm lộ trình');
await waitFor(`document.querySelector('article') && document.body.innerText.includes('Đi lúc 08:03')`, 15000);
const card = await evaluate(`document.querySelector('article').innerText.replace(/\\n+/g, ' | ')`);
check(R, 'Tìm BK → Láng lúc 08:00: hiện giờ đã chọn và thời gian chờ trước khi đi', card.includes('Giờ đã chọn 08:00') && card.includes('chờ 3 phút'), card);
check(R, 'Số phút hiển thị cộng khớp với giờ (26p = 4 + 18 + 4)', card.includes('26p') && card.includes('Đi bộ | 4p') && card.includes('18p'), card);
check(R, 'Ghi rõ giá vé ước tính', card.includes('Giá vé ước tính: 7,000đ'));
for (const [btn, label] of [['Ít đổi xe', 'fewest'], ['Ít đi bộ', 'least'], ['Nhanh nhất', 'fastest']]) {
  await click('button', btn);
  await sleep(400);
  const first = await evaluate(`document.querySelector('article').innerText`);
  check(R, `Bộ lọc "${btn}" đưa phương án có nhãn đó lên đầu`, first.includes(btn), first.split('\n').slice(0, 3).join(' '));
}
await click('article button', 'Lưu');
await waitFor(`document.querySelector('article').innerText.includes('Đã lưu')`, 5000);
check(R, 'Bấm "Lưu" trên thẻ kết quả → "Đã lưu" (B5)', await evaluate(`document.querySelector('article').innerText.includes('Đã lưu')`));
await click('article button', 'Xem chi tiết');
await waitFor(`location.pathname === '/route-detail'`);
await sleep(2500);
const detail = (await text()).toLowerCase();
const need = ['tổng thời gian hành trình', '26 phút', 'giờ đã chọn 08:00', 'giá vé ước tính', 'đường ước tính', 'xe chạy lúc 08:07'];
check(R, 'Trang chi tiết: tổng thời gian hành trình, giờ chọn, giá vé ước tính, đường ước tính', need.every((s) => detail.includes(s)), 'thiếu: ' + need.filter((s) => !detail.includes(s)).join(', ') + ' || ' + detail.slice(detail.indexOf('Đi lúc') - 200, detail.indexOf('Đi lúc') + 600).replace(/\n+/g, ' | '));
check(R, 'Trang chi tiết nhận biết lộ trình đã lưu', detail.includes('đã lưu'));
await shot('d_route_detail');

currentStep = 'profile';
const P = 'Trang tài khoản';
await goto(APP + '/profile', 3000);
let prof = await text();
check(P, 'Mục yêu thích hiện tên lộ trình (trước đây trống)', prof.includes('Tuyến 26') && prof.includes('Bến Đường Giải Phóng → Lancaster Luminaire'), prof.slice(prof.indexOf('Lộ trình'), prof.indexOf('Lộ trình') + 200));
check(P, 'Có lịch sử tìm kiếm BK → Lancaster', prof.includes('Đại học Bách khoa Hà Nội'));
await shot('d_profile');
await click('a button', 'Xem lại');
await waitFor(`location.pathname.startsWith('/saved-route/')`);
await sleep(2500);
check(P, 'Mở lại hành trình đã lưu', (await text()).includes('Tuyến 26') && (await text()).includes('Bến 91 Đường Nguyễn Chí Thanh'));
await goto(APP + '/profile', 2500);
const findBefore = findResponses;
await evaluate(`[...document.querySelectorAll('li[title]')].find(li => li.innerText.includes('Bách khoa'))?.click()`);
const searchDone = await waitUntil(() => findResponses > findBefore);
await waitFor(`location.pathname === '/' && !document.querySelector('.animate-spin') && document.querySelectorAll('article').length > 0`, 15000);
check(P, 'Bấm mục lịch sử → về trang chủ và tìm lại đúng cặp điểm', searchDone && (await evaluate(`[...document.querySelectorAll('input')].some(i => i.value.includes('Bách khoa'))`)) && (await evaluate(`document.querySelectorAll('article').length`)) > 0, await evaluate(`location.pathname + ' ' + JSON.stringify([...document.querySelectorAll('input')].map(i => i.value).filter(Boolean))`));
await goto(APP + '/profile', 2500);
const favTitle = await evaluate(`(() => { const t = new Set([...document.querySelectorAll('[title]')].map(x => x.getAttribute('title'))); return [...t]; })()`);
const removeFavTitle = favTitle.find((x) => /xo|bỏ|remove/i.test(x) && !/lịch sử/i.test(x));
const removeHistTitle = favTitle.find((x) => /lịch sử/i.test(x) && /xo/i.test(x));
await clickTitle(removeFavTitle);
await sleep(1200);
prof = await text();
check(P, 'Xoá hành trình yêu thích qua giao diện', !prof.includes('Bến Đường Giải Phóng → Lancaster Luminaire'), removeFavTitle);
const histBefore = await evaluate(`[...document.querySelectorAll('[title]')].filter(x => x.getAttribute('title') === ${J(removeHistTitle || '')}).length`);
await clickTitle(removeHistTitle);
await sleep(1200);
const histAfter = await evaluate(`[...document.querySelectorAll('[title]')].filter(x => x.getAttribute('title') === ${J(removeHistTitle || '')}).length`);
check(P, 'Xoá một mục lịch sử qua giao diện', histBefore > 0 && histAfter === histBefore - 1, `${histBefore} → ${histAfter}`);
const doc = await send('DOM.getDocument', {});
const node = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: '#avatar-upload' });
await send('DOM.setFileInputFiles', { nodeId: node.result.nodeId, files: [PNG] });
await sleep(2500);
const avatarSrc = await evaluate(`[...document.querySelectorAll('img')].map(i => i.getAttribute('src')).find(s => s && s.startsWith('/assets/avatar/'))`);
const avatarOk = avatarSrc && (await evaluate(`fetch(${J(avatarSrc || '')}).then(r => r.ok && r.headers.get('content-type').startsWith('image/'))`));
check(P, 'Upload ảnh đại diện qua giao diện và ảnh hiển thị được (B3)', avatarOk, avatarSrc);
const avatarFile = avatarSrc;
check('Docker', 'Ảnh vừa upload nằm trong volume avatar_data của backend', avatarExists(avatarFile), avatarFile);

// ===== F. Tra cứu tuyến & lịch chạy =====
currentStep = 'lines';
const T = 'Tra cứu tuyến';
await goto(APP + '/lines', 2000);
await setInput('main input', '01');
await click('main button', 'Tìm kiếm');
await waitFor(`[...document.querySelectorAll('button, li, div')].some(x => x.innerText?.trim() === 'Tuyến 01')`, 8000);
await evaluate(`[...document.querySelectorAll('main h4')].find(h => h.innerText.trim() === 'Tuyến 01')?.parentElement.click()`);
await waitFor(`document.body.innerText.includes('06:30')`, 10000);
const linesText = await text();
const times = linesText.match(/\b\d{2}:\d{2}\b/g) || [];
check(T, 'Lịch chạy tuyến 01 bắt đầu 06:30 (trước đây hiện 13:30) (B4)', times[0] === '06:30', times.slice(0, 6).join(' '));
await evaluate(`(() => { const el = [...document.querySelectorAll('p')].find(p => p.innerText.startsWith('Bến') && p.className.includes('font-medium')); el?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); })()`);
await sleep(800);
const preview = await text();
check(T, 'Thẻ xem nhanh điểm dừng không còn tiện ích/địa điểm sinh ngẫu nhiên', preview.includes('Chưa có dữ liệu về tiện ích') && !preview.includes('Circle K') && !preview.includes('Highlight Coffee'));
await shot('d_lines');

// ===== G. Điểm dừng gần + đánh giá =====
currentStep = 'stops';
const S = 'Điểm dừng & đánh giá';
await goto(APP + '/stops/reviews', 2000);
await click('button', 'Tìm trạm gần đây');
await waitFor(`document.body.innerText.includes('Bến')`, 10000);
check(S, 'Tìm điểm dừng gần vị trí (giả lập BK)', (await text()).includes('Bến'));
await evaluate(`[...document.querySelectorAll('main div')].filter(d => d.innerText.includes('phút đi bộ') && d.innerText.includes('Xem chi tiết')).sort((a, b) => a.innerText.length - b.innerText.length)[0]?.click()`);
await waitFor(`!!document.querySelector('textarea')`, 8000);
await sleep(1000);
const countBefore = await evaluate(`Number(document.querySelector('section div.text-sm.text-gray-600 span')?.innerText)`);
await evaluate(`[...document.querySelectorAll('form button[type=button]')][3]?.click()`);
await setInput('textarea', 'Đánh giá thử giao diện P4');
await click('form button[type=submit]');
await waitFor(`document.body.innerText.includes('Đánh giá thử giao diện P4')`, 8000);
const reviewText = await text();
check(S, 'Gửi đánh giá qua giao diện và hiện trong danh sách', reviewText.includes('Đánh giá thử giao diện P4'));
console.log('REVIEW PANEL:', reviewText.slice(reviewText.indexOf('Đánh giá thử') - 600, reviewText.indexOf('Đánh giá thử') + 200).replace(/\n+/g, ' | '));
console.log('REVIEW BUTTONS:', await evaluate(`[...document.querySelectorAll('main button')].map(b => b.innerText.trim().slice(0, 20) + '#' + (b.getAttribute('title') || b.getAttribute('aria-label') || '')).join(' || ')`));
const countAfter = await evaluate(`Number(document.querySelector('section div.text-sm.text-gray-600 span')?.innerText)`);
check(S, 'Số đánh giá tăng thêm 1', countAfter === countBefore + 1, `${countBefore} → ${countAfter}`);
await shot('d_review');
await evaluate(`[...document.querySelectorAll('div.rounded-lg.bg-gray-50')].find(d => d.innerText.includes('Đánh giá thử giao diện P4'))?.querySelector('button.text-red-500')?.click()`);
await sleep(1500);
check(S, 'Xoá đánh giá của mình qua giao diện', !(await text()).includes('Đánh giá thử giao diện P4'));

// ===== H. Quản trị qua giao diện =====
currentStep = 'admin';
const Q = 'Quản trị';
await goto(APP + '/', 1500);
await click('header button', 'Đăng xuất');
await sleep(1200);
await goto(APP + '/login', 2000);
await setInput('#email', ADMIN_EMAIL);
await setInput('#password', ADMIN_PASSWORD);
await click('form button[type=submit]');
await waitFor(`location.pathname !== '/login'`, 8000);
await goto(APP + '/admin', 2500);
const dash = await text();
check(Q, 'Dashboard: 112 tuyến, 7,705 điểm dừng', dash.includes('112') && dash.includes('7,705'));
await goto(APP + '/admin/stops', 3000);
const sid = 'TEST_P4UI';
await setInput('form input', sid, 0);
await setInput('form input', 'Điểm thử giao diện', 1);
await setInput('form input', '21.01', 2);
await setInput('form input', '105.81', 3);
await click('form button[type=submit]');
await sleep(1500);
check(Q, 'Thêm điểm dừng qua form', dialogs.at(-1)?.includes('thành công'), dialogs.at(-1));
await setInput('input', sid, 0);
await sleep(1500);
await waitFor(`document.body.innerText.includes(${J(sid)})`, 5000);
await evaluate(`[...document.querySelectorAll('tr')].find(r => r.innerText.includes(${J(sid)}))?.querySelectorAll('button')[0]?.click()`);
await sleep(500);
check(Q, 'Bấm sửa điểm dừng: form nhận đúng dữ liệu, loại = bus', (await evaluate(`document.querySelectorAll('form input')[1].value`)) === 'Điểm thử giao diện' && (await evaluate(`document.querySelector('form select').value`)) === 'bus');
await setInput('form input', 'Điểm thử giao diện (đã sửa)', 1);
await click('form button[type=submit]');
await sleep(1500);
check(Q, 'Lưu sửa điểm dừng thành công (B6)', dialogs.at(-1)?.includes('thành công') && (await text()).includes('Điểm thử giao diện (đã sửa)'), dialogs.at(-1));
await evaluate(`[...document.querySelectorAll('tr')].find(r => r.innerText.includes(${J(sid)}))?.querySelectorAll('button')[1]?.click()`);
await sleep(1500);
check(Q, 'Xoá điểm dừng thử', dialogs.at(-1)?.includes('thành công'), dialogs.at(-1));

await goto(APP + '/admin/routes', 2500);
await click('button', 'Thêm tuyến');
await sleep(500);
await setInput('input[name=id]', 'TEST_P4UI_R');
await setInput('input[name=short_name]', 'P4UI');
await setInput('input[name=long_name]', 'Tuyến thử giao diện P4');
await click('form button[type=submit]');
await sleep(1500);
await setInput('input', 'Tuyến thử giao diện', 0);
await click('button', '');
await evaluate(`document.querySelector('input').closest('div').querySelector('button')?.click()`);
await waitFor(`document.body.innerText.includes('Tuyến thử giao diện P4')`, 6000);
check(Q, 'Thêm tuyến qua form và tìm thấy', (await text()).includes('TEST_P4UI_R'));
await evaluate(`[...document.querySelectorAll('tr')].find(r => r.innerText.includes('TEST_P4UI_R'))?.querySelectorAll('button')[0]?.click()`);
await sleep(500);
check(Q, 'Bấm sửa tuyến: form có đúng mã TEST_P4UI_R và tên viết tắt (B7)', (await evaluate(`document.querySelector('input[name=id]').value`)) === 'TEST_P4UI_R' && (await evaluate(`document.querySelector('input[name=short_name]').value`)) === 'P4UI');
await setInput('input[name=long_name]', 'Tuyến thử giao diện P4 sửa');
await click('form button[type=submit]');
await sleep(1500);
await setInput('input', 'Tuyến thử giao diện', 0);
await evaluate(`document.querySelector('input').closest('div').querySelector('button')?.click()`);
await waitFor(`document.body.innerText.includes('Tuyến thử giao diện P4 sửa')`, 6000);
check(Q, 'Lưu sửa tuyến thành công', (await text()).includes('Tuyến thử giao diện P4 sửa'));
await evaluate(`[...document.querySelectorAll('tr')].find(r => r.innerText.includes('TEST_P4UI_R'))?.querySelectorAll('button')[1]?.click()`);
await sleep(1500);
await evaluate(`document.querySelector('input').closest('div').querySelector('button')?.click()`);
await sleep(1500);
check(Q, 'Xoá tuyến thử', !(await text()).includes('TEST_P4UI_R'));

await goto(APP + '/admin/users', 2500);
const usersText = await text();
check(Q, 'Danh sách người dùng có tài khoản test, đếm lịch sử/yêu thích', usersText.includes(email) && /\d+ yêu thích · \d+ lịch sử/.test(usersText));
await evaluate(`[...document.querySelectorAll('tr')].find(r => r.innerText.includes(${J(email)}))?.querySelector('button')?.click()`);
await sleep(1500);
check(Q, 'Xoá tài khoản test qua giao diện', !(await text()).includes(email));
await shot('d_admin_users');
for (const lng of ['en', 'ja']) {
  await click('aside button, nav button, button', 'Tiếng Việt');
  await sleep(300);
}
await evaluate(`localStorage.setItem('i18nextLng','vi')`);

check('Docker', 'Xoá tài khoản qua giao diện admin → ảnh đại diện của tài khoản bị xoá', !!avatarFile && !avatarExists(avatarFile));
check('Docker', 'Ảnh của người dùng khác (do bộ test tạo) vẫn còn', avatarExists(bystander.avatarUrl), bystander.avatarUrl);
const adminApi = await (await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }) })).json();
check('Dọn dẹp', 'Xoá người dùng khác và ảnh của họ', (await deleteUser(API, adminApi.token, bystander.id)) === 204 && !avatarExists(bystander.avatarUrl));
check('Console', 'Không có lỗi JavaScript trong toàn bộ phiên', consoleErrors.length === 0, consoleErrors.join(' || '));
const pass = results.filter((r) => r.ok).length;
console.log(`\nTỔNG: ${pass}/${results.length} PASS`);
fs.writeFileSync(DIR + '/result.json', JSON.stringify({ results, consoleErrors, dialogs }, null, 1));
ws.close(); chrome.kill(); process.exit(0);
