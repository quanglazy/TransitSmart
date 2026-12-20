// Kiểm thử bố cục trang tìm lộ trình: toàn màn hình, form thu gọn/mở rộng, thoát chế độ chọn điểm,
// tên thẻ thời gian, thanh điều hướng với tên dài và footer ở các trang thường.
// Request /api/ors/* bị chặn (bản đồ dùng đường nối thẳng); Nominatim trả về dữ liệu giả, không gọi ra ngoài.
// Tài khoản thử được xoá trực tiếp trong PostgreSQL khi kết thúc.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { BASE_URL, API, CHROME, outDir, dc, PROJECT_DIR } from '../lib/env.mjs';

const DIR = outDir('layout_ui');
const PROFILE = DIR + '/profile';
const SHOTS = DIR + '/shots';
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 9347;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const LOCALES = Object.fromEntries(['vi', 'en', 'ja'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(PROJECT_DIR, 'TransitSmart_Frontend/public/locales', l, 'translation.json'), 'utf8'))]));
const VI = LOCALES.vi;

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
  '--window-size=1400,900', '--no-first-run', '--no-default-browser-check', 'about:blank',
], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 40; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (targets.find((t) => t.type === 'page')) break; } catch {}
  await sleep(250);
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));

let id = 0; const pending = new Map(); const consoleErrors = []; let currentStep = '';
const searches = []; let orsBlocked = 0; let nominatimMocked = 0;
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(J({ id: i, method, params })); });
const NOMINATIM_REVERSE = Buffer.from(J({ display_name: 'Điểm chọn thử trên bản đồ, Hà Nội', name: 'Điểm chọn thử trên bản đồ', address: { road: 'Điểm chọn thử trên bản đồ' } })).toString('base64');
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(`[${currentStep}] ` + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 200));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push(`[${currentStep}] ` + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 200));
  if (m.method === 'Fetch.requestPaused') {
    const { requestId, request } = m.params;
    if (request.url.includes('/api/ors/')) { orsBlocked++; send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }); return; }
    if (request.url.includes('nominatim.openstreetmap.org')) {
      nominatimMocked++;
      send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' }], body: NOMINATIM_REVERSE });
      return;
    }
    if (request.method === 'POST' && request.url.includes('/api/path/find')) searches.push({ step: currentStep, at: Date.now(), body: JSON.parse(request.postData || '{}') });
    send('Fetch.continueRequest', { requestId });
  }
});
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const goto = async (url, wait = 1200) => { await send('Page.navigate', { url }); await sleep(wait); };
const text = () => evaluate('document.body.innerText');
const waitFor = async (expr, ms = 20000) => { for (let t = 0; t < ms; t += 200) { if (await evaluate(expr)) return true; await sleep(200); } return false; };
const click = (selector, txt = '', index = 0) => evaluate(`(() => { const els = [...document.querySelectorAll(${J(selector)})].filter(x => x.offsetParent !== null && x.innerText.trim().includes(${J(txt)})); const b = els[${index}]; if (!b) return false; b.click(); return true; })()`);
const cards = () => evaluate(`document.querySelectorAll('article').length`);
const routeLines = () => evaluate(`document.querySelectorAll('.leaflet-overlay-pane path').length`);
const summaryVisible = () => evaluate(`!!document.querySelector('[data-testid=journey-summary]')`);
const formVisible = () => evaluate(`(() => { const f = document.getElementById('journey-form'); return !!f && !f.hidden && f.offsetParent !== null; })()`);
const summaryText = () => evaluate(`document.querySelector('[data-testid=journey-summary]')?.innerText.replace(/\\n+/g, ' | ') || ''`);
const mapPane = () => evaluate(`document.querySelector('.leaflet-map-pane')?.style.transform || ''`);
const selecting = () => evaluate(`document.body.innerText.includes(${J('(' + VI.home.selecting + ')')}) || [...document.querySelectorAll('.animate-bounce')].length > 0`);
const settled = (lang = 'vi') => waitFor(`(document.querySelector('article') || document.querySelector('.bg-red-50')) && !document.body.innerText.includes(${J(LOCALES[lang].home.searching)})`, 25000);
const layoutInfo = () => evaluate(`(() => {
  const scrollers = [...document.querySelectorAll('*')].filter(el => { const s = getComputedStyle(el); return /(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1; });
  const map = document.querySelector('.leaflet-container')?.getBoundingClientRect();
  const h3 = [...document.querySelectorAll('h3')].find(h => h.innerText.trim() === ${J(VI.home.suggestedRoutes)} || ['Suggested routes', 'おすすめルート'].includes(h.innerText.trim()));
  return { pageScroll: document.documentElement.scrollHeight - innerHeight, hScroll: document.documentElement.scrollWidth - innerWidth, scrollers: scrollers.length,
    siteFooter: !!document.querySelector('body > div footer.bg-navy, footer.bg-navy'), resultsTop: h3 ? Math.round(h3.getBoundingClientRect().top) : null,
    map: map ? { w: Math.round(map.width), h: Math.round(map.height), bottom: Math.round(map.bottom) } : null, vh: innerHeight, vw: innerWidth };
})()`);
const setTime = (value) => evaluate(`(() => { const el = document.querySelector('#journey-form input[type=time]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, ${J(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()`);
const clickMapAt = async (fx = 0.5, fy = 0.5) => {
  const r = await evaluate(`(() => { const b = document.querySelector('.leaflet-container').getBoundingClientRect(); return { x: b.left + b.width * ${fx}, y: b.top + b.height * ${fy} }; })()`);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', clickCount: 1 });
};
const session = () => evaluate(`JSON.parse(sessionStorage.getItem('home-map-search-state') || '{}')`);
const shot = async (name) => { await sleep(600); const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(r.result.data, 'base64')); };
const size = (width, height, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
const paceSearches = async (room = 3) => {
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
  MID: { label: 'Điểm thử cách trạm ~400 m', fullName: 'Điểm thử', coords: { lat: 20.98, lng: 105.7805 } },
  TDN: { label: 'Phố Trần Đại Nghĩa', fullName: 'Phố Trần Đại Nghĩa', coords: { lat: 21.0067276, lng: 105.8450354 } },
  HK: { label: 'Phường Hoàn Kiếm', fullName: 'Phường Hoàn Kiếm', coords: { lat: 21.0288313, lng: 105.8525357 } },
  LBH: { label: 'Lăng Chủ tịch Hồ Chí Minh', fullName: 'Lăng Chủ tịch Hồ Chí Minh', coords: { lat: 21.0367831, lng: 105.8346888 } },
  LANG2: { label: 'Lancaster Luminaire', fullName: 'Lancaster Luminaire', coords: { lat: 21.0260255, lng: 105.7993013 } },
  GL: { label: 'Bến xe Gia Lâm', fullName: 'Bến xe Gia Lâm', coords: { lat: 21.048408, lng: 105.878335 } },
  YN: { label: 'Bến xe Yên Nghĩa', fullName: 'Bến xe Yên Nghĩa', coords: { lat: 20.950059, lng: 105.747245 } },
};
const LONG_NAME = 'Nguyễn Thị Phương Thảo Kiểm Thử Giao Diện Tên Rất Dài';

const stamp = Date.now();
const email = `test-layoutui-${stamp}@example.com`;
const reg = await (await fetch(API + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: J({ name: LONG_NAME, email, password: 'Layout-' + stamp.toString(36) + 'x' }) })).json();

