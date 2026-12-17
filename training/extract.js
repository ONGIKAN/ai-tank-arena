const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'live_src', 'index.html'), 'utf8');
const s0 = html.indexOf('<script>');
const s1 = html.indexOf('</script>', s0);
const SRC = html.slice(s0 + 8, s1);
fs.writeFileSync(path.join(__dirname, 'engine_src.js'), SRC);
console.log('engine_src.js bytes', SRC.length);

// 提取 BRAINS 数组（JSON）
const key = 'const BRAINS = ';
const p = SRC.indexOf(key);
if (p < 0) { console.log('BRAINS not found'); process.exit(1); }
let i = p + key.length, depth = 0, inStr = false, esc = false, start = i;
for (; i < SRC.length; i++) {
  const c = SRC[i];
  if (inStr) {
    if (esc) esc = false;
    else if (c === '\\') esc = true;
    else if (c === '"') inStr = false;
  } else {
    if (c === '"') inStr = true;
    else if (c === '[') depth++;
    else if (c === ']') { depth--; if (depth === 0) { i++; break; } }
  }
}
const arr = JSON.parse(SRC.slice(start, i));
console.log('brains:', arr.length, arr.map(b => b.short).join(', '));
for (const b of arr) fs.writeFileSync(path.join(__dirname, 'brains', b.short + '.js'), b.code);
const neuro = arr.find(b => b.short === 'neuro');
if (neuro) {
  fs.writeFileSync(path.join(__dirname, 'neuro_src.js'), neuro.code);
  console.log('neuro code bytes', neuro.code.length);
  console.log('neuro head:\n' + neuro.code.slice(0, 900));
}
// 检查引擎关键函数存在性
for (const k of ['buildBrainState', 'ensureScratch', 'function decide', 'USE_TRAINED', 'TRAINED']) {
  console.log(k, SRC.indexOf(k) >= 0);
}
