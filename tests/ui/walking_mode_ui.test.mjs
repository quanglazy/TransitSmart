// Kiểm thử giao diện "Phạm vi đi bộ" (Ngắn / Cân bằng / Mở rộng) trên bản Docker.
// Request /api/ors/* bị chặn ngay trong trình duyệt (bản đồ dùng đường nối thẳng) để không tốn hạn mức ORS,
// trừ bước chụp ảnh BK → Lancaster (đã có sẵn trong cache Redis của Backend).
// Không cần tài khoản admin: tài khoản thử được xoá trực tiếp trong PostgreSQL khi kết thúc.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { BASE_URL, API, CHROME, outDir, dc, PROJECT_DIR } from '../lib/env.mjs';

const DIR = outDir('walking_mode_ui');
const PROFILE = DIR + '/profile';
const SHOTS = DIR + '/shots';
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 9343;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const LOCALES = Object.fromEntries(['vi', 'en', 'ja'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(PROJECT_DIR, 'TransitSmart_Frontend/public/locales', l, 'translation.json'), 'utf8'))]));
const VI = LOCALES.vi;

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
const searches = []; const orsRequests = [];
let allowOrs = false; let findDelayMs = 0; let findTime = null;
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(J({ id: i, method, params })); });
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(`[${currentStep}] ` + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 200));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push(`[${currentStep}] ` + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 200));
  if (m.method === 'Fetch.requestPaused') {
    const { requestId, request } = m.params;
    if (request.url.includes('/api/ors/')) {
      orsRequests.push({ step: currentStep, allowed: allowOrs });
      if (allowOrs) send('Fetch.continueRequest', { requestId });
      else send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
      return;
    }
    if (request.method === 'POST' && request.url.includes('/api/path/find')) {
      const body = JSON.parse(request.postData || '{}');
      searches.push({ step: currentStep, url: request.url.replace(/^.*\/api/, ''), walkingMode: body.walkingMode, sentTime: body.time, at: Date.now() });
      // Trang /map không gửi giờ (backend dùng giờ hiện tại): cố định giờ để kết quả không phụ thuộc lúc chạy kiểm thử
      const postData = findTime && !body.time ? Buffer.from(J({ ...body, time: findTime })).toString('base64') : undefined;
      const delay = findDelayMs;
      setTimeout(() => send('Fetch.continueRequest', { requestId, ...(postData ? { postData } : {}) }), delay);
      return;
    }
    send('Fetch.continueRequest', { requestId });
  }
});
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const goto = async (url, wait = 1200) => { await send('Page.navigate', { url }); await sleep(wait); };
const text = () => evaluate('document.body.innerText');
const waitFor = async (expr, ms = 20000) => { for (let t = 0; t < ms; t += 200) { if (await evaluate(expr)) return true; await sleep(200); } return false; };
const click = (selector, txt = '', index = 0) => evaluate(`(() => { const els = [...document.querySelectorAll(${J(selector)})].filter(x => x.offsetParent !== null && x.innerText.trim().includes(${J(txt)})); const b = els[${index}]; if (!b) return false; b.click(); return true; })()`);
const clickMode = (label) => click('[data-testid=walking-mode] [role=radio]', label);
const selectedMode = () => evaluate(`document.querySelector('[data-testid=walking-mode] [aria-checked=true]')?.innerText.replace(/\\n+/g, ' ') || ''`);
const cards = () => evaluate(`document.querySelectorAll('article').length`);
const errorText = () => evaluate(`document.querySelector('.bg-red-50')?.innerText || ''`);
const routeLines = () => evaluate(`[...document.querySelectorAll('.leaflet-overlay-pane path')].length`);
const searchingText = (lang = 'vi') => LOCALES[lang].home.searching;
const settled = (lang = 'vi') => waitFor(`(document.querySelector('article') || document.querySelector('.bg-red-50')) && !document.body.innerText.includes(${J(searchingText(lang))})`, 25000);
const shot = async (name, selector) => {
  await sleep(600);
  let params = { format: 'png' };
  if (selector) {
    const box = await evaluate(`(() => { const el = document.querySelector(${J(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height }; })()`);
    if (box) params = { ...params, clip: { ...box, scale: 1 } };
  }
  const r = await send('Page.captureScreenshot', params);
  fs.writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(r.result.data, 'base64'));
};
// Không vượt giới hạn tìm đường 30 lần/phút của tài khoản đã đăng nhập
const paceSearches = async (room = 4) => {
  for (;;) {
    const recent = searches.filter((s) => Date.now() - s.at < 61_000);
    if (recent.length + room <= 28) return;
    await sleep(61_000 - (Date.now() - recent[0].at));
  }
};

