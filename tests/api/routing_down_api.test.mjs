import { API } from '../lib/env.mjs';

const B = API;
const phase = process.argv[2];
const post = async (p, body) => { const r = await fetch(B + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, data: await r.json().catch(() => null) }; };
const A = { lat: 21.0064, lng: 105.8431 }, Bp = { lat: 21.018, lng: 105.807 }, C = { lat: 21.0285, lng: 105.8542 };
const ok = (name, cond, detail) => console.log(`${cond ? 'PASS' : 'FAIL'} [FastAPI ${phase}] ${name} — ${detail}`);
const f = await post('/path/find', { from: A, to: Bp, time: '08:00' });
const m = await post('/path/find-multi', { from: A, to: Bp, waypoints: [{ coords: C, label: 'HG', stopMinutes: 0 }], time: '08:00' });
const lines = await fetch(B + '/bus-lines/search?q=01');
const stops = await fetch(B + '/stop?limit=1');
if (phase === 'down') {
  ok('Tìm A → B trả 503 kèm thông báo dịch vụ', f.status === 503, `${f.status} ${f.data?.code || ''} ${f.data?.message || ''}`);
  ok('Tìm nhiều điểm trả 503 kèm chặng lỗi', m.status === 503 && m.data?.failed_leg?.index === 1, `${m.status} failed_leg=${JSON.stringify(m.data?.failed_leg)}`);
} else {
  ok('Tìm A → B hoạt động lại', f.status === 200 && f.data.routes?.length > 0, f.status);
  ok('Tìm nhiều điểm hoạt động lại', m.status === 200, m.status);
}
ok('Tra cứu tuyến vẫn hoạt động', lines.status === 200, lines.status);
ok('Tra cứu điểm dừng vẫn hoạt động', stops.status === 200, stops.status);
