// Kiểm thử hiển thị lộ trình bằng OpenRouteService trên bản Docker (localhost:8080).
// GỌI ORS THẬT (qua Backend) với số lượng nhỏ – không chạy lặp lại nhiều lần.
//   node tests/ui/ors_map_ui.test.mjs before   # chỉ chụp ảnh bản đồ (dùng trước khi tích hợp)
//   node tests/ui/ors_map_ui.test.mjs after    # kiểm thử đầy đủ
//   node tests/ui/ors_map_ui.test.mjs fallback # khi Backend không có/ sai ORS_API_KEY: vẫn hiện đường nối thẳng
//   node tests/ui/ors_map_ui.test.mjs fallback-mock # như fallback nhưng không cần sửa .env: trình duyệt nhận đúng response
//                                                   # lỗi của Backend khi thiếu key (503 ORS_NOT_CONFIGURED), không gọi ORS
// Không cần tài khoản admin: tài khoản thử được xoá trực tiếp trong PostgreSQL khi kết thúc.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { BASE_URL, API, CHROME, outDir, dc, PROJECT_DIR } from '../lib/env.mjs';

const MODE = process.argv[2] || 'after';
const DIR = outDir('ors_map_ui');
const PROFILE = DIR + '/profile-' + MODE;
const SHOTS = DIR + '/shots';
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });
const APP = BASE_URL;
const PORT = 9341;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;

// Đọc ORS_API_KEY từ .env chỉ để KIỂM TRA nó không xuất hiện ở trình duyệt; không bao giờ in ra
const envFile = path.join(PROJECT_DIR, '.env');
const ORS_KEY = fs.existsSync(envFile) ? (fs.readFileSync(envFile, 'utf8').match(/^ORS_API_KEY=(.*)$/m)?.[1] || '').trim().replace(/^"|"$/g, '') : '';

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
  '--window-size=1400,1000', '--no-first-run', '--no-default-browser-check', 'about:blank',
], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 40; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (targets.find((t) => t.type === 'page')) break; } catch {}
  await sleep(250);
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));

let id = 0; const pending = new Map(); const consoleErrors = []; let currentStep = '';
const orsRequests = []; const allRequests = [];
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(J({ id: i, method, params })); });
let failOrs = false;
let mockOrsError = null;
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(`[${currentStep}] ` + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 200));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push(`[${currentStep}] ` + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 200));
  if (m.method === 'Network.requestWillBeSent') {
    const req = m.params.request;
    allRequests.push(req.url + ' ' + J(req.headers) + ' ' + (req.postData || ''));
    if (req.url.includes('/api/ors/directions')) {
      const body = JSON.parse(req.postData || '{}');
      orsRequests.push({ step: currentStep, profile: body.profile, points: body.coordinates?.length, requestId: m.params.requestId, status: null });
    }
  }
  if (m.method === 'Network.responseReceived') {
    const r = orsRequests.find((x) => x.requestId === m.params.requestId);
    if (r) r.status = m.params.response.status;
  }
  // Giả lập mất kết nối tới /api/ors (chỉ ở trình duyệt, không tốn hạn mức)
  if (m.method === 'Fetch.requestPaused') {
    if (failOrs) send('Fetch.failRequest', { requestId: m.params.requestId, errorReason: 'ConnectionFailed' });
    else if (mockOrsError) send('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: mockOrsError.status, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(J({ success: false, code: mockOrsError.code })).toString('base64') });
    else send('Fetch.continueRequest', { requestId: m.params.requestId });
  }
});
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const goto = async (url, wait = 1500) => { await send('Page.navigate', { url }); await sleep(wait); };
const text = () => evaluate('document.body.innerText');
const waitFor = async (expr, ms = 20000) => { for (let t = 0; t < ms; t += 250) { if (await evaluate(expr)) return true; await sleep(250); } return false; };
const click = (selector, txt = '', index = 0) => evaluate(`(() => { const els = [...document.querySelectorAll(${J(selector)})].filter(x => x.offsetParent !== null && x.innerText.trim().includes(${J(txt)})); const b = els[${index}]; if (!b) return false; b.click(); return true; })()`);
// Chụp riêng khung bản đồ
const shotMap = async (name) => {
  await sleep(2500); // chờ tile bản đồ
  const box = await evaluate(`(() => { const el = document.querySelector('.leaflet-container'); el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height }; })()`);
  await sleep(400);
  const r = await send('Page.captureScreenshot', { format: 'png', clip: { ...box, scale: 1 } });
  fs.writeFileSync(`${SHOTS}/${MODE}_${name}.png`, Buffer.from(r.result.data, 'base64'));
};
// Số đỉnh của từng polyline đang vẽ: đường thẳng có rất ít đỉnh, đường ORS có nhiều đỉnh
const polylineVertices = () => evaluate(`[...document.querySelectorAll('.leaflet-overlay-pane path')].map(p => ((p.getAttribute('d') || '').match(/[ML]/g) || []).length).filter(n => n >= 2)`);
const ORS_NOTE = 'OpenRouteService';
const STRAIGHT_NOTE = 'Đoạn nối thẳng';

