// Kiểm thử tổng quãng đường ước tính: danh sách lộ trình, trang chi tiết, hành trình nhiều điểm, yêu thích (kể cả dữ liệu cũ),
// ba phạm vi đi bộ, ba tiêu chí sắp xếp, ORS thành công / cache / lỗi (đều giả lập ở trình duyệt), VI/EN/JA và các kích thước màn hình.
// Giá trị mong đợi được tính lại độc lập từ response gốc của API tìm đường (lấy qua CDP), không đọc từ giao diện.
// Không gọi ORS thật. Tài khoản thử được xoá trực tiếp trong PostgreSQL khi kết thúc.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { BASE_URL, API, CHROME, outDir, dc, PROJECT_DIR } from '../lib/env.mjs';

const DIR = outDir('distance_ui');
const PROFILE = DIR + '/profile';
const SHOTS = DIR + '/shots';
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 9363;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const LOCALES = Object.fromEntries(['vi', 'en', 'ja'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(PROJECT_DIR, 'TransitSmart_Frontend/public/locales', l, 'translation.json'), 'utf8'))]));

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

// ORS ở trình duyệt (giả lập, không tới ORS thật):
//   'block' lỗi mạng; 'error' 503 ORS_NOT_CONFIGURED như Backend khi thiếu key;
//   'ok' hình dạng giả + distance = 1,37 × độ dài đường gấp khúc của các điểm gửi lên (để tự tính được giá trị mong đợi);
//   'okNoDistance' chỉ có hình dạng, không có distance; 'walkFail' đoạn đi bộ báo ORS_NO_ROUTE, đoạn xe buýt thành công
let orsMode = 'block';
let orsDelayMs = 0;
const orsRequests = [];
let id = 0; const pending = new Map(); const consoleErrors = []; let currentStep = '';
const searches = []; const searchBodies = new Map(); const searchIds = [];
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(J({ id: i, method, params })); });
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(`[${currentStep}] ` + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 200));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push(`[${currentStep}] ` + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 200));
  if (m.method === 'Network.loadingFinished' && searchIds.includes(m.params.requestId)) {
    send('Network.getResponseBody', { requestId: m.params.requestId }).then((r) => {
      try { searchBodies.set(m.params.requestId, JSON.parse(r.result.body)); } catch { searchBodies.set(m.params.requestId, null); }
    });
  }
  if (m.method === 'Network.requestWillBeSent' && m.params.request.method === 'POST' && m.params.request.url.includes('/api/path/find')) {
    searchIds.push(m.params.requestId);
  }
  if (m.method === 'Fetch.requestPaused') {
    const { requestId, request } = m.params;
    if (request.url.includes('/api/ors/')) {
      const body = JSON.parse(request.postData || '{}');
      const latlng = (body.coordinates || []).map(([lng, lat]) => [lat, lng]);
      orsRequests.push({ step: currentStep, mode: orsMode, points: latlng.length, profile: body.profile, key: latlng.map((p) => p.join(',')).join(';') });
      if (orsMode === 'block') return send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
      let reply;
      if (orsMode === 'error') reply = { status: 503, body: { success: false, code: 'ORS_NOT_CONFIGURED' } };
      else if (orsMode === 'walkFail' && body.profile === 'foot-walking') reply = { status: 404, body: { success: false, code: 'ORS_NO_ROUTE' } };
      else if (orsMode === 'okNoDistance') reply = { status: 200, body: { success: true, geometry: densify(latlng), duration: 1, cached: false } };
      else reply = { status: 200, body: { success: true, geometry: densify(latlng), distance: mockMeters(latlng), duration: 1, cached: false } };
      const fulfill = () => send('Fetch.fulfillRequest', { requestId, responseCode: reply.status, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(J(reply.body)).toString('base64') });
      if (orsDelayMs) setTimeout(fulfill, orsDelayMs); else fulfill();
      return;
    }
    if (request.method === 'POST' && request.url.includes('/api/path/find')) searches.push({ step: currentStep, at: Date.now() });
    send('Fetch.continueRequest', { requestId });
  }
});
// Hình dạng giả có nhiều đỉnh để bản đồ coi là đường ORS
function densify(points) {
  const out = [];
  for (let i = 1; i < points.length; i++) for (let k = 0; k < 5; k++) out.push([points[i - 1][0] + (points[i][0] - points[i - 1][0]) * k / 5, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * k / 5]);
  out.push(points[points.length - 1]);
  return out;
}
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const goto = async (url, wait = 1200) => { await send('Page.navigate', { url }); await sleep(wait); };
const text = () => evaluate('document.body.innerText');
const waitFor = async (expr, ms = 20000) => { for (let t = 0; t < ms; t += 200) { if (await evaluate(expr)) return true; await sleep(200); } return false; };
const click = (selector, txt = '', index = 0) => evaluate(`(() => { const els = [...document.querySelectorAll(${J(selector)})].filter(x => x.offsetParent !== null && x.innerText.trim().includes(${J(txt)})); const b = els[${index}]; if (!b) return false; b.click(); return true; })()`);
const shot = async (name) => { await sleep(700); const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(r.result.data, 'base64')); };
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
  console.log(`${ok ? 'PASS' : 'FAIL'} [${group}] ${name}${detail ? ' — ' + String(detail).slice(0, 400) : ''}`);
};

