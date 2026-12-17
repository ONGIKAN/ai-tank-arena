// NEURO 研究版训练器：REINFORCE + 优势标准化 + 熵正则 + 生存/命中塑形
// 用法：node train2.js <局数> <lr> <gamma> <tag> [--resume] [--opps 3] [--dt 0.0667] [--dec 0.2]
//        [--temp 1.0] [--batch 48] [--ent 0.01] [--seedw 权重.json]
const fs = require('fs');
const path = require('path');
const E = require('./engine');
const N = require('./net');

const argv = process.argv.slice(2);
const flags = argv.filter(a => a.startsWith('--'));
const nums = argv.filter(a => !a.startsWith('--'));
const GAMES = parseInt(nums[0] || '2000', 10);
const LR = parseFloat(nums[1] || '0.0008');
const GAMMA = parseFloat(nums[2] || '0.99');
const TAG = nums[3] || 'run';
function opt(name, def){
  const hit = flags.find(a => a.startsWith('--' + name + '='));
  return hit ? hit.split('=')[1] : def;
}
const OPPS = parseInt(opt('opps', '3'), 10);
const DT = parseFloat(opt('dt', '0.0667'));
const DEC = parseFloat(opt('dec', '0.2'));
const TEMP = parseFloat(opt('temp', '1.0'));
const BATCH = parseInt(opt('batch', '48'), 10);
const ENT = parseFloat(opt('ent', '0.01'));
const SEEDW = opt('seedw', '');
const RHIT = parseFloat(opt('rhit', '3.0'));     // 每次打掉对面一滴血
const RKILL = parseFloat(opt('rkill', '1.0'));   // 每次击杀
const RDEATH = parseFloat(opt('rdeath', '1.5')); // 自己阵亡
const RHP = parseFloat(opt('rhp', '1.2'));       // 自己掉一滴血
const RSURV = parseFloat(opt('rsurv', '1.0'));   // 活到回合结束
const RAIM = parseFloat(opt('raim', '2.0'));     // 潜力瞄准
const RESUME = flags.includes('--resume');

const outW = path.join(__dirname, 'w', TAG + '.json');
const outP = path.join(__dirname, 'w', TAG + '.progress.json');
fs.mkdirSync(path.join(__dirname, 'w'), { recursive: true });

function logLine(msg){
  const line = new Date().toISOString() + ' ' + msg;
  console.log(line);
  try { fs.appendFileSync(path.join(__dirname, 'w', TAG + '.log'), line + '\n'); } catch (e) {}
}

/* ---------- 权重 ---------- */
let W;
if ((RESUME && fs.existsSync(outW)) || (SEEDW && fs.existsSync(SEEDW))){
  const src = (RESUME && fs.existsSync(outW)) ? outW : SEEDW;
  W = JSON.parse(fs.readFileSync(src, 'utf8'));
  logLine('载入权重 ' + path.basename(src));
} else {
  W = N.newNet(0.08);
  logLine('随机初始化权重');
}

const brains = E.brains();
const learnerBrain = brains.find(b => b.short === 'neuro');
const pool = brains.filter(b => b.short !== 'neuro');

const API = E.load();
API.setUseTrained(false);
API.setMapRandom(true);
API.setRounds(1);

/* ---------- 每局状态 ---------- */
const F = new Float64Array(N.NIN);
let recs = [];          // {f,h1,h2,a,logp,ent,rew}
let curRec = null;
let prevAligned = 0;
let last = { kills: 0, hits: 0, hp: 3, deaths: 0 };
let learner = null;
let episodeKills = 0, episodeShots = 0, episodeHits = 0, epBaseShots = 0, epBaseHits = 0;

const CACHE = { h1: new Float64Array(N.NH1), h2: new Float64Array(N.NH2), z: new Float64Array(N.NOUT) };

function alignedNow(s){
  const es = s.enemies;
  if (!es || !es.length) return 0;
  let bd = 1e9, bi = -1;
  for (let i = 0; i < es.length; i++){
    const dx = es[i].x - s.self.x, dy = es[i].y - s.self.y, d = dx * dx + dy * dy;
    if (d < bd){ bd = d; bi = i; }
  }
  const e = es[bi], lp = s.util.lead(e, Math.sqrt(bd) / 340);
  const br = Math.atan2(lp.y - s.self.y, lp.x - s.self.x) - s.self.a;
  return Math.cos(br);
}