const results = [];
const check = (group, name, ok, detail = '') => {
  results.push({ group, name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} [${group}] ${name}${detail ? ' — ' + String(detail).slice(0, 300) : ''}`);
};

const BK = { label: 'Đại học Bách khoa Hà Nội, Đường Đại Cồ Việt', fullName: 'Đại học Bách khoa Hà Nội', coords: { lat: 21.0064, lng: 105.8431 } };
const LANG = { label: 'Lancaster Luminaire, Đường Láng', fullName: 'Lancaster Luminaire', coords: { lat: 21.018, lng: 105.807 } };
const VNU = { label: 'Đại học Quốc gia Hà Nội, Xuân Thủy', fullName: 'Đại học Quốc gia Hà Nội', coords: { lat: 21.0379, lng: 105.783 } };
const HG = { label: 'Hồ Gươm', fullName: 'Hồ Gươm', coords: { lat: 21.0285, lng: 105.8542 } };
const KM = { label: 'Hàng Mã', fullName: 'Hàng Mã', coords: { lat: 21.0313, lng: 105.8516 } };

// Tài khoản thử (đăng nhập để có giới hạn tìm đường 30 lần/phút và dùng yêu thích, lịch sử)
const stamp = Date.now();
const email = `test-ors-${stamp}@example.com`;
const reg = await (await fetch(API + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: J({ name: 'Người dùng thử ORS', email, password: 'Ors-' + stamp.toString(36) + 'x' }) })).json();

await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
// fallback-mock: mọi request /api/ors/directions nhận lỗi giả lập ngay từ lần mở trang đầu tiên (không request nào tới Backend/ORS)
if (MODE === 'fallback-mock') {
  mockOrsError = { status: 503, code: 'ORS_NOT_CONFIGURED' };
  await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/ors/directions*' }] });
}
await goto(APP + '/', 800);
await evaluate(`localStorage.setItem('transit-auth', ${J(J({ user: reg.user, token: reg.token }))}); localStorage.setItem('transit-auth-refresh', ${J(reg.refreshToken)}); localStorage.setItem('has-visited-transit-smart', 'true'); localStorage.setItem('i18nextLng', 'vi');`);

// Đặt điểm đi/đến/trung gian vào state trang chủ, lúc 08:00, rồi tải lại để tự tìm đường
const seedHome = async (to, waypoints = []) => {
  await evaluate(`sessionStorage.setItem('home-map-search-state', ${J(J({ from: BK, to, waypoints, routes: [], departureTime: '08:00' }))})`);
  await goto(APP + '/', 1500);
  await waitFor(`document.querySelector('article') || document.querySelector('.bg-red-50')`, 20000);
};
const waitNotice = (txt) => waitFor(`document.body.innerText.includes(${J(txt)})`, 25000);
const orsCount = () => orsRequests.length;

if (MODE === 'before') {
  currentStep = 'before';
  await seedHome(LANG);
  await shotMap('ab_home');
  await click('article button', 'Xem chi tiết');
  await waitFor(`location.pathname === '/route-detail'`);
  await sleep(3000);
  await shotMap('ab_detail');
  await seedHome(LANG, [{ id: 1, place: HG, stopMinutes: 15 }, { id: 2, place: KM, stopMinutes: 0 }]);
  await shotMap('two_waypoints_home');
  console.log('Đã chụp ảnh trước khi tích hợp vào', SHOTS);
} else if (MODE === 'fallback' || MODE === 'fallback-mock') {
  // Backend đang chạy KHÔNG có hoặc SAI ORS_API_KEY (fallback-mock: response lỗi đó được giả lập ở trình duyệt)
  currentStep = 'fallback';
  const F = MODE === 'fallback' ? 'Fallback (Backend)' : 'Fallback (mock 503 ORS_NOT_CONFIGURED)';
  await seedHome(LANG);
  const card = await evaluate(`document.querySelector('article')?.innerText.replace(/\\n+/g, ' | ') || ''`);
  check(F, 'Vẫn tìm được đường, giờ/giá không đổi', card.includes('Đi lúc 08:03 → Đến lúc 08:29') && card.includes('7,000'), card.slice(0, 160));
  check(F, 'Hiện chú thích đường nối thẳng ước tính', await waitNotice(STRAIGHT_NOTE));
  check(F, 'Không hiện chú thích ORS', !(await text()).includes(ORS_NOTE));
  check(F, 'Vẫn vẽ đường trên bản đồ', (await polylineVertices()).length >= 3, J(await polylineVertices()));
  check(F, 'Lỗi ORS không trả 401 (không làm người dùng bị đăng xuất)', orsRequests.every((r) => r.status !== 401) && !!(await evaluate(`localStorage.getItem('transit-auth')`)), J(orsRequests.map((r) => r.status)));
  const before = orsCount();
  await click('button', 'Ít đi bộ'); await sleep(1500);
  await click('button', 'Nhanh nhất'); await sleep(1500);
  check(F, 'Sau lỗi, Frontend tạm ngừng gọi ORS 60 giây (không dồn request)', orsCount() === before, `${before} → ${orsCount()}`);
  await shotMap('fallback_home');

  // Rời trang ngay sau khi bản đồ tự căn khung: Leaflet 1.9 vẫn chạy hẹn giờ kết thúc hiệu ứng zoom (250 ms) sau map.remove()
  // và báo lỗi "_leaflet_pos" nếu bản đồ tự căn khung có hiệu ứng zoom
  currentStep = 'leave-fit';
  const LF = 'Rời trang ngay sau khi bản đồ tự căn khung';
  const leaveAfter = (trigger, delay, target) => `(() => { window.__left = false; const o = new MutationObserver(() => { if (${trigger}) { o.disconnect(); setTimeout(() => { document.querySelector(${J(target)})?.click(); window.__left = true; }, ${delay}); } }); o.observe(document, { childList: true, subtree: true }); })()`;
  for (const delay of [0, 100, 200]) {
    const e0 = consoleErrors.length;
    await evaluate(`sessionStorage.setItem('home-map-search-state', ${J(J({ from: BK, to: LANG, waypoints: [], routes: [], departureTime: '08:00' }))})`);
    const sc = await send('Page.addScriptToEvaluateOnNewDocument', { source: leaveAfter(`document.querySelector('article button')`, delay, 'a[href="/lines"]') });
    await goto(APP + '/', 300);
    await waitFor(`window.__left === true && location.pathname === '/lines'`, 20000);
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: sc.result.identifier });
    await sleep(800);
    check(LF, `Trang chủ: rời trang ${delay} ms sau khi có kết quả, không lỗi console`, (await evaluate('location.pathname')) === '/lines' && consoleErrors.length === e0, consoleErrors.slice(e0).join(' || '));
  }
  await send('Browser.grantPermissions', { permissions: ['geolocation'], origin: APP });
  await send('Emulation.setGeolocationOverride', { latitude: 21.0064, longitude: 105.8431, accuracy: 20 });
  for (const delay of [0, 100, 200]) {
    const e0 = consoleErrors.length;
    await goto(APP + '/stops/reviews', 1500);
    await evaluate(leaveAfter(`document.querySelectorAll('.leaflet-marker-icon').length > 1`, delay, 'a[href="/lines"]'));
    await click('button', 'Tìm trạm gần đây');
    await waitFor(`window.__left === true && location.pathname === '/lines'`, 15000);
    await sleep(800);
    check(LF, `Điểm dừng gần: rời trang ${delay} ms sau khi bản đồ hiện các trạm, không lỗi console`, (await evaluate('location.pathname')) === '/lines' && consoleErrors.length === e0, consoleErrors.slice(e0).join(' || '));
  }
} else {
  // ===== 1. A → B =====
  currentStep = 'ab';
  const AB = 'A → B';
  await seedHome(LANG);
  check(AB, 'Tìm BK → Lancaster lúc 08:00 có kết quả như cũ', (await evaluate(`document.querySelector('article')?.innerText || ''`)).includes('Đi lúc 08:03 → Đến lúc 08:29'));
  check(AB, 'Bản đồ trang chủ hiện chú thích đường ORS', await waitNotice(ORS_NOTE));
  check(AB, 'Không còn chú thích đường nối thẳng (mọi đoạn có hình dạng ORS)', !(await text()).includes(STRAIGHT_NOTE));
  const abReq = orsRequests.filter((r) => r.step === 'ab');
  check(AB, 'Chỉ tải geometry của phương án đang hiển thị: 3 request (đi bộ, xe buýt, đi bộ)', abReq.length === 3, J(abReq.map((r) => `${r.profile}:${r.points}:${r.status}`)));
  check(AB, 'Đoạn đi bộ dùng foot-walking', abReq.filter((r) => r.profile === 'foot-walking').length === 2);
  const busReq = abReq.find((r) => r.profile === 'driving-car');
  check(AB, 'Đoạn xe buýt gửi đủ 9 điểm dừng đi qua (không chỉ điểm lên/xuống)', busReq?.points === 9, busReq?.points);
  const v = await polylineVertices();
  check(AB, 'Polyline có nhiều đỉnh hơn số điểm dừng (bám đường)', v.some((n) => n > 20), J(v));
  await shotMap('ab_home');

  // ===== 2. Chuyển giữa các phương án =====
  currentStep = 'tabs';
  const TB = 'Chuyển phương án';
  await click('button', 'Ít đi bộ'); await sleep(4000);
  await click('button', 'Ít đổi xe'); await sleep(4000);
  const afterTabs = orsCount();
  await click('button', 'Nhanh nhất'); await sleep(2500);
  await click('button', 'Ít đi bộ'); await sleep(2500);
  await click('button', 'Nhanh nhất'); await sleep(2500);
  check(TB, 'Quay lại phương án đã xem không gọi lại /api/ors (cache trình duyệt)', orsCount() === afterTabs, `${afterTabs} → ${orsCount()}`);
  check(TB, 'Số request khi chuyển tab chỉ cho phương án mới hiển thị (≤ 3 mỗi phương án)', orsRequests.filter((r) => r.step === 'tabs').length <= 6, orsRequests.filter((r) => r.step === 'tabs').length);

  // ===== 3. Trang chi tiết + lưu yêu thích =====
  currentStep = 'detail';
  const D = 'Chi tiết A → B';
  const beforeDetail = orsCount();
  await click('article button', 'Xem chi tiết');
  await waitFor(`location.pathname === '/route-detail'`);
  check(D, 'Trang chi tiết hiện chú thích ORS', await waitNotice(ORS_NOTE));
  check(D, 'Mở chi tiết không gọi lại /api/ors (dùng cache)', orsCount() === beforeDetail, `${beforeDetail} → ${orsCount()}`);
  const detail = await text();
  check(D, 'Thông tin hành trình giữ nguyên (26 phút, 7,000₫, xe 08:07)', detail.includes('26 phút') && detail.includes('7,000₫') && detail.includes('08:07'));
  await shotMap('ab_detail');
  await click('button', 'Lưu lộ trình');
  check(D, 'Lưu hành trình yêu thích', await waitFor(`document.body.innerText.includes('Đã lưu')`, 5000));

  // ===== 4. Hành trình có chuyển tuyến =====
  currentStep = 'transfer';
  const T = 'Chuyển tuyến';
  await seedHome(VNU);
  const tCard = await evaluate(`document.querySelector('article')?.innerText.replace(/\\n+/g, ' | ') || ''`);
  check(T, 'BK → ĐHQG: phương án đầu có 2 xe buýt (1 lần chuyển)', tCard.includes('08:04') && tCard.includes('08:41'), tCard.slice(0, 200));
  check(T, 'Hiện đường ORS', await waitNotice(ORS_NOTE));
  const tReq = orsRequests.filter((r) => r.step === 'transfer');
  check(T, '2 đoạn xe buýt gửi đúng số điểm dừng (10 và 8)', J(tReq.filter((r) => r.profile === 'driving-car').map((r) => r.points)) === '[10,8]', J(tReq.map((r) => `${r.profile}:${r.points}`)));
  await shotMap('transfer_home');

  // ===== 5. Một điểm trung gian =====
  currentStep = 'one';
  const O = 'Một điểm trung gian';
  await seedHome(LANG, [{ id: 1, place: HG, stopMinutes: 0 }]);
  check(O, 'A → C → B có kết quả 2 chặng', (await text()).includes('Chặng 2: Hồ Gươm → Lancaster Luminaire, Đường Láng'));
  check(O, 'Hiện đường ORS', await waitNotice(ORS_NOTE));
  await shotMap('one_waypoint_home');

  // ===== 6. Hai điểm trung gian =====
  currentStep = 'two';
  const TW = 'Hai điểm trung gian';
  await sleep(15000); // giữ dưới 30 request/phút/IP
  await seedHome(LANG, [{ id: 1, place: HG, stopMinutes: 15 }, { id: 2, place: KM, stopMinutes: 0 }]);
  check(TW, 'A → C → D → B có kết quả 3 chặng', (await text()).includes('Chặng 3: Hàng Mã → Lancaster Luminaire, Đường Láng'));
  check(TW, 'Hiện đường ORS', await waitNotice(ORS_NOTE));
  const twReq = orsRequests.filter((r) => r.step === 'two');
  check(TW, 'Mỗi request ≤ 50 điểm', twReq.every((r) => r.points <= 50), J(twReq.map((r) => `${r.profile}:${r.points}:${r.status}`)));
  await shotMap('two_waypoints_home');
  const beforeTwoDetail = orsCount();
  await click('article button', 'Xem chi tiết');
  await waitFor(`location.pathname === '/route-detail'`);
  check(TW, 'Chi tiết A → C → D → B hiện đường ORS, không gọi lại', (await waitNotice(ORS_NOTE)) && orsCount() === beforeTwoDetail);
  await shotMap('two_waypoints_detail');

  // ===== 7. Mở lại hành trình yêu thích =====
  currentStep = 'favorite';
  const FV = 'Yêu thích';
  await goto(APP + '/profile', 3000);
  const opened = await evaluate(`(() => { const el = document.querySelector('a[href^="/saved-route/"]'); if (!el) return false; el.click(); return true; })()`);
  await waitFor(`location.pathname.startsWith('/saved-route')`, 8000);
  check(FV, 'Mở hành trình đã lưu', opened && (await evaluate(`location.pathname`)).startsWith('/saved-route'), await evaluate(`location.pathname`));
  check(FV, 'Hành trình đã lưu hiện đường ORS (lấy từ cache Redis của Backend)', await waitNotice(ORS_NOTE));
  const favReq = orsRequests.filter((r) => r.step === 'favorite');
  check(FV, 'Request của trang yêu thích đều thành công', favReq.length > 0 && favReq.every((r) => r.status === 200), J(favReq.map((r) => r.status)));
  await shotMap('favorite_detail');

  // ===== 8. Lịch sử tìm kiếm =====
  currentStep = 'history';
  const H = 'Lịch sử';
  await goto(APP + '/profile', 3000);
  const prof = await text();
  check(H, 'Trang tài khoản có lịch sử BK → Lancaster', prof.includes('Đại học Bách khoa Hà Nội') && prof.includes('Lancaster'));
  await evaluate(`[...document.querySelectorAll('li[title]')].find(li => li.innerText.includes('Lancaster') && !li.innerText.includes('Hồ Gươm'))?.click()`);
  await waitFor(`location.pathname === '/' && document.querySelector('article')`, 15000);
  check(H, 'Bấm lịch sử → tìm lại và bản đồ hiện đường ORS', await waitNotice(ORS_NOTE));

  // ===== 9. Rời trang khi đang tải geometry =====
  currentStep = 'leave';
  const LV = 'Rời trang khi đang tải';
  await send('Network.emulateNetworkConditions', { offline: false, latency: 2500, downloadThroughput: -1, uploadThroughput: -1 });
  const errBefore = consoleErrors.length;
  await evaluate(`sessionStorage.setItem('home-map-search-state', ${J(J({ from: BK, to: VNU, waypoints: [{ id: 1, place: KM, stopMinutes: 0 }], routes: [], departureTime: '08:00' }))})`);
  await goto(APP + '/', 500);
  await waitFor(`document.querySelector('article')`, 30000);
  await sleep(300);
  await evaluate(`document.querySelector('a[href="/profile"]')?.click() || history.pushState({}, '', '/profile')`);
  await sleep(500);
  await evaluate(`history.back()`);
  await sleep(300);
  await evaluate(`document.querySelector('a[href="/profile"]')?.click()`);
  await sleep(6000);
  await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  check(LV, 'Không có lỗi console (Leaflet) khi rời trang giữa chừng', consoleErrors.length === errBefore, consoleErrors.slice(errBefore).join(' || '));

  // ===== 10. Mất kết nối tới /api/ors (giả lập ở trình duyệt) =====
  currentStep = 'offline';
  const OF = 'Mất kết nối ORS';
  await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/ors/directions*' }] });
  failOrs = true;
  await seedHome(LANG, [{ id: 1, place: KM, stopMinutes: 0 }]);
  check(OF, 'Vẫn hiện kết quả tìm đường', (await text()).includes('Chặng 2: Hàng Mã → Lancaster Luminaire, Đường Láng'));
  check(OF, 'Bản đồ chuyển sang đường nối thẳng và ghi chú rõ', await waitNotice(STRAIGHT_NOTE));
  check(OF, 'Vẫn vẽ polyline', (await polylineVertices()).length >= 3);
  await shotMap('offline_fallback_home');
  failOrs = false;
  await send('Fetch.disable');

  // ===== 11. API key không xuất hiện ở trình duyệt =====
  currentStep = 'key';
  const K = 'Bảo vệ API key';
  check(K, 'Đã đọc được ORS_API_KEY từ .env để so sánh', ORS_KEY.length > 10);
  check(K, `Không request nào từ trình duyệt chứa API key (${allRequests.length} request)`, ORS_KEY && !allRequests.some((r) => r.includes(ORS_KEY)));
  check(K, 'Không request nào gọi thẳng tới api.heigit.org / openrouteservice.org', !allRequests.some((r) => /heigit\.org|openrouteservice\.org/.test(r.split(' ')[0])));
  const html = await (await fetch(APP + '/')).text();
  const scripts = [...html.matchAll(/src="([^"]+\.js)"/g)].map((m) => m[1]);
  let bundleHasKey = false;
  for (const s of scripts) bundleHasKey ||= (await (await fetch(APP + s)).text()).includes(ORS_KEY);
  check(K, `Bundle JavaScript không chứa API key (${scripts.length} file)`, scripts.length > 0 && !bundleHasKey);
  check(K, 'localStorage/sessionStorage không chứa API key', !(await evaluate(`JSON.stringify(localStorage) + JSON.stringify(sessionStorage)`)).includes(ORS_KEY));

  check('Console', 'Không có lỗi JavaScript trong toàn bộ phiên', consoleErrors.length === 0, consoleErrors.join(' || '));
  console.log(`Số request /api/ors/directions từ trình duyệt: ${orsRequests.length} (theo bước: ${J(orsRequests.reduce((a, r) => ({ ...a, [r.step]: (a[r.step] || 0) + 1 }), {}))})`);
}

// Dọn dẹp tài khoản thử (yêu thích bị xoá theo ON DELETE CASCADE)
try {
  dc('exec', '-T', 'postgres', 'sh', '-c', `psql -q -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "delete from users where email = '${email}'"`);
} catch (e) { console.log('Không xoá được tài khoản thử:', e.message); }

if (MODE !== 'before') {
  const pass = results.filter((r) => r.ok).length;
  console.log(`\nTỔNG [ORS ${MODE}]: ${pass}/${results.length} PASS`);
}
ws.close(); chrome.kill(); process.exit(0);
