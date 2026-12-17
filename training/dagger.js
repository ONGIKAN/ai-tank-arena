// DAgger：学生自己开车，老师在自己的状态上出标准答案，边开边学（解决 BC 只在老师轨迹上学的问题）
// 用法：node dagger.js <局数> <lr> <tag> --teachers=ds2048,ds1214 --opps=4 --seedw=w/evoB_best.json
const fs = require('fs'), path = require('path');
const E = require('./engine'), N = require('./net');

const argv = process.argv.slice(2);
const flags = argv.filter(a => a.startsWith('--'));
const nums = argv.filter(a => !a.startsWith('--'));
const EPISODES = parseInt(nums[0] || '2000', 10);
const LR = parseFloat(nums[1] || '0.0008');
const TAG = nums[2] || 'dagger';
function opt(n, d){ const h = flags.find(a => a.startsWith('--' + n + '=')); return h ? h.split('=')[1] : d; }
const TEACHERS = opt('teachers', 'ds2048,ds1214').split(',').filter(Boolean);
const OPPS = parseInt(opt('opps', '4'), 10);
const SEEDW = opt('seedw', '');
const BATCH = parseInt(opt('batch', '96'), 10);
const DEC = parseFloat(opt('dec', '0.05'));
const TH = parseFloat(opt('th', '0.35'));
const EXPLORE = parseFloat(opt('explore', '0.08'));

const outW = path.join(__dirname, 'w', TAG + '.json');
const outP = path.join(__dirname, 'w', TAG + '.progress.json');
const logf = path.join(__dirname, 'w', TAG + '.log');
function logLine(m){ const l = new Date().toISOString() + ' ' + m; console.log(l); fs.appendFileSync(logf, l + '\n'); }

let W;
if (SEEDW && fs.existsSync(SEEDW)){
  const raw = JSON.parse(fs.readFileSync(SEEDW, 'utf8'));
  W = {}; for (const k of ['w1','b1','w2','b2','w3','b3']) W[k] = Float64Array.from(raw[k]);
  logLine('载入 ' + path.basename(SEEDW));
} else { W = N.newNet(0.08); logLine('随机初始化'); }

const brains = E.brains();
const pool = brains.filter(b => b.short !== 'neuro');
// 把老师源码编译成独立实例
function compile(src){
  const f = new Function('"use strict";\n' + src + '\n;return { decide: typeof decide === "function" ? decide : null };');
  return f();
}
const teacherApis = TEACHERS.map(short => {
  const b = brains.find(x => x.short === short);
  if (!b) throw new Error('没有老师 ' + short);
  return { short, api: compile(b.code) };
});

const API = E.load();
API.setUseTrained(false); API.setMapRandom(true); API.setRounds(1);

const F = new Float64Array(N.NIN);
const C = { h1: new Float64Array(N.NH1), h2: new Float64Array(N.NH2), z: new Float64Array(N.NOUT) };
const G = N.gradBuf(W);
const adam = N.makeAdam(W, LR);

let buf = [], steps = 0, eps = 0, goods = 0, samples = 0;

function act(s){
  N.features(s, F);
  const z = N.forward(W, F, C);
  let at = 0, am = 0;
  for (let i = 1; i < 3; i++){ if (z[i] > z[at]) at = i; if (z[3+i] > z[3+am]) am = i; }
  const pf = 1 / (1 + Math.exp(z[6] - z[7]));
  const a = [at, am, pf > TH ? 1 : 0];
  if (Math.random() < EXPLORE){ const k = Math.floor(Math.random() * 3); a[k] = Math.floor(Math.random() * (k === 2 ? 2 : 3)); }
  return a;
}