function policyDecide(s, train){
  N.features(s, F);
  const f = new Float64Array(F);              // 快照（后续帧会覆盖）
  const z = N.forward(W, f, CACHE);
  const act = N.sample(z, TEMP);
  if (train){
    const rec = {
      f: f,
      h1: new Float64Array(CACHE.h1), h2: new Float64Array(CACHE.h2), z: new Float64Array(CACHE.z),
      a: act.a, logp: act.logp, ent: act.ent, rew: 0
    };
    // 潜力瞄准奖励：对准量提升给正反馈
    const al = alignedNow(s);
    if (al > prevAligned) rec.rew += RAIM * (al - prevAligned);
    prevAligned = al;
    // 怠惰惩罚：明明看得见敌人、不动也不开火
    if (act.move === 0 && !act.fire && s.enemies.length && al > 0.5) rec.rew -= 0.4;
    recs.push(rec);
    curRec = rec;
  }
  return { turn: act.turn, move: act.move, fire: act.fire };
}

function startEpisode(){
  const plan = [{ b: learnerBrain, k: 0 }];
  const used = new Set();
  for (let i = 0; i < OPPS; i++){
    let idx = Math.floor(Math.random() * pool.length);
    let guard = 0;
    while (used.has(idx) && guard++ < 40) idx = Math.floor(Math.random() * pool.length);
    used.add(idx);
    plan.push({ b: pool[idx], k: 0 });
  }
  // 打乱位置
  for (let i = plan.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); const t = plan[i]; plan[i] = plan[j]; plan[j] = t; }
  API.newMatch(plan);
  learner = API.tanks().find(t => t.brain.short === 'neuro');
  learner.api.decide = function(s){ return policyDecide(s, true); };
  learner.api.every = DEC;
  recs = []; curRec = null; prevAligned = 0;
  last = { kills: learner.kills, hits: learner.hits, hp: learner.hp, deaths: learner.deaths };
  episodeKills = 0; episodeShots = learner.shots || 0; episodeHits = learner.hits || 0;
  epBaseShots = learner.shots || 0; epBaseHits = learner.hits || 0;
  return API.state();
}

/* ---------- 训练主体 ---------- */
const adam = N.makeAdam(W, LR);
const G = N.gradBuf(W);
let done = 0, t0 = Date.now(), batchRecs = [], batchEps = 0;
let sumRew = 0, sumKills = 0, sumDeaths = 0, sumSurvive = 0, sumHits = 0, sumShots = 0;
let lastSaveEp = 0;

logLine('开始：目标 ' + GAMES + ' 局，lr=' + LR + ' γ=' + GAMMA + ' 对手=' + OPPS + ' dt=' + DT + ' dec=' + DEC + ' temp=' + TEMP + ' ent=' + ENT);

let st = startEpisode();
let lastPhase = st.phase;

function finishEpisode(){
  const alive = learner.alive;
  // 终局奖励：活到最后 + 击杀数加成
  const term = (alive ? RSURV : 0) + 0.5 * Math.min(4, episodeKills);
  if (recs.length){
    if (alive) recs[recs.length - 1].rew += term;
    else recs[recs.length - 1].rew += 0.5 * Math.min(4, episodeKills);
  }
  // 折扣回报
  let g = 0;
  for (let i = recs.length - 1; i >= 0; i--){ g = recs[i].rew + GAMMA * g; recs[i].G = g; }
  for (const r of recs) batchRecs.push(r);
  batchEps++;
  sumRew += recs.reduce((a, r) => a + r.rew, 0);
  sumKills += episodeKills;
  sumDeaths += alive ? 0 : 1;
  sumSurvive += alive ? 1 : 0;
  sumHits += Math.max(0, (learner.hits || 0) - epBaseHits);
  sumShots += Math.max(1, (learner.shots || 0) - epBaseShots);
  done++;
  if (batchEps >= BATCH) applyBatch();
}

