import fs from 'node:fs';
import path from 'node:path';
import { API, ADMIN_EMAIL, ADMIN_PASSWORD, requireAdmin, outDir, dc } from '../lib/env.mjs';
requireAdmin();

const results = [];
const check = (group, name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} [${group}] ${name}${detail ? ' — ' + String(detail).slice(0, 400) : ''}`);
};

// Giới hạn tìm đường khi đã đăng nhập là 30 lần/phút: tự nghỉ để không bị 429
const searchTimes = [];
async function throttle() {
  const now = Date.now();
  while (searchTimes.length && now - searchTimes[0] > 61_000) searchTimes.shift();
  if (searchTimes.length >= 25) {
    await new Promise((r) => setTimeout(r, 61_000 - (now - searchTimes[0])));
    return throttle();
  }
  searchTimes.push(Date.now());
}
async function call(method, url, { token, body } = {}) {
  if (url.startsWith('/path/find')) await throttle();
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const r = await fetch(API + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let data = null;
  try { data = await r.json(); } catch {}
  return { status: r.status, data };
}

const LIMITS = { strict: 300, balanced: 500, flexible: 1000 };
const MODES = Object.keys(LIMITS);
const TRANSFER_LIMIT = 300;
const P = {
  BK: { lat: 21.0064, lng: 105.8431 },
  LANG: { lat: 21.018, lng: 105.807 },
  VNU: { lat: 21.0379, lng: 105.783 },
  HG: { lat: 21.0285, lng: 105.8542 },
  KM: { lat: 21.0313, lng: 105.8516 },
  GL: { lat: 21.048408, lng: 105.878335 },
  YN: { lat: 20.950059, lng: 105.747245 },
  TDN: { lat: 21.0067276, lng: 105.8450354 },
  HK: { lat: 21.0288313, lng: 105.8525357 },
  LBH: { lat: 21.0367831, lng: 105.8346888 },
  LANG2: { lat: 21.0260255, lng: 105.7993013 },
  MID: { lat: 20.98, lng: 105.7805 },
  FAR: { lat: 20.98, lng: 105.7985 },
};
const NAMES = {
  BK: 'ĐH Bách khoa', LANG: 'Lancaster Luminaire', VNU: 'ĐH Quốc gia', HG: 'Hồ Gươm', KM: 'Hàng Mã',
  GL: 'Bến xe Gia Lâm', YN: 'Bến xe Yên Nghĩa', TDN: 'Phố Trần Đại Nghĩa', HK: 'Phường Hoàn Kiếm',
  LBH: 'Lăng Bác', LANG2: 'Lancaster Luminaire (lịch sử)',
};

function walkKind(seg) {
  if (!seg.from_stop && !seg.to_stop) return 'direct';
  if (!seg.from_stop) return 'access';
  if (!seg.to_stop) return 'egress';
  return 'transfer';
}
function walkViolations(segments, limit) {
  const bad = [];
  for (const seg of segments.filter((s) => s.mode === 'walk')) {
    const kind = walkKind(seg);
    const max = kind === 'transfer' ? TRANSFER_LIMIT : limit;
    if (seg.distance_meters > max) bad.push(`${kind} ${seg.distance_meters}m > ${max}m`);
  }
  return bad;
}
const toMin = (sec) => Math.round(sec / 60);
function rowFor(details, segments) {
  const walks = segments.filter((s) => s.mode === 'walk').map((s) => s.distance_meters);
  return {
    departure: details.departure_time.slice(0, 5),
    arrival: details.arrival_time.slice(0, 5),
    total: toMin(details.total_time_sec),
    walking: details.walking_distance_m,
    longest: walks.length ? Math.max(...walks) : 0,
    transfers: details.transfers_count,
    fare: details.total_fare,
  };
}

const stamp = Date.now();
const email = `test-walk-${stamp}@example.com`;
const reg = await call('POST', '/auth/register', { body: { name: 'Người dùng thử phạm vi đi bộ', email, password: 'Walk-test-' + stamp.toString(36) } });
const token = reg.data?.token;
check('Chuẩn bị', 'Tạo tài khoản thử', reg.status === 201 && !!token, `HTTP ${reg.status}`);
const admin = await call('POST', '/auth/login', { body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });

const find = (from, to, extra = {}) => call('POST', '/path/find', { token, body: { from: P[from], to: P[to], time: '08:00', ...extra } });
const findMulti = (from, to, waypoints, extra = {}) => call('POST', '/path/find-multi', {
  token,
  body: {
    from: P[from], to: P[to], time: '11:21', fromLabel: NAMES[from], toLabel: NAMES[to],
    waypoints: waypoints.map(([key, stopMinutes]) => ({ coords: P[key], label: NAMES[key], stopMinutes })),
    ...extra,
  },
});

// ---- 1. A → B ở cả ba phạm vi ----
const table = [];
const pairs = [['BK', 'LANG'], ['BK', 'VNU'], ['BK', 'HG'], ['BK', 'KM'], ['HG', 'LANG'], ['GL', 'YN']];
for (const [a, b] of pairs) {
  const group = `A → B ${a}→${b}`;
  const byMode = {};
  for (const mode of MODES) {
    const r = await find(a, b, { walkingMode: mode });
    byMode[mode] = r;
    if (r.status !== 200) {
      check(group, `${mode}: kết quả hợp lệ (200 hoặc 404 có mã lỗi)`, r.status === 404 && !!r.data?.code, `HTTP ${r.status} ${r.data?.code}`);
      table.push({ journey: `${NAMES[a]} → ${NAMES[b]}`, mode, found: false, code: r.data?.code });
      continue;
    }
    check(group, `${mode}: phản hồi ghi đúng walking_mode và max_walk_m`, r.data.walking_mode === mode && r.data.max_walk_m === LIMITS[mode], `${r.data.walking_mode}/${r.data.max_walk_m}`);
    const bad = r.data.routes.flatMap((route) => walkViolations(route.segments, LIMITS[mode]));
    check(group, `${mode}: mọi đoạn đi bộ của ${r.data.routes.length} phương án ≤ ${LIMITS[mode]} m, chuyển tuyến ≤ 300 m`, bad.length === 0, bad.join('; '));
    const fastest = r.data.routes.find((route) => route.filters.includes('fastest')) || r.data.routes[0];
    table.push({ journey: `${NAMES[a]} → ${NAMES[b]}`, mode, found: true, options: r.data.routes.length, ...rowFor(fastest.details, fastest.segments) });
  }
  const none = await find(a, b);
  const same = JSON.stringify(none.data?.routes) === JSON.stringify(byMode.flexible.data?.routes);
  check(group, 'Không truyền walkingMode = flexible (kết quả giống hệt)', none.data?.walking_mode === 'flexible' && same, none.data?.walking_mode);
}

// ---- 2. Tham số không hợp lệ ----
const V = 'Tham số không hợp lệ';
for (const value of ['fast', 'STRICT', 500, ['strict'], { mode: 'strict' }, true]) {
  const r = await find('BK', 'LANG', { walkingMode: value });
  check(V, `/path/find walkingMode=${JSON.stringify(value)} → 400 INVALID_WALKING_MODE`, r.status === 400 && r.data?.code === 'INVALID_WALKING_MODE', `HTTP ${r.status} ${r.data?.code}`);
}
const badMulti = await findMulti('BK', 'LANG', [['HG', 0]], { walkingMode: 'walk' });
check(V, '/path/find-multi walkingMode="walk" → 400 INVALID_WALKING_MODE', badMulti.status === 400 && badMulti.data?.code === 'INVALID_WALKING_MODE', `HTTP ${badMulti.status} ${badMulti.data?.code}`);
const nullMode = await find('BK', 'LANG', { walkingMode: null });
check(V, 'walkingMode=null được hiểu là flexible', nullMode.status === 200 && nullMode.data.walking_mode === 'flexible', `HTTP ${nullMode.status} ${nullMode.data?.walking_mode}`);

// ---- 3. Không tìm được hành trình ----
const N = 'Không tìm được';
const expectNoStops = async (label, from, to, mode, code, suggested) => {
  const r = await find(from, to, { walkingMode: mode });
  check(N, `${label} ${mode} → 404 ${code}, bán kính ${LIMITS[mode]} m, gợi ý [${suggested}]`,
    r.status === 404 && r.data.code === code && r.data.params?.radius === LIMITS[mode]
      && JSON.stringify(r.data.suggested_modes) === JSON.stringify(suggested) && r.data.walking_mode === mode
      && r.data.message.includes(`${LIMITS[mode]} m`),
    `HTTP ${r.status} ${r.data?.code} radius=${r.data?.params?.radius} suggested=${JSON.stringify(r.data?.suggested_modes)} | ${r.data?.message}`);
};
await expectNoStops('Điểm đi cách trạm ~398 m:', 'MID', 'BK', 'strict', 'NO_STOPS_NEAR_ORIGIN', ['balanced', 'flexible']);
const midBalanced = await find('MID', 'BK', { walkingMode: 'balanced' });
check(N, 'Điểm đi cách trạm ~398 m: balanced tìm được', midBalanced.status === 200, `HTTP ${midBalanced.status} ${midBalanced.data?.code || ''}`);
await expectNoStops('Điểm đi cách trạm ~768 m:', 'FAR', 'BK', 'strict', 'NO_STOPS_NEAR_ORIGIN', ['balanced', 'flexible']);
await expectNoStops('Điểm đi cách trạm ~768 m:', 'FAR', 'BK', 'balanced', 'NO_STOPS_NEAR_ORIGIN', ['flexible']);
await expectNoStops('Điểm đến cách trạm ~768 m:', 'BK', 'FAR', 'balanced', 'NO_STOPS_NEAR_DESTINATION', ['flexible']);
const farFlexible = await find('FAR', 'BK', { walkingMode: 'flexible' });
check(N, 'Điểm đi cách trạm ~768 m: flexible tìm được và đoạn đầu ≤ 1.000 m', farFlexible.status === 200 && farFlexible.data.routes.every((route) => walkViolations(route.segments, 1000).length === 0), `HTTP ${farFlexible.status}`);
const lateStrict = await call('POST', '/path/find', { token, body: { from: P.BK, to: P.LANG, time: '23:30', walkingMode: 'strict' } });
check(N, 'Ngoài giờ hoạt động ở chế độ strict → không gợi ý nới phạm vi', lateStrict.status === 404 && lateStrict.data.code === 'OUTSIDE_SERVICE_HOURS' && Array.isArray(lateStrict.data.suggested_modes) && lateStrict.data.suggested_modes.length === 0, `${lateStrict.data?.code} ${JSON.stringify(lateStrict.data?.suggested_modes)}`);

// ---- 4. Đi bộ trực tiếp ----
const D = 'Đi bộ trực tiếp';
P.NEAR250 = { lat: 21.0064, lng: 105.8431 + 0.0024 };
P.NEAR400 = { lat: 21.0064, lng: 105.8431 + 0.00385 };
const directOnly = (r) => (r.data?.routes || []).find((route) => route.segments.length === 1 && route.segments[0].mode === 'walk');
for (const [target, mode, expected] of [['NEAR250', 'strict', true], ['NEAR400', 'strict', false], ['NEAR400', 'balanced', true], ['NEAR400', 'flexible', true]]) {
  const r = await find('BK', target, { walkingMode: mode });
  const walk = directOnly(r);
  check(D, `${target} ở ${mode}: ${expected ? 'có' : 'không có'} phương án đi bộ trực tiếp`, expected ? !!walk && walk.segments[0].distance_meters <= LIMITS[mode] : !walk, `HTTP ${r.status} ${walk ? walk.segments[0].distance_meters + ' m' : r.data?.code || 'không có'}`);
}

// ---- 5. Hành trình nhiều điểm ----
const M = 'Nhiều điểm';
const multiCases = [
  ['TDN→HK(15)→LBH(30)→LANG2', 'TDN', 'LANG2', [['HK', 15], ['LBH', 30]]],
  ['TDN→LBH(30)→HK(15)→LANG2', 'TDN', 'LANG2', [['LBH', 30], ['HK', 15]]],
  ['TDN→HK(15)→LANG2', 'TDN', 'LANG2', [['HK', 15]]],
];
const multiTable = [];
for (const [label, from, to, waypoints] of multiCases) {
  for (const mode of MODES) {
    const r = await findMulti(from, to, waypoints, { walkingMode: mode });
    if (r.status !== 200) {
      check(M, `${label} ${mode}: lỗi có chỉ rõ chặng`, r.status === 404 && !!r.data?.failed_leg, `HTTP ${r.status} ${r.data?.code} ${r.data?.message}`);
      multiTable.push({ journey: label, mode, found: false, code: r.data?.code, failedLeg: r.data?.failed_leg?.index });
      continue;
    }
    const segments = r.data.legs.flatMap((leg) => leg.route.segments);
    const bad = walkViolations(segments, LIMITS[mode]);
    check(M, `${label} ${mode}: ${r.data.legs.length} chặng, walking_mode đúng, mọi đoạn đi bộ ≤ ${LIMITS[mode]} m`, r.data.walking_mode === mode && r.data.max_walk_m === LIMITS[mode] && bad.length === 0, bad.join('; ') || `đến ${r.data.details.arrival_time}`);
    multiTable.push({ journey: label, mode, found: true, ...rowFor(r.data.details, segments) });
  }
}
const multiDefault = await findMulti('TDN', 'LANG2', [['HK', 15], ['LBH', 30]]);
const multiFlexible = await findMulti('TDN', 'LANG2', [['HK', 15], ['LBH', 30]], { walkingMode: 'flexible' });
check(M, 'Không truyền walkingMode = flexible (hành trình nhiều điểm giống hệt)', multiDefault.data?.walking_mode === 'flexible' && JSON.stringify(multiDefault.data?.legs) === JSON.stringify(multiFlexible.data?.legs));
const failLeg = await findMulti('BK', 'LANG', [['MID', 0]], { walkingMode: 'strict' });
check(M, 'Điểm trung gian cách trạm ~398 m ở strict → 404 chỉ rõ chặng 1 và gợi ý nới phạm vi',
  failLeg.status === 404 && failLeg.data.failed_leg?.index === 1 && failLeg.data.code === 'NO_STOPS_NEAR_DESTINATION'
    && failLeg.data.params?.radius === 300 && JSON.stringify(failLeg.data.suggested_modes) === '["balanced","flexible"]',
  `${failLeg.data?.code} chặng ${failLeg.data?.failed_leg?.index} | ${failLeg.data?.message}`);

// ---- 6. Lịch sử lưu phạm vi đi bộ ----
const S = 'Lịch sử';
const hist = await call('GET', '/user/history', { token });
const items = hist.data?.history || [];
check(S, 'Mỗi mục lịch sử mới đều có walkingMode hợp lệ', items.length > 0 && items.every((h) => MODES.includes(h.walkingMode)), JSON.stringify(items.map((h) => h.walkingMode)));
check(S, 'Lịch sử nhiều điểm lưu walkingMode cùng điểm trung gian', items.some((h) => h.waypoints?.length && MODES.includes(h.walkingMode)));

// ---- Dọn dẹp ----
const users = await call('GET', '/admin/users', { token: admin.data.token });
const me = users.data.users.find((u) => u.email === email);
const delUser = await call('DELETE', '/admin/users/' + me.id, { token: admin.data.token });
check('Dọn dẹp', 'Xoá tài khoản thử', delUser.status === 204 || delUser.status === 200, `HTTP ${delUser.status}`);
// Xoá người dùng không tự xoá lịch sử trong Redis: dọn lịch sử của tài khoản thử
dc('exec', '-T', 'redis', 'redis-cli', 'del', `search_history:${me.id}`);

const dir = outDir('walking_mode');
fs.writeFileSync(path.join(dir, 'comparison.json'), JSON.stringify({ ab: table, multi: multiTable }, null, 2));
console.log(`\nBảng so sánh: ${path.join(dir, 'comparison.json')}`);
console.log(`\nTỔNG: ${results.filter(Boolean).length}/${results.length} PASS`);
