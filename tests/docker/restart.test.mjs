import { execFileSync } from 'node:child_process';

import { BASE_URL, API, DOCKER, COMPOSE_PROJECT, dc, ADMIN_EMAIL, ADMIN_PASSWORD, TEST_PNG, requireAdmin } from '../lib/env.mjs';
requireAdmin();

const B = API;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (group, name, ok, detail = '') => {
  results.push({ ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} [${group}] ${name}${detail ? ' — ' + String(detail).slice(0, 300) : ''}`);
};
async function call(method, path, { token, body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(B + path, { method, headers, body: payload });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}
const counts = () => dc('exec', '-T', 'postgres', 'sh', '-c', 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "select (select count(*) from users),(select count(*) from saved_routes),(select count(*) from reviews),(select count(*) from stops),(select count(*) from routes),(select count(*) from trips),(select count(*) from stop_times)"').trim();
const redisKeys = () => {
  const keys = dc('exec', '-T', 'redis', 'redis-cli', '--scan').split('\n').map((s) => s.trim()).filter(Boolean);
  const groups = {};
  for (const k of keys) { const p = k.split(':')[0]; groups[p] = (groups[p] || 0) + 1; }
  return { total: keys.length, groups };
};
const avatars = () => dc('exec', '-T', 'backend', 'ls', '/app/uploads/avatar').split('\n').map((s) => s.trim()).filter(Boolean).sort().join(',');
async function waitHealthy() {
  for (let i = 0; i < 90; i++) {
    const rows = dc('ps', '--format', '{{.Name}} {{.Health}} {{.State}}').trim().split('\n');
    if (rows.length === 5 && rows.every((r) => r.endsWith('healthy running'))) return rows;
    await sleep(2000);
  }
  return dc('ps', '--format', '{{.Name}} {{.Health}} {{.State}}').trim().split('\n');
}

const stamp = Date.now();
const email = `test-restart-${stamp}@example.com`;
const pw = 'Restart-' + stamp.toString(36);
const reg = await call('POST', '/auth/register', { body: { name: 'Kiểm tra restart', email, password: pw } });
const token = reg.data.token;
const refreshToken = reg.data.refreshToken;
const userId = reg.data.user.id;
const png = TEST_PNG;
const fd = new FormData(); fd.append('avatar', new Blob([png], { type: 'image/png' }), 'a.png');
const up = await call('POST', '/upload/avatar', { token, form: fd });
const avatarUrl = up.data.avatarUrl;
const find = await call('POST', '/path/find', { token, body: { from: { lat: 21.0064, lng: 105.8431 }, to: { lat: 21.018, lng: 105.807 }, time: '08:00' } });
const route = find.data.routes[0];
const cardRoute = { id: route.route_id, title: route.summary, from: { name: 'ĐH Bách khoa' }, to: { name: 'Lancaster' }, segments: route.segments, summary: { totalDuration: 26, totalCost: 7000 }, details: route.details };
const fav = await call('POST', '/user/favorites', { token, body: { routeId: route.route_id, route: cardRoute } });
check('Chuẩn bị', 'Tạo tài khoản, ảnh đại diện, lịch sử và yêu thích thử', reg.status === 201 && up.status === 200 && find.status === 200 && fav.status === 201, `${reg.status}/${up.status}/${find.status}/${fav.status}`);

const before = { counts: counts(), redis: redisKeys(), avatars: avatars() };
console.log('Trước:', JSON.stringify(before));

async function verify(label) {
  const rows = await waitHealthy();
  check(label, 'Cả 5 container healthy', rows.length === 5 && rows.every((r) => r.endsWith('healthy running')), rows.join(' | '));
  await sleep(1500);
  const c = counts();
  check(label, 'Số bản ghi PostgreSQL không đổi', c === before.counts, c);
  const r = redisKeys();
  check(label, 'Số key Redis không giảm (refresh_token, user_tokens, search_history)', r.total >= before.redis.total && Object.entries(before.redis.groups).every(([k, v]) => (r.groups[k] || 0) >= v), JSON.stringify(r));
  check(label, 'Danh sách ảnh đại diện trong volume không đổi', avatars() === before.avatars, avatars());
  const img = await fetch(BASE_URL + avatarUrl);
  check(label, 'Ảnh đại diện vừa upload vẫn tải được qua Nginx', img.ok && img.headers.get('content-type') === 'image/png', `${img.status} ${avatarUrl}`);
  const me = await call('GET', '/auth/me', { token });
  check(label, 'Access token cũ vẫn hợp lệ (JWT secret giữ nguyên)', me.status === 200 && me.data.path_url === avatarUrl, me.status);
  const hist = await call('GET', '/user/history', { token });
  check(label, 'Lịch sử tìm kiếm (Redis) còn nguyên', hist.status === 200 && hist.data.history?.length >= 1, hist.data.history?.length);
  const favs = await call('GET', '/user/favorites', { token });
  check(label, 'Lộ trình yêu thích (PostgreSQL) còn nguyên', favs.status === 200 && favs.data.favorites?.length === 1, favs.data.favorites?.length);
  const login = await call('POST', '/auth/login', { body: { email, password: pw } });
  check(label, 'Đăng nhập lại bằng mật khẩu', login.status === 200);
  const rf = await call('POST', '/auth/refresh', { body: { refreshToken: login.data.refreshToken } });
  check(label, 'Refresh token lưu trong Redis vẫn dùng được', rf.status === 200, rf.status);
  const multi = await call('POST', '/path/find', { body: { from: { lat: 21.0064, lng: 105.8431 }, to: { lat: 21.018, lng: 105.807 }, time: '08:00' } });
  check(label, 'Tìm đường (Backend → FastAPI) hoạt động', multi.status === 200, multi.status);
}

console.log('\n== docker compose restart ==');
dc('restart');
await verify('Sau restart');

console.log('\n== docker compose down (không -v) rồi up -d ==');
dc('down');
const vols = execFileSync(DOCKER, ['volume', 'ls', '--format', '{{.Name}}'], { encoding: 'utf8' }).split('\n').filter((v) => v.startsWith(COMPOSE_PROJECT + '_'));
check('Sau down', 'Volume vẫn còn sau docker compose down', ['avatar_data', 'postgres_data', 'redis_data'].map((v) => `${COMPOSE_PROJECT}_${v}`).every((v) => vols.includes(v)), vols.join(','));
dc('up', '-d');
await verify('Sau down/up');

const admin = await call('POST', '/auth/login', { body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
const del = await call('DELETE', '/admin/users/' + userId, { token: admin.data.token });
check('Dọn dẹp', 'Xoá tài khoản thử và ảnh đại diện của nó', del.status === 204 && !avatars().split(',').includes(avatarUrl.split('/').pop()), del.status);
const pass = results.filter((r) => r.ok).length;
console.log(`\nTỔNG: ${pass}/${results.length} PASS`);