function applyBatch(){
  if (!batchRecs.length){ batchEps = 0; return; }
  let n = 0, s = 0, s2 = 0;
  for (const r of batchRecs){ s += r.G; s2 += r.G * r.G; n++; }
  const mean = s / n;
  const sd = Math.sqrt(Math.max(1e-6, s2 / n - mean * mean)) + 1e-6;
  N.zeroGrad(G);
  for (const r of batchRecs){
    const A = (r.G - mean) / sd;
    const dz = new Float64Array(N.NOUT);
    for (let k = 0; k < 3; k++){
      const from = N.HEADS[k][0], cnt = N.HEADS[k][1];
      const p = new Float64Array(cnt);
      let m = -1e9;
      for (let i = 0; i < cnt; i++){ const v = r.z[from + i] / 1; if (v > m) m = v; }
      let tot = 0;
      for (let i = 0; i < cnt; i++){ const e = Math.exp(r.z[from + i] - m); p[i] = e; tot += e; }
      for (let i = 0; i < cnt; i++) p[i] /= tot;
      let H = 0;
      for (let i = 0; i < cnt; i++) if (p[i] > 1e-12) H -= p[i] * Math.log(p[i]);
      for (let i = 0; i < cnt; i++){
        const onehot = (i === r.a[k]) ? 1 : 0;
        dz[from + i] += A * (p[i] - onehot) + ENT * p[i] * (Math.log(p[i] + 1e-12) + H);
      }
    }
    N.backward(W, r.f, { h1: r.h1, h2: r.h2 }, dz, G);
  }
  adam.step(G, 1 / batchRecs.length);
  N.clipWeights(W, 6);
  batchRecs = []; batchEps = 0;

  const epsPerSec = done / ((Date.now() - t0) / 1000);
  const etaH = (GAMES - done) / Math.max(1e-6, epsPerSec) / 3600;
  logLine('ep ' + done + ' 回报 ' + (sumRew / Math.max(1, done)).toFixed(3)
    + ' 击杀 ' + (sumKills / Math.max(1, done)).toFixed(2)
    + ' 存活 ' + (100 * sumSurvive / Math.max(1, done)).toFixed(1) + '%'
    + ' 命中率 ' + (sumShots ? (100 * sumHits / sumShots).toFixed(1) : '0.0') + '%'
    + ' ' + epsPerSec.toFixed(1) + ' 局/秒 ETA ' + etaH.toFixed(2) + 'h');
  save();
}

function save(){
  const snapEvery = parseInt(process.env.SNAP || '0', 10);
  const w = { dims: W.dims, w1: Array.from(W.w1), b1: Array.from(W.b1), w2: Array.from(W.w2), b2: Array.from(W.b2), w3: Array.from(W.w3), b3: Array.from(W.b3) };
  fs.writeFileSync(outW + '.tmp', JSON.stringify(w));
  fs.renameSync(outW + '.tmp', outW);
  if (snapEvery > 0 && done % snapEvery === 0 && done > 0){
    fs.writeFileSync(path.join(__dirname, 'w', TAG + '_ep' + done + '.json'), JSON.stringify(w));
  }
  fs.writeFileSync(outP + '.tmp', JSON.stringify({ episodes: done, target: GAMES, lr: LR, gamma: GAMMA, opps: OPPS, dec: DEC, temp: TEMP, ent: ENT, cum: (W.cum || 0) + done, updatedAt: new Date().toISOString() }));
  fs.renameSync(outP + '.tmp', outP);
}

process.on('SIGINT', () => { logLine('收到中断，存档后退出（' + done + ' 局）'); save(); process.exit(0); });
process.on('SIGTERM', () => { save(); process.exit(0); });

while (done < GAMES){
  API.step(DT);
  const s2 = API.state();
  // 统计增量：伤害/击杀/掉血
  const dHits = learner.hits - last.hits;
  const dKills = learner.kills - last.kills;
  const dHp = last.hp - learner.hp;
  if (dHits > 0 || dKills > 0 || dHp > 0){
    if (curRec){
      if (dHits > 0) curRec.rew += RHIT * dHits;
      if (dKills > 0){ curRec.rew += RKILL * dKills; episodeKills += dKills; }
      if (dHp > 0) curRec.rew -= RHP * dHp;
    }
    last.hits = learner.hits; last.kills = learner.kills; last.hp = learner.hp;
  }
  if (!learner.alive){
    if (curRec) curRec.rew -= RDEATH;
    finishEpisode();
    if (done >= GAMES) break;
    st = startEpisode(); lastPhase = st.phase;
    continue;
  }
  if (s2.phase !== lastPhase){
    if (s2.phase === 'break' || s2.phase === 'done'){
      finishEpisode();
      if (done >= GAMES) break;
      st = startEpisode(); lastPhase = st.phase;
      continue;
    }
    lastPhase = s2.phase;
  }
}

save();
logLine('完成：' + done + ' 局，用时 ' + ((Date.now() - t0) / 60000).toFixed(1) + ' 分钟');
process.exit(0);
