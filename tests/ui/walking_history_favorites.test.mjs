// Kiểm thử lưu/khôi phục "Phạm vi đi bộ" trong lịch sử tìm kiếm (Redis), sessionStorage và lộ trình yêu thích (route_data),
// gồm cả dữ liệu cũ chưa có walkingMode (phải được hiểu là "Mở rộng" – giới hạn 1.000 m trước đây).
// Dữ liệu cũ được tạo cho tài khoản thử; không đọc/ghi dữ liệu của người dùng thật.
// Request /api/ors/* bị chặn trong trình duyệt để không tốn hạn mức ORS.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { BASE_URL, API, CHROME, outDir, dc } from '../lib/env.mjs';

const DIR = outDir('walking_history_favorites');
const PROFILE = DIR + '/profile';
const SHOTS = DIR + '/shots';
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 9345;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;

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
const searches = [];
const searchResponses = [];
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(J({ id: i, method, params })); });
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(`[${currentStep}] ` + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 200));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push(`[${currentStep}] ` + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 200));
  if (m.method === 'Network.responseReceived' && m.params.response.url.includes('/api/path/find')) searchResponses.push(m.params.response.status);
  if (m.method === 'Fetch.requestPaused') {
    const { requestId, request } = m.params;
    if (request.url.includes('/api/ors/')) return send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
    if (request.method === 'POST' && request.url.includes('/api/path/find')) {
      const body = JSON.parse(request.postData || '{}');
      searches.push({ step: currentStep, url: request.url.replace(/^.*\/api/, ''), walkingMode: body.walkingMode, waypoints: body.waypoints?.length || 0 });
    }
    send('Fetch.continueRequest', { requestId });
  }
});
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const goto = async (url, wait = 1500) => { await send('Page.navigate', { url }); await sleep(wait); };
const text = () => evaluate('document.body.innerText');
const waitFor = async (expr, ms = 20000) => { for (let t = 0; t < ms; t += 200) { if (await evaluate(expr)) return true; await sleep(200); } return false; };
const click = (selector, txt = '', index = 0) => evaluate(`(() => { const els = [...document.querySelectorAll(${J(selector)})].filter(x => x.offsetParent !== null && x.innerText.trim().includes(${J(txt)})); const b = els[${index}]; if (!b) return false; b.click(); return true; })()`);
// Đọc từ DOM kể cả khi form đang thu gọn (bộ chọn ẩn): "Ngắn 300 m"
const selectedMode = () => evaluate(`[...(document.querySelector('[data-testid=walking-mode] [aria-checked=true]')?.querySelectorAll('span') || [])].map(s => s.textContent.trim()).join(' ')`);
const settled = () => waitFor(`(document.querySelector('article') || document.querySelector('.bg-red-50')) && !document.body.innerText.includes('Đang tìm...')`, 25000);
const shot = async (name) => {
  await sleep(600);
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(r.result.data, 'base64'));
};
const lastSearch = () => searches[searches.length - 1];
const psql = (sql) => dc('exec', '-T', 'postgres', 'sh', '-c', `psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "${sql}"`).trim();