await send('Page.enable'); await send('Runtime.enable');
await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/ors/*' }, { urlPattern: '*/api/path/find*' }, { urlPattern: '*nominatim.openstreetmap.org*' }] });
await size(1400, 900);
await goto(BASE_URL + '/', 800);
const setLanguage = (lang) => evaluate(`localStorage.setItem('i18nextLng', ${J(lang)})`);
await evaluate(`localStorage.setItem('transit-auth', ${J(J({ user: reg.user, token: reg.token }))}); localStorage.setItem('transit-auth-refresh', ${J(reg.refreshToken)}); localStorage.setItem('has-visited-transit-smart', 'true');`);
await setLanguage('vi');

const seedHome = async ({ from = P.BK, to = P.LANG, waypoints = [], time = '08:00', walkingMode = 'balanced' } = {}, lang = 'vi') => {
  await paceSearches();
  await evaluate(`sessionStorage.setItem('home-map-search-state', ${J(J({ from, to, waypoints, routes: [], departureTime: time, walkingMode }))})`);
  await goto(BASE_URL + '/', 800);
  await settled(lang);
  await sleep(800);
};
const searchCount = () => searches.length;

// ===== 0. Trước khi tìm: form đầy đủ =====
let G = 'Trước khi tìm';
currentStep = 'before';
// Đặt dữ liệu khi không ở trang chủ để trang chủ cũ không ghi đè sessionStorage
await goto(BASE_URL + '/lines', 1500);
await evaluate(`sessionStorage.setItem('home-map-search-state', ${J(J({ from: P.BK, to: { label: '' }, waypoints: [], routes: [], departureTime: '08:00', walkingMode: 'balanced' }))})`);
await goto(BASE_URL + '/', 2500);
check(G, 'Chưa có kết quả: form đầy đủ, không có khung tóm tắt, không footer', (await formVisible()) && !(await summaryVisible()) && !(await layoutInfo()).siteFooter);
await shot('desktop_before_search');

