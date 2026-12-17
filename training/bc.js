// 行为克隆（BC）：把 13 台手写坦克的战术/瞄准直接灌进 40-96-64-8 网络
// 用法：node bc.js <局数> <lr> <tag> --teachers=a,b,c [--opps 2] [--seedw x.json] [--batch 128]
const fs = require('fs');
const path = require('path');
const E = require('./engine');
const N = require('./net');

const argv = process.argv.slice(2);
const flags = argv.filter(a => a.startsWith('--'));
const nums = argv.filter(a => !a.startsWith('--'));
const EPISODES = parseInt(nums[0] || '5000', 10);
const LR = parseFloat(nums[1] || '0.001');
const TAG = nums[2] || 'bc';
function opt(n, d){ const h = flags.find(a => a.startsWith('--' + n + '=')); return h ? h.split('=')[1] : d; }
const TEACHERS = opt('teachers', '').split(',').filter(Boolean);
const OPPS = parseInt(opt('opps', '2'), 10);
const SEEDW = opt('seedw', '');
const BATCH = parseInt(opt('batch', '128'), 10);
const DEC = parseFloat(opt('dec', '0.2'));
const DT = parseFloat(opt('dt', '0.0667'));

fs.mkdirSync(path.join(__dirname, 'w'), { recursive: true });
const outW = path.join(__dirname, 'w', TAG + '.json');
const outP = path.join(__dirname, 'w', TAG + '.progress.json');

function logLine(m){
  const line = new Date().toISOString() + ' ' + m;
  console.log(line);
  fs.appendFileSync(path.join(__dirname, 'w', TAG + '.log'), line + '\n');
}

let W;
if (SEEDW && fs.existsSync(SEEDW)){
  const raw = JSON.parse(fs.readFileSync(SEEDW, 'utf8'));
  W = {};
  for (const k of ['w1','b1','w2','b2','w3','b3']) W[k] = Float64Array.from(raw[k]);
  W.dims = raw.dims;
  logLine('载入 ' + path.basename(SEEDW));
} else { W = N.newNet(0.08); logLine('随机初始化'); }

const brains = E.brains();
const teachers = brains.filter(b => b.short !== 'neuro' && (!TEACHERS.length || TEACHERS.includes(b.short)));
const pool = brains.filter(b => b.short !== 'neuro');
const API = E.load();
API.setUseTrained(false); API.setMapRandom(true); API.setRounds(1);

const F = new Float64Array(N.NIN);
const C = { h1: new Float64Array(N.NH1), h2: new Float64Array(N.NH2), z: new Float64Array(N.NOUT) };
const G = N.gradBuf(W);
const adam = N.makeAdam(W, LR);

let buf = [];   // {f, a}
let steps = 0, eps = 0, goods = 0;

function mapAction(a){
  const t = a.turn > 0.5 ? 2 : (a.turn < -0.5 ? 0 : 1);
  const m = a.move > 0.5 ? 0 : (a.move < -0.5 ? 2 : 1);
  return [t, m, a.fire ? 1 : 0];
}

function learn(){
  if (buf.length < BATCH) return;
  N.zeroGrad(G);
  for (let b = 0; b < BATCH; b++){
    const s = buf[b];
    const z = N.forward(W, s.f, C);
    const dz = new Float64Array(N.NOUT);
    for (let k = 0; k < 3; k++){
      const from = N.HEADS[k][0], cnt = N.HEADS[k][1];
      const p = new Float64Array(cnt);
      let m = -1e9;
      for (let i = 0; i < cnt; i++){ const v = z[from + i]; if (v > m) m = v; }
      let tot = 0;
      for (let i = 0; i < cnt; i++){ const e = Math.exp(z[from + i] - m); p[i] = e; tot += e; }
      let best = 0;
      for (let i = 0; i < cnt; i++){ p[i] /= tot; if (p[i] > p[best]) best = i; }
      if (best === s.a[k]) goods++;
      for (let i = 0; i < cnt; i++) dz[from + i] += (p[i] - (i === s.a[k] ? 1 : 0)) / BATCH;
    }
    N.backward(W, s.f, C, dz, G);
  }
  adam.step(G, 1);
  buf = [];
  steps++;
  if (steps % 20 === 0) logLine('step ' + steps + ' 样本 ' + (steps * BATCH) + ' 动作匹配率 ' + (100 * goods / (steps * BATCH * 3)).toFixed(1) + '%');
  if (steps % 50 === 0) save();
}

function save(){
  const w = { dims: W.dims, w1: Array.from(W.w1), b1: Array.from(W.b1), w2: Array.from(W.w2), b2: Array.from(W.b2), w3: Array.from(W.w3), b3: Array.from(W.b3) };
  fs.writeFileSync(outW + '.tmp', JSON.stringify(w));
  fs.renameSync(outW + '.tmp', outW);
  fs.writeFileSync(outP + '.tmp', JSON.stringify({ episodes: eps, steps, samples: steps * BATCH, teachers: teachers.map(t => t.short), updatedAt: new Date().toISOString() }));
  fs.renameSync(outP + '.tmp', outP);
}

process.on('SIGINT', () => { save(); process.exit(0); });
process.on('SIGTERM', () => { save(); process.exit(0); });

logLine('BC 开始：' + EPISODES + ' 局，lr=' + LR + '，教师 ' + teachers.map(t => t.short).join('/') + '，对手 ' + OPPS);

let lastPhase = null, teach = null;
function startEpisode(){
  const tb = teachers[Math.floor(Math.random() * teachers.length)];
  const plan = [{ b: tb, k: 0 }];
  const used = new Set();
  for (let i = 0; i < OPPS; i++){
    let idx = Math.floor(Math.random() * pool.length), guard = 0;
    while ((used.has(idx) || pool[idx] === tb) && guard++ < 40) idx = Math.floor(Math.random() * pool.length);
    used.add(idx);
    plan.push({ b: pool[idx], k: 0 });
  }
  for (let i = plan.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); const t = plan[i]; plan[i] = plan[j]; plan[j] = t; }
  API.newMatch(plan);
  teach = API.tanks().find(t => t.brain === tb || t.brain.short === tb.short);
  const orig = teach.api.decide;
  teach.api.every = DEC;
  teach.api.decide = function(s){
    const a = orig.call(this, s);
    if (a){
      N.features(s, F);
      const f = new Float64Array(F);
      N.forward(W, f, C);
      buf.push({ f: f, a: mapAction(a), h1: new Float64Array(C.h1), h2: new Float64Array(C.h2) });
      if (buf.length >= BATCH) learn();
    }
    return a;
  };
  lastPhase = API.state().phase;
}

startEpisode();
while (eps < EPISODES){
  API.step(DT);
  const s = API.state();
  if (!teach.alive || s.phase === 'done'){
    eps++;
    if (eps >= EPISODES) break;
    startEpisode();
    continue;
  }
  if (s.phase !== lastPhase && s.phase === 'break'){
    eps++;
    if (eps >= EPISODES) break;
    startEpisode();
    continue;
  }
  lastPhase = s.phase;
}
save();
logLine('BC 完成：' + eps + ' 局，' + steps + ' 步，样本 ' + (steps * BATCH));
process.exit(0);
