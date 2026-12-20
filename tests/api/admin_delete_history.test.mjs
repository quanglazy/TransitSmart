// Kiểm thử: admin xoá tài khoản thì lịch sử tìm kiếm Redis (search_history:<userId>) của đúng tài khoản đó bị xoá,
// lịch sử của tài khoản khác giữ nguyên; khi Redis dừng, việc xoá tài khoản trong PostgreSQL vẫn thành công.
// Chỉ dùng tài khoản thử do bộ test tạo. Cần ADMIN_EMAIL / ADMIN_PASSWORD.
// Bước "Redis dừng" chỉ chạy khi đặt REDIS_DOWN_TEST=1 (dừng rồi khởi động lại container redis, không xoá volume).
import { API, dc, requireAdmin, ADMIN_EMAIL, ADMIN_PASSWORD, randomPassword } from '../lib/env.mjs';

requireAdmin();
const J = JSON.stringify;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (group, name, ok, detail = '') => {
  results.push({ ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} [${group}] ${name}${detail ? ' — ' + String(detail).slice(0, 300) : ''}`);
};
const call = async (method, path, { token, body } = {}) => {
  const res = await fetch(API + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? J(body) : undefined });
  let data = null; try { data = await res.json(); } catch {}
  return { status: res.status, data };
};
const redis = (...args) => dc('exec', '-T', 'redis', 'redis-cli', ...args).trim();
const psql = (sql) => dc('exec', '-T', 'postgres', 'sh', '-c', `psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "${sql}"`).trim();
// Dấu vân tay mọi khoá lịch sử (trừ các khoá bỏ qua): tên khoá + md5 nội dung
const historySnapshot = (skip) => {
  const out = dc('exec', '-T', 'redis', 'sh', '-c', 'for k in $(redis-cli --scan --pattern "search_history:*"); do echo "$k $(redis-cli zrange "$k" 0 -1 | md5sum | cut -c1-32)"; done');
  return out.split('\n').map((s) => s.trim()).filter((s) => s && !skip.some((id) => s.startsWith('search_history:' + id))).sort().join('\n');
};

const makeUser = async (label) => {
  const email = `test-delhist-${label}-${Date.now()}@example.com`;
  const reg = await call('POST', '/auth/register', { body: { name: `Người dùng thử xoá ${label}`, email, password: randomPassword('Del') } });
  const search = await call('POST', '/path/find', { token: reg.data.token, body: { from: { lat: 21.0064, lng: 105.8431 }, to: { lat: 21.018, lng: 105.807 }, time: '08:00', fromLabel: 'BK', toLabel: 'Lancaster', walkingMode: 'balanced' } });
  return { email, id: reg.data.user.id, token: reg.data.token, searchStatus: search.status };
};

const G = 'Xoá tài khoản';
const admin = await call('POST', '/auth/login', { body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
const adminToken = admin.data.token;
const A = await makeUser('a');
const B = await makeUser('b');
await sleep(500);
check(G, 'Hai tài khoản thử tìm đường và có lịch sử Redis', A.searchStatus === 200 && B.searchStatus === 200 && redis('zcard', `search_history:${A.id}`) === '1' && redis('zcard', `search_history:${B.id}`) === '1');
const othersBefore = historySnapshot([A.id, B.id]);
const bBefore = redis('zrange', `search_history:${B.id}`, '0', '-1');

const del = await call('DELETE', '/admin/users/' + A.id, { token: adminToken });
check(G, 'Admin xoá tài khoản A → 204', del.status === 204, del.status);
check(G, 'A không còn trong PostgreSQL', psql(`select count(*) from users where id='${A.id}'`) === '0');
check(G, 'Khoá search_history của A đã bị xoá', redis('exists', `search_history:${A.id}`) === '0');
check(G, 'Lịch sử của B (tài khoản khác) giữ nguyên', redis('zrange', `search_history:${B.id}`, '0', '-1') === bBefore && bBefore.length > 0);
check(G, 'Các khoá lịch sử khác (gồm tài khoản thật) không đổi', historySnapshot([A.id, B.id]) === othersBefore, `${othersBefore.split('\n').filter(Boolean).length} khoá`);
check(G, 'Xoá lại A → 404', (await call('DELETE', '/admin/users/' + A.id, { token: adminToken })).status === 404);
const byUser = await call('DELETE', '/admin/users/' + B.id, { token: B.token });
check(G, 'Người dùng thường gọi API xoá → 403, lịch sử B không đổi', byUser.status === 403 && redis('zrange', `search_history:${B.id}`, '0', '-1') === bBefore, byUser.status);

if (process.env.REDIS_DOWN_TEST === '1') {
  const H = 'Redis dừng';
  const dbBefore = Number(redis('dbsize'));
  dc('stop', 'redis');
  const t0 = Date.now();
  const delB = await call('DELETE', '/admin/users/' + B.id, { token: adminToken });
  const ms = Date.now() - t0;
  check(H, 'Redis dừng: xoá tài khoản B vẫn trả 204', delB.status === 204, `${delB.status} sau ${ms} ms`);
  check(H, 'Redis dừng: B đã bị xoá trong PostgreSQL', psql(`select count(*) from users where id='${B.id}'`) === '0');
  check(H, 'Redis dừng: phản hồi không bị treo (< 10 s)', ms < 10_000, `${ms} ms`);
  dc('start', 'redis');
  for (let i = 0; i < 30; i++) { try { if (redis('ping') === 'PONG') break; } catch {} await sleep(1000); }
  const dbAfter = Number(redis('dbsize'));
  check(H, 'Redis khởi động lại, dữ liệu còn (AOF trên volume)', dbAfter > 0 && dbAfter >= dbBefore - 5, `${dbBefore} → ${dbAfter}`);
  check(H, 'Khi Redis dừng, khoá lịch sử của B còn lại (đã biết, dọn tay)', redis('exists', `search_history:${B.id}`) === '1');
  check(H, 'Các khoá lịch sử khác vẫn nguyên sau khi Redis khởi động lại', historySnapshot([A.id, B.id]) === othersBefore);
  redis('del', `search_history:${B.id}`);
} else {
  const delB = await call('DELETE', '/admin/users/' + B.id, { token: adminToken });
  check(G, 'Dọn dẹp: xoá tài khoản B, khoá lịch sử của B cũng bị xoá', delB.status === 204 && redis('exists', `search_history:${B.id}`) === '0');
}

console.log(`\nTỔNG: ${results.filter((r) => r.ok).length}/${results.length} PASS`);
process.exit(0);