// ---- Tính lại độc lập từ dữ liệu gốc ----
const R = 6371000; const rad = (d) => (d * Math.PI) / 180;
const hv = (a, b) => { const h = Math.sin(rad(b[0] - a[0]) / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(rad(b[1] - a[1]) / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
const busMeters = (seg) => seg.path.slice(1).reduce((sum, p, i) => sum + hv(seg.path[i], p), 0);
// Segment gốc của API: xe buýt dùng path, đi bộ dùng distance_meters
function expectedFromRaw(segments) {
  let walk = 0; let bus = 0;
  for (const s of segments) { if (s.mode === 'bus') bus += busMeters(s); else walk += s.distance_meters; }
  return { walk, bus, total: walk + bus };
}
// Định dạng: < 1 km theo mét, ≥ 1 km theo km tối đa 1 chữ số thập phân; tổng ưu tiên km (từ 100 m)
function fmt(m, lang, preferKm = false) {
  const r = Math.round(m);
  if (r < 1000 && !(preferKm && r >= 100)) return `${new Intl.NumberFormat(lang).format(r)} m`;
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(m / 1000)} km`;
}
// Giá trị mong đợi theo đường phố: cùng cách chọn điểm gửi ORS như Frontend, distance theo mock ở trên
const polyM = (pts) => pts.slice(1).reduce((sum, p, i) => sum + hv(pts[i], p), 0);
function mockMeters(latlng) { return Math.round(polyM(latlng) * 1.37); }
function segPoints(s) {
  if (s.mode === 'bus' && Array.isArray(s.path) && s.path.length >= 2) return s.path;
  if (!s.from_coordinates || !s.to_coordinates) return null;
  const a = [s.from_coordinates.lat, s.from_coordinates.lng]; const b = [s.to_coordinates.lat, s.to_coordinates.lng];
  return Math.abs(a[0] - b[0]) < 1e-5 && Math.abs(a[1] - b[1]) < 1e-5 ? null : [a, b];
}
function expectedStreet(route, noDistance = false) {
  let walk = 0; let bus = 0; const seg = [];
  for (const s of route.segments) {
    if (s.mode === 'stop') { seg.push(null); continue; }
    const pts = segPoints(s); if (!pts) return null;
    const m = noDistance ? polyM(densify(pts)) : mockMeters(pts);
    if (s.mode === 'bus') bus += m; else walk += m;
    seg.push(m);
  }
  return { walk, bus, total: walk + bus, seg };
}
const routeKey = (dep, arr, lines) => `${dep.slice(0, 5)}|${arr.slice(0, 5)}|${lines.join('>')}`;

const P = {
  BK: { label: 'Đại học Bách khoa Hà Nội', fullName: 'Đại học Bách khoa Hà Nội', coords: { lat: 21.0064, lng: 105.8431 } },
  LANG: { label: 'Lancaster Luminaire, Đường Láng', fullName: 'Lancaster Luminaire', coords: { lat: 21.018, lng: 105.807 } },
  MID: { label: 'Điểm thử cách trạm ~400 m', fullName: 'Điểm thử', coords: { lat: 20.98, lng: 105.7805 } },
  TDN: { label: 'Phố Trần Đại Nghĩa', fullName: 'Phố Trần Đại Nghĩa', coords: { lat: 21.0067276, lng: 105.8450354 } },
  HK: { label: 'Phường Hoàn Kiếm', fullName: 'Phường Hoàn Kiếm', coords: { lat: 21.0288313, lng: 105.8525357 } },
  LBH: { label: 'Lăng Chủ tịch Hồ Chí Minh', fullName: 'Lăng Chủ tịch Hồ Chí Minh', coords: { lat: 21.0367831, lng: 105.8346888 } },
  LANG2: { label: 'Lancaster Luminaire', fullName: 'Lancaster Luminaire', coords: { lat: 21.0260255, lng: 105.7993013 } },
};

const stamp = Date.now();
const email = `test-distance-${stamp}@example.com`;
const reg = await (await fetch(API + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: J({ name: 'Người dùng thử quãng đường', email, password: 'Dist-' + stamp.toString(36) + 'x' }) })).json();
const userId = reg.user.id;

await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/ors/*' }, { urlPattern: '*/api/path/find*' }] });
await size(1400, 900);
await goto(BASE_URL + '/', 800);
const setLanguage = (lang) => evaluate(`localStorage.setItem('i18nextLng', ${J(lang)})`);
await evaluate(`localStorage.setItem('transit-auth', ${J(J({ user: reg.user, token: reg.token }))}); localStorage.setItem('transit-auth-refresh', ${J(reg.refreshToken)}); localStorage.setItem('has-visited-transit-smart', 'true');`);
await setLanguage('vi');

const settled = (lang = 'vi') => waitFor(`(document.querySelector('article') || document.querySelector('.bg-red-50')) && !document.body.innerText.includes(${J(LOCALES[lang].home.searching)})`, 25000);
// Đặt dữ liệu ở trang khác rồi mở trang chủ để tự tìm; trả về response gốc của lần tìm đó
const seedHome = async ({ from = P.BK, to = P.LANG, waypoints = [], time = '08:00', walkingMode = 'balanced' } = {}, lang = 'vi') => {
  await paceSearches();
  await goto(BASE_URL + '/lines', 900);
  await evaluate(`sessionStorage.setItem('home-map-search-state', ${J(J({ from, to, waypoints, routes: [], departureTime: time, walkingMode }))})`);
  const before = searchIds.length;
  await goto(BASE_URL + '/', 800);
  for (let t = 0; t < 25000 && searchIds.length === before; t += 100) await sleep(100);
  const reqId = searchIds[searchIds.length - 1];
  for (let t = 0; t < 25000 && !searchBodies.has(reqId); t += 100) await sleep(100);
  await settled(lang);
  await sleep(800);
  return searchBodies.get(reqId);
};
// Thông tin từng thẻ trong danh sách
const cardInfo = () => evaluate(`[...document.querySelectorAll('article')].map(a => ({
  distance: a.querySelector('[data-testid=total-distance]')?.textContent.trim() || null,
  source: a.querySelector('[data-testid=total-distance]')?.dataset.source || null,
  tooltip: a.querySelector('[data-testid=total-distance]')?.title || null,
  depart: (a.innerText.match(/(\\d{2}:\\d{2})\\D+(\\d{2}:\\d{2})/) || []).slice(1),
  lines: [...a.querySelectorAll('ul li span:first-child')].map(s => s.textContent.trim()).filter(x => !/^(Đi bộ|Walk|徒歩)$/.test(x) && !/^(Dừng|Stop|停)/.test(x)),
  height: Math.round(a.getBoundingClientRect().height),
  text: a.innerText,
}))`);
// Trang chi tiết: route trong history.state (react-router) và các giá trị hiển thị
const detailInfo = () => evaluate(`(() => {
  const q = (s) => document.querySelector(s)?.textContent.trim() || null;
  const cards = [...document.querySelectorAll('header .grid > div')].map(d => { const r = d.getBoundingClientRect(); return { top: Math.round(r.top), left: Math.round(r.left), title: d.querySelector('h3')?.textContent.trim() }; });
  return { total: q('[data-testid=total-distance]'), bus: q('[data-testid=bus-distance]'), walk: q('[data-testid=walk-distance]'),
    source: q('[data-testid=distance-source]'), dataSource: document.querySelector('[data-testid=total-distance]')?.dataset.source || null,
    segs: [...document.querySelectorAll('[data-testid=bus-segment-distance]')].map(s => s.textContent.trim()),
    cards, hScroll: document.documentElement.scrollWidth - innerWidth, body: document.body.innerText };
})()`);
const historyRoute = () => evaluate(`history.state?.usr?.route || null`);
// Tính từ route đã chuyển đổi mà trang đang hiển thị (segments có path và distance)
function expectedFromTransformed(route) {
  let walk = 0; let bus = 0;
  for (const s of route.segments) { if (s.mode === 'bus') bus += busMeters(s); else if (s.mode === 'walk') walk += s.distance; }
  return { walk, bus, total: walk + bus };
}
const near = (a, b) => Math.abs(a - b) < 0.5;

// ===== 1. A → B, ba phạm vi đi bộ =====
let G = 'A → B';
const rawByMode = {};
for (const mode of ['strict', 'balanced', 'flexible']) {
  currentStep = 'ab-' + mode;
  const raw = await seedHome({ walkingMode: mode });
  rawByMode[mode] = raw;
  const cards = await cardInfo();
  const expected = (raw?.routes || []).map((r) => ({ key: routeKey(r.details.departure_time, r.details.arrival_time, r.segments.filter((s) => s.mode === 'bus').map((s) => s.lineName)), text: fmt(expectedFromRaw(r.segments).total, 'vi', true) }));
  const matched = cards.map((c) => expected.find((e) => e.key === routeKey(c.depart[0] || '', c.depart[1] || '', c.lines))?.text === c.distance);
  check(G, `${mode}: mỗi thẻ hiển thị tổng quãng đường đúng với dữ liệu gốc của chính lộ trình đó`, cards.length > 0 && cards.length === expected.length && matched.every(Boolean),
    J({ cards: cards.map((c) => [c.depart.join('-'), c.lines.join('>'), c.distance]), expected }));
  check(G, `${mode}: không có thẻ nào ghi 0 km / 0 m`, cards.every((c) => c.distance && !/^0( |,|\.)?\s?(k?m)$/.test(c.distance) && c.distance !== '0 km' && c.distance !== '0 m'));
  if (mode === 'balanced') {
    await shot('list_ab_balanced');
    // Chiều cao thẻ khi tạm ẩn phần quãng đường (và dấu • đi kèm) so với khi hiển thị
    const heights = await evaluate(`[...document.querySelectorAll('article')].map(a => {
      const d = a.querySelector('[data-testid=total-distance]'); const dot = d.nextElementSibling;
      const withDistance = a.getBoundingClientRect().height;
      d.style.display = 'none'; dot.style.display = 'none';
      const without = a.getBoundingClientRect().height;
      d.style.display = ''; dot.style.display = '';
      return { withDistance: Math.round(withDistance), without: Math.round(without) };
    })`);
    check(G, 'Thẻ không cao thêm quá một dòng chữ (≤ 24 px) khi có quãng đường', heights.every((h) => h.withDistance - h.without <= 24), J(heights));
    const rows = await evaluate(`(() => { const a = document.querySelector('article'); const top = (el) => Math.round(el.getBoundingClientRect().top);
      const d = a.querySelector('[data-testid=total-distance]'); const dep = [...a.querySelectorAll('span')].find(s => s.textContent.startsWith('Đi lúc')); const cost = [...a.querySelectorAll('span')].find(s => s.textContent.startsWith('Giá vé'));
      return { dep: top(dep), dist: top(d), cost: top(cost) }; })()`);
    check(G, 'Dòng 1: giờ đi → giờ đến; dòng 2: quãng đường • giá vé (như ví dụ)', rows.dist > rows.dep && rows.dist === rows.cost && /Đi lúc \d{2}:\d{2} → Đến lúc \d{2}:\d{2}\s+[\d,]+ k?m\s*•\s*Giá vé/.test(cards[0].text.replace(/\n/g, ' ')), J(rows) + ' ' + cards[0].text.replace(/\n/g, ' | ').slice(0, 160));
  }
}
// Tổng = đi bộ + xe buýt, không phải đường chim bay từ điểm đi đến điểm đến
const straightAB = hv([P.BK.coords.lat, P.BK.coords.lng], [P.LANG.coords.lat, P.LANG.coords.lng]);
const balancedTotals = rawByMode.balanced.routes.map((r) => expectedFromRaw(r.segments).total);
check(G, `Tổng quãng đường khác đường chim bay A–B (${Math.round(straightAB)} m) và lớn hơn nó`, balancedTotals.every((t) => t > straightAB && Math.abs(t - straightAB) > 50), J(balancedTotals.map(Math.round)));
// Không cộng trùng: các đoạn nối tiếp nhau, điểm cuối đoạn trước trùng điểm đầu đoạn sau
const gaps = rawByMode.balanced.routes.flatMap((r) => r.segments.slice(1).map((s, i) => hv([r.segments[i].to_coordinates.lat, r.segments[i].to_coordinates.lng], [s.from_coordinates.lat, s.from_coordinates.lng])));
check(G, 'Các đoạn nối liền nhau (không chồng lấn, không cộng trùng tại điểm nối)', gaps.every((g) => g < 1), J(gaps.map((g) => g.toFixed(2))));

// ===== 2. Ba tiêu chí sắp xếp và đổi phương án =====
G = 'Sắp xếp';
currentStep = 'sort';
const baseCards = await cardInfo();
for (const sort of ['Ít đổi xe', 'Ít đi bộ', 'Nhanh nhất']) {
  await click('button', sort); await sleep(700);
  const cards = await cardInfo();
  const same = cards.length === baseCards.length && cards.every((c) => baseCards.some((b) => b.depart.join() === c.depart.join() && b.lines.join() === c.lines.join() && b.distance === c.distance));
  check(G, `Sắp xếp "${sort}": mỗi lộ trình giữ đúng quãng đường của nó`, same, J(cards.map((c) => [c.lines.join('>'), c.distance])));
}
check(G, 'Không có nút sắp xếp theo quãng đường', !(await evaluate(`[...document.querySelectorAll('button')].some(b => /quãng đường/i.test(b.innerText))`)));

// ===== 3. Trang chi tiết A → B, đổi phương án =====
G = 'Chi tiết A → B';
currentStep = 'detail-ab';
for (const [idx, label] of [[0, 'phương án 1'], [1, 'phương án 2']]) {
  await goto(BASE_URL + '/', 1500); await settled();
  const cards = await cardInfo();
  if (cards.length <= idx) { check(G, `${label}: có đủ phương án`, false, cards.length); continue; }
  await click('article button', 'Xem chi tiết', idx);
  await waitFor(`location.pathname === '/route-detail' && !!document.querySelector('[data-testid=total-distance]')`);
  await sleep(600);
  const route = await historyRoute();
  const exp = expectedFromTransformed(route);
  const d = await detailInfo();
  check(G, `${label}: tổng trên trang chi tiết = thẻ trong danh sách`, d.total === cards[idx].distance, `${d.total} / ${cards[idx].distance}`);
  check(G, `${label}: tổng, xe buýt, đi bộ đúng với dữ liệu`, d.total === fmt(exp.total, 'vi', true) && d.bus === `Quãng đường đi xe buýt: ${fmt(exp.bus, 'vi')}` && d.walk === `· ${fmt(exp.walk, 'vi')}`, J({ d: [d.total, d.bus, d.walk], exp: [exp.total, exp.bus, exp.walk].map(Math.round) }));
  const busSegs = route.segments.filter((s) => s.mode === 'bus');
  check(G, `${label}: mỗi chặng xe buýt ghi quãng đường, tổng các chặng = phần xe buýt`, d.segs.length === busSegs.length && d.segs.every((s, i) => s === `Quãng đường: ${fmt(busMeters(busSegs[i]), 'vi')}`) && near(busSegs.reduce((s, x) => s + busMeters(x), 0), exp.bus), J(d.segs));
  const walkSegs = route.segments.filter((s) => s.mode === 'walk');
  check(G, `${label}: đoạn đi bộ vẫn ghi khoảng cách và thời gian như cũ`, walkSegs.every((s) => d.body.includes(`· ${fmt(s.distance, 'vi')}`)) && d.body.includes('Khoảng'), J(walkSegs.map((s) => s.distance)));
  if (idx === 0) {
    check(G, '5 thẻ tổng quan theo đúng thứ tự', J(d.cards.map((c) => c.title)) === J(['Tổng thời gian hành trình', 'Tổng quãng đường', 'Giá vé ước tính', 'Chuyển tuyến', 'Đi bộ']), J(d.cards.map((c) => c.title)));
    check(G, 'Desktop 1400 px: 5 thẻ trên một hàng', new Set(d.cards.map((c) => c.top)).size === 1, J(d.cards));
    check(G, 'Có chú thích quãng đường là ước tính, không phải GPS', d.body.includes(LOCALES.vi.distance.note));
    await shot('detail_ab_desktop');
    for (const [w, h, cols, name] of [[820, 1180, 3, 'tablet'], [390, 844, 2, 'mobile']]) {
      await size(w, h, w < 500); await sleep(800);
      const r = await detailInfo();
      const tops = [...new Set(r.cards.map((c) => c.top))];
      check(G, `${name} ${w} px: lưới ${cols} cột, không cuộn ngang`, r.cards.filter((c) => c.top === tops[0]).length === cols && r.hScroll <= 0, J({ tops, hScroll: r.hScroll }));
      await shot(`detail_ab_${name}`);
    }
    await size(1400, 900); await sleep(500);
  }
}

// ===== 4. Nhiều điểm trung gian =====
G = 'Nhiều điểm';
const multiCases = [
  ['1 điểm trung gian (TDN → HK 15 → Lancaster)', [{ id: 1, place: P.HK, stopMinutes: 15 }]],
  ['2 điểm trung gian (TDN → HK 15 → Lăng 30 → Lancaster)', [{ id: 1, place: P.HK, stopMinutes: 15 }, { id: 2, place: P.LBH, stopMinutes: 30 }]],
  ['Đảo thứ tự (TDN → Lăng 30 → HK 15 → Lancaster)', [{ id: 1, place: P.LBH, stopMinutes: 30 }, { id: 2, place: P.HK, stopMinutes: 15 }]],
];
const multiTotals = [];
for (const [name, waypoints] of multiCases) {
  currentStep = 'multi-' + waypoints.length;
  const raw = await seedHome({ from: P.TDN, to: P.LANG2, waypoints, time: '11:21' });
  const cards = await cardInfo();
  if (!raw?.legs) { check(G, `${name}: có kết quả`, false, J(raw).slice(0, 200)); continue; }
  const perLeg = raw.legs.map((l) => expectedFromRaw(l.route.segments).total);
  const all = expectedFromRaw(raw.legs.flatMap((l) => l.route.segments));
  multiTotals.push(all.total);
  check(G, `${name}: tổng = cộng mọi chặng theo thứ tự (${perLeg.map(Math.round).join(' + ')} m)`, cards.length === 1 && cards[0].distance === fmt(all.total, 'vi', true) && near(perLeg.reduce((a, b) => a + b, 0), all.total), `${cards[0]?.distance} / ${fmt(all.total, 'vi', true)}`);
  // Thời gian dừng/chờ không làm tăng quãng đường: phần "dừng" không có toạ độ, chỉ các đoạn đi bộ/xe buýt được cộng
  const legEnds = raw.legs.slice(1).map((l, i) => hv([raw.legs[i].route.segments.at(-1).to_coordinates.lat, raw.legs[i].route.segments.at(-1).to_coordinates.lng], [l.route.segments[0].from_coordinates.lat, l.route.segments[0].from_coordinates.lng]));
  check(G, `${name}: chặng sau bắt đầu đúng tại điểm kết thúc chặng trước (không cộng trùng, không thêm đoạn dừng)`, legEnds.every((g) => g < 1), J(legEnds));
  if (waypoints.length === 2) {
    await click('article button', 'Xem chi tiết');
    await waitFor(`location.pathname === '/route-detail' && !!document.querySelector('[data-testid=total-distance]')`);
    await sleep(600);
    const route = await historyRoute();
    const exp = expectedFromTransformed(route);
    const d = await detailInfo();
    check(G, `${name}: trang chi tiết = thẻ, bỏ qua phần dừng ${route.segments.filter((s) => s.mode === 'stop').length} chỗ`, d.total === cards[0].distance && d.total === fmt(exp.total, 'vi', true) && near(exp.total, all.total), `${d.total} / ${cards[0].distance}`);
    if (waypoints[0].place === P.HK) await shot('detail_multistop_2_waypoints');
  }
}
check(G, 'Đảo thứ tự điểm trung gian: quãng đường được tính lại theo hành trình mới', multiTotals.length === 3 && Math.round(multiTotals[1]) !== Math.round(multiTotals[2]), J(multiTotals.map(Math.round)));

// ===== 5. Quãng đường theo đường phố (ORS giả lập): hiển thị trước theo điểm dừng, cập nhật khi ORS xong =====
G = 'ORS';
const sessionRoutes = () => evaluate(`JSON.parse(sessionStorage.getItem('home-map-search-state') || '{}').routes || []`);
const lineNames = (r) => r.segments.filter((s) => s.mode === 'bus').map((s) => s.lineName);
const routeOfCard = (card, routes) => routes.find((r) => routeKey(r.summary.departureTime || '', r.summary.arrivalTime || '', lineNames(r)) === routeKey(card.depart[0] || '', card.depart[1] || '', card.lines));
// Mỗi thẻ: theo đường phố thì phải đúng số của CHÍNH lộ trình đó; theo điểm dừng thì đúng số Haversine
const cardsConsistent = (cards, routes, noDistance = false) => cards.every((c) => {
  const r = routeOfCard(c, routes); if (!r) return false;
  if (c.source === 'street') { const e = expectedStreet(r, noDistance); return !!e && c.distance === fmt(e.total, 'vi', true); }
  return c.source === 'stops' && c.distance === fmt(expectedFromTransformed(r).total, 'vi', true);
});
const pointsKey = (pts) => pts.map((p) => p.join(',')).join(';');

currentStep = 'ors-street';
orsMode = 'ok'; orsDelayMs = 2500;
let reqBefore = orsRequests.length;
await seedHome({ walkingMode: 'balanced' });
const early = await cardInfo();
let routes = await sessionRoutes();
check(G, 'Trước khi ORS trả về (trễ 2,5 s): mọi thẻ đã hiện quãng đường theo điểm dừng', early.length >= 2 && early.every((c) => c.source === 'stops') && cardsConsistent(early, routes), J(early.map((c) => [c.distance, c.source])));
await waitFor(`document.querySelector('article [data-testid=total-distance]')?.dataset.source === 'street'`, 15000);
const street = await cardInfo();
const active = routeOfCard(street[0], routes);
const expActive = expectedStreet(active);
check(G, `ORS xong: thẻ đang hiển thị đổi sang theo đường phố (${street[0].distance}, trước đó ${early[0].distance}), đúng tổng ORS các đoạn`, street[0].source === 'street' && street[0].distance === fmt(expActive.total, 'vi', true) && street[0].distance !== early[0].distance, J({ card: street[0].distance, exp: Math.round(expActive.total) }));
check(G, 'Phương án chưa chọn vẫn theo điểm dừng (không gọi ORS cho nó)', street.slice(1).every((c) => c.source === 'stops') && cardsConsistent(street, routes), J(street.map((c) => [c.distance, c.source])));
check(G, 'Tooltip phân biệt nguồn: theo đường phố / theo điểm dừng', street[0].tooltip === 'Ước tính theo đường phố' && street[1].tooltip === 'Ước tính theo điểm dừng', J(street.map((c) => c.tooltip)));
check(G, 'Thẻ không cao thêm khi đổi nguồn quãng đường', street[0].height === early[0].height, `${early[0].height} → ${street[0].height}`);
let req = orsRequests.slice(reqBefore);
const activeKeys = active.segments.map(segPoints).filter(Boolean).map(pointsKey);
check(G, `Không có request ORS bổ sung: ${req.length} request = ${activeKeys.length} đoạn của phương án đang vẽ, không request nào cho phương án khác`, req.length === activeKeys.length && req.every((r) => activeKeys.includes(r.key)), J(req.map((r) => r.profile + ':' + r.points)));
await shot('list_street_distance');

// Trang chi tiết dùng lại bộ nhớ đệm của trình duyệt: không gửi lại request, cùng số với thẻ
currentStep = 'ors-detail-cache';
reqBefore = orsRequests.length;
await click('article button', 'Xem chi tiết');
await waitFor(`location.pathname === '/route-detail' && document.querySelector('[data-testid=total-distance]')?.dataset.source === 'street'`, 10000);
await sleep(500);
let d = await detailInfo();
let route = await historyRoute();
let exp = expectedStreet(route);
const busIdx = route.segments.map((s, i) => (s.mode === 'bus' ? i : -1)).filter((i) => i >= 0);
check(G, 'Chi tiết: cache ORS (0 request mới), tổng = thẻ, ghi "Ước tính theo đường phố"', orsRequests.length === reqBefore && d.total === street[0].distance && d.source === 'Ước tính theo đường phố', `${orsRequests.length - reqBefore} request · ${d.total} · ${d.source}`);
check(G, 'Chi tiết: xe buýt, đi bộ và từng chặng cùng nguồn đường phố; tổng = đi bộ + xe buýt', d.bus === `Quãng đường đi xe buýt: ${fmt(exp.bus, 'vi')}` && d.walk === `· ${fmt(exp.walk, 'vi')}` && J(d.segs) === J(busIdx.map((i) => `Quãng đường: ${fmt(exp.seg[i], 'vi')}`)) && near(exp.walk + exp.bus, exp.total), J({ bus: d.bus, walk: d.walk, segs: d.segs }));
check(G, 'Chú thích giải thích hai nguồn và phạm vi đi bộ vẫn theo đường chim bay', d.body.includes(LOCALES.vi.distance.note));
await shot('detail_street_distance');
// Quay lại danh sách trong cùng phiên: lấy ngay từ bộ nhớ đệm
reqBefore = orsRequests.length;
await evaluate('history.back()');
await waitFor(`location.pathname === '/' && document.querySelector('article [data-testid=total-distance]')?.dataset.source === 'street'`, 10000);
check(G, 'Quay lại danh sách: vẫn theo đường phố, không gửi lại request', orsRequests.length === reqBefore && (await cardInfo())[0].distance === street[0].distance);

// Chuyển nhanh giữa các phương án: không thẻ nào mang số ORS của lộ trình khác
currentStep = 'ors-switch';
orsDelayMs = 1200;
const samples = [];
for (const sort of ['Ít đi bộ', 'Nhanh nhất', 'Ít đi bộ', 'Nhanh nhất', 'Ít đi bộ']) {
  await click('button', sort);
  for (let t = 0; t < 3; t++) { samples.push(await cardInfo()); await sleep(80); }
}
for (let t = 0; t < 30; t++) { samples.push(await cardInfo()); if (samples.at(-1)[0].source === 'street') break; await sleep(150); }
routes = await sessionRoutes();
const badSample = samples.find((cards) => !cardsConsistent(cards, routes));
check(G, `Chuyển nhanh ${samples.length} lần lấy mẫu: mọi thẻ luôn đúng số của chính nó (không dùng nhầm ORS)`, !badSample, J(badSample?.map((c) => [c.lines.join('>'), c.distance, c.source])));
const last = samples.at(-1);
check(G, 'Sau khi chuyển: phương án đang hiển thị theo đường phố, các phương án khác theo điểm dừng', last[0].source === 'street' && last.slice(1).every((c) => c.source === 'stops'), J(last.map((c) => [c.lines.join('>'), c.distance, c.source])));

// Tìm hành trình mới (nhiều điểm), rồi đảo điểm trung gian: không giữ số ORS của hành trình cũ
currentStep = 'ors-multi';
orsDelayMs = 2000;
const multiStreet = [];
for (const [name, waypoints] of [['TDN → HK 15 → Lăng 30 → Lancaster', [{ id: 1, place: P.HK, stopMinutes: 15 }, { id: 2, place: P.LBH, stopMinutes: 30 }]], ['đảo thứ tự', [{ id: 1, place: P.LBH, stopMinutes: 30 }, { id: 2, place: P.HK, stopMinutes: 15 }]]]) {
  reqBefore = orsRequests.length;
  await seedHome({ from: P.TDN, to: P.LANG2, waypoints, time: '11:21' });
  const first = await cardInfo();
  routes = await sessionRoutes();
  const r = routes[0];
  check(G, `Nhiều điểm (${name}): ngay sau khi tìm là số theo điểm dừng của hành trình mới`, first.length === 1 && first[0].source === 'stops' && first[0].distance === fmt(expectedFromTransformed(r).total, 'vi', true), J(first.map((c) => [c.distance, c.source])));
  await waitFor(`document.querySelector('article [data-testid=total-distance]')?.dataset.source === 'street'`, 20000);
  const after = await cardInfo();
  const e = expectedStreet(r);
  multiStreet.push(after[0].distance);
  const keys = r.segments.map(segPoints).filter(Boolean).map(pointsKey);
  req = orsRequests.slice(reqBefore);
  check(G, `Nhiều điểm (${name}): theo đường phố = tổng ORS mọi đoạn của mọi chặng (bỏ phần dừng), ${req.length} request = ${keys.length} đoạn`, after[0].source === 'street' && after[0].distance === fmt(e.total, 'vi', true) && req.length === keys.length && req.every((x) => keys.includes(x.key)), J({ card: after[0].distance, exp: Math.round(e.total), req: req.length }));
}
check(G, 'Đảo điểm trung gian: quãng đường theo đường phố được tính lại', multiStreet.length === 2 && multiStreet[0] !== multiStreet[1], J(multiStreet));

// Thiếu một đoạn: đi bộ ORS_NO_ROUTE (đường nối thẳng), xe buýt thành công → giữ theo điểm dừng
currentStep = 'ors-walk-fail';
orsMode = 'walkFail'; orsDelayMs = 0;
await seedHome({ walkingMode: 'balanced' });
await waitFor(`document.body.innerText.includes('OpenRouteService') && document.body.innerText.includes('Đoạn nối thẳng')`, 15000);
await sleep(500);
let cards = await cardInfo();
routes = await sessionRoutes();
check(G, 'Thiếu ORS một đoạn (đi bộ dùng đường nối thẳng): không cộng một phần, giữ theo điểm dừng', cards[0].source === 'stops' && cardsConsistent(cards, routes) && (await text()).includes('Đoạn nối thẳng'), J(cards.map((c) => [c.distance, c.source])));

// Chỉ có hình dạng, không có distance → cộng độ dài polyline ORS
currentStep = 'ors-no-distance';
orsMode = 'okNoDistance';
await seedHome({ walkingMode: 'balanced' });
await waitFor(`document.querySelector('article [data-testid=total-distance]')?.dataset.source === 'street'`, 15000);
cards = await cardInfo();
routes = await sessionRoutes();
check(G, 'Response ORS không có distance: dùng độ dài polyline ORS', cards[0].source === 'street' && cardsConsistent(cards, routes, true), J(cards.map((c) => [c.distance, c.source])));

// ORS lỗi 503 (thiếu key): đường nối thẳng không bị coi là ORS
currentStep = 'ors-error';
orsMode = 'error';
await seedHome({ walkingMode: 'balanced' });
await waitFor(`document.body.innerText.includes('Đoạn nối thẳng')`, 15000);
await sleep(500);
cards = await cardInfo();
routes = await sessionRoutes();
check(G, 'ORS lỗi 503: đường nối thẳng không được tính là ORS, mọi thẻ theo điểm dừng như cũ', cards.every((c) => c.source === 'stops') && cardsConsistent(cards, routes) && !(await text()).includes('OpenRouteService'), J(cards.map((c) => [c.distance, c.source])));
orsMode = 'block';

// ===== 6. Không tìm được lộ trình =====
G = 'Không có lộ trình';
currentStep = 'no-route';
await seedHome({ from: P.MID, to: P.LANG, walkingMode: 'strict' });
const noRoute = await evaluate(`({ cards: document.querySelectorAll('article').length, err: !!document.querySelector('.bg-red-50'), dist: document.querySelectorAll('[data-testid=total-distance]').length, text: document.body.innerText })`);
check(G, 'Không có thẻ, không hiện quãng đường hay 0 km', noRoute.cards === 0 && noRoute.err && noRoute.dist === 0 && !/\b0 km\b/.test(noRoute.text), J({ cards: noRoute.cards, err: noRoute.err, dist: noRoute.dist }));
await shot('no_route_strict');

// ===== 7. Yêu thích =====
G = 'Yêu thích';
currentStep = 'favorite';
await seedHome({ walkingMode: 'balanced' });
const favCards = await cardInfo();
await click('article button', 'Xem chi tiết');
await waitFor(`location.pathname === '/route-detail' && !!document.querySelector('[data-testid=total-distance]')`);
await sleep(600);
const favDetail = await detailInfo();
await click('button', 'Lưu lộ trình');
await waitFor(`document.body.innerText.includes('Đã lưu')`, 8000);
await goto(BASE_URL + '/profile', 2000);
await waitFor(`!!document.querySelector('a[href^="/saved-route/"]')`);
await evaluate(`document.querySelector('a[href^="/saved-route/"]').click()`);
await waitFor(`location.pathname.startsWith('/saved-route/') && !!document.querySelector('[data-testid=total-distance]')`);
await sleep(1000);
const saved = await detailInfo();
check(G, 'Lưu rồi mở lại: tổng, xe buýt, đi bộ giống danh sách và trang chi tiết', saved.total === favDetail.total && saved.total === favCards[0].distance && saved.bus === favDetail.bus && saved.walk === favDetail.walk && J(saved.segs) === J(favDetail.segs), J({ saved: [saved.total, saved.bus, saved.walk], detail: [favDetail.total, favDetail.bus, favDetail.walk], card: favCards[0].distance }));
await shot('favorite_detail');
const savedRoute = await (await fetch(API + '/user/favorites', { headers: { Authorization: 'Bearer ' + reg.token } })).json();
const fav = savedRoute.favorites?.[0];
const favRoute = fav?.route || (await (await fetch(API + '/user/favorites/' + fav.id, { headers: { Authorization: 'Bearer ' + reg.token } })).json()).favorite?.route;
check(G, 'Không đổi cách lưu: route_data không có trường quãng đường mới', favRoute && !J(favRoute).includes('totalM') && !J(favRoute).includes('distance_km') && !J(favRoute).includes('street'));
check(G, 'Yêu thích khi ORS không khả dụng: ghi "Ước tính theo điểm dừng"', saved.source === 'Ước tính theo điểm dừng' && saved.dataSource === 'stops', saved.source);

// Trang yêu thích khi ORS hoạt động: tải lại trang (bộ nhớ đệm trình duyệt trống) → hỏi ORS rồi cập nhật theo đường phố, cùng số với trang chi tiết
currentStep = 'favorite-street';
orsMode = 'ok';
const favStreet = expectedStreet(favRoute);
const streetByLang = {};
for (const lang of ['vi', 'en', 'ja']) {
  await setLanguage(lang);
  await goto(BASE_URL + '/saved-route/' + fav.id, 1500);
  await waitFor(`document.querySelector('[data-testid=total-distance]')?.dataset.source === 'street'`, 15000);
  streetByLang[lang] = await detailInfo();
}
await setLanguage('vi');
const fs1 = streetByLang.vi;
check(G, 'Yêu thích theo đường phố: tổng, xe buýt, đi bộ đúng tổng ORS các đoạn', fs1.total === fmt(favStreet.total, 'vi', true) && fs1.bus === `Quãng đường đi xe buýt: ${fmt(favStreet.bus, 'vi')}` && fs1.walk === `· ${fmt(favStreet.walk, 'vi')}` && fs1.source === 'Ước tính theo đường phố', J({ total: fs1.total, bus: fs1.bus, walk: fs1.walk, exp: Math.round(favStreet.total) }));
await goto(BASE_URL + '/saved-route/' + fav.id, 1500);
await waitFor(`document.querySelector('[data-testid=total-distance]')?.dataset.source === 'street'`, 15000);
await shot('favorite_street_distance');
// Trang chi tiết của cùng lộ trình (mở từ danh sách) ra cùng số
await seedHome({ walkingMode: 'balanced' });
await waitFor(`document.querySelector('article [data-testid=total-distance]')?.dataset.source === 'street'`, 15000);
await click('article button', 'Xem chi tiết');
await waitFor(`location.pathname === '/route-detail' && document.querySelector('[data-testid=total-distance]')?.dataset.source === 'street'`, 10000);
const detailStreet = await detailInfo();
check(G, 'Danh sách, chi tiết và yêu thích cùng một số theo đường phố', detailStreet.total === fs1.total && detailStreet.bus === fs1.bus && detailStreet.walk === fs1.walk, J({ detail: detailStreet.total, favorite: fs1.total }));
for (const lang of ['en', 'ja']) {
  const L = LOCALES[lang].distance;
  check('Đa ngôn ngữ', `${lang}: nhãn "${L.sourceStreet}" và số ${fmt(favStreet.total, lang, true)}`, streetByLang[lang].source === L.sourceStreet && streetByLang[lang].total === fmt(favStreet.total, lang, true), J({ source: streetByLang[lang].source, total: streetByLang[lang].total }));
}
orsMode = 'block';

// Dữ liệu cũ: lộ trình thiếu toạ độ trạm (path) hoặc thiếu khoảng cách đi bộ
const legacyCases = [
  ['thiếu path của chặng xe buýt', (r) => ({ ...r, segments: r.segments.map(({ path: _p, ...s }) => s) })],
  ['thiếu khoảng cách một đoạn đi bộ', (r) => ({ ...r, segments: r.segments.map((s, i) => (s.mode === 'walk' && i === 0 ? { ...s, distance: undefined } : s)) })],
];
for (const [name, strip] of legacyCases) {
  const legacy = strip(favRoute);
  legacy.id = `route_legacy_${name.length}_${stamp}`;
  const res = await (await fetch(API + '/user/favorites', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + reg.token }, body: J({ routeId: legacy.id, route: legacy }) })).json();
  await goto(BASE_URL + '/saved-route/' + res.favorite.id, 2500);
  await waitFor(`!!document.querySelector('[data-testid=total-distance]')`);
  const d = await detailInfo();
  check(G, `Lộ trình cũ ${name}: mở bình thường, ghi "Chưa có dữ liệu quãng đường", không có 0 km`, d.total === 'Chưa có dữ liệu quãng đường' && !d.walk && !d.bus && !/\b0 km\b/.test(d.body) && J(d.cards.map((c) => c.title)) === J(['Tổng thời gian hành trình', 'Tổng quãng đường', 'Giá vé ước tính', 'Chuyển tuyến', 'Đi bộ']), J({ total: d.total, walk: d.walk, bus: d.bus }));
  if (name.startsWith('thiếu path')) await shot('favorite_legacy_no_distance');
}

// ===== 8. Đa ngôn ngữ =====
G = 'Đa ngôn ngữ';
currentStep = 'i18n';
await goto(BASE_URL + '/saved-route/' + fav.id, 2500);
for (const lang of ['en', 'ja', 'vi']) {
  await setLanguage(lang);
  await goto(BASE_URL + '/saved-route/' + fav.id, 2500);
  await waitFor(`!!document.querySelector('[data-testid=total-distance]')`);
  const d = await detailInfo();
  const L = LOCALES[lang].distance;
  const exp = expectedFromTransformed(favRoute);
  check(G, `${lang}: nhãn và định dạng số (${fmt(exp.total, lang, true)}), nguồn "${L.sourceStops}"`, d.source === L.sourceStops && d.cards.some((c) => c.title === L.total) && d.total === fmt(exp.total, lang, true) && d.bus === `${L.bus}: ${fmt(exp.bus, lang)}` && d.body.includes(L.note), J({ total: d.total, bus: d.bus, titles: d.cards.map((c) => c.title) }));
  if (lang !== 'vi') await shot(`favorite_detail_${lang}`);
}
await setLanguage('en');
await goto(BASE_URL + '/', 1800); await settled('en');
const enCards = await cardInfo();
check(G, 'en: thẻ danh sách dùng dấu chấm thập phân', enCards.length > 0 && enCards.every((c) => /^\d+(\.\d)? km$/.test(c.distance)), J(enCards.map((c) => c.distance)));
await shot('list_en');
await setLanguage('ja');
await goto(BASE_URL + '/', 1800); await settled('ja');
const jaCards = await cardInfo();
check(G, 'ja: thẻ danh sách hiển thị quãng đường', jaCards.length > 0 && jaCards.every((c) => /^\d+(\.\d)? km$/.test(c.distance)), J(jaCards.map((c) => c.distance)));
await setLanguage('vi');

// ===== 9. Danh sách ở tablet và mobile =====
G = 'Responsive';
currentStep = 'responsive';
for (const [w, h, name] of [[820, 1180, 'tablet'], [390, 844, 'mobile']]) {
  await size(w, h, w < 500);
  await goto(BASE_URL + '/', 1800); await settled();
  const r = await evaluate(`({ hScroll: document.documentElement.scrollWidth - innerWidth, d: [...document.querySelectorAll('article [data-testid=total-distance]')].map(e => e.textContent.trim()) })`);
  check(G, `${name} ${w} px: thẻ hiển thị quãng đường, không cuộn ngang`, r.d.length > 0 && r.d.every(Boolean) && r.hScroll <= 0, J(r));
  await evaluate(`document.querySelector('article')?.scrollIntoView({ block: 'center' })`);
  await shot(`list_${name}`);
}

// Tablet 820 × 1180 và mobile 390 × 844: cả hai nguồn quãng đường ở danh sách và trang chi tiết, không tràn chữ
const overflow = (scope) => evaluate(`(() => {
  const out = [];
  for (const box of document.querySelectorAll(${J(scope)})) {
    const b = box.getBoundingClientRect();
    for (const e of box.querySelectorAll('*')) {
      const r = e.getBoundingClientRect();
      if (r.width > 0 && (r.left < b.left - 0.5 || r.right > b.right + 0.5 || r.right > innerWidth + 0.5)) out.push((e.dataset.testid || e.tagName) + ':' + e.textContent.trim().slice(0, 30));
      if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible') out.push('cut:' + e.textContent.trim().slice(0, 30));
    }
  }
  return { out: out.slice(0, 5), hScroll: document.documentElement.scrollWidth - innerWidth };
})()`);
for (const [w, h, name] of [[820, 1180, 'tablet'], [390, 844, 'mobile']]) for (const [mode, source, labelKey] of [['block', 'stops', 'sourceStops'], ['ok', 'street', 'sourceStreet']]) {
  currentStep = name + '-' + source;
  orsMode = mode; orsDelayMs = 0;
  await size(w, h, w < 500);
  await seedHome({ walkingMode: 'balanced' });
  if (source === 'street') await waitFor(`document.querySelector('article [data-testid=total-distance]')?.dataset.source === 'street'`, 15000);
  const c = await cardInfo();
  const lo = await overflow('article');
  check(G, `${name} ${w} px, danh sách theo ${source === 'street' ? 'đường phố' : 'điểm dừng'}: thẻ đầu ${c[0]?.distance} (${c[0]?.source}), tooltip đúng, không tràn chữ`, c.length > 0 && c[0].source === source && c[0].tooltip === LOCALES.vi.distance[labelKey] && /^\d+(,\d)? km$/.test(c[0].distance) && lo.out.length === 0 && lo.hScroll <= 0, J({ c: c.map((x) => [x.distance, x.source, x.height]), lo }));
  await evaluate(`document.querySelector('article')?.scrollIntoView({ block: 'center' })`);
  await shot(`${name}_list_${source}`);
  await click('article button', 'Xem chi tiết');
  await waitFor(`location.pathname === '/route-detail' && document.querySelector('[data-testid=total-distance]')?.dataset.source === ${J(source)}`, 10000);
  await sleep(600);
  const d = await detailInfo();
  const ld = await overflow('header .grid > div');
  check(G, `${name} ${w} px, chi tiết theo ${source === 'street' ? 'đường phố' : 'điểm dừng'}: tổng ${d.total} = thẻ, chú thích "${d.source}", không tràn chữ`, d.dataSource === source && d.total === c[0].distance && d.source === LOCALES.vi.distance[labelKey] && ld.out.length === 0 && d.hScroll <= 0, J({ total: d.total, src: d.source, ld }));
  await evaluate(`document.querySelector('[data-testid=total-distance]')?.scrollIntoView({ block: 'center' })`);
  await shot(`${name}_detail_${source}`);
}
orsMode = 'block';
await size(1400, 900);

check('Console', 'Không có lỗi JavaScript', consoleErrors.length === 0, consoleErrors.join(' || '));
console.log(`Request ORS từ trình duyệt (đều chặn/giả lập, không tới ORS thật): ${orsRequests.length} (${J(orsRequests.reduce((a, r) => ({ ...a, [r.mode]: (a[r.mode] || 0) + 1 }), {}))})`);

// Dọn dẹp: yêu thích bị xoá theo ON DELETE CASCADE, xoá cả lịch sử Redis
try {
  dc('exec', '-T', 'postgres', 'sh', '-c', `psql -q -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "delete from users where id = '${userId}'"`);
  dc('exec', '-T', 'redis', 'redis-cli', 'del', `search_history:${userId}`);
} catch (e) { console.log('Không dọn được dữ liệu thử:', e.message); }

const pass = results.filter((r) => r.ok).length;
console.log(`\nTỔNG [distance_ui]: ${pass}/${results.length} PASS`);
ws.close(); chrome.kill(); process.exit(pass === results.length ? 0 : 1);
