// 17 台名单（含变体）实战横评：分模型统计击杀/阵亡/命中/名次
const E = require('./engine');
const GAMES = parseInt(process.argv[2] || '12', 10);
const API = E.load();
API.setUseTrained(false); API.setMapRandom(true); API.setRounds(5);
const acc = {};
for (let g = 0; g < GAMES; g++){
  API.newMatch();
  const tk = API.tanks();
  let phase = API.state().phase, guard = 0;
  while (guard++ < 60000){
    API.step(1/15);
    const s = API.state();
    if (s.phase !== phase && s.phase === 'done') break;
    phase = s.phase;
  }
  const sorted = tk.slice().sort((a,b) => (b.kills-a.kills) || (a.deaths-b.deaths));
  for (const t of tk){
    const k = t.brain.short;
    const a = acc[k] || (acc[k] = { name: t.brain.name, k:0, d:0, sd:0, shots:0, hits:0, rank:0, n:0, zero:0 });
    a.k += t.kills; a.d += t.deaths; a.sd += t.selfDeaths; a.shots += t.shots; a.hits += t.hits;
    a.rank += sorted.indexOf(t) + 1; a.n++;
    if (t.deaths === 0) a.zero++;
  }
}
const rows = Object.entries(acc).map(([short, a]) => ({
  short, name: a.name,
  kills: +(a.k/a.n).toFixed(2), deaths: +(a.d/a.n).toFixed(2), selfD: +(a.sd/a.n).toFixed(2),
  hit: +(100*a.hits/Math.max(1,a.shots)).toFixed(1),
  rank: +(a.rank/a.n).toFixed(2), zeroPct: +(100*a.zero/a.n).toFixed(0)
}));
rows.sort((x,y) => (y.kills - x.kills) || (x.rank - y.rank));
console.log('games=' + GAMES + ' tanks=' + Object.keys(acc).length);
for (const r of rows) console.log(String(r.kills).padStart(5) + '  ' + String(r.deaths).padStart(4) + '  sd' + String(r.selfD).padStart(4)
  + '  hit' + String(r.hit).padStart(5) + '%  rank' + String(r.rank).padStart(5) + '  zero' + String(r.zeroPct).padStart(3)
  + '%  ' + r.short);
