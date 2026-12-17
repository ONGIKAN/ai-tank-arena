// 进化搜索：不做规则，直接在权重空间做「变异 - 实战测评 - 择优 - 再变异」
// 用法：node evo.js <起始权重> <代数> <种群> <每只局数> [sigma0] [tag]
const fs = require('fs'), path = require('path');
const E = require('./engine'), N = require('./net');

const SEED = process.argv[2] || 'w/seed44.json';
const GENS = parseInt(process.argv[3] || '20', 10);
const POP  = parseInt(process.argv[4] || '6', 10);
const GAMES= parseInt(process.argv[5] || '8', 10);
let SIGMA  = parseFloat(process.argv[6] || '0.03');
const TAG  = process.argv[7] || 'evo';

const KEYS = ['w1','b1','w2','b2','w3','b3'];
function loadW(p){ const r = JSON.parse(fs.readFileSync(p,'utf8')), W={}; for (const k of KEYS) W[k]=Float64Array.from(r[k]); return W; }
function saveW(W,p){ const o={}; for (const k of KEYS) o[k]=Array.from(W[k]); fs.writeFileSync(p, JSON.stringify(o)); }
function clone(W){ const o={}; for (const k of KEYS) o[k]=Float64Array.from(W[k]); return o; }
function randn(){ return Math.sqrt(-2*Math.log(1-Math.random()))*Math.cos(2*Math.PI*Math.random()); }
function mutate(W, sigma){
  const C = clone(W);
  for (const k of KEYS){
    const a = C[k], scale = (k === 'b1' || k === 'b2' || k === 'b3') ? sigma * 0.5 : sigma;
    for (let i = 0; i < a.length; i++){
      if (Math.random() < 0.35) a[i] += randn() * scale;
    }
  }
  return C;
}

const brains = E.brains();
const API = E.load();
API.setUseTrained(false); API.setMapRandom(true); API.setRounds(5);
const F = new Float64Array(N.NIN);
const C = { h1: new Float64Array(N.NH1), h2: new Float64Array(N.NH2), z: new Float64Array(N.NOUT) };

// 适应度：击杀为主、生存加成、阵亡与自爆扣分；只看实战结果
function fitness(W, games, TH){
  const decide = (s) => {
    N.features(s, F);
    const z = N.forward(W, F, C);
    let at = 0, am = 0;
    for (let i = 1; i < 3; i++){ if (z[i] > z[at]) at = i; if (z[3+i] > z[3+am]) am = i; }
    const pf = 1 / (1 + Math.exp(z[6] - z[7]));
    return { turn: at-1, move: 1-am, fire: pf > TH };
  };
  let k=0,d=0,sd=0,alive=0,rankSum=0;
  for (let g=0; g<games; g++){
    API.newMatch();
    const tk = API.tanks();
    const L = tk.find(t => t.brain.short === 'neuro');
    L.api.decide = decide; L.api.every = 0.05; L.api.noAssist = true;
    let phase = API.state().phase, guard = 0;
    while (guard++ < 60000){ API.step(1/15); const s = API.state(); if (s.phase !== phase && s.phase==='done') break; phase = s.phase; }
    k += L.kills; d += L.deaths; sd += L.selfDeaths;
    if (L.deaths === 0) alive++;
    const sorted = tk.slice().sort((a,b)=>(b.kills-a.kills)||(a.deaths-b.deaths));
    rankSum += sorted.indexOf(L)+1;
  }
  const per = g => g/games;
  return { score: +(per(k)*1.0 + per(alive)*1.4 - per(d)*0.55 - per(sd)*0.15 - (rankSum/games)*0.12).toFixed(3),
           kills: +per(k).toFixed(2), deaths: +per(d).toFixed(2), zeroD: alive, rank: +(rankSum/games).toFixed(2) };
}

let best = loadW(SEED);
let bestFit = fitness(best, Math.max(10, GAMES), 0.35);
console.log('seed ' + JSON.stringify(bestFit));
saveW(best, path.join(__dirname, 'w', TAG + '_best.json'));
const logf = path.join(__dirname, 'w', TAG + '.log');

for (let gen = 1; gen <= GENS; gen++){
  const cands = [];
  for (let i = 0; i < POP; i++){
    const W = i === 0 ? clone(best) : mutate(best, SIGMA);
    const f = fitness(W, GAMES, 0.35);
    cands.push({ W, f });
  }
  cands.sort((a,b) => b.f.score - a.f.score);
  const champ = cands[0];
  const improved = champ.f.score > bestFit.score;
  if (improved){
    best = champ.W; bestFit = champ.f;
    saveW(best, path.join(__dirname, 'w', TAG + '_best.json'));
  }
  SIGMA *= 0.94;
  const line = 'gen ' + gen + ' sigma ' + SIGMA.toFixed(4) + ' best ' + JSON.stringify(bestFit)
    + ' genbest ' + JSON.stringify(champ.f) + (improved ? '  [UPDATE]' : '');
  console.log(line); fs.appendFileSync(logf, line + '\n');
}
console.log('final best ' + JSON.stringify(bestFit));
