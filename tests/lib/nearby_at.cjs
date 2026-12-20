// Chạy trong container backend (stdin): gọi chính controller /api/nearby của sản phẩm
// với giờ Việt Nam cố định thay cho giờ hiện tại. Không sửa mã nguồn, chỉ thay getVietnamTime trong tiến trình này.
// Tham số: lat lng HH:MM  →  in ra JSON đúng như response của /api/nearby tại giờ đó.
const [lat, lng, hhmm] = process.argv.slice(2);
const [h, m] = hhmm.split(':').map(Number);
const vietnamTime = require('./utils/vietnamTime');
vietnamTime.getVietnamTime = () => new Date(2026, 0, 1, h, m, 0);
const log = console.log;
console.log = (...a) => console.error(...a);
const { getNearbyStops } = require('./controllers/routeController');
let status = 200;
const res = { status(code) { status = code; return this; }, json(body) { log(JSON.stringify({ status, body })); return this; } };
getNearbyStops({ query: { lat, lng } }, res)
  .catch((e) => log(JSON.stringify({ status: 0, error: e.message })))
  .finally(() => process.exit(0));