// ===== 1. Bố cục toàn màn hình sau khi tìm A → B =====
G = 'Bố cục desktop';
currentStep = 'ab';
await seedHome();
let info = await layoutInfo();
check(G, 'Không có footer ở trang tìm lộ trình', !info.siteFooter, J(info));
check(G, 'Không có thanh cuộn toàn trang (1400×900)', info.pageScroll <= 0 && info.hScroll <= 0, J(info));
check(G, 'Chỉ có một vùng cuộn (sidebar)', info.scrollers <= 1, J(info));
check(G, 'Bản đồ phủ hết chiều cao còn lại sau header', info.map && info.map.bottom >= info.vh - 1 && info.map.h >= info.vh - 70, J(info.map));
check(G, 'Form tự thu gọn sau khi tìm thành công', (await summaryVisible()) && !(await formVisible()));
check(G, '"Lộ trình đề xuất" nằm ở nửa trên sidebar', info.resultsTop !== null && info.resultsTop < 450, `top=${info.resultsTop}`);
let sum = await summaryText();
check(G, 'Tóm tắt có điểm đi, điểm đến, giờ và phạm vi đi bộ', sum.includes('Đại học Bách khoa Hà Nội') && sum.includes('Lancaster Luminaire') && sum.includes('08:00') && sum.includes('Cân bằng · 500 m') && sum.includes(VI.journeySummary.edit), sum);
await shot('desktop_ab_collapsed');

G = 'Thu gọn / mở rộng';
currentStep = 'toggle';
const linesBefore = await routeLines(); const paneBefore = await mapPane(); const cardsBefore = await cards(); let n0 = searchCount();
await click('[data-testid=journey-summary] button', VI.journeySummary.edit);
await sleep(500);
check(G, 'Bấm Chỉnh sửa hành trình: form hiện đầy đủ, kết quả vẫn còn', (await formVisible()) && !(await summaryVisible()) && (await cards()) === cardsBefore);
check(G, 'Form mở có đủ điểm đi, điểm đến, giờ khởi hành, phạm vi đi bộ, nút tìm', await evaluate(`(() => { const f = document.getElementById('journey-form'); return f.innerText.includes(${J(VI.home.from)}) && f.innerText.includes(${J(VI.home.to)}) && !!f.querySelector('input[type=time]') && !!f.querySelector('[data-testid=walking-mode]') && f.innerText.includes(${J(VI.home.searchButton)}); })()`));
await shot('desktop_ab_form_open');
await click('#journey-form button', VI.journeySummary.collapse);
await sleep(500);
check(G, 'Bấm Thu gọn: trở lại phần tóm tắt', (await summaryVisible()) && !(await formVisible()));
check(G, 'Mở/đóng form không gửi request tìm đường', searchCount() === n0, `${searchCount() - n0} request`);
check(G, 'Mở/đóng form không vẽ lại hay đổi khung nhìn bản đồ', (await routeLines()) === linesBefore && (await mapPane()) === paneBefore, `${linesBefore}→${await routeLines()}`);

await click('[data-testid=journey-summary] button', VI.journeySummary.edit);
await sleep(300);
await setTime('08:10');
await sleep(300);
await click('#journey-form button', VI.journeySummary.collapse);
await sleep(400);
sum = await summaryText();
check(G, 'Sửa giờ rồi thu gọn: tóm tắt hiện giờ mới và nhắc chưa tìm lại, kết quả cũ vẫn giữ', sum.includes('08:10') && sum.includes(VI.journeySummary.changed) && (await cards()) === cardsBefore && searchCount() === n0, sum);
await click('[data-testid=journey-summary] button', VI.journeySummary.edit);
await sleep(300);
check(G, 'Mở lại form: giá trị đã sửa vẫn còn', (await evaluate(`document.querySelector('#journey-form input[type=time]').value`)) === '08:10');
await setTime('08:00');
await sleep(300);
await click('#journey-form button', VI.journeySummary.collapse);
await sleep(300);
check(G, 'Trả lại giờ cũ: không còn lời nhắc', !(await summaryText()).includes(VI.journeySummary.changed));

