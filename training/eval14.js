// 14 台实战评测：NEURO 换成指定权重，跑 N 局 5 回合制对局，统计击杀 / 阵亡 / 存活 / 名次
// 用法：node eval14.js <权重.json> [局数] [dt] [dec]
const fs = require('fs');
const path = require('path');
const E = require('./engine');
const N = require('./net');

const WP = process.argv[2];
const GAMES = parseInt(process.argv[3] || '20', 10);
const DT = parseFloat(process.argv[4] || '0.0667');
const DEC = parseFloat(process.argv[5] || '0.2');

const raw = JSON.parse(fs.readFileSync(WP, 'utf8'));
const W = {};
for (const k of ['w1','b1','w2','b2','w3','b3']) W[k] = Float64Array.from(raw[k]);

const brains = E.brains();
const API = E.load();
API.setUseTrained(false); API.setMapRandom(true); API.setRounds(5);

const C = { h1: new Float64Array(N.NH1), h2: new Float64Array(N.NH2), z: new Float64Array(N.NOUT) };
const F = new Float64Array(N.NIN);
function decide(s){
  N.features(s, F);
  const z = N.forward(W, F, C);
  let at = 0, am = 0;
  for (let i = 1; i < 3; i++){ if (z[i] > z[at]) at = i; if (z[3 + i] > z[3 + am]) am = i; }
  const pf = 1 / (1 + Math.exp(z[6] - z[7]));
  return { turn: at - 1, move: 1 - am, fire: pf > 0.3 };
}

let k = 0, d = 0, sd = 0, alive = 0, shots = 0, hits = 0, rankSum = 0, rankN = 0, selfKillByOpp = 0;
const ranks = [0,0,0,0,0,0,0,0,0,0,0,0,0,0];
for (let g = 0; g < GAMES; g++){
  API.newMatch();
  const tk = API.tanks();
  const L = tk.find(t => t.brain.short === 'neuro');
  L.api.decide = decide; L.api.every = DEC;
  let phase = API.state().phase, guard = 0;
  while (guard++ < 60000){
    API.step(DT);
    const s = API.state();
    if (s.phase !== phase && s.phase === 'done') break;
    phase = s.phase;
  }
  k += L.kills; d += L.deaths; sd += L.selfDeaths; shots += L.shots; hits += L.hits;
  const aliveNow = L.deaths === 0;
  if (aliveNow) alive++;
  // 名次：按击杀降序、阵亡升序
  const sorted = tk.slice().sort((a, b) => (b.kills - a.kills) || (a.deaths - b.deaths));
  const pos = sorted.findIndex(t => t === L);
  ranks[pos]++; rankSum += pos + 1; rankN++;
}
console.log(JSON.stringify({
  weights: path.basename(WP), games: GAMES,
  killsPerRound: +(k / GAMES).toFixed(2),
  deathsPerRound: +(d / GAMES).toFixed(2),
  selfDeaths: sd,
  zeroDeathGames: alive, zeroDeathPct: +(100 * alive / GAMES).toFixed(1),
  hitRatePct: +(100 * hits / Math.max(1, shots)).toFixed(1),
  avgRank: +(rankSum / Math.max(1, rankN)).toFixed(2),
  ranks: ranks
}, null, 2));
