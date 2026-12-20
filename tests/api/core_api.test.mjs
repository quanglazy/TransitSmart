import fs from 'node:fs';

import path from 'node:path';
import { BASE_URL, API, PROJECT_DIR, dc, avatarFiles, avatarExists, outDir, ADMIN_EMAIL, ADMIN_PASSWORD, requireAdmin, createBystander, createTempAdmin, TEST_PNG } from '../lib/env.mjs';
requireAdmin();

const B = API;
const FRONT = BASE_URL;
import { execFileSync } from 'node:child_process';
const routingHealth = async () => JSON.parse(dc('exec', '-T', 'routing', 'python', '-c', "import urllib.request;print(urllib.request.urlopen('http://127.0.0.1:8000/health').read().decode())"));
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, path, { token, body, form, base = B } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(base + path, { method, headers, body: payload });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}
function check(group, name, ok, detail = '') {
  results.push({ group, name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} [${group}] ${name}${detail ? ' — ' + detail : ''}`);
}
const expect = async (group, name, promise, status, extra) => {
  const r = await promise;
  const okStatus = Array.isArray(status) ? status.includes(r.status) : r.status === status;
  let ok = okStatus, note = `HTTP ${r.status}`;
  if (okStatus && extra) { const e = extra(r); ok = e === true || (e && e.ok); if (e && e.note) note += ' ' + e.note; }
  if (!ok && r.data?.message) note += ` (${r.data.message})`;
  check(group, name, ok, note);
  return r;
};

const stamp = Date.now();
const testEmail = `test-p4-${stamp}@example.com`;
const testPw = 'TestP4-' + stamp.toString(36);

// ---------- Auth ----------
const G = 'Xác thực';
await expect(G, 'Đăng ký tài khoản mới', call('POST', '/auth/register', { body: { name: 'Test P4', email: testEmail, password: testPw } }), 201);
await expect(G, 'Đăng ký trùng email → 409', call('POST', '/auth/register', { body: { name: 'x', email: testEmail, password: testPw } }), 409);
await expect(G, 'Mật khẩu < 6 ký tự → 400', call('POST', '/auth/register', { body: { name: 'x', email: `a${stamp}@example.com`, password: '123' } }), 400);
await expect(G, 'Email thiếu @ → 400', call('POST', '/auth/register', { body: { name: 'x', email: 'khong-hop-le', password: testPw } }), 400);
await expect(G, 'Đăng nhập sai mật khẩu → 401', call('POST', '/auth/login', { body: { email: testEmail, password: 'sai-mat-khau' } }), 401);
const login = await expect(G, 'Đăng nhập đúng', call('POST', '/auth/login', { body: { email: testEmail, password: testPw } }), 200, (r) => ({ ok: !!r.data.token && !!r.data.refreshToken && r.data.user?.role === 'user', note: 'role=' + r.data.user?.role }));
let userToken = login.data.token;
let userRefresh = login.data.refreshToken;
const userId = login.data.user?.id;
const adminLogin = await expect(G, 'Đăng nhập admin', call('POST', '/auth/login', { body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } }), 200, (r) => r.data.user?.role === 'admin');
const adminToken = adminLogin.data.token;
const adminId = adminLogin.data.user?.id;
// Người dùng khác có ảnh đại diện thử nghiệm do bộ test tự tạo (không dựa vào ảnh của người dùng thật)
const bystander = await createBystander(API, 'p4-other');
check(G, 'Tạo người dùng khác kèm ảnh đại diện thử nghiệm', !!bystander.id && avatarExists(bystander.avatarUrl), bystander.avatarUrl);
const FE_AVATAR_DIR = path.join(PROJECT_DIR, 'TransitSmart_Frontend', 'public', 'assets', 'avatar');
const feAvatarCount = () => (fs.existsSync(FE_AVATAR_DIR) ? fs.readdirSync(FE_AVATAR_DIR).length : 0);
const feAvatarBefore = feAvatarCount();
await expect(G, '/auth/me có token', call('GET', '/auth/me', { token: userToken }), 200, (r) => r.data.email === testEmail);
await expect(G, '/auth/me không có token → 401', call('GET', '/auth/me'), 401);
await expect(G, '/auth/me token giả → 401', call('GET', '/auth/me', { token: 'abc.def.ghi' }), 401);
const refreshed = await expect(G, 'Refresh token → token mới', call('POST', '/auth/refresh', { body: { refreshToken: userRefresh } }), 200, (r) => !!r.data.token && r.data.refreshToken !== userRefresh);
await expect(G, 'Dùng lại refresh token cũ (đã xoay vòng) → 401', call('POST', '/auth/refresh', { body: { refreshToken: userRefresh } }), 401);
userToken = refreshed.data.token; userRefresh = refreshed.data.refreshToken;
await expect(G, 'Access token mới dùng được', call('GET', '/user/profile', { token: userToken }), 200);

// ---------- Phân quyền (B10) ----------
const P = 'Phân quyền';
const fakeUuid = '00000000-0000-4000-8000-000000000000';
const writeEndpoints = [
  ['POST', '/stop', { id: 'TEST_P4_X', name: 'x', lat: 21, lng: 105 }],
  ['PUT', '/stop/TEST_P4_NONE', { name: 'x', lat: 21, lng: 105 }],
  ['DELETE', '/stop/TEST_P4_NONE'],
  ['POST', '/bus-lines', { id: 'TEST_P4_X', long_name: 'x' }],
  ['PUT', '/bus-lines/TEST_P4_NONE', { long_name: 'x' }],
  ['DELETE', '/bus-lines/TEST_P4_NONE'],
  ['POST', '/reload'],
  ['GET', '/admin/stats'],
  ['GET', '/admin/users'],
  ['DELETE', '/admin/users/' + fakeUuid],
];
for (const [m, p, body] of writeEndpoints) {
  await expect(P, `Khách: ${m} ${p} → 401`, call(m, p, { body }), 401);
  await expect(P, `User: ${m} ${p} → 403`, call(m, p, { body, token: userToken }), 403);
}
await expect(P, 'Không có bản ghi TEST_P4_X nào được tạo bởi khách/user', call('GET', '/stop/TEST_P4_X'), 404);
await expect(P, 'Đọc công khai: GET /stop vẫn mở', call('GET', '/stop?limit=1'), 200);
await expect(P, 'Đọc công khai: GET /bus-lines/search vẫn mở', call('GET', '/bus-lines/search?q=01'), 200);

// ---------- Admin CRUD điểm dừng (B6) ----------
const S = 'Admin điểm dừng';
const sid = 'TEST_P4_STOP';
const stopsBefore = (await routingHealth()).data.stops;
await expect(S, 'Tạo điểm dừng', call('POST', '/stop', { token: adminToken, body: { id: sid, name: 'Điểm thử P4', lat: 21.01, lng: 105.81, type: 'bus' } }), 201);
await sleep(3000);
const stopsAfter = (await routingHealth()).data.stops;
check(S, 'Reload: FastAPI tự nạp lại dữ liệu sau khi tạo điểm dừng', stopsAfter === stopsBefore + 1, stopsBefore + ' → ' + stopsAfter);
await expect(S, 'Reload: cache Backend nhận điểm dừng mới (walking-route tìm thấy)', call('GET', '/route/walking-route/' + sid + '?originLat=21.0&originLng=105.8'), 200);
await expect(S, 'Tạo trùng mã → 409', call('POST', '/stop', { token: adminToken, body: { id: sid, name: 'x', lat: 21, lng: 105 } }), 409);
await expect(S, 'Thiếu tên → 400', call('POST', '/stop', { token: adminToken, body: { id: 'TEST_P4_Y', lat: 21, lng: 105 } }), 400);
await expect(S, 'Sửa điểm dừng (form cũ có gửi address) → 200', call('PUT', `/stop/${sid}`, { token: adminToken, body: { id: sid, name: 'Điểm thử P4 (sửa)', lat: '21.02', lng: '105.82', type: 'bus', address: 'cũ' } }), 200, (r) => r.data.name === 'Điểm thử P4 (sửa)' && r.data.lat === 21.02);
await expect(S, 'Sửa với toạ độ sai → 400', call('PUT', `/stop/${sid}`, { token: adminToken, body: { name: 'x', lat: 'abc', lng: 105 } }), 400);
await expect(S, 'Sửa với loại "station" → 400', call('PUT', `/stop/${sid}`, { token: adminToken, body: { name: 'x', lat: 21, lng: 105, type: 'station' } }), 400);
await expect(S, 'Sửa điểm dừng không tồn tại → 404', call('PUT', '/stop/TEST_P4_NONE', { token: adminToken, body: { name: 'x', lat: 21, lng: 105 } }), 404);
await expect(S, 'Xoá điểm dừng', call('DELETE', `/stop/${sid}`, { token: adminToken }), 200);
await sleep(3000);
const stopsEnd = (await routingHealth()).data.stops;
check(S, 'Reload: FastAPI nạp lại sau khi xoá điểm dừng', stopsEnd === stopsBefore, stopsBefore + ' → ' + stopsEnd);
await expect(S, 'Reload: cache Backend không còn điểm dừng đã xoá', call('GET', '/route/walking-route/' + sid + '?originLat=21.0&originLng=105.8'), 404);
await expect(S, 'Xoá lại → 404', call('DELETE', `/stop/${sid}`, { token: adminToken }), 404);

// ---------- Admin CRUD tuyến (B7) ----------
const R = 'Admin tuyến';
const rid = 'TEST_P4_R';
await expect(R, 'Tạo tuyến', call('POST', '/bus-lines', { token: adminToken, body: { id: rid, long_name: 'Tuyến thử P4', short_name: 'P4', type: 'bus', fare: 7000, forward_direction: true } }), 201);
const found = await expect(R, 'Tìm thấy tuyến vừa tạo, có sampleId và các trường thật', call('GET', '/bus-lines/search?q=' + encodeURIComponent('Tuyến thử P4')), 200, (r) => r.data[0]?.sampleId === rid && r.data[0]?.short_name === 'P4' && r.data[0]?.fare === 7000);
await expect(R, 'Sửa tuyến theo sampleId (như form) → 200', call('PUT', `/bus-lines/${found.data[0]?.sampleId}`, { token: adminToken, body: { id: rid, long_name: 'Tuyến thử P4 (sửa)', short_name: 'P4', type: 'bus', fare: 8000, forward_direction: true } }), 200, (r) => r.data.long_name === 'Tuyến thử P4 (sửa)' && r.data.fare === 8000);
await expect(R, 'Sửa giá vé âm → 400', call('PUT', `/bus-lines/${rid}`, { token: adminToken, body: { long_name: 'x', fare: -1 } }), 400);
await expect(R, 'Sửa loại "minibus" → 400', call('PUT', `/bus-lines/${rid}`, { token: adminToken, body: { long_name: 'x', type: 'minibus' } }), 400);
await expect(R, 'Sửa tuyến không tồn tại → 404', call('PUT', '/bus-lines/TEST_P4_NONE', { token: adminToken, body: { long_name: 'x' } }), 404);
await expect(R, 'Gọi PUT /bus-lines/undefined (lỗi cũ) → 404, không 500', call('PUT', '/bus-lines/undefined', { token: adminToken, body: { long_name: 'x' } }), 404);
await expect(R, 'Xoá tuyến', call('DELETE', `/bus-lines/${rid}`, { token: adminToken }), 200);
await expect(R, 'Xoá lại → 404', call('DELETE', `/bus-lines/${rid}`, { token: adminToken }), 404);

// ---------- Admin khác (B15) ----------
const A = 'Admin';
await expect(A, 'Thống kê: số tuyến = 112 (đếm theo tuyến, không theo chiều)', call('GET', '/admin/stats', { token: adminToken }), 200, (r) => ({ ok: r.data.totalRoutes === 112 && r.data.totalStops === 7705, note: JSON.stringify(r.data) }));
await expect(A, 'Danh sách người dùng có savedRoutesCount + historyCount', call('GET', '/admin/users', { token: adminToken }), 200, (r) => r.data.users.every((u) => 'savedRoutesCount' in u && 'historyCount' in u));
const tmpCred = createTempAdmin();
const tmpAdmin = await call('POST', '/auth/login', { body: { email: tmpCred.email, password: tmpCred.password } });
await expect(A, 'Admin tạm tự xoá chính mình → 400', call('DELETE', '/admin/users/' + tmpAdmin.data.user?.id, { token: tmpAdmin.data.token }), 400);
await expect(A, 'Admin chính xoá admin tạm → 204', call('DELETE', '/admin/users/' + tmpAdmin.data.user?.id, { token: adminToken }), 204);
await expect(A, 'Xoá người dùng với id sai định dạng → 404 (không 500)', call('DELETE', '/admin/users/khong-phai-uuid', { token: adminToken }), 404);
await expect(A, 'POST /api/reload với admin → 200', call('POST', '/reload', { token: adminToken }), 200);

// ---------- Tra cứu (B4, B9) ----------
const T = 'Tra cứu';
await expect(T, 'Lịch chạy tuyến 01_1 trả HH:MM:SS, chuyến đầu 06:30:00 (B4)', call('GET', '/bus-lines/schedule?routeId=01_1'), 200, (r) => ({ ok: r.data[0]?.start_time === '06:30:00' && r.data.every((x, i, a) => i === 0 || a[i - 1].start_time <= x.start_time), note: `đầu ${r.data[0]?.start_time}, cuối ${r.data.at(-1)?.start_time}` }));
await expect(T, 'Chi tiết tuyến 01 có 2 chiều', call('GET', '/bus-lines/details?name=' + encodeURIComponent('Tuyến 01')), 200, (r) => r.data.directions?.filter(Boolean).length === 2);
await expect(T, '/api/search/line?q=01 → 200 (B9)', call('GET', '/search/line?q=01'), 200, (r) => r.data.results?.length > 0);
await expect(T, '/api/search/line?q=zzz → 404', call('GET', '/search/line?q=zzzzz'), 404);
await expect(T, '/api/search/line/details?id=01_1 → 200 (B9)', call('GET', '/search/line/details?id=01_1'), 200, (r) => r.data.name === 'Tuyến 01');
await expect(T, 'Điểm dừng gần (nearby) có giờ xe theo lịch', call('GET', '/nearby?lat=21.0064&lng=105.8431'), 200);
await expect(T, 'Giờ xe đến tại 01_1_S10', call('GET', '/stop/01_1_S10/arrivals'), 200);

// ---------- Lịch sử tìm kiếm (B2) ----------
const H = 'Lịch sử';
await expect(H, 'GET /user/profile → 200 (trước đây 500 vì bảng search_history)', call('GET', '/user/profile', { token: userToken }), 200, (r) => ({ ok: r.data.historyCount === 0, note: 'historyCount=' + r.data.historyCount }));
await expect(H, 'POST /user/history → 201 (trước đây 500)', call('POST', '/user/history', { token: userToken, body: { from: { label: 'Điểm A', coords: { lat: 21.0, lng: 105.8 } }, to: { label: 'Điểm B', coords: { lat: 21.01, lng: 105.81 } } } }), 201);
await expect(H, 'POST /user/history thiếu điểm đến → 400', call('POST', '/user/history', { token: userToken, body: { from: { label: 'A' } } }), 400);
await sleep(5);
const fp = await expect(H, 'Tìm đường khi đăng nhập → lưu lịch sử kèm tên địa điểm', call('POST', '/path/find', { token: userToken, body: { from: { lat: 21.0064, lng: 105.8431 }, to: { lat: 21.018, lng: 105.807 }, time: '08:00', fromLabel: 'ĐH Bách khoa', toLabel: 'Lancaster' } }), 200);
await sleep(300);
const hist = await expect(H, 'GET /user/history có 2 mục, mới nhất trước', call('GET', '/user/history', { token: userToken }), 200, (r) => ({ ok: r.data.history.length === 2 && r.data.history[0].from.label === 'ĐH Bách khoa', note: r.data.history.map((h) => h.from.label).join(', ') }));
await expect(H, '/user/profile historyCount = 2', call('GET', '/user/profile', { token: userToken }), 200, (r) => r.data.historyCount === 2);
await expect(H, 'Xoá một mục lịch sử', call('DELETE', '/user/history/' + hist.data.history[1].id, { token: userToken }), 204);
await expect(H, 'Xoá lại → 404', call('DELETE', '/user/history/' + hist.data.history[1].id, { token: userToken }), 404);
await expect(H, 'Người khác không xem được lịch sử (chỉ trả của chính mình)', call('GET', '/user/history', { token: adminToken }), 200, (r) => !r.data.history.some((h) => h.from.label === 'Điểm A'));

// ---------- Yêu thích (B5) ----------
const F = 'Yêu thích';
const route = fp.data.routes[0];
const cardRoute = { id: route.route_id, title: route.summary, from: { name: 'ĐH Bách khoa' }, to: { name: 'Lancaster' }, segments: route.segments, summary: { totalDuration: 26, totalCost: 7000 }, details: route.details };
await expect(F, 'Chỉ gửi routeId (cách cũ của thẻ) → 404 như trước', call('POST', '/user/favorites', { token: userToken, body: { routeId: route.route_id } }), 404);
const fav = await expect(F, 'Gửi routeId + route (cách mới của thẻ) → 201', call('POST', '/user/favorites', { token: userToken, body: { routeId: route.route_id, route: cardRoute } }), 201);
await expect(F, 'Lưu lại cùng lộ trình → cập nhật, không nhân bản', call('POST', '/user/favorites', { token: userToken, body: { routeId: route.route_id, route: cardRoute } }), 201);
await expect(F, 'Danh sách yêu thích có đúng 1 mục', call('GET', '/user/favorites', { token: userToken }), 200, (r) => r.data.favorites.length === 1);
await expect(F, 'Xem chi tiết yêu thích có dữ liệu route', call('GET', '/user/favorites/' + fav.data.favorite.id, { token: userToken }), 200, (r) => r.data.favorite.route?.segments?.length === route.segments.length);
await expect(F, 'Người khác không xem được yêu thích này → 404', call('GET', '/user/favorites/' + fav.data.favorite.id, { token: adminToken }), 404);
await expect(F, 'Xoá yêu thích', call('DELETE', '/user/favorites/' + fav.data.favorite.id, { token: userToken }), 204);

// ---------- Đánh giá (B17) ----------
const V = 'Đánh giá';
const targetId = '01_1_S1';
const before = await call('GET', `/reviews?targetType=stop&targetId=${targetId}`);
const n0 = before.data.totalReviews ?? 0;
const rv = await expect(V, 'Thêm đánh giá', call('POST', '/reviews', { token: userToken, body: { targetType: 'stop', targetId, rating: 4, comment: 'Đánh giá thử P4' } }), 201, (r) => ({ ok: r.data.summary.totalReviews === n0 + 1, note: `totalReviews=${r.data.summary.totalReviews}` }));
await expect(V, 'Danh sách đánh giá: totalReviews đúng (B17)', call('GET', `/reviews?targetType=stop&targetId=${targetId}`), 200, (r) => ({ ok: r.data.totalReviews === n0 + 1 && r.data.averageRating > 0, note: `totalReviews=${r.data.totalReviews}, average=${r.data.averageRating}` }));
await expect(V, 'Điểm 6 → 400', call('POST', '/reviews', { token: userToken, body: { targetType: 'stop', targetId, rating: 6 } }), 400);
await expect(V, 'Khách thêm đánh giá → 401', call('POST', '/reviews', { body: { targetType: 'stop', targetId, rating: 4 } }), 401);
const rvAdmin = await expect(V, 'Admin thêm đánh giá cùng điểm dừng → tổng tăng thêm 1', call('POST', '/reviews', { token: adminToken, body: { targetType: 'stop', targetId, rating: 5, comment: 'Đánh giá thử P4 (admin)' } }), 201, (r) => ({ ok: r.data.summary.totalReviews === n0 + 2 && r.data.summary.averageRating === 4.5, note: JSON.stringify(r.data.summary) }));
await expect(V, 'User thường xoá đánh giá của người khác → 403', call('DELETE', '/reviews/' + rvAdmin.data.review.id, { token: userToken }), 403);
await expect(V, 'Admin xoá đánh giá của user (kiểm duyệt) → 204', call('DELETE', '/reviews/' + rv.data.review.id, { token: adminToken }), 204);
await expect(V, 'Admin xoá đánh giá của mình → 204', call('DELETE', '/reviews/' + rvAdmin.data.review.id, { token: adminToken }), 204);
await expect(V, 'Sau khi xoá, totalReviews trở lại ban đầu', call('GET', `/reviews?targetType=stop&targetId=${targetId}`), 200, (r) => r.data.totalReviews === n0);

// ---------- Ảnh đại diện (B3) ----------
const U = 'Ảnh đại diện';
const png = TEST_PNG;
const fd = new FormData(); fd.append('avatar', new Blob([png], { type: 'image/png' }), 'anh.png');
const up = await expect(U, 'Upload PNG hợp lệ', call('POST', '/upload/avatar', { token: userToken, form: fd }), 200, (r) => ({ ok: r.data.avatarUrl?.startsWith('/assets/avatar/') && r.data.avatarUrl.endsWith('.png'), note: r.data.avatarUrl }));
const file = up.data.avatarUrl && up.data.avatarUrl;
check(U, 'File nằm trong volume avatar_data (/app/uploads/avatar của container backend)', avatarExists(file));
check(U, 'Thư mục sai <dự án>/frontend không bị tạo lại', !fs.existsSync(path.join(PROJECT_DIR, 'frontend')));
const img = await fetch(FRONT + up.data.avatarUrl);
check(U, 'Frontend phục vụ được ảnh qua URL đã lưu', img.ok && (img.headers.get('content-type') || '').startsWith('image/png'), `HTTP ${img.status} ${img.headers.get('content-type')}`);
await expect(U, '/auth/me trả path_url mới', call('GET', '/auth/me', { token: userToken }), 200, (r) => r.data.path_url === up.data.avatarUrl);
const fd2 = new FormData(); fd2.append('avatar', new Blob(['xin chao'], { type: 'text/plain' }), 'a.txt');
await expect(U, 'Upload file .txt → 400 (trước đây 500)', call('POST', '/upload/avatar', { token: userToken, form: fd2 }), 400);
const fd3 = new FormData(); fd3.append('avatar', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'x.html');
const filesBefore = avatarFiles().length;
await expect(U, 'Nội dung HTML giả MIME image/png → 400 (kiểm tra chữ ký file)', call('POST', '/upload/avatar', { token: userToken, form: fd3 }), 400);
const fd4 = new FormData(); fd4.append('avatar', new Blob(['not a jpeg at all'], { type: 'image/jpeg' }), 'x.jpg');
await expect(U, 'Văn bản giả MIME image/jpeg → 400', call('POST', '/upload/avatar', { token: userToken, form: fd4 }), 400);
check(U, 'File bị từ chối không còn lại trên đĩa', avatarFiles().length === filesBefore);
check(U, 'Ảnh hợp lệ trước đó vẫn còn sau khi file giả bị từ chối', avatarExists(file));
const fd5 = new FormData(); fd5.append('avatar', new Blob([png], { type: 'image/png' }), 'anh2.png');
const up3 = await expect(U, 'Upload PNG hợp lệ lần 2', call('POST', '/upload/avatar', { token: userToken, form: fd5 }), 200);
check(U, 'Ảnh cũ bị xoá khi upload ảnh mới', !!file && !avatarExists(file));
await expect(U, 'Khách upload → 401', call('POST', '/upload/avatar', { form: (() => { const f = new FormData(); f.append('avatar', new Blob([png], { type: 'image/png' }), 'a.png'); return f; })() }), 401);
const lastAvatar = up3.data.avatarUrl && up3.data.avatarUrl;

// ---------- Giới hạn tìm đường (B15) ----------
const L = 'Giới hạn tìm đường';
let codes = [];
for (let i = 0; i < 12; i++) codes.push((await call('POST', '/path/find', { token: userToken, body: { from: { lat: 21.0064, lng: 105.8431 }, to: { lat: 21.018, lng: 105.807 }, time: '08:00' } })).status);
check(L, 'Người đã đăng nhập tìm 12 lần/phút không bị 429 (giới hạn 30)', codes.every((c) => c === 200), codes.join(','));
codes = [];
for (let i = 0; i < 2; i++) codes.push((await call('POST', '/route/find', { body: { from: { lat: 21.0064, lng: 105.8431 }, to: { lat: 21.018, lng: 105.807 }, time: '08:00' } })).status);
const aliasHeaders = await call('POST', '/route/find', { body: { from: { lat: 21.0064, lng: 105.8431 }, to: { lat: 21.018, lng: 105.807 }, time: '08:00' } });
check(L, 'Alias /api/route/find đã có giới hạn (header RateLimit)', !!aliasHeaders.headers.get('ratelimit') || !!aliasHeaders.headers.get('ratelimit-limit'), `limit=${aliasHeaders.headers.get('ratelimit-limit') || aliasHeaders.headers.get('ratelimit')}`);

// ---------- Đăng xuất + dọn dẹp ----------
await expect(G, 'Đăng xuất', call('POST', '/auth/logout', { body: { refreshToken: userRefresh } }), 200);
await expect(G, 'Refresh token sau khi đăng xuất → 401', call('POST', '/auth/refresh', { body: { refreshToken: userRefresh } }), 401);
check(A, 'Trước khi xoá tài khoản, ảnh đại diện mới nhất còn trong volume', avatarExists(lastAvatar));
await expect(A, 'Admin xoá tài khoản test', call('DELETE', '/admin/users/' + userId, { token: adminToken }), 204);
check(A, 'Xoá tài khoản → ảnh đại diện của tài khoản đó bị xoá khỏi volume', !!lastAvatar && !avatarExists(lastAvatar), lastAvatar);
check(A, 'Ảnh đại diện của người dùng khác (do bộ test tạo) vẫn còn', avatarExists(bystander.avatarUrl), bystander.avatarUrl);
check(A, 'Không có file mới trong Frontend/public/assets/avatar', feAvatarCount() === feAvatarBefore);
await expect(A, 'Xoá người dùng khác (dọn dẹp)', call('DELETE', '/admin/users/' + bystander.id, { token: adminToken }), 204);
check(A, 'Ảnh của người dùng khác bị xoá cùng tài khoản đó', !avatarExists(bystander.avatarUrl));

const pass = results.filter((r) => r.ok).length;
console.log(`\nTỔNG: ${pass}/${results.length} PASS`);
fs.writeFileSync(outDir('core_api') + '/result.json', JSON.stringify(results, null, 1));
