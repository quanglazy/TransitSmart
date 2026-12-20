// Kiểm thử services/ors.service.js và controllers/ors.controller.js bằng MOCK:
// không gửi request thật tới OpenRouteService, không cần Docker, không tốn hạn mức.
// Chạy: node tests/api/ors_mock.test.cjs
const path = require('path');

const BACKEND = path.resolve(__dirname, '../../TransitSmart_Backend');
const FAKE_KEY = 'fake-key-for-test-123';

// Redis giả trong bộ nhớ
const store = new Map();
const fakeRedis = {
  get: async (k) => store.get(k) ?? null,
  setex: async (k, ttl, v) => { store.set(k, v); },
};
require.cache[require.resolve(path.join(BACKEND, 'config/redis.js'))] = {
  exports: { getRedisClient: () => fakeRedis },
};

// axios giả: mỗi lần gọi lấy kết quả từ hàng đợi `nextResponses`
const axios = require(require.resolve('axios', { paths: [BACKEND] }));
const calls = [];
let nextResponses = [];
axios.post = async (url, body, options) => {
  calls.push({ url, body, options });
  const next = nextResponses.shift() || okResponse(body.coordinates);
  if (next instanceof Error) throw next;
  return next;
};
function okResponse(coordinates) {
  return {
    data: {
      type: 'FeatureCollection',
      features: [{
        geometry: { type: 'LineString', coordinates: [coordinates[0], [105.85, 21.01], coordinates[coordinates.length - 1]] },
        properties: { summary: { distance: 1234.4, duration: 900.6 } },
      }],
    },
  };
}
const httpError = (status, orsCode) => Object.assign(new Error('HTTP ' + status), {
  response: { status, data: { error: { code: orsCode, message: 'x' } } },
});

// Ghi lại toàn bộ log để kiểm tra API key không bị in ra
const logs = [];
for (const level of ['log', 'warn', 'error']) {
  const original = console[level];
  console[level] = (...args) => { logs.push(args.map(String).join(' ')); if (level !== 'log' && level !== 'warn') original(...args); };
}

const service = require(path.join(BACKEND, 'services/ors.service.js'));
const controller = require(path.join(BACKEND, 'controllers/ors.controller.js'));

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  cond ? pass++ : fail++;
  process.stdout.write(`${cond ? 'PASS' : 'FAIL'} [ORS mock] ${name}${detail ? ' — ' + detail : ''}\n`);
};
const codeOf = async (fn) => { try { await fn(); return 'OK'; } catch (e) { return e.code; } };
const pts = (n, start = 0) => Array.from({ length: n }, (_, i) => [105.80 + (start + i) * 0.001, 21.0 + (start + i) * 0.001]);
const reset = () => { calls.length = 0; nextResponses = []; store.clear(); };