function learn(){
  if (buf.length < BATCH) return;
  N.zeroGrad(G);
  for (let b = 0; b < BATCH; b++){
    const s = buf[b];
    const z = N.forward(W, s.f, C);
    const dz = new Float64Array(N.NOUT);
    for (let k = 0; k < 3; k++){
      const from = N.HEADS[k][0], cnt = N.HEADS[k][1], lab = s.a[k];
      let m = -1e9;
      for (let i = 0; i < cnt; i++) if (z[from+i] > m) m = z[from+i];
      let tot = 0; const p = new Float64Array(cnt);
      for (let i = 0; i < cnt; i++){ const e = Math.exp(z[from+i] - m); p[i] = e; tot += e; }
      let best = 0;
      for (let i = 0; i < cnt; i++){ p[i] /= tot; if (p[i] > p[best]) best = i; }
      if (best === lab) goods++;
      for (let i = 0; i < cnt; i++) dz[from+i] += (p[i] - (i === lab ? 1 : 0)) / BATCH;
    }
    N.backward(W, s.f, C, dz, G);
  }
  adam.step(G, 1);
  steps++; samples += BATCH; buf = [];
  if (steps % 20 === 0) logLine('step ' + steps + ' 样本 ' + samples + ' 老师一致率 ' + (100 * goods / (steps * BATCH * 3)).toFixed(1) + '%');
  if (steps % 40 === 0) save();
}

function save(){
  const w = { dims: W.dims, w1: Array.from(W.w1), b1: Array.from(W.b1), w2: Array.from(W.w2), b2: Array.from(W.b2), w3: Array.from(W.w3), b3: Array.from(W.b3) };
  fs.writeFileSync(outW + '.tmp', JSON.stringify(w)); fs.renameSync(outW + '.tmp', outW);
  fs.writeFileSync(outP + '.tmp', JSON.stringify({ episodes: eps, steps, samples, teachers: TEACHERS, updatedAt: new Date().toISOString() }));
  fs.renameSync(outP + '.tmp', outP);
}
process.on('SIGINT', () => { save(); process.exit(0); });
process.on('SIGTERM', () => { save(); process.exit(0); });

let T = 0, student = null, shim = null;
function startEpisode(){
  const plan = [{ b: brains.find(b => b.short === 'neuro'), k: 0 }];
  const used = new Set();
  for (let i = 0; i < OPPS; i++){
    let idx = Math.floor(Math.random() * pool.length), guard = 0;
    while (used.has(idx) && guard++ < 40) idx = Math.floor(Math.random() * pool.length);
    used.add(idx);
    plan.push({ b: pool[idx], k: 0 });
  }
  API.newMatch(plan);
  student = API.tanks().find(t => t.brain.short === 'neuro');
  shim = { mem: {}, events: [], sources: brains };
  student.api.every = DEC;
  student.api.noAssist = true;
  const tIdx = Math.floor(Math.random() * teacherApis.length);
  const TA = teacherApis[tIdx];
  student.api.decide = function(s){
    // 老师在同一条状态上的标准答案
    shim.self = s.self; shim.enemies = s.enemies; shim.bullets = s.bullets;
    shim.walls = s.walls; shim.util = s.util; shim.W = s.W; shim.H = s.H;
    shim.dt = s.dt; shim.round = s.round;
    let ta = null;
    try { ta = TA.api.decide(shim); } catch(e){ ta = null; }
    const a = act(s);
    if (ta){
      const lab = [ta.turn > 0.5 ? 2 : (ta.turn < -0.5 ? 0 : 1),
                   ta.move > 0.5 ? 0 : (ta.move < -0.5 ? 2 : 1),
                   ta.fire ? 1 : 0];
      const f = new Float64Array(F);
      buf.push({ f, a: lab });
      if (buf.length >= BATCH) learn();
    }
    return { turn: a[0] - 1, move: 1 - a[1], fire: a[2] === 1 };
  };
}

logLine('DAgger 开始：' + EPISODES + ' 局，老师 ' + TEACHERS.join('/') + '，对手 ' + OPPS + ' 台，lr=' + LR);
startEpisode();
let lastPhase = API.state().phase;
while (eps < EPISODES){
  API.step(1/15);
  const s = API.state();
  if ((!student.alive || s.phase === 'done' || (s.phase === 'break' && s.phase !== lastPhase))){
    eps++;
    if (eps >= EPISODES) break;
    shim = { mem: {}, events: [], sources: brains };
    startEpisode();
    lastPhase = API.state().phase;
    continue;
  }
  lastPhase = s.phase;
}
save();
logLine('DAgger 完成：' + eps + ' 局，样本 ' + samples + '，老师一致率 ' + (100 * goods / Math.max(1, steps * BATCH * 3)).toFixed(1) + '%');
