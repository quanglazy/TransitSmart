const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../../TransitSmart_Frontend');
const L = {};
for (const l of ['vi', 'en', 'ja']) L[l] = JSON.parse(fs.readFileSync(`${ROOT}/public/locales/${l}/translation.json`, 'utf8'));
const flat = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? flat(v, p + k + '.') : [[p + k, v]]));
const keys = new Set(flat(L.vi).map(([k]) => k).concat(flat(L.en).map(([k]) => k)));
const has = (k) => keys.has(k) || keys.has(k + '_one') || [...keys].some((x) => x.startsWith(k + '.'));

const files = [];
const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (/\.(tsx?|ts)$/.test(f)) files.push(p); } };
walk(ROOT + '/src');
const vn = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i;
const missing = []; const hard = [];
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(/\bt\(\s*['"`]([a-zA-Z0-9_.]+)['"`]/g)) if (!has(m[1])) missing.push(`${path.relative(ROOT, f)}: ${m[1]}`);
  src.split(/\r?\n/).forEach((line, i) => {
    const code = line.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '').replace(/\{\/\*.*?\*\/\}/g, '');
    if (/^\s*\*/.test(line) || /^\s*\/\//.test(line)) return;
    if (!vn.test(code)) return;
    if (/console\.(log|error|warn)/.test(code)) return;
    hard.push(`${path.relative(ROOT, f)}:${i + 1}: ${code.trim().slice(0, 140)}`);
  });
}
console.log('Key dùng nhưng thiếu:', missing.length); missing.forEach((x) => console.log('  ' + x));
console.log('Dòng code có chữ tiếng Việt (không tính comment):', hard.length); hard.forEach((x) => console.log('  ' + x));