(async () => {
  // 1. Thiếu API key
  delete process.env.ORS_API_KEY;
  ok('Thiếu API key → ORS_NOT_CONFIGURED, không gọi ORS', (await codeOf(() => service.getRouteGeometry('foot-walking', pts(2)))) === 'ORS_NOT_CONFIGURED' && calls.length === 0);
  process.env.ORS_API_KEY = FAKE_KEY;

  // 2. Thành công + endpoint + header + chuyển [lng,lat] → [lat,lng]
  reset();
  const r1 = await service.getRouteGeometry('foot-walking', pts(2));
  ok('Gọi đúng endpoint HeiGIT GeoJSON', calls[0]?.url === 'https://api.heigit.org/openrouteservice/v2/directions/foot-walking/geojson', calls[0]?.url);
  ok('API key gửi qua header Authorization, không nằm trong URL/body', calls[0]?.options.headers.Authorization === FAKE_KEY && !calls[0].url.includes(FAKE_KEY) && !JSON.stringify(calls[0].body).includes(FAKE_KEY));
  ok('Có timeout cho request', calls[0]?.options.timeout > 0, calls[0]?.options.timeout);
  ok('Geometry trả về theo [lat, lng]', r1.geometry[0][0] === pts(2)[0][1] && r1.geometry[0][1] === pts(2)[0][0] && r1.geometry.length === 3);
  ok('Có distance/duration', r1.distance === 1234 && r1.duration === 901, `${r1.distance}/${r1.duration}`);

  // 3. Cache: gọi lại cùng tuyến không tốn lượt
  const r2 = await service.getRouteGeometry('foot-walking', pts(2));
  ok('Lần 2 lấy từ cache Redis, không gọi ORS', calls.length === 1 && r2.cached === true);
  await service.getRouteGeometry('driving-car', pts(2));
  ok('Khác profile thì là mục cache khác', calls.length === 2);

  // 4. Hai request đồng thời cùng tuyến chỉ gọi ORS một lần
  reset();
  await Promise.all([service.getRouteGeometry('driving-car', pts(5)), service.getRouteGeometry('driving-car', pts(5))]);
  ok('Request đồng thời trùng nhau chỉ gọi ORS 1 lần', calls.length === 1, calls.length);

  // 5. Quá 50 waypoint → chia nhóm, nối liền
  reset();
  const many = pts(120);
  const r3 = await service.getRouteGeometry('driving-car', many);
  ok('120 điểm dừng → 3 request, mỗi request ≤ 50 điểm', calls.length === 3 && calls.every((c) => c.body.coordinates.length <= 50), calls.map((c) => c.body.coordinates.length).join(','));
  ok('Các nhóm nối tiếp nhau (điểm đầu nhóm sau = điểm cuối nhóm trước)', JSON.stringify(calls[1].body.coordinates[0]) === JSON.stringify(calls[0].body.coordinates[49]));
  ok('Đường ghép đi từ điểm đầu tới điểm cuối, bỏ điểm trùng', r3.geometry.length === 3 + 2 + 2 && r3.geometry[r3.geometry.length - 1][1] === many[119][0]);
  ok('distance của đường ghép = tổng distance của từng request, mỗi nhóm cộng một lần (3 × 1234,4 m)', r3.distance === Math.round(3 * 1234.4), r3.distance);
  ok('splitWaypoints(50 điểm) = 1 nhóm, (51 điểm) = 2 nhóm', service.splitWaypoints(pts(50)).length === 1 && service.splitWaypoints(pts(51)).length === 2);

  // 6. Các lỗi của ORS
  const cases = [
    ['API key không hợp lệ (401)', httpError(401), 'ORS_AUTH_FAILED', 502],
    ['API key bị từ chối (403)', httpError(403), 'ORS_AUTH_FAILED', 502],
    ['Hết hạn mức (429)', httpError(429), 'ORS_QUOTA_EXCEEDED', 429],
    ['Timeout', Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }), 'ORS_TIMEOUT', 504],
    ['Mất kết nối', Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }), 'ORS_UNAVAILABLE', 502],
    ['Không tìm được đường (2009)', httpError(400, 2009), 'ORS_NO_ROUTE', 404],
    ['Không có đường gần điểm (2010)', httpError(404, 2010), 'ORS_NO_ROUTE', 404],
    ['Lỗi khác của ORS (500)', httpError(500), 'ORS_FAILED', 502],
    ['Geometry không hợp lệ', { data: { features: [{ geometry: { coordinates: [[1]] } }] } }, 'ORS_BAD_GEOMETRY', 502],
    ['Response rỗng', { data: {} }, 'ORS_BAD_GEOMETRY', 502],
  ];
  for (const [name, response, code, status] of cases) {
    reset();
    nextResponses = [response];
    let err;
    try { await service.getRouteGeometry('foot-walking', pts(2, 500)); } catch (e) { err = e; }
    ok(`${name} → ${code} / HTTP ${status}`, err?.code === code && err?.status === status, `${err?.code} ${err?.status}`);
  }
  reset();
  nextResponses = [httpError(400, 2009)];
  await codeOf(() => service.getRouteGeometry('foot-walking', pts(2, 700)));
  const again = await codeOf(() => service.getRouteGeometry('foot-walking', pts(2, 700)));
  ok('"Không tìm được đường" được cache, không gọi lại', again === 'ORS_NO_ROUTE' && calls.length === 1);
  reset();
  nextResponses = [httpError(429)];
  await codeOf(() => service.getRouteGeometry('foot-walking', pts(2, 800)));
  await service.getRouteGeometry('foot-walking', pts(2, 800));
  ok('Lỗi tạm thời (429) không bị cache, lần sau thử lại', calls.length === 2);

  // 7. Controller: kiểm tra đầu vào, không trả HTTP 401
  const run = async (body) => {
    const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    await controller.getDirections({ body }, res);
    return res;
  };
  ok('Controller: thiếu toạ độ → 400', (await run({ coordinates: [[105.8, 21]] })).statusCode === 400);
  ok('Controller: profile lạ → 400', (await run({ coordinates: pts(2), profile: 'cycling-road' })).statusCode === 400);
  ok('Controller: toạ độ sai → 400', (await run({ coordinates: [[105.8, 21], ['a', 'b']] })).statusCode === 400);
  ok('Controller: quá 200 điểm → 400', (await run({ coordinates: pts(201), profile: 'driving-car' })).statusCode === 400);
  reset();
  const good = await run({ coordinates: pts(2, 900), profile: 'driving-car' });
  ok('Controller: thành công trả geometry', good.statusCode === 200 && good.body.success && good.body.geometry.length === 3);
  reset();
  nextResponses = [httpError(401)];
  const bad = await run({ coordinates: pts(2, 950), profile: 'foot-walking' });
  ok('Controller: key sai trả 502 (không phải 401, tránh làm Frontend đăng xuất)', bad.statusCode === 502 && bad.body.code === 'ORS_AUTH_FAILED' && !JSON.stringify(bad.body).includes(FAKE_KEY));

  // 8. Giới hạn 35 request thật/phút (đặt cuối cùng vì làm đầy bộ đếm)
  reset();
  let limited = null;
  for (let i = 0; i < 40 && !limited; i++) {
    const code = await codeOf(() => service.getRouteGeometry('foot-walking', pts(2, 1000 + i * 3)));
    if (code === 'ORS_RATE_LIMITED') limited = i;
  }
  ok('Không vượt 35 lượt gọi ORS/phút (thấp hơn hạn mức 40)', limited !== null && calls.length <= 35, `bị chặn ở lượt ${limited}, đã gọi ${calls.length}`);

  // 9. API key không xuất hiện trong log
  ok('API key không xuất hiện trong log', logs.length > 0 && !logs.some((l) => l.includes(FAKE_KEY)), `${logs.length} dòng log`);

  process.stdout.write(`TỔNG [ORS mock]: ${pass} PASS, ${fail} FAIL\n`);
  process.exit(fail ? 1 : 0);
})();