G = 'Đổi phạm vi đi bộ';
currentStep = 'mode';
await click('[data-testid=journey-summary] button', VI.journeySummary.edit);
await sleep(300);
n0 = searchCount();
await click('[data-testid=walking-mode] [role=radio]', VI.walkingMode.strict);
await sleep(600);
await settled();
await sleep(500);
check(G, 'Đổi sang Ngắn khi form mở: tự tìm lại 1 lần', searchCount() - n0 === 1 && searches.at(-1).body.walkingMode === 'strict', `${searchCount() - n0} request`);
check(G, 'Sau khi tự tìm lại, form vẫn mở để tiếp tục so sánh', (await formVisible()) && (await cards()) > 0);
await click('[data-testid=walking-mode] [role=radio]', VI.walkingMode.balanced);
await sleep(600); await settled(); await sleep(400);
await click('#journey-form button', VI.journeySummary.collapse);
await sleep(300);
check(G, 'Tóm tắt hiển thị phạm vi đang dùng', (await summaryText()).includes('Cân bằng · 500 m'));

G = 'Sắp xếp và bản đồ';
currentStep = 'sort';
n0 = searchCount();
let sortOk = true;
for (const label of [VI.home.fewestTransfers, VI.home.leastWalking, VI.home.fastest]) {
  await click('[role=group] button', label);
  await sleep(700);
  sortOk = sortOk && (await routeLines()) > 0 && (await evaluate(`[...document.querySelectorAll('[role=group] button[aria-pressed=true]')].map(b => b.innerText.trim()).join()`)) === label;
}
check(G, 'Đổi tiêu chí sắp xếp: bản đồ luôn có đường, không gửi request', sortOk && searchCount() === n0);
check(G, 'Form vẫn thu gọn khi đổi tiêu chí', await summaryVisible());

G = 'Thay đổi kích thước cửa sổ';
currentStep = 'resize';
const widthAt = async (w) => { await size(w, 900); await sleep(900); return layoutInfo(); };
const r1 = await widthAt(1100); const r2 = await widthAt(1600); const r3 = await widthAt(1400);
check(G, 'Bản đồ co giãn theo cửa sổ 1100 → 1600 → 1400', r1.map.w < r2.map.w && r3.map.w < r2.map.w && r1.map.w > 600, `${r1.map.w}/${r2.map.w}/${r3.map.w}`);
check(G, 'Không có thanh cuộn toàn trang ở mọi kích thước', [r1, r2, r3].every((x) => x.pageScroll <= 0 && x.hScroll <= 0));
const tilesOk = await evaluate(`(() => { const b = document.querySelector('.leaflet-container').getBoundingClientRect(); const el = document.elementFromPoint(b.right - 20, b.bottom - 60); return !!el && !!el.closest('.leaflet-container'); })()`);
check(G, 'Góc phải dưới bản đồ vẫn thuộc vùng Leaflet sau khi đổi kích thước', tilesOk);

G = 'Chọn điểm trên bản đồ';
currentStep = 'select';
await click('[data-testid=journey-summary] button', VI.journeySummary.edit);
await sleep(300);
await evaluate(`[...document.querySelectorAll('#journey-form span')].find(s => s.innerText.trim() === ${J(VI.home.to)})?.click()`);
await sleep(300);
check(G, 'Bấm ô Điểm đến: hiện "(Đang chọn...)" và lời nhắc trên bản đồ', await selecting());
n0 = searchCount();
await click('#journey-form button', VI.home.searchButton);
await settled(); await sleep(600);
check(G, 'Tìm thành công: thoát chế độ chọn điểm, không còn viền cam và lời nhắc', !(await selecting()) && (await evaluate(`!document.querySelector('#journey-form .border-orange.ring-1')`)) && searchCount() - n0 === 1);
const toBefore = J((await session()).to);
await clickMapAt(0.3, 0.4);
await sleep(800);
check(G, 'Sau khi tìm, chạm bản đồ không đổi điểm đến', J((await session()).to) === toBefore && nominatimMocked === 0);
await click('[data-testid=journey-summary] button', VI.journeySummary.edit);
await sleep(300);
await evaluate(`[...document.querySelectorAll('#journey-form span')].find(s => s.innerText.trim() === ${J(VI.home.to)})?.click()`);
await sleep(300);
await clickMapAt(0.3, 0.4);
await waitFor(`JSON.parse(sessionStorage.getItem('home-map-search-state')).to?.label === 'Điểm chọn thử trên bản đồ'`, 5000);
const toAfter = (await session()).to;
check(G, 'Chọn điểm bằng bản đồ vẫn hoạt động', J(toAfter) !== toBefore && toAfter.label === 'Điểm chọn thử trên bản đồ' && !(await selecting()), J(toAfter));

