// 策略集成：多个权重各自前向，logits 取平均后再决策（不改权重，纯推理集成）
// 用法：node eval_ens.js <w1,w2,...> <games> [dec] [th] [seed]
const fs = require('fs');
const E = require('./engine'), N = require('./net');
const WP = process.argv[2].split(',');
const GAMES = parseInt(process.argv[3] || '20', 10);
const DEC = parseFloat(process.argv[4] || '0.05');
const TH = parseFloat(process.argv[5] || '0.35');
const SEED = parseInt(process.argv[6] || '0', 10);
if (SEED){ let st = SEED >>> 0;
  Math.random = function(){ st = (st + 0x6D2B79F5) >>> 0; let t = st;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const WS = WP.map(p => { const r = JSON.parse(fs.readFileSync(p, 'utf8')), W = {};
  for (const k of ['w1','b1','w2','b2','w3','b3']) W[k] = Float64Array.from(r[k]); return W; });
const API = E.load(); API.setUseTrained(false); API.setMapRandom(true); API.setRounds(5);
const F = new Float64Array(N.NIN);
const C = { h1: new Float64Array(N.NH1), h2: new Float64Array(N.NH2), z: new Float64Array(N.NOUT) };
const Z = new Float64Array(N.NOUT);

const decide = (s) => {
  N.features(s, F);
  Z.fill(0);
  for (const W of WS){ const z = N.forward(W, F, C); for (let i = 0; i < N.NOUT; i++) Z[i] += z[i] / WS.length; }
  let at = 0, am = 0;
  for (let i = 1; i < 3; i++){ if (Z[i] > Z[at]) at = i; if (Z[3+i] > Z[3+am]) am = i; }
  const pf = 1 / (1 + Math.exp(Z[6] - Z[7]));
  return { turn: at - 1, move: 1 - am, fire: pf > TH };
};

let k=0,d=0,sd=0,alive=0,shots=0,hits=0,rankSum=0;
for (let g = 0; g < GAMES; g++){
  API.newMatch();
  const tk = API.tanks();
  const L = tk.find(t => t.brain.short === 'neuro');
  L.api.decide = decide; L.api.every = DEC; L.api.noAssist = true;
  let phase = API.state().phase, guard = 0;
  while (guard++ < 60000){ API.step(1/15); const s = API.state(); if (s.phase !== phase && s.phase === 'done') break; phase = s.phase; }
  k += L.kills; d += L.deaths; sd += L.selfDeaths; shots += L.shots; hits += L.hits;
  if (L.deaths === 0) alive++;
  const sorted = tk.slice().sort((a,b)=>(b.kills-a.kills)||(a.deaths-b.deaths));
  rankSum += sorted.indexOf(L)+1;
}
console.log(JSON.stringify({ ens: WP.length, dec: DEC, th: TH, kills: +(k/GAMES).toFixed(2), deaths: +(d/GAMES).toFixed(2),
  selfD: sd, zeroD: alive, hit: +(100*hits/Math.max(1,shots)).toFixed(1), rank: +(rankSum/GAMES).toFixed(2) }));
