// 把若干变体作为独立坦克加进页面名单（超级版 NEURO-1 仍在），并保证 short 唯一
// 用法：node variants.js <html> <out> "<short>:<权重>:<显示名>:<颜色>" ...
const fs = require('fs');
const [htmlIn, htmlOut, ...specs] = process.argv.slice(2);
const html = fs.readFileSync(htmlIn, 'utf8');
const s0 = html.indexOf('<script>'), s1 = html.indexOf('</script>', s0);
const SRC = html.slice(s0 + 8, s1);
const key = 'const BRAINS = ';
const p = SRC.indexOf(key);
let i = p + key.length, depth = 0, inStr = false, esc = false;
const start = i;
for (; i < SRC.length; i++){
  const c = SRC[i];
  if (inStr){ if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; }
  else if (c === '"') inStr = true;
  else if (c === '[') depth++;
  else if (c === ']'){ depth--; if (depth === 0){ i++; break; } }
}
const brains = JSON.parse(SRC.slice(start, i));
const neuro = brains.find(b => b.short === 'neuro');

function inject(code, WP){
  const W = JSON.parse(fs.readFileSync(WP, 'utf8'));
  const wa = code.indexOf('const NN_W = {');
  let j = code.indexOf('{', wa), d = 0, is = false, e2 = false;
  for (; j < code.length; j++){
    const c = code[j];
    if (is){ if (e2) e2 = false; else if (c === '\\') e2 = true; else if (c === '"') is = false; }
    else if (c === '"') is = true;
    else if (c === '{') d++;
    else if (c === '}'){ d--; if (d === 0){ j++; break; } }
  }
  const wObj = { w1: W.w1, b1: W.b1, w2: W.w2, b2: W.b2, w3: W.w3, b3: W.b3 };
  return code.slice(0, wa) + 'const NN_W = ' + JSON.stringify(wObj) + ';' + code.slice(j);
}

for (const spec of specs){
  const [short, wp, name, color] = spec.split(':');
  if (brains.some(b => b.short === short)) continue;
  const clone = { name, tag: name.replace(/[^A-Za-z0-9]/g, '').slice(-4) || 'VAR',
                  short, color: color || '#a855f7', code: inject(neuro.code, wp) };
  brains.push(clone);
  console.log('加变体 ' + name + ' (' + short + ')');
}
const newSRC = SRC.slice(0, p + key.length) + JSON.stringify(brains) + SRC.slice(i);
const newHtml = html.slice(0, s0 + 8) + newSRC + html.slice(s1);
fs.writeFileSync(htmlOut, newHtml);
console.log('written ' + htmlOut + ' ' + (newHtml.length / 1024).toFixed(1) + ' KB, 名单 ' + brains.length + ' 台');