G = 'Không tìm được lộ trình';
currentStep = 'noroute';
await seedHome({ from: P.MID, to: P.BK, walkingMode: 'balanced' });
const linesOk = await routeLines();
await click('[data-testid=journey-summary] button', VI.journeySummary.edit);
await sleep(300);
await evaluate(`[...document.querySelectorAll('#journey-form span')].find(s => s.innerText.trim() === ${J(VI.home.from)})?.click()`);
await sleep(200);
await click('[data-testid=walking-mode] [role=radio]', VI.walkingMode.strict);
await sleep(600); await settled(); await sleep(600);
let err = await evaluate(`document.querySelector('.bg-red-50')?.innerText || ''`);
check(G, 'Ngắn: báo không có trạm trong 300 m và gợi ý phạm vi khác', err.includes('300 m') && err.includes(VI.walkingMode.suggest.strict), err);
check(G, 'Không còn lộ trình cũ và đường cũ trên bản đồ', (await cards()) === 0 && (await routeLines()) === 0, `trước ${linesOk}, sau ${await routeLines()}`);
check(G, 'Form vẫn mở để chỉnh sửa, không có phần tóm tắt', (await formVisible()) && !(await summaryVisible()));
check(G, 'Không còn trạng thái đang chọn điểm', !(await selecting()));
check(G, 'Không tự nới phạm vi (request cuối vẫn là strict)', searches.at(-1).body.walkingMode === 'strict');
await shot('desktop_no_route_strict');
n0 = searchCount();
await click('#journey-form button', VI.home.searchButton);
await settled(); await sleep(500);
check(G, 'Bấm Tìm lộ trình lần nữa khi lỗi: form vẫn mở', (await formVisible()) && searchCount() - n0 === 1);

// ===== 2. Hành trình có 1 và 2 điểm trung gian =====
G = 'Điểm trung gian';
currentStep = 'multi1';
await seedHome({ from: P.TDN, to: P.LANG2, waypoints: [{ id: 1, place: P.HK, stopMinutes: 15 }], time: '11:21' });
sum = await summaryText();
check(G, '1 điểm trung gian: tóm tắt có điểm trung gian và thời gian dừng', sum.includes('Điểm trung gian 1: | Phường Hoàn Kiếm') || (sum.includes('Phường Hoàn Kiếm') && sum.includes('Dừng 15 phút')), sum);
currentStep = 'multi2';
await seedHome({ from: P.TDN, to: P.LANG2, waypoints: [{ id: 1, place: P.HK, stopMinutes: 15 }, { id: 2, place: P.LBH, stopMinutes: 30 }], time: '11:21' });
sum = await summaryText(); info = await layoutInfo();
check(G, '2 điểm trung gian: tóm tắt đủ 4 điểm, thời gian dừng, giờ 11:21 và phạm vi', ['Phố Trần Đại Nghĩa', 'Phường Hoàn Kiếm', 'Dừng 15 phút', 'Lăng Chủ tịch Hồ Chí Minh', 'Dừng 30 phút', 'Lancaster Luminaire', '11:21', 'Cân bằng · 500 m'].every((s) => sum.includes(s)), sum);
check(G, '2 điểm trung gian: "Lộ trình đề xuất" vẫn nằm ở nửa trên sidebar', info.resultsTop !== null && info.resultsTop < 450 && info.pageScroll <= 0, `top=${info.resultsTop}`);
check(G, 'Hành trình nhiều điểm không có nút sắp xếp', !(await evaluate(`!!document.querySelector('[role=group][aria-label]')`)));
await shot('desktop_multistop_collapsed');
await click('[data-testid=journey-summary] button', VI.journeySummary.edit);
await sleep(400);
check(G, 'Mở form: giữ đủ 2 điểm trung gian và thời gian dừng', (await evaluate(`[...document.querySelectorAll('#journey-form select')].map(s => s.value).join()`)) === '15,30');
await shot('desktop_multistop_form_open');
await click('#journey-form button', VI.journeySummary.collapse);
await sleep(300);

