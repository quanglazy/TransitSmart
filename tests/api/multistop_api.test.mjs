import { API, ADMIN_EMAIL, ADMIN_PASSWORD, requireAdmin } from '../lib/env.mjs';
requireAdmin();

const B = API;
const results = [];
const check = (group, name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} [${group}] ${name}${detail ? ' — ' + String(detail).slice(0, 400) : ''}`);
};
async function call(method, path, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const r = await fetch(B + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let data = null;
  try { data = await r.json(); } catch {}
  return { status: r.status, data };
}
const toSec = (t) => { const [h, m, s] = t.split(':').map(Number); return h * 3600 + m * 60 + s; };

const BK = { lat: 21.0064, lng: 105.8431 };
const LANG = { lat: 21.018, lng: 105.807 };
const HG = { lat: 21.0285, lng: 105.8542 };
const KM = { lat: 21.0313, lng: 105.8516 };
const NOWHERE = { lat: 20.5, lng: 105.0 };

const stamp = Date.now();
const email = `test-p5-${stamp}@example.com`;
const reg = await call('POST', '/auth/register', { body: { name: 'Người dùng P5', email, password: 'P5-test-' + stamp.toString(36) } });
const token = reg.data?.token;
check('Chuẩn bị', 'Tạo tài khoản thử', reg.status === 201 && !!token, `HTTP ${reg.status}`);
const admin = await call('POST', '/auth/login', { body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });

const multi = (body, auth = true) => call('POST', '/path/find-multi', { token: auth ? token : undefined, body });
const journey = (waypoints, time = '08:00', from = BK, to = LANG) =>
  multi({ from, to, waypoints, time, fromLabel: 'ĐH Bách khoa', toLabel: 'Đường Láng' });

function verifyJourney(group, r, expectedStops) {
  const j = r.data;
  check(group, 'HTTP 200 và đủ số chặng', r.status === 200 && j.legs?.length === expectedStops.length + 1, `HTTP ${r.status} ${r.data?.message || ''} legs=${j?.legs?.length}`);
  if (r.status !== 200) return null;
  let timingOk = true;
  const lines = [];
  j.legs.forEach((leg, i) => {
    const d = leg.route.details;
    lines.push(`C${leg.index} ${leg.from.label}→${leg.to.label} yc ${leg.requested_time} đi ${d.departure_time} đến ${d.arrival_time}`);
    if (i > 0) {
      const prev = j.legs[i - 1].route.details;
      if (toSec(leg.requested_time) !== prev.arrival_sec + expectedStops[i - 1] * 60) timingOk = false;
      if (toSec(d.departure_time) < toSec(leg.requested_time)) timingOk = false;
    }
  });
  check(group, 'Giờ bắt đầu chặng sau = giờ đến thực tế chặng trước + thời gian dừng', timingOk, lines.join(' | '));
  const d = j.details;
  const parts = d.walking_time_sec + d.transit_time_sec + d.waiting_time_sec + d.stop_time_sec;
  check(group, 'Tổng thời gian = đi bộ + trên xe + chờ + dừng (giây gốc)', parts === d.total_time_sec && d.total_time_sec === d.arrival_sec - toSec(d.departure_time), `${d.walking_time_sec}+${d.transit_time_sec}+${d.waiting_time_sec}+${d.stop_time_sec}=${parts} / ${d.total_time_sec}`);
  check(group, 'Thời gian dừng tổng hợp đúng', d.stop_time_sec === expectedStops.reduce((a, b) => a + b, 0) * 60, `${d.stop_time_sec}s`);
  const fare = j.legs.reduce((s, l) => s + l.route.details.total_fare, 0);
  const transfers = j.legs.reduce((s, l) => s + l.route.details.transfers_count, 0);
  check(group, 'Giá vé và số lần chuyển = tổng các chặng', d.total_fare === fare && d.transfers_count === transfers, `vé ${d.total_fare}, chuyển ${d.transfers_count}`);
  check(group, 'Mỗi chặng có route_id và lộ trình', j.legs.every((l) => l.route.route_id && l.route.segments.length > 0));
  return j;
}

// ---- A → B như trước ----
const A = 'A → B';
const ab = await call('POST', '/path/find', { token, body: { from: BK, to: LANG, time: '08:00' } });
check(A, '/api/path/find vẫn trả kết quả như cũ', ab.status === 200 && ab.data.routes?.[0]?.details?.departure_time === '08:03:54' && ab.data.routes[0].details.arrival_time === '08:29:14', `HTTP ${ab.status} ${ab.data?.routes?.[0]?.details?.departure_time} → ${ab.data?.routes?.[0]?.details?.arrival_time}`);

// ---- 1 điểm trung gian, dừng 0 / 15 / 30 ----
for (const minutes of [0, 15, 30]) {
  verifyJourney(`1 điểm, dừng ${minutes}p`, await journey([{ coords: HG, label: 'Hồ Gươm', stopMinutes: minutes }]), [minutes]);
}

// ---- 2 điểm trung gian + đổi thứ tự ----
const two = verifyJourney('2 điểm', await journey([{ coords: HG, label: 'Hồ Gươm', stopMinutes: 15 }, { coords: KM, label: 'Hàng Mã', stopMinutes: 0 }]), [15, 0]);
const swapped = verifyJourney('2 điểm (đổi thứ tự)', await journey([{ coords: KM, label: 'Hàng Mã', stopMinutes: 0 }, { coords: HG, label: 'Hồ Gươm', stopMinutes: 15 }]), [0, 15]);
if (two) {
  const leg2 = two.legs[1];
  const direct = await call('POST', '/path/find', { token, body: { from: leg2.from.coords, to: leg2.to.coords, time: leg2.requested_time } });
  const best = Math.min(...direct.data.routes.map((r) => r.details.arrival_sec));
  check('2 điểm', 'Chặng 2 chọn phương án đến sớm nhất (so với API A → B cùng giờ)', leg2.route.details.arrival_sec === best, leg2.route.details.arrival_time + ' / sớm nhất ' + best);
}
if (two && swapped) {
  check('2 điểm (đổi thứ tự)', 'Thứ tự chặng theo đúng thứ tự người dùng chọn', two.legs.map((l) => l.to.label).join('>') === 'Hồ Gươm>Hàng Mã>Đường Láng' && swapped.legs.map((l) => l.to.label).join('>') === 'Hàng Mã>Hồ Gươm>Đường Láng');
}

// ---- Một chặng không tìm được ----
const F = 'Chặng lỗi';
const f1 = await journey([{ coords: NOWHERE, label: 'Ngoài vùng phủ', stopMinutes: 0 }]);
check(F, 'Điểm trung gian ngoài vùng phủ → 404 chỉ rõ chặng 1, không có hành trình', f1.status === 404 && f1.data.failed_leg?.index === 1 && !f1.data.legs, `${f1.data?.code} ${f1.data?.message}`);
const f2 = await journey([{ coords: HG, label: 'Hồ Gươm', stopMinutes: 0 }], '08:00', BK, NOWHERE);
check(F, 'Điểm đến ngoài vùng phủ → 404 chỉ rõ chặng 2', f2.status === 404 && f2.data.failed_leg?.index === 2 && f2.data.failed_leg.from === 'Hồ Gươm' && !f2.data.legs, `${f2.data?.code} ${f2.data?.message}`);

// ---- Vượt giờ hoạt động ----
const H = 'Giờ hoạt động';
const early = await journey([{ coords: HG, label: 'Hồ Gươm', stopMinutes: 0 }], '19:30');
check(H, 'Lúc 19:30, không dừng → tìm được', early.status === 200, early.data?.details ? early.data.details.departure_time + ' → ' + early.data.details.arrival_time : early.data?.message);
const missed = await journey([{ coords: HG, label: 'Hồ Gươm', stopMinutes: 30 }], '19:30');
check(H, 'Lúc 19:30, dừng 30p làm lỡ chuyến cuối của chặng 2 → 404 chỉ rõ chặng 2', missed.status === 404 && missed.data.failed_leg?.index === 2 && !missed.data.legs, missed.data?.code + ' ' + missed.data?.message);
const late = await journey([{ coords: HG, label: 'Hồ Gươm', stopMinutes: 30 }], '20:30');
check(H, 'Lúc 20:30, dừng 30p làm chặng 2 vượt giờ chạy → 404 OUTSIDE_SERVICE_HOURS ở chặng 2', late.status === 404 && late.data.code === 'OUTSIDE_SERVICE_HOURS' && late.data.failed_leg?.index === 2 && !late.data.legs, `${late.data?.code} chặng ${late.data?.failed_leg?.index}: ${late.data?.message}`);
const tooLate = await journey([{ coords: HG, label: 'Hồ Gươm', stopMinutes: 0 }], '23:00');
check(H, 'Xuất phát sau giờ chạy → 404 ở chặng 1', tooLate.status === 404 && tooLate.data.failed_leg?.index === 1, `${tooLate.data?.code}`);

// ---- Kiểm tra dữ liệu đầu vào ----
const V = 'Dữ liệu đầu vào';
const bad = async (name, body, code) => {
  const r = await multi(body);
  check(V, name, r.status === 400 && r.data.code === code, `HTTP ${r.status} ${r.data?.code}`);
};
await bad('Thiếu điểm trung gian → 400', { from: BK, to: LANG, waypoints: [], time: '08:00' }, 'INVALID_WAYPOINTS');
await bad('3 điểm trung gian → 400', { from: BK, to: LANG, waypoints: [{ coords: HG }, { coords: KM }, { coords: HG }], time: '08:00' }, 'INVALID_WAYPOINTS');
await bad('Toạ độ điểm trung gian sai → 400', { from: BK, to: LANG, waypoints: [{ coords: { lat: 999, lng: 105 } }], time: '08:00' }, 'INVALID_WAYPOINT');
await bad('Thiếu toạ độ điểm trung gian → 400', { from: BK, to: LANG, waypoints: [{ label: 'x' }], time: '08:00' }, 'INVALID_WAYPOINT');
await bad('Thời gian dừng 20 phút → 400', { from: BK, to: LANG, waypoints: [{ coords: HG, stopMinutes: 20 }], time: '08:00' }, 'INVALID_STOP_MINUTES');
await bad('Thiếu điểm đi → 400', { to: LANG, waypoints: [{ coords: HG }], time: '08:00' }, 'INVALID_COORDINATES');
await bad('Giờ sai định dạng → 400', { from: BK, to: LANG, waypoints: [{ coords: HG }], time: '25:99' }, 'INVALID_TIME');

// ---- Lịch sử và yêu thích ----
const S = 'Lịch sử & yêu thích';
const hist = await call('GET', '/user/history', { token });
const multiHist = hist.data?.history?.find((h) => h.waypoints?.length === 2);
check(S, 'Lịch sử lưu cả điểm trung gian và thời gian dừng', !!multiHist && multiHist.waypoints[0].label && typeof multiHist.waypoints[0].stopMinutes === 'number', JSON.stringify(multiHist?.waypoints || hist.data).slice(0, 200));
const guest = await multi({ from: BK, to: LANG, waypoints: [{ coords: HG, label: 'Hồ Gươm', stopMinutes: 0 }], time: '08:00' }, false);
check(S, 'Khách (không đăng nhập) vẫn tìm được hành trình', guest.status === 200, `HTTP ${guest.status}`);
if (two) {
  const fav = await call('POST', '/user/favorites', { token, body: { routeId: two.journey_id, route: { id: two.journey_id, title: 'A → C → D → B', isMultiStop: true, from: { name: 'ĐH Bách khoa' }, to: { name: 'Đường Láng' }, summary: { totalDuration: 1, totalCost: two.details.total_fare } } } });
  check(S, 'Lưu hành trình nhiều điểm vào yêu thích (không đổi schema)', fav.status === 201, `HTTP ${fav.status}`);
  const del = fav.data?.favorite?.id && await call('DELETE', '/user/favorites/' + fav.data.favorite.id, { token });
  check(S, 'Xoá hành trình yêu thích', del && (del.status === 200 || del.status === 204), `HTTP ${del?.status}`);
}

// ---- Dọn dẹp ----
const users = await call('GET', '/admin/users', { token: admin.data.token });
const me = users.data.users.find((u) => u.email === email);
const delUser = await call('DELETE', '/admin/users/' + me.id, { token: admin.data.token });
check('Dọn dẹp', 'Xoá tài khoản thử', delUser.status === 204 || delUser.status === 200, `HTTP ${delUser.status}`);

console.log(`\nTỔNG: ${results.filter(Boolean).length}/${results.length} PASS`);