const results = [];
const check = (group, name, ok, detail = '') => {
  results.push({ group, name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} [${group}] ${name}${detail ? ' — ' + String(detail).slice(0, 300) : ''}`);
};

const P = {
  BK: { label: 'Đại học Bách khoa Hà Nội', fullName: 'Đại học Bách khoa Hà Nội', coords: { lat: 21.0064, lng: 105.8431 } },
  LANG: { label: 'Lancaster Luminaire, Đường Láng', fullName: 'Lancaster Luminaire', coords: { lat: 21.018, lng: 105.807 } },
  HG: { label: 'Hồ Gươm', fullName: 'Hồ Gươm', coords: { lat: 21.0285, lng: 105.8542 } },
  MID: { label: 'Điểm thử cách trạm ~400 m', fullName: 'Điểm thử', coords: { lat: 20.98, lng: 105.7805 } },
  FAR: { label: 'Điểm thử cách trạm ~770 m', fullName: 'Điểm thử', coords: { lat: 20.98, lng: 105.7985 } },
  TDN: { label: 'Phố Trần Đại Nghĩa, Phường Bạch Mai', fullName: 'Phố Trần Đại Nghĩa', coords: { lat: 21.0067276, lng: 105.8450354 } },
  HK: { label: 'Phường Hoàn Kiếm', fullName: 'Phường Hoàn Kiếm', coords: { lat: 21.0288313, lng: 105.8525357 } },
  LBH: { label: 'Lăng Chủ tịch Hồ Chí Minh, Đường Hùng Vương', fullName: 'Lăng Chủ tịch Hồ Chí Minh', coords: { lat: 21.0367831, lng: 105.8346888 } },
  LANG2: { label: 'Lancaster Luminaire, Đường Láng', fullName: 'Lancaster Luminaire', coords: { lat: 21.0260255, lng: 105.7993013 } },
};

const stamp = Date.now();
const email = `test-walkui-${stamp}@example.com`;
const reg = await (await fetch(API + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: J({ name: 'Người dùng thử phạm vi đi bộ', email, password: 'Walk-' + stamp.toString(36) + 'x' }) })).json();

await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/ors/*' }, { urlPattern: '*/api/path/find*' }] });
const desktop = () => send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
await desktop();
await goto(BASE_URL + '/', 800);
const setLanguage = (lang) => evaluate(`localStorage.setItem('i18nextLng', ${J(lang)})`);
await evaluate(`localStorage.setItem('transit-auth', ${J(J({ user: reg.user, token: reg.token }))}); localStorage.setItem('transit-auth-refresh', ${J(reg.refreshToken)}); localStorage.setItem('has-visited-transit-smart', 'true');`);
await setLanguage('vi');

// Đặt dữ liệu vào state trang chủ rồi tải lại: trang tự tìm đường khi chưa có kết quả
const seedHome = async ({ from = P.BK, to = P.LANG, waypoints = [], time = '08:00', walkingMode } = {}) => {
  await paceSearches();
  const state = { from, to, waypoints, routes: [], departureTime: time };
  if (walkingMode) state.walkingMode = walkingMode;
  await evaluate(`sessionStorage.clear(); sessionStorage.setItem('home-map-search-state', ${J(J(state))})`);
  await goto(BASE_URL + '/', 800);
  await settled();
  await openForm();
};
// Có kết quả thì form thu gọn: mở lại bằng "Chỉnh sửa hành trình" để dùng bộ chọn phạm vi như người dùng
const openForm = async () => { if (await click('[data-testid=journey-summary] button[aria-controls=journey-form]')) await sleep(300); };
const lastSearch = () => searches[searches.length - 1];
const headerText = () => evaluate(`(() => { const h = [...document.querySelectorAll('h3')].find(x => x.innerText.includes(${J(VI.home.suggestedRoutes)})); return h ? h.parentElement.innerText : ''; })()`);

// ===== 1. Giao diện mặc định =====
currentStep = 'default';
let G = 'Mặc định';
await seedHome({ to: P.LANG });
check(G, 'Hiển thị đủ 3 lựa chọn Ngắn 300 m / Cân bằng 500 m / Mở rộng 1 km',
  J(await evaluate(`[...document.querySelectorAll('[data-testid=walking-mode] [role=radio]')].map(b => b.innerText.replace(/\\n+/g, ' '))`)) === J(['Ngắn 300 m', 'Cân bằng 500 m', 'Mở rộng 1 km']));
check(G, 'Mặc định chọn Cân bằng (dữ liệu phiên chưa có walkingMode)', (await selectedMode()) === 'Cân bằng 500 m', await selectedMode());
check(G, 'Request tìm đường gửi walkingMode=balanced', lastSearch()?.walkingMode === 'balanced', J(lastSearch()));
check(G, 'Bộ chọn nằm ngay phía trên nút Tìm lộ trình', await evaluate(`(() => { const s = document.querySelector('[data-testid=walking-mode]').getBoundingClientRect(); const b = [...document.querySelectorAll('button')].find(x => x.innerText.includes(${J(VI.home.searchButton)})).getBoundingClientRect(); return s.bottom <= b.top && b.top - s.bottom < 40; })()`));
check(G, 'Chú thích ngắn của chế độ Cân bằng', (await text()).includes(VI.walkingMode.hint.balanced));
check(G, 'Giải thích đang ẩn', !(await text()).includes('đường chim bay nên'));
await click('[data-testid=walking-mode] button[aria-controls]');
await sleep(200);
check(G, 'Bấm biểu tượng thông tin hiện giải thích đường chim bay', (await text()).includes(VI.walkingMode.info) && await evaluate(`document.querySelector('[data-testid=walking-mode] button[aria-controls]').getAttribute('aria-expanded') === 'true'`));
await shot('desktop_selector_info', '[data-testid=walking-mode]');
await click('[data-testid=walking-mode] button[aria-controls]');
await sleep(200);
check(G, 'Bấm lần nữa ẩn giải thích', !(await text()).includes(VI.walkingMode.info));
const header = await headerText();
check(G, 'Kết quả có tiêu đề "Lộ trình đề xuất" và phạm vi đã dùng', header.includes('Phạm vi đi bộ: Cân bằng · tối đa 500 m mỗi đoạn (đường chim bay)'), header);
check(G, 'Nhóm "Sắp xếp theo" có 3 nút pill, mặc định Nhanh nhất',
  J(await evaluate(`[...document.querySelectorAll('[role=group] button[aria-pressed]')].map(b => b.innerText.trim() + ':' + b.getAttribute('aria-pressed'))`)) === J(['Nhanh nhất:true', 'Ít đổi xe:false', 'Ít đi bộ:false']));

// Chụp ảnh với đường ORS (BK → Lancaster đã có trong cache Redis)
allowOrs = true;
await seedHome({ to: P.LANG });
await waitFor(`document.body.innerText.includes('OpenRouteService')`, 15000);
await shot('desktop_home_balanced');
allowOrs = false;

// ===== 2. Sắp xếp A → B =====
currentStep = 'sort';
G = 'Sắp xếp A → B';
await seedHome({ from: P.HG, to: P.LANG, walkingMode: 'flexible' });
const expectedFirst = (sort) => evaluate(`(() => {
  const routes = JSON.parse(sessionStorage.getItem('home-map-search-state')).routes;
  const cmp = {
    fastest: (a, b) => a.details.arrival_sec - b.details.arrival_sec || a.summary.transfers - b.summary.transfers,
    fewest_transfers: (a, b) => a.summary.transfers - b.summary.transfers || a.summary.totalDuration - b.summary.totalDuration,
    least_walking: (a, b) => a.details.walking_distance_m - b.details.walking_distance_m || a.summary.totalDuration - b.summary.totalDuration,
  }[${J(sort)}];
  const r = routes.slice().sort(cmp)[0];
  return { label: 'Đi lúc ' + r.details.departure_time.slice(0, 5) + ' → Đến lúc ' + r.details.arrival_time.slice(0, 5), walk: r.details.walking_distance_m, n: routes.length,
    walks: routes.map(x => x.details.walking_distance_m) };
})()`);
for (const [sort, label] of [['least_walking', 'Ít đi bộ'], ['fewest_transfers', 'Ít đổi xe'], ['fastest', 'Nhanh nhất']]) {
  const before = searches.length;
  await click('[role=group] button[aria-pressed]', label);
  await sleep(300);
  const exp = await expectedFirst(sort);
  const first = await evaluate(`document.querySelector('article')?.innerText || ''`);
  check(G, `"${label}": thẻ đầu tiên đúng tiêu chí, nút được đánh dấu, không gửi request mới`,
    first.includes(exp.label) && (await evaluate(`[...document.querySelectorAll('[role=group] button[aria-pressed=true]')].map(b => b.innerText.trim()).join()`)) === label && searches.length === before,
    `${exp.label} (đi bộ ${exp.walk} m; các phương án ${J(exp.walks)})`);
}

// ===== 3. Đổi phạm vi =====
currentStep = 'switch';
G = 'Đổi phạm vi';
await seedHome({ from: P.BK, to: P.HG });
const balancedFirst = await evaluate(`document.querySelector('article')?.innerText || ''`);
let before = searches.length;
await clickMode('Mở rộng');
check(G, 'Kết quả cũ bị xoá ngay khi đổi phạm vi', (await cards()) === 0 && (await routeLines()) === 0);
await settled();
check(G, 'Đổi sang Mở rộng: tự tìm lại đúng 1 lần với walkingMode=flexible', searches.length === before + 1 && lastSearch().walkingMode === 'flexible', J(searches.slice(before)));
const flexibleFirst = await evaluate(`document.querySelector('article')?.innerText || ''`);
check(G, 'Kết quả thay đổi theo phạm vi (BK → Hồ Gươm: Mở rộng đến sớm hơn)', flexibleFirst.includes('Đến lúc 08:23') && balancedFirst.includes('Đến lúc 08:28'), `${balancedFirst.slice(0, 60)} / ${flexibleFirst.slice(0, 60)}`);
check(G, 'Tiêu đề kết quả ghi Mở rộng', (await headerText()).includes('Mở rộng · tối đa 1 km'));

before = searches.length;
await clickMode('Mở rộng');
await sleep(800);
check(G, 'Bấm lại phạm vi đang chọn: không gửi request', searches.length === before);

// Bấm liên tục: chỉ gửi 1 request cho lựa chọn cuối
before = searches.length;
for (const label of ['Ngắn', 'Cân bằng', 'Mở rộng', 'Ngắn']) { await clickMode(label); await sleep(80); }
await settled();
await sleep(600);
check(G, 'Bấm liên tục 4 lần: chỉ 1 request, cho lựa chọn cuối (strict)', searches.length === before + 1 && lastSearch().walkingMode === 'strict', J(searches.slice(before).map((s) => s.walkingMode)));
check(G, 'Giao diện và kết quả khớp lựa chọn cuối (Ngắn)', (await selectedMode()) === 'Ngắn 300 m' && (await headerText()).includes('Ngắn · tối đa 300 m'));

// Request cũ trả về sau không được ghi đè kết quả mới
findDelayMs = 2500;
before = searches.length;
await clickMode('Mở rộng');
await sleep(900);
await clickMode('Cân bằng');
await sleep(2400);
const midway = { cards: await cards(), header: await headerText() };
findDelayMs = 0;
await settled();
await sleep(500);
check(G, 'Khi request của Mở rộng (cũ) trả về trước: không hiển thị kết quả của nó', midway.cards === 0 && !midway.header.includes('Mở rộng'), J(midway));
check(G, 'Kết quả cuối cùng là của Cân bằng', searches.length === before + 2 && (await headerText()).includes('Cân bằng') && (await selectedMode()) === 'Cân bằng 500 m', J(searches.slice(before).map((s) => s.walkingMode)));

// Đã sửa đầu vào nhưng chưa tìm lại: đổi phạm vi không tự gửi request
await evaluate(`(() => { const input = document.querySelector('input[type=time]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '08:10'); input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await sleep(300);
before = searches.length;
await clickMode('Mở rộng');
await sleep(1000);
check(G, 'Đã sửa giờ khởi hành mà chưa tìm: đổi phạm vi không tự gửi request', searches.length === before && (await selectedMode()) === 'Mở rộng 1 km');
check(G, 'Kết quả đang hiển thị vẫn ghi đúng phạm vi đã dùng (Cân bằng)', (await headerText()).includes('Cân bằng'));
await click('button', VI.home.searchButton);
await settled();
check(G, 'Bấm Tìm lộ trình: gửi walkingMode=flexible', searches.length === before + 1 && lastSearch().walkingMode === 'flexible');

// ===== 4. Không tìm được hành trình =====
currentStep = 'no-route';
G = 'Không tìm được';
await seedHome({ from: P.MID, to: P.BK, walkingMode: 'balanced' });
check(G, 'MID → BK ở Cân bằng: có kết quả và đường trên bản đồ', (await cards()) > 0 && (await routeLines()) > 0);
await clickMode('Ngắn');
await settled();
let err = await errorText();
check(G, 'Chuyển sang Ngắn: báo không có trạm trong 300 m và gợi ý Cân bằng/Mở rộng',
  err === 'Không có trạm xe buýt nào trong bán kính 300 m quanh điểm đi. Hãy thử phạm vi Cân bằng hoặc Mở rộng.', err);
check(G, 'Không còn thẻ kết quả, đường trên bản đồ, tiêu đề kết quả của chế độ cũ', (await cards()) === 0 && (await routeLines()) === 0 && !(await headerText()));
check(G, 'Phạm vi vẫn là Ngắn (không tự nới)', (await selectedMode()) === 'Ngắn 300 m' && lastSearch().walkingMode === 'strict');
await shot('desktop_no_route_strict');
await clickMode('Mở rộng');
await settled();
check(G, 'Chuyển sang Mở rộng: tìm lại được', (await cards()) > 0 && !(await errorText()));

await seedHome({ from: P.FAR, to: P.BK, walkingMode: 'balanced' });
err = await errorText();
check(G, 'Điểm đi cách trạm ~770 m ở Cân bằng: bán kính 500 m, gợi ý Mở rộng', err === 'Không có trạm xe buýt nào trong bán kính 500 m quanh điểm đi. Hãy thử phạm vi Mở rộng.', err);
await seedHome({ from: P.BK, to: P.LANG, time: '23:30', walkingMode: 'strict' });
err = await errorText();
check(G, 'Ngoài giờ hoạt động: không gợi ý đổi phạm vi', err.length > 0 && !err.includes('Hãy thử phạm vi'), err);

// ===== 5. Hành trình nhiều điểm =====
currentStep = 'multi';
G = 'Nhiều điểm';
const wp = (place, stopMinutes, idNum) => ({ id: idNum, place, stopMinutes });
await seedHome({ from: P.TDN, to: P.LANG2, time: '11:21', walkingMode: 'strict', waypoints: [wp(P.HK, 15, 1), wp(P.LBH, 30, 2)] });
err = await errorText();
check(G, 'Ngắn: chặng 1 không tìm được, ghi rõ chặng và gợi ý đổi phạm vi', err.startsWith('Chặng 1 (Phố Trần Đại Nghĩa, Phường Bạch Mai → Phường Hoàn Kiếm):') && err.endsWith('Hãy thử phạm vi Cân bằng hoặc Mở rộng.'), err);
check(G, 'Request là /path/find-multi với walkingMode=strict', lastSearch().url === '/path/find-multi' && lastSearch().walkingMode === 'strict');
await clickMode('Cân bằng');
await settled();
check(G, 'Chuyển sang Cân bằng: tìm được hành trình 3 chặng', (await cards()) === 1 && lastSearch().walkingMode === 'balanced' && (await text()).includes('Phạm vi đi bộ: Cân bằng'));
check(G, 'Hành trình nhiều điểm không có nhóm "Sắp xếp theo"', (await evaluate(`document.querySelectorAll('[role=group] button[aria-pressed]').length`)) === 0);
await shot('desktop_multistop_balanced');
await seedHome({ from: P.TDN, to: P.LANG2, time: '11:21', walkingMode: 'strict', waypoints: [wp(P.LBH, 30, 1), wp(P.HK, 15, 2)] });
check(G, 'Đảo thứ tự hai điểm trung gian ở Ngắn: tìm được', (await cards()) === 1 && (await text()).includes('Phạm vi đi bộ: Ngắn'), await errorText());
await seedHome({ from: P.TDN, to: P.LANG2, time: '11:21', walkingMode: 'flexible', waypoints: [wp(P.HK, 15, 1)] });
check(G, 'Một điểm trung gian ở Mở rộng: tìm được', (await cards()) === 1 && lastSearch().walkingMode === 'flexible');

// ===== 6. Trang Bản đồ (/map) =====
currentStep = 'map-page';
G = 'Trang /map';
await paceSearches();
const openMap = async () => {
  await evaluate(`sessionStorage.setItem('map-search-state', ${J(J({ from: P.BK, to: P.LANG, routes: [] }))})`);
  await goto(BASE_URL + '/map', 1500);
};
findTime = '08:00';
await openMap();
check(G, 'Có bộ chọn, mặc định Cân bằng', (await selectedMode()) === 'Cân bằng 500 m');
before = searches.length;
await click('button', VI.home.searchButton);
await settled();
check(G, 'Tìm đường gửi walkingMode=balanced và hiển thị phạm vi đã dùng', searches.length === before + 1 && lastSearch().walkingMode === 'balanced' && (await cards()) > 0 && (await text()).includes('Phạm vi đi bộ: Cân bằng'), J(searches.slice(before)));
check(G, 'Frontend không tự gửi giờ (giờ 08:00 chỉ do bộ kiểm thử chèn)', searches.slice(before).every((s) => s.sentTime === undefined));
before = searches.length;
await clickMode('Ngắn');
await settled();
check(G, 'Đổi sang Ngắn: tự tìm lại với walkingMode=strict', searches.length === before + 1 && lastSearch().walkingMode === 'strict' && (await text()).includes('Phạm vi đi bộ: Ngắn'), J(searches.slice(before)));

// Backend thật trả NO_CONNECTION lúc 21:00 (vẫn trong giờ hoạt động) cho BK → Lancaster ở Cân bằng
G = 'Trang /map (NO_CONNECTION)';
await paceSearches();
findTime = '21:00';
await openMap();
before = searches.length;
const errorsBeforeNoConn = consoleErrors.length;
await click('button', VI.home.searchButton);
await settled();
check(G, 'Gửi đúng 1 request walkingMode=balanced', searches.length === before + 1 && lastSearch().walkingMode === 'balanced', J(searches.slice(before)));
check(G, 'Hiện thông báo không có chuyến phù hợp, không có thẻ lộ trình', (await cards()) === 0 && (await errorText()).includes(VI.errors.codes.NO_CONNECTION), await errorText());
check(G, 'Giữ nguyên phạm vi Cân bằng (không tự nới), không lỗi console', (await selectedMode()) === 'Cân bằng 500 m' && consoleErrors.length === errorsBeforeNoConn, consoleErrors.slice(errorsBeforeNoConn));
await shot('map_no_connection');
findTime = null;

// ===== 7. Rời trang khi đang tải =====
currentStep = 'leave';
G = 'Rời trang';
findDelayMs = 1500;
await seedHome({ from: P.BK, to: P.HG, walkingMode: 'balanced' });
const errorsBefore = consoleErrors.length;
await clickMode('Mở rộng');
await sleep(600);
await goto(BASE_URL + '/profile', 2500);
findDelayMs = 0;
await sleep(1500);
check(G, 'Đổi phạm vi rồi rời trang khi đang tìm: không có lỗi console/Leaflet', consoleErrors.length === errorsBefore, consoleErrors.slice(errorsBefore).join(' | '));

// ===== 8. Ngôn ngữ =====
currentStep = 'i18n';
G = 'Ngôn ngữ';
for (const lang of ['en', 'ja']) {
  const L = LOCALES[lang];
  await setLanguage(lang);
  await seedHome({ from: P.BK, to: P.HG, walkingMode: 'balanced' });
  const body = await text();
  const want = [L.walkingMode.title, L.walkingMode.strict, L.walkingMode.balanced, L.walkingMode.flexible, L.walkingMode.hint.balanced, L.home.suggestedRoutes, L.home.sortBy, L.home.fastest, L.home.fewestTransfers, L.home.leastWalking];
  const missing = want.filter((s) => !body.includes(s));
  check(G, `${lang}: đủ nhãn phạm vi đi bộ và sắp xếp`, missing.length === 0, missing.join(' | '));
  await click('[data-testid=walking-mode] button[aria-controls]');
  await sleep(200);
  check(G, `${lang}: giải thích đường chim bay`, (await text()).includes(L.walkingMode.info));
  await shot(`desktop_${lang}`, '[data-testid=walking-mode]');
  await paceSearches();
  await evaluate(`sessionStorage.setItem('home-map-search-state', ${J(J({ from: P.MID, to: P.BK, waypoints: [], routes: [], departureTime: '08:00', walkingMode: 'strict' }))})`);
  await goto(BASE_URL + '/', 800);
  await settled(lang);
  err = await errorText();
  const expected = L.errors.codes.NO_STOPS_NEAR_ORIGIN.replace('{{radius}}', '300') + ' ' + L.walkingMode.suggest.strict;
  check(G, `${lang}: thông báo không tìm được và gợi ý đổi phạm vi`, err === expected, err);
}
await setLanguage('vi');

// ===== 9. Giao diện di động =====
currentStep = 'mobile';
G = 'Di động';
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await seedHome({ from: P.BK, to: P.HG, walkingMode: 'balanced' });
await evaluate(`document.querySelector('[data-testid=walking-mode]').scrollIntoView({ block: 'start' })`);
await click('[data-testid=walking-mode] button[aria-controls]');
await sleep(300);
const layout = await evaluate(`(() => {
  const vw = window.innerWidth;
  const radios = [...document.querySelectorAll('[data-testid=walking-mode] [role=radio]')].map(b => b.getBoundingClientRect());
  const info = document.getElementById('walking-mode-info').getBoundingClientRect();
  const noOverflow = [...document.querySelectorAll('[data-testid=walking-mode] [role=radio] span')].every(s => s.scrollWidth <= s.clientWidth + 1);
  return { vw, inside: radios.every(r => r.left >= 0 && r.right <= vw), sameRow: radios.every(r => Math.abs(r.top - radios[0].top) < 2), widths: radios.map(r => Math.round(r.width)), minHeight: Math.min(...radios.map(r => r.height)), infoInside: info.left >= 0 && info.right <= vw, noOverflow };
})()`);
check(G, '3 lựa chọn cùng một hàng, nằm trong màn hình 390 px, không tràn chữ', layout.inside && layout.sameRow && layout.noOverflow && layout.minHeight >= 40, J(layout));
check(G, 'Giải thích hiển thị trọn trong màn hình', layout.infoInside);
await shot('mobile_selector');
await evaluate(`[...document.querySelectorAll('h3')].find(x => x.innerText.includes(${J(VI.home.suggestedRoutes)}))?.scrollIntoView({ block: 'start' })`);
await shot('mobile_results');
await desktop();

// ===== Tổng kết =====
check('Chung', 'Không có lỗi console trong toàn bộ kịch bản', consoleErrors.length === 0, consoleErrors.join(' | '));
const blocked = orsRequests.filter((r) => !r.allowed).length;
console.log(`\nRequest tìm đường: ${searches.length} | Request /api/ors từ trình duyệt: ${orsRequests.length} (chặn ${blocked}, cho qua ${orsRequests.length - blocked})`);

ws.close();
chrome.kill();
dc('exec', '-T', 'postgres', 'sh', '-c', `psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "delete from users where email = '${email}'"`);
dc('exec', '-T', 'redis', 'redis-cli', 'del', `search_history:${reg.user.id}`);
console.log(`Ảnh chụp: ${SHOTS}`);
console.log(`\nTỔNG: ${results.filter((r) => r.ok).length}/${results.length} PASS`);
process.exit(0);