// ===== 3. Mở chi tiết rồi quay lại =====
G = 'Chi tiết và quay lại';
currentStep = 'detail';
await seedHome({ from: P.GL, to: P.YN });
const cardsGL = await cards();
n0 = searchCount();
await click('article button', VI.routeCard.viewDetails);
await waitFor(`location.pathname === '/route-detail'`, 5000);
await sleep(1500);
check(G, 'Mở trang chi tiết thành công', (await evaluate('location.pathname')) === '/route-detail' && (await routeLines()) > 0);
await evaluate('history.back()');
await waitFor(`location.pathname === '/' && document.querySelectorAll('article').length > 0`, 8000);
await sleep(1000);
check(G, 'Quay lại: kết quả, đường trên bản đồ và form thu gọn được giữ, không tìm lại', (await cards()) === cardsGL && (await routeLines()) > 0 && (await summaryVisible()) && searchCount() === n0);

// ===== 4. Ngôn ngữ =====
G = 'Đa ngôn ngữ';
for (const lang of ['en', 'ja']) {
  currentStep = 'lang-' + lang;
  await setLanguage(lang);
  await seedHome({}, lang);
  sum = await summaryText(); info = await layoutInfo();
  const L = LOCALES[lang];
  check(G, `${lang.toUpperCase()}: tóm tắt dùng đúng bản dịch`, sum.includes(L.journeySummary.title) && sum.includes(L.journeySummary.edit) && sum.includes(`${L.walkingMode.balanced} · 500 m`), sum);
  check(G, `${lang.toUpperCase()}: không có thanh cuộn toàn trang`, info.pageScroll <= 0 && info.hScroll <= 0);
  await shot(`desktop_${lang}_collapsed`);
}
await setLanguage('vi');

// ===== 5. Tablet và mobile =====
G = 'Responsive';
currentStep = 'tablet';
await size(820, 1180, true);
await seedHome();
info = await layoutInfo();
check(G, 'Tablet 820 px: không cuộn ngang, tóm tắt hiện, bản đồ đủ rộng', info.hScroll <= 0 && (await summaryVisible()) && info.map.w >= 380, J(info));
await shot('tablet_collapsed');
currentStep = 'mobile';
await size(390, 844, true);
await seedHome();
info = await layoutInfo();
check(G, 'Mobile 390 px: không cuộn ngang, bản đồ ở trên cao ít nhất 280 px', info.hScroll <= 0 && info.map.h >= 280 && info.map.w === 390, J(info));
check(G, 'Mobile: không có vùng cuộn lồng nhau (cả trang cuộn)', info.scrollers === 0, J(info));
check(G, 'Mobile: tóm tắt và kết quả hiện bên dưới bản đồ', (await summaryVisible()) && (await cards()) > 0);
await shot('mobile_collapsed');
await click('[data-testid=journey-summary] button', VI.journeySummary.edit);
await sleep(400);
check(G, 'Mobile: mở form chỉnh sửa được', await formVisible());
await shot('mobile_form_open');

// ===== 6. Trang bản đồ /map =====
G = 'Trang /map';
currentStep = 'map-page';
await size(1400, 900);
await goto(BASE_URL + '/map', 2000);
info = await layoutInfo();
check(G, 'Desktop: không footer, không thanh cuộn toàn trang', !info.siteFooter && info.pageScroll <= 0 && info.hScroll <= 0, J(info));
await size(390, 844, true);
await sleep(800);
info = await layoutInfo();
check(G, 'Mobile: không cuộn ngang, bản đồ ở trên', info.hScroll <= 0 && info.map && info.map.w === 390, J(info));
await size(1400, 900);

// ===== 7. Footer ở các trang thường =====
G = 'Footer';
currentStep = 'footer';
for (const p of ['/lines', '/stops', '/profile']) {
  await goto(BASE_URL + p, 2000);
  const f = await evaluate(`(() => { const f = document.querySelector('footer.bg-navy'); if (!f) return null; const r = f.getBoundingClientRect(); return { h: Math.round(r.height), text: f.innerText }; })()`);
  check(G, `${p}: footer hiển thị, gọn (≤ 100 px), giữ bản quyền`, f && f.h <= 100 && f.text.includes('All rights reserved') && f.text.includes('TransitSmart'), J(f));
}
await shot('lines_footer');

