// Cấu hình chung cho các kịch bản kiểm thử.
// Mọi giá trị phụ thuộc máy (URL, đường dẫn, tài khoản) đều lấy từ biến môi trường;
// không ghi mật khẩu, token hay đường dẫn tuyệt đối vào mã nguồn.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const TESTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PROJECT_DIR = path.resolve(process.env.PROJECT_DIR || path.join(TESTS_DIR, '..'));

// Bản Docker (Nginx) mặc định ở cổng 8080
export const BASE_URL = (process.env.BASE_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
export const API = BASE_URL + '/api';
// Chế độ dev: Vite 5173, Backend 4000
export const DEV_APP_URL = (process.env.DEV_APP_URL || 'http://127.0.0.1:5173').replace(/\/$/, '');
export const DEV_API_URL = (process.env.DEV_API_URL || 'http://127.0.0.1:4000/api').replace(/\/$/, '');

// Docker CLI: "docker" trong PATH, hoặc đặt DOCKER_BIN
export const DOCKER = process.env.DOCKER_BIN || 'docker';
// Tên project Compose (mặc định theo docker-compose.yml là "transitsmart")
export const COMPOSE_PROJECT = process.env.COMPOSE_PROJECT || 'transitsmart';
export const dc = (...args) =>
  execFileSync(DOCKER, ['compose', '-p', COMPOSE_PROJECT, ...args], { encoding: 'utf8', cwd: PROJECT_DIR });
export const avatarFiles = () =>
  dc('exec', '-T', 'backend', 'ls', '/app/uploads/avatar').split('\n').map((s) => s.trim()).filter(Boolean);
export const avatarExists = (url) => !!url && avatarFiles().includes(url.split('/').pop());

// Trình duyệt Chrome/Chromium cho kiểm thử giao diện (headless)
const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);
export const CHROME = chromeCandidates.find((p) => fs.existsSync(p)) || 'google-chrome';

// Kết quả, ảnh chụp màn hình và profile Chrome tạm nằm trong tests/output (đã .gitignore)
export function outDir(name) {
  // Đường dẫn tuyệt đối: Chrome không khởi động được với --user-data-dir tương đối
  const dir = path.resolve(process.env.TEST_OUTPUT_DIR || path.join(TESTS_DIR, 'output'), name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Tài khoản admin dùng để dọn dẹp dữ liệu thử: bắt buộc truyền qua biến môi trường
export const ADMIN_EMAIL = process.env.ADMIN_EMAIL;
export const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
export function requireAdmin() {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    console.error('Cần đặt biến môi trường ADMIN_EMAIL và ADMIN_PASSWORD (tài khoản admin của môi trường đang kiểm thử).');
    process.exit(2);
  }
}

// Ảnh PNG 1x1 do bộ test tự tạo, không dùng ảnh của người dùng thật
export const TEST_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
export const randomPassword = (prefix = 'Test') => `${prefix}-${crypto.randomBytes(9).toString('base64url')}`;

// Tạo một tài khoản "người dùng khác" kèm ảnh đại diện thử nghiệm,
// dùng để kiểm tra rằng thao tác trên tài khoản test không ảnh hưởng ảnh của người khác.
export async function createBystander(apiBase = API, label = 'bystander') {
  const email = `test-${label}-${Date.now()}@example.com`;
  const password = randomPassword('By');
  const reg = await fetch(apiBase + '/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Người dùng khác (test)', email, password }),
  }).then((r) => r.json());
  const form = new FormData();
  form.append('avatar', new Blob([TEST_PNG], { type: 'image/png' }), 'bystander.png');
  const up = await fetch(apiBase + '/upload/avatar', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + reg.token },
    body: form,
  }).then((r) => r.json());
  return { id: reg.user?.id, email, token: reg.token, avatarUrl: up.avatarUrl };
}

export async function deleteUser(apiBase, adminToken, userId) {
  const res = await fetch(apiBase + '/admin/users/' + userId, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer ' + adminToken },
  });
  return res.status;
}

// Tạo admin tạm bằng scripts/create-admin.js trong container backend, mật khẩu ngẫu nhiên
export function createTempAdmin() {
  const email = `test-admin-${Date.now()}@example.com`;
  const password = randomPassword('Adm');
  dc('exec', '-T', '-e', `ADMIN_EMAIL=${email}`, '-e', `ADMIN_PASSWORD=${password}`, '-e', 'ADMIN_NAME=Admin tạm (test)',
    'backend', 'node', 'scripts/create-admin.js');
  return { email, password };
}

// Response /api/nearby tại một giờ cố định (HH:MM), do chính controller của Backend tạo ra (xem lib/nearby_at.cjs)
export const nearbyAt = (lat, lng, time) => {
  const out = execFileSync(DOCKER, ['compose', '-p', COMPOSE_PROJECT, 'exec', '-T', 'backend', 'node', '-', String(lat), String(lng), time],
    { encoding: 'utf8', cwd: PROJECT_DIR, input: fs.readFileSync(path.join(TESTS_DIR, 'lib/nearby_at.cjs'), 'utf8'), stdio: ['pipe', 'pipe', 'ignore'] });
  const r = JSON.parse(out.trim().split('\n').pop());
  if (r.status !== 200) throw new Error('nearbyAt: ' + out.slice(0, 200));
  return r.body;
};
