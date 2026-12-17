// 把训练好的权重注入线上页面，生成新的 ai-tank-arena.html
// 用法：node mkpage.js <权重.json> [累计局数标签]
const fs = require('fs');
const path = require('path');

const WP = process.argv[2];
const LABEL = process.argv[3] || '80000';
const TH = process.argv[4] || '0.3';
const root = path.join(__dirname, '..');
const htmlPath = path.join(root, 'live_src', 'index.html');
const outPath = path.join(root, 'ai-tank-arena.html');

const html = fs.readFileSync(htmlPath, 'utf8');
const s0 = html.indexOf('<script>');
const s1 = html.indexOf('</script>', s0);
const SRC = html.slice(s0 + 8, s1);

const key = 'const BRAINS = ';
const p = SRC.indexOf(key);
if (p < 0) throw new Error('找不到 BRAINS');
let i = p + key.length, depth = 0, inStr = false, esc = false, start = i;
for (; i < SRC.length; i++){
  const c = SRC[i];
  if (inStr){ if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; }
  else { if (c === '"') inStr = true; else if (c === '[') depth++; else if (c === ']'){ depth--; if (depth === 0){ i++; break; } } }
}
const brains = JSON.parse(SRC.slice(start, i));
const neuro = brains.find(b => b.short === 'neuro');
if (!neuro) throw new Error('找不到 neuro');

const W = JSON.parse(fs.readFileSync(WP, 'utf8'));
const code0 = neuro.code;

// 替换 NN_W 对象
const wa = code0.indexOf('const NN_W = {');
if (wa < 0) throw new Error('找不到 NN_W');
let j = code0.indexOf('{', wa), d = 0, is = false, e2 = false;
for (; j < code0.length; j++){
  const c = code0[j];
  if (is){ if (e2) e2 = false; else if (c === '\\') e2 = true; else if (c === '"') is = false; }
  else { if (c === '"') is = true; else if (c === '{') d++; else if (c === '}'){ d--; if (d === 0){ j++; break; } } }
}
const wObj = { w1: W.w1, b1: W.b1, w2: W.w2, b2: W.b2, w3: W.w3, b3: W.b3 };
let code = code0.slice(0, wa) + 'const NN_W = ' + JSON.stringify(wObj) + ';' + code0.slice(j);

// 开火改成概率阈值（BC 后开火标签稀疏，argmax 会几乎永不开火）
code = code.replace("const at = __argmax(o, 0, 3), am = __argmax(o, 3, 3), af = __argmax(o, 6, 2);\n  return { turn: at - 1, move: 1 - am, fire: af === 1 };",
  "const at = __argmax(o, 0, 3), am = __argmax(o, 3, 3);\n  const pf = 1 / (1 + Math.exp(o[6] - o[7]));\n  return { turn: at - 1, move: 1 - am, fire: pf > " + TH + " };");

// ===== 缩圈观测（仅 Z44=1 时启用；evo 系列权重是 40 维）=====
if (process.env.Z44 === '1') {
  code = code.replace('const NN_NIN = 40', 'const NN_NIN = 44');
  const oldTail = "  } else { out[38] = 1; out[39] = 0; }\n  return out;\n}";
  const newTail = "  } else { out[38] = 1; out[39] = 0; }\n"
    + "  let _bt1 = 1e9, _bt2 = 1e9, _bsin = 0;\n"
    + "  for (var _i = 0; _i < bs.length; _i++){\n"
    + "    var _b = bs[_i]; if (_b.own) continue;\n"
    + "    var _dx = _b.x - self.x, _dy = _b.y - self.y;\n"
    + "    var _vx = Math.cos(_b.a) * 340, _vy = Math.sin(_b.a) * 340;\n"
    + "    var _vv = _vx * _vx + _vy * _vy; if (_vv < 1e-6) continue;\n"
    + "    var _t = -(_dx * _vx + _dy * _vy) / _vv; if (_t < 0) _t = 0;\n"
    + "    var _mx = _dx + _vx * _t, _my = _dy + _vy * _t;\n"
    + "    if (Math.sqrt(_mx * _mx + _my * _my) > 18) continue;\n"
    + "    if (_t < _bt1){ _bt2 = _bt1; _bt1 = _t; _bsin = Math.sin(Math.atan2(_dy, _dx) - self.a); }\n"
    + "    else if (_t < _bt2) _bt2 = _t;\n"
    + "  }\n"
    + "  out[40] = _bt1 > 2 ? 0 : 1 - _bt1 / 2;\n"
    + "  out[41] = _bt2 > 2 ? 0 : 1 - _bt2 / 2;\n"
    + "  out[42] = _bsin;\n"
    + "  if (NN_LAST.x !== null){\n"
    + "    var _dt = s.dt || 0.05;\n"
    + "    var _sp = Math.sqrt((self.x - NN_LAST.x) * (self.x - NN_LAST.x) + (self.y - NN_LAST.y) * (self.y - NN_LAST.y)) / Math.max(0.016, _dt);\n"
    + "    out[43] = Math.min(1, _sp / 112);\n"
    + "  } else out[43] = 0;\n"
    + "  NN_LAST.x = self.x; NN_LAST.y = self.y;\n"
    + "  return out;\n}\n"
    + "var NN_LAST = { x: null, y: null };";
  if (code.indexOf(oldTail) < 0) throw new Error('neuro 特征尾部未找到');
  code = code.replace(oldTail, newTail);
}

// 头部注释：写清训练方式
code = code.replace(/训练：[^\n]*\n/, '训练：行为克隆(13 台手写坦克示范) + REINFORCE 自对弈微调，累计 ' + LABEL + ' 局\n');

neuro.code = code;
const newArr = JSON.stringify(brains);
const stateOld = "  s.dt = dt; s.round = state.round;";
const stateNew = stateOld + "\n  { const _el = Math.max(0, ROUND_TIME - state.time);\n"
  + "    s.zoneR = zoneRadius(_el); s.zoneCX = ZONE_CX; s.zoneCY = ZONE_CY;\n"
  + "    s.roundLeft = Math.max(0, state.time); }";
const TBASE = (process.env.Z44 === '1' && SRC.indexOf(stateOld) >= 0) ? SRC.replace(stateOld, stateNew) : SRC;
const newSRC = TBASE.slice(0, p + key.length) + newArr + TBASE.slice(i);
const newHtml = html.slice(0, s0 + 8) + newSRC + html.slice(s1);

fs.writeFileSync(outPath, newHtml);
console.log('written ' + outPath + ' ' + (newHtml.length / 1024).toFixed(1) + ' KB, neuro code ' + (code.length / 1024).toFixed(1) + ' KB');
