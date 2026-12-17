// 网格搜索：开火阈值 + 决策节拍 + 可选权重汤；14 台混战同口径评测
// 用法：node eval_grid.js <权重.json>[,<权重2.json>...] <games> [decList] [thList]
const fs = require('fs');
const E = require('./engine');
const N = require('./net');

const WPS = process.argv[2].split(',');
const GAMES = parseInt(process.argv[3] || '20', 10);
const DECS = (process.argv[4] || '0.2').split(',').map(Number);
const THS = (process.argv[5] || '0.3').split(',').map(Number);
const SEED = parseInt(process.argv[6] || '0', 10);
if (SEED){
  let st = SEED >>> 0;
  Math.random = function(){ st = (st + 0x6D2B79F5) >>> 0; let t = st;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function load(WP){
  const raw = JSON.parse(fs.readFileSync(WP, 'utf8')), W = {};
  for (const k of ['w1','b1','w2','b2','w3','b3']) W[k] = Float64Array.from(raw[k]);
  return W;
}
function soup(list){
  const W = load(list[0]);
  for (let i = 1; i < list.length; i++){
    const W2 = load(list[i]);
    for (const k of ['w1','b1','w2','b2','w3','b3']){
      for (let j = 0; j < W[k].length; j++) W[k][j] += W2[k][j];
    }
  }
  for (const k of ['w1','b1','w2','b2','w3','b3']) for (let j = 0; j < W[k].length; j++) W[k][j] /= list.length;
  return W;
}

const W = soup(WPS);
const brains = E.brains();
const API = E.load();
API.setUseTrained(false); API.setMapRandom(true); API.setRounds(5);

const C = { h1: new Float64Array(N.NH1), h2: new Float64Array(N.NH2), z: new Float64Array(N.NOUT) };
const F = new Float64Array(N.NIN);

function run(dec, th){
  const decide = (s) => {
    N.features(s, F);
    const z = N.forward(W, F, C);
    let at = 0, am = 0;
    for (let i = 1; i < 3; i++){ if (z[i] > z[at]) at = i; if (z[3+i] > z[3+am]) am = i; }
    const pf = 1 / (1 + Math.exp(z[6] - z[7]));
    return { turn: at - 1, move: 1 - am, fire: pf > th };
  };
  let k = 0, d = 0, sd = 0, alive = 0, shots = 0, hits = 0, rankSum = 0, rankN = 0;
  for (let g = 0; g < GAMES; g++){
    API.newMatch();
    const tk = API.tanks();
    const L = tk.find(t => t.brain.short === 'neuro');
    L.api.decide = decide; L.api.every = dec;
    let phase = API.state().phase, guard = 0;
    while (guard++ < 60000){
      API.step(0.0667);
      const s = API.state();
      if (s.phase !== phase && s.phase === 'done') break;
      phase = s.phase;
    }
    k += L.kills; d += L.deaths; sd += L.selfDeaths; shots += L.shots; hits += L.hits;
    if (L.deaths === 0) alive++;
    const sorted = tk.slice().sort((a, b) => (b.kills - a.kills) || (a.deaths - b.deaths));
    rankSum += sorted.indexOf(L) + 1; rankN++;
  }
  return { dec, th, kills: +(k/GAMES).toFixed(2), deaths: +(d/GAMES).toFixed(2), selfD: sd,
    zeroD: alive, hit: +(100*hits/Math.max(1,shots)).toFixed(1), rank: +(rankSum/rankN).toFixed(2) };
}
const t0 = Date.now();
const out = [];
for (const dec of DECS) for (const th of THS){
  const r = run(dec, th);
  out.push(r);
  console.log(JSON.stringify(r) + '  t=' + ((Date.now()-t0)/1000).toFixed(1) + 's');
}
out.sort((a,b) => (b.kills - a.kills) || (a.rank - b.rank));
console.log('\nTOP:');
for (const r of out.slice(0, 6)) console.log(JSON.stringify(r));
fs.writeFileSync('w/grid_' + Date.now() + '.json', JSON.stringify(out, null, 1));