// ===== 8. Tên thẻ thời gian: danh sách, chi tiết, yêu thích =====
G = 'Thẻ thời gian';
currentStep = 'duration';
await size(1400, 900);
await seedHome({ from: P.TDN, to: P.LANG2, waypoints: [{ id: 1, place: P.HK, stopMinutes: 15 }, { id: 2, place: P.LBH, stopMinutes: 30 }], time: '11:21' });
const badge = await evaluate(`(() => { const b = document.querySelector('[data-testid=total-duration]'); return b ? { title: b.title, text: b.innerText } : null; })()`);
const multi = await evaluate(`(() => { const r = JSON.parse(sessionStorage.getItem('home-map-search-state')).routes[0]; return { total: r.summary.totalDuration, dep: r.summary.departureTime, arr: r.summary.arrivalTime }; })()`);
check(G, 'Danh sách: ô thời gian có nhãn "Tổng thời gian hành trình"', badge && badge.title === VI.routeDetail.duration && VI.routeDetail.duration === 'Tổng thời gian hành trình', J(badge));
const minutesOf = (s) => { const m = String(s).match(/(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };
check(G, 'Giá trị = giờ đến − giờ đi (đã gồm 45 phút dừng), không đổi công thức', multi.total === minutesOf(multi.arr) - minutesOf(multi.dep), J(multi));
await click('article button', VI.routeCard.viewDetails);
await waitFor(`location.pathname === '/route-detail'`, 5000);
await sleep(1200);
const detailLabel = await evaluate(`[...document.querySelectorAll('h3')].map(h => h.innerText.trim()).find(x => /thời gian/i.test(x)) || ''`);
check(G, 'Trang chi tiết: "Tổng thời gian hành trình"', detailLabel.toLowerCase() === VI.routeDetail.duration.toLowerCase(), detailLabel);
await click('button', VI.routeDetail.saveRoute);
await waitFor(`document.body.innerText.includes(${J(VI.routeDetail.saved)})`, 8000);
await shot('detail_total_duration');
await goto(BASE_URL + '/profile', 2500);
await evaluate(`document.querySelector('a[href^="/saved-route/"]')?.click()`);
await waitFor(`location.pathname.startsWith('/saved-route/')`, 5000);
await sleep(1500);
const savedLabel = await evaluate(`[...document.querySelectorAll('h3')].map(h => h.innerText.trim()).find(x => /thời gian/i.test(x)) || ''`);
check(G, 'Trang lộ trình yêu thích: "Tổng thời gian hành trình"', savedLabel.toLowerCase() === VI.routeDetail.duration.toLowerCase(), savedLabel);
for (const lang of ['en', 'ja']) {
  await setLanguage(lang);
  await send('Page.reload'); await sleep(2000);
  const label = await evaluate(`[...document.querySelectorAll('h3')].map(h => h.innerText.trim())`);
  check(G, `${lang.toUpperCase()}: nhãn ${LOCALES[lang].routeDetail.duration}`, label.some((x) => x.toLowerCase() === LOCALES[lang].routeDetail.duration.toLowerCase()), J(label));
}
await setLanguage('vi');

// ===== 9. Chú thích phạm vi đi bộ =====
G = 'Chú thích phạm vi';
currentStep = 'hints';
await goto(BASE_URL + '/', 1500);
await click('[data-testid=journey-summary] button', VI.journeySummary.edit);
await sleep(300);
const hints = {};
for (const mode of ['strict', 'balanced', 'flexible']) {
  await click('[data-testid=walking-mode] [role=radio]', VI.walkingMode[mode]);
  await sleep(300);
  hints[mode] = await evaluate(`document.querySelector('[data-testid=walking-mode]').innerText`);
}
await sleep(1500); await settled();
check(G, 'Ngắn: không còn câu "Đi bộ ngắn nhất"', hints.strict.includes(VI.walkingMode.hint.strict) && !hints.strict.includes('Đi bộ ngắn nhất'), VI.walkingMode.hint.strict);
check(G, 'Cân bằng / Mở rộng: chú thích mới', hints.balanced.includes(VI.walkingMode.hint.balanced) && hints.flexible.includes(VI.walkingMode.hint.flexible));
check(G, 'Giữ tên Ngắn / Cân bằng / Mở rộng và 300 m / 500 m / 1 km', ['Ngắn', '300 m', 'Cân bằng', '500 m', 'Mở rộng', '1 km'].every((s) => hints.strict.includes(s)));
check(G, 'Giải thích đường chim bay vẫn còn', VI.walkingMode.info.includes('đường chim bay') && LOCALES.en.walkingMode.info.includes('straight line') && LOCALES.ja.walkingMode.info.includes('直線距離'));

// ===== 10. Thanh điều hướng với tên tài khoản dài =====
G = 'Thanh điều hướng';
currentStep = 'navbar';
const navCheck = () => evaluate(`(() => {
  const row = document.querySelector('header .h-16');
  const parts = [...row.children].filter(el => el.offsetParent !== null && getComputedStyle(el).display !== 'none');
  const boxes = parts.map(el => {
    const inner = el.tagName === 'NAV' ? [...el.children].filter(c => c.offsetParent !== null) : [el];
    const rs = inner.map(c => c.getBoundingClientRect()).filter(r => r.width > 0);
    return { left: Math.min(...rs.map(r => r.left)), right: Math.max(...rs.map(r => r.right)), top: Math.min(...rs.map(r => r.top)), bottom: Math.max(...rs.map(r => r.bottom)) };
  });
  let overlap = false;
  for (let i = 1; i < boxes.length; i++) if (boxes[i].left < boxes[i - 1].right - 0.5) overlap = true;
  const links = [...row.querySelectorAll('nav a, nav button')].filter(a => a.offsetParent !== null);
  const wrapped = links.some(a => a.getBoundingClientRect().height > 44);
  const name = document.querySelector('[data-testid=header-user-name]');
  const nameInfo = name && name.offsetParent ? { truncated: name.scrollWidth > name.clientWidth, width: Math.round(name.getBoundingClientRect().width) } : null;
  return { overlap, wrapped, inside: boxes.every(b => b.left >= 0 && b.right <= innerWidth), headerH: Math.round(document.querySelector('header').getBoundingClientRect().height), nameInfo, boxes: boxes.map(b => [Math.round(b.left), Math.round(b.right)]) };
})()`);
for (const lang of ['vi', 'en', 'ja']) {
  await setLanguage(lang);
  const failures = [];
  for (const w of [768, 900, 1024, 1100, 1280, 1400]) {
    await size(w, 800);
    await goto(BASE_URL + '/lines', 1500);
    const r = await navCheck();
    if (r.overlap || r.wrapped || !r.inside || r.headerH !== 64) failures.push(`${w}: ${J(r)}`);
    if (lang === 'vi' && [900, 1100].includes(w)) await shot(`navbar_long_name_${w}`);
  }
  check(G, `${lang.toUpperCase()}: không chồng chữ, không xuống dòng ở 768/900/1024/1100/1280/1400 px`, failures.length === 0, failures.join(' | '));
}
await setLanguage('vi');
await size(1100, 800);
await goto(BASE_URL + '/lines', 1500);
const nameState = await evaluate(`(() => { const n = document.querySelector('[data-testid=header-user-name]'); const a = n.closest('a'); return { truncated: n.scrollWidth > n.clientWidth, ellipsis: getComputedStyle(n).textOverflow, title: a.title }; })()`);
check(G, 'Tên dài được cắt bằng dấu ba chấm, tên đầy đủ nằm trong title', nameState.truncated && nameState.ellipsis === 'ellipsis' && nameState.title === LONG_NAME, J(nameState));
await size(390, 844, true);
await goto(BASE_URL + '/lines', 1500);
await click('header button[aria-label="Toggle menu"]');
await sleep(500);
const mobileNav = await evaluate(`({ hScroll: document.documentElement.scrollWidth - innerWidth, name: [...document.querySelectorAll('header nav span.truncate')].map(s => ({ t: s.scrollWidth > s.clientWidth, r: Math.round(s.getBoundingClientRect().right) })) })`);
check(G, 'Mobile: menu mở không tràn ngang, tên dài được cắt', mobileNav.hScroll <= 0 && mobileNav.name.every((n) => n.r <= 390), J(mobileNav));
await shot('navbar_mobile_menu');
await size(1400, 900);

// ===== Tổng kết =====
check('Chung', 'Không có lỗi console trong toàn bộ kịch bản', consoleErrors.length === 0, consoleErrors.join(' | '));
console.log(`\nRequest tìm đường: ${searches.length} | /api/ors bị chặn: ${orsBlocked} | Nominatim giả: ${nominatimMocked}`);

ws.close();
chrome.kill();
dc('exec', '-T', 'postgres', 'sh', '-c', `psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "delete from users where email = '${email}'"`);
dc('exec', '-T', 'redis', 'redis-cli', 'del', `search_history:${reg.user.id}`);
console.log(`Ảnh chụp: ${SHOTS}`);
console.log(`\nTỔNG: ${results.filter((r) => r.ok).length}/${results.length} PASS`);
process.exit(0);