const results = [];
const check = (group, name, ok, detail = '') => {
  results.push({ group, name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} [${group}] ${name}${detail ? ' — ' + String(detail).slice(0, 300) : ''}`);
};

const P = {
  BK: { label: 'Đại học Bách khoa Hà Nội', fullName: 'Đại học Bách khoa Hà Nội', coords: { lat: 21.0064, lng: 105.8431 } },
  HG: { label: 'Hồ Gươm', fullName: 'Hồ Gươm', coords: { lat: 21.0285, lng: 105.8542 } },
  LANG: { label: 'Lancaster Luminaire, Đường Láng', fullName: 'Lancaster Luminaire', coords: { lat: 21.018, lng: 105.807 } },
  TDN: { label: 'Phố Trần Đại Nghĩa, Phường Bạch Mai', fullName: 'Phố Trần Đại Nghĩa', coords: { lat: 21.0067276, lng: 105.8450354 } },
  HK: { label: 'Phường Hoàn Kiếm', fullName: 'Phường Hoàn Kiếm', coords: { lat: 21.0288313, lng: 105.8525357 } },
  LBH: { label: 'Lăng Chủ tịch Hồ Chí Minh, Đường Hùng Vương', fullName: 'Lăng Chủ tịch Hồ Chí Minh', coords: { lat: 21.0367831, lng: 105.8346888 } },
  LANG2: { label: 'Lancaster Luminaire, Đường Láng', fullName: 'Lancaster Luminaire', coords: { lat: 21.0260255, lng: 105.7993013 } },
};

const stamp = Date.now();
const email = `test-walkhist-${stamp}@example.com`;
const reg = await (await fetch(API + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: J({ name: 'Người dùng thử lịch sử', email, password: 'Hist-' + stamp.toString(36) + 'x' }) })).json();
const userId = reg.user.id;
const historyKey = `search_history:${userId}`;
const apiGet = async (path) => (await fetch(API + path, { headers: { Authorization: 'Bearer ' + reg.token } })).json();

await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/ors/*' }, { urlPattern: '*/api/path/find*' }] });
await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
await goto(BASE_URL + '/', 800);
await evaluate(`localStorage.setItem('transit-auth', ${J(J({ user: reg.user, token: reg.token }))}); localStorage.setItem('transit-auth-refresh', ${J(reg.refreshToken)}); localStorage.setItem('has-visited-transit-smart', 'true'); localStorage.setItem('i18nextLng', 'vi');`);

const seedHome = async (state) => {
  await evaluate(`sessionStorage.clear(); sessionStorage.setItem('home-map-search-state', ${J(J({ routes: [], departureTime: '08:00', waypoints: [], ...state }))})`);
  await goto(BASE_URL + '/', 800);
  await settled();
};
const openHistoryItem = async (labelPart, index = 0) => {
  await goto(BASE_URL + '/profile', 2000);
  await waitFor(`document.querySelectorAll('li[title]').length > 0`);
  const items = await evaluate(`[...document.querySelectorAll('li[title]')].map(li => li.innerText.replace(/\\n+/g, ' | '))`);
  const responsesBefore = searchResponses.length;
  await click('li[title]', labelPart, index);
  await waitFor(`location.pathname === '/'`);
  // Chờ response của lần tìm do mục lịch sử tạo ra rồi mới chờ kết quả hiển thị,
  // để không đọc nhầm kết quả của lần tìm trước
  for (let t = 0; t < 25000 && searchResponses.length === responsesBefore; t += 100) await sleep(100);
  await settled();
  return items;
};

// ===== 1. Dữ liệu mới: A → B ở phạm vi Ngắn =====
currentStep = 'new-ab';
let G = 'Dữ liệu mới A → B';
await seedHome({ from: P.BK, to: P.HG, walkingMode: 'strict' });
check(G, 'Tìm BK → Hồ Gươm ở Ngắn', (await selectedMode()) === 'Ngắn 300 m' && lastSearch().walkingMode === 'strict');
const session = await evaluate(`JSON.parse(sessionStorage.getItem('home-map-search-state'))`);
check(G, 'sessionStorage lưu walkingMode và lộ trình mang walkingMode', session.walkingMode === 'strict' && session.routes.every((r) => r.walkingMode === 'strict'), J({ mode: session.walkingMode, routes: session.routes.map((r) => r.walkingMode) }));
const searchesBeforeBack = searches.length;
await goto(BASE_URL + '/profile', 1200);
await goto(BASE_URL + '/', 1500);
const backHome = { mode: await selectedMode(), newSearches: searches.length - searchesBeforeBack, label: (await text()).includes('Phạm vi đi bộ: Ngắn') };
check(G, 'Quay lại trang chủ trong cùng phiên: vẫn là Ngắn, không tìm lại', backHome.mode === 'Ngắn 300 m' && backHome.newSearches === 0 && backHome.label, J(backHome));
const hist1 = await apiGet('/user/history');
check(G, 'Redis lưu walkingMode=strict cho lần tìm', hist1.history?.[0]?.walkingMode === 'strict', J(hist1.history?.map((h) => h.walkingMode)));

await click('article button', 'Xem chi tiết');
await waitFor(`location.pathname === '/route-detail'`);
await sleep(800);
check(G, 'Trang chi tiết ghi Phạm vi đi bộ: Ngắn', (await evaluate(`document.querySelector('[data-testid=walking-mode-used]')?.innerText`)) === 'Phạm vi đi bộ: Ngắn · tối đa 300 m mỗi đoạn (đường chim bay)');
await click('button', 'Lưu lộ trình');
await waitFor(`document.body.innerText.includes('Đã lưu')`, 8000);
const favRows = psql(`select route_data->>'walkingMode' from saved_routes where user_id = '${userId}'`);
check(G, 'Yêu thích lưu walkingMode=strict trong route_data (không đổi schema)', favRows === 'strict', favRows);

// ===== 2. Dữ liệu mới: nhiều điểm ở phạm vi Ngắn =====
currentStep = 'new-multi';
G = 'Dữ liệu mới nhiều điểm';
await seedHome({ from: P.TDN, to: P.LANG2, departureTime: '11:21', walkingMode: 'strict', waypoints: [{ id: 1, place: P.LBH, stopMinutes: 30 }, { id: 2, place: P.HK, stopMinutes: 15 }] });
check(G, 'Tìm TDN → Lăng Bác → Hoàn Kiếm → Lancaster ở Ngắn', (await evaluate('document.querySelectorAll("article").length')) === 1 && lastSearch().walkingMode === 'strict');
const hist2 = await apiGet('/user/history');
check(G, 'Lịch sử nhiều điểm lưu walkingMode và điểm trung gian', hist2.history?.[0]?.walkingMode === 'strict' && hist2.history[0].waypoints.length === 2);

// ===== 3. Mở lại từ lịch sử =====
currentStep = 'reopen';
G = 'Mở lại lịch sử';
await seedHome({ from: P.BK, to: P.LANG, walkingMode: 'flexible' });
let before = searches.length;
const items = await openHistoryItem('Lăng Chủ tịch');
check(G, 'Trang cá nhân hiển thị phạm vi của từng mục lịch sử', items.some((x) => x.includes('Lăng Chủ tịch') && x.includes('Phạm vi đi bộ: Ngắn')) && items.some((x) => x.includes('Mở rộng')), J(items));
check(G, 'Mở lại hành trình nhiều điểm: khôi phục Ngắn và 2 điểm trung gian', (await selectedMode()) === 'Ngắn 300 m' && lastSearch().walkingMode === 'strict' && lastSearch().waypoints === 2 && searches.length === before + 1, J(lastSearch()));
await shot('reopen_history_multi_strict');
before = searches.length;
await openHistoryItem('Hồ Gươm');
check(G, 'Mở lại A → B: khôi phục Ngắn', (await selectedMode()) === 'Ngắn 300 m' && lastSearch().walkingMode === 'strict' && lastSearch().url === '/path/find' && searches.length === before + 1);

// ===== 4. Dữ liệu lịch sử cũ (chưa có walkingMode) =====
currentStep = 'legacy-history';
G = 'Lịch sử cũ';
const legacyTs = Date.now();
const legacyItem = J({ from: { label: 'Phố Trần Đại Nghĩa, Phường Bạch Mai', coords: P.TDN.coords }, to: { label: 'Lancaster Luminaire, Đường Láng', coords: P.LANG2.coords }, waypoints: [{ label: 'Phường Hoàn Kiếm', coords: P.HK.coords, stopMinutes: 15 }], timestamp: legacyTs });
dc('exec', '-T', 'redis', 'redis-cli', 'zadd', historyKey, String(legacyTs), legacyItem);
const hist3 = await apiGet('/user/history');
const legacyApi = hist3.history?.find((h) => h.timestamp === legacyTs);
check(G, 'API trả walkingMode=flexible cho mục lịch sử cũ', legacyApi?.walkingMode === 'flexible', J(legacyApi));
const rawLegacy = dc('exec', '-T', 'redis', 'redis-cli', 'zrangebyscore', historyKey, String(legacyTs), String(legacyTs)).trim();
check(G, 'Dữ liệu cũ trong Redis giữ nguyên (không bị ghi thêm walkingMode)', rawLegacy === legacyItem);
await seedHome({ from: P.BK, to: P.LANG, walkingMode: 'strict' });
before = searches.length;
const legacyItems = await openHistoryItem('Bạch Mai → Phường Hoàn Kiếm →');
const legacyText = legacyItems.find((x) => x.includes('Bạch Mai → Phường Hoàn Kiếm →')) || '';
check(G, 'Mục cũ hiển thị Phạm vi đi bộ: Mở rộng', legacyText.includes('Phạm vi đi bộ: Mở rộng'), legacyText);
const legacyMode = await selectedMode();
check(G, 'Mở lại mục cũ: tìm với Mở rộng (không phải Cân bằng)', legacyMode === 'Mở rộng 1 km' && lastSearch().walkingMode === 'flexible' && searches.length === before + 1, J({ selected: legacyMode, newSearches: searches.length - before, last: lastSearch() }));

// ===== 5. Yêu thích cũ (route_data chưa có walkingMode) =====
currentStep = 'legacy-favorite';
G = 'Yêu thích cũ';
await seedHome({ from: P.BK, to: P.LANG, walkingMode: 'balanced' });
const legacyRoute = await evaluate(`(() => { const r = JSON.parse(sessionStorage.getItem('home-map-search-state')).routes[0]; delete r.walkingMode; r.id = r.id + '_legacy'; return r; })()`);
const saveRes = await fetch(API + '/user/favorites', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + reg.token }, body: J({ routeId: legacyRoute.id, route: legacyRoute }) });
const legacyFav = (await saveRes.json()).favorite;
check(G, 'Tạo yêu thích kiểu cũ (route_data không có walkingMode)', saveRes.status === 201 && psql(`select route_data ? 'walkingMode' from saved_routes where id = '${legacyFav.id}'`) === 'f');
const legacyDataBefore = psql(`select md5(route_data::text) from saved_routes where id = '${legacyFav.id}'`);
const newFav = psql(`select id from saved_routes where user_id = '${userId}' and route_data->>'walkingMode' = 'strict'`);
const newDataBefore = psql(`select md5(route_data::text) from saved_routes where id = '${newFav}'`);

before = searches.length;
await goto(BASE_URL + '/profile', 2000);
const favTexts = await evaluate(`[...document.querySelectorAll('li')].filter(li => li.querySelector('a[href^="/saved-route/"]')).map(li => li.innerText.replace(/\\n+/g, ' | '))`);
check(G, 'Danh sách yêu thích: mục cũ ghi Mở rộng, mục mới ghi Ngắn', favTexts.some((x) => x.includes('Mở rộng')) && favTexts.some((x) => x.includes('Ngắn')), J(favTexts));
await shot('profile_history_favorites');
await goto(`${BASE_URL}/saved-route/${legacyFav.id}`, 2500);
check(G, 'Mở yêu thích cũ: hiển thị Phạm vi đi bộ: Mở rộng', (await evaluate(`document.querySelector('[data-testid=walking-mode-used]')?.innerText`)) === 'Phạm vi đi bộ: Mở rộng · tối đa 1 km mỗi đoạn (đường chim bay)');
await goto(`${BASE_URL}/saved-route/${newFav}`, 2500);
check(G, 'Mở yêu thích mới: hiển thị Phạm vi đi bộ: Ngắn', (await evaluate(`document.querySelector('[data-testid=walking-mode-used]')?.innerText`)) === 'Phạm vi đi bộ: Ngắn · tối đa 300 m mỗi đoạn (đường chim bay)');
await shot('saved_route_strict');
check(G, 'Mở yêu thích không gửi request tìm đường (không tính lại)', searches.length === before, J(searches.slice(before)));
check(G, 'route_data của cả hai yêu thích không thay đổi sau khi mở', psql(`select md5(route_data::text) from saved_routes where id = '${legacyFav.id}'`) === legacyDataBefore
  && psql(`select md5(route_data::text) from saved_routes where id = '${newFav}'`) === newDataBefore);

// ===== 6. Phiên cũ trong sessionStorage (trước khi có tính năng) =====
currentStep = 'legacy-session';
G = 'Phiên cũ';
const oldRoutes = await evaluate(`(() => { const s = JSON.parse(sessionStorage.getItem('home-map-search-state') || '{}'); return (s.routes || []).map(r => { const x = { ...r }; delete x.walkingMode; return x; }); })()`);
await evaluate(`sessionStorage.setItem('home-map-search-state', ${J(J({ from: P.BK, to: P.LANG, waypoints: [], routes: oldRoutes, departureTime: '08:00' }))})`);
before = searches.length;
await goto(BASE_URL + '/', 2000);
check(G, 'Kết quả cũ (chưa có walkingMode) được ghi là Mở rộng, bộ chọn mặc định Cân bằng cho lần tìm mới',
  (await text()).includes('Phạm vi đi bộ: Mở rộng') && (await selectedMode()) === 'Cân bằng 500 m' && searches.length === before);

check('Chung', 'Không có lỗi console', consoleErrors.length === 0, consoleErrors.join(' | '));
console.log(`\nRequest tìm đường: ${searches.length}`);

ws.close();
chrome.kill();
psql(`delete from users where email = '${email}'`);
dc('exec', '-T', 'redis', 'redis-cli', 'del', historyKey);
const leftover = psql(`select count(*) from saved_routes where user_id = '${userId}'`);
check('Dọn dẹp', 'Đã xoá tài khoản thử, yêu thích và lịch sử thử', leftover === '0' && dc('exec', '-T', 'redis', 'redis-cli', 'exists', historyKey).trim() === '0', leftover);
console.log(`Ảnh chụp: ${SHOTS}`);
console.log(`\nTỔNG: ${results.filter((r) => r.ok).length}/${results.length} PASS`);
process.exit(0);
