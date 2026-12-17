// 门控进化：同代所有候选打同一批地图（配对比较），冠军必须通过 30 局独立复验才替换现任
// 用法：node evo3.js <起始权重> <代数> <种群> <每只局数> <sigma0> <tag>
const fs = require('fs'), path = require('path');
const E = require('./engine'), N = require('./net');
const SEED = process.argv[2], GENS = parseInt(process.argv[3]||'20',10), POP = parseInt(process.argv[4]||'6',10);
const GAMES = parseInt(process.argv[5]||'10',10);
let SIG = parseFloat(process.argv[6]||'0.02'); const TAG = process.argv[7]||'evo3';
const WK=parseFloat(process.env.WK||'1.0'), WZ=parseFloat(process.env.WZ||'1.4'), WD=parseFloat(process.env.WD||'0.55'), WR=parseFloat(process.env.WR||'0.12'), SD=parseFloat(process.env.SD||'0.15');
const KEYS = ['w1','b1','w2','b2','w3','b3'];
const loadW = p => { const r = JSON.parse(fs.readFileSync(p,'utf8')), W={}; for (const k of KEYS) W[k]=Float64Array.from(r[k]); return W; };
const saveW = (W,p) => { const o={}; for (const k of KEYS) o[k]=Array.from(W[k]); fs.writeFileSync(p, JSON.stringify(o)); };
const clone = W => { const o={}; for (const k of KEYS) o[k]=Float64Array.from(W[k]); return o; };
const randn = () => Math.sqrt(-2*Math.log(1-Math.random()))*Math.cos(2*Math.PI*Math.random());
function mutate(W, sigma){
  const C = clone(W);
  for (const k of KEYS){ const a=C[k], sc=(k[0]==='b')?sigma*0.5:sigma;
    for (let i=0;i<a.length;i++) if (Math.random()<0.3) a[i]+=randn()*sc; }
  return C;
}
const API = E.load(); API.setUseTrained(false); API.setMapRandom(true); API.setRounds(5);
const F = new Float64Array(N.NIN);
const C = { h1:new Float64Array(N.NH1), h2:new Float64Array(N.NH2), z:new Float64Array(N.NOUT) };
function fitness(W, games, th, seed){
  let st = seed>>>0;
  const rnd = Math.random;
  Math.random = function(){ st=(st+0x6D2B79F5)>>>0; let t=st; t=Math.imul(t^(t>>>15),t|1); t^=t+Math.imul(t^(t>>>7),t|61); return ((t^(t>>>14))>>>0)/4294967296; };
  const decide = (s) => { N.features(s,F); const z=N.forward(W,F,C);
    let at=0,am=0; for(let i=1;i<3;i++){ if(z[i]>z[at])at=i; if(z[3+i]>z[3+am])am=i; }
    const pf=1/(1+Math.exp(z[6]-z[7])); return {turn:at-1,move:1-am,fire:pf>th}; };
  let k=0,d=0,sd=0,alive=0,rankSum=0;
  for (let g=0; g<games; g++){
    API.newMatch();
    const tk=API.tanks(); const L=tk.find(t=>t.brain.short==='neuro');
    L.api.decide=decide; L.api.every=0.05; L.api.noAssist=true;
    let phase=API.state().phase, guard=0;
    while(guard++<60000){ API.step(1/15); const s=API.state(); if(s.phase!==phase&&s.phase==='done')break; phase=s.phase; }
    k+=L.kills; d+=L.deaths; sd+=L.selfDeaths; if(L.deaths===0)alive++;
    const sorted=tk.slice().sort((a,b)=>(b.kills-a.kills)||(a.deaths-b.deaths)); rankSum+=sorted.indexOf(L)+1;
  }
  Math.random = rnd;
  const per = v => v/games;
  return { score:+(WK*per(k)+WZ*per(alive)-WD*per(d)-SD*per(sd)-WR*per(rankSum)).toFixed(3),
           kills:+per(k).toFixed(2), deaths:+per(d).toFixed(2), zeroD:alive, rank:+per(rankSum).toFixed(2) };
}
const logf = path.join(__dirname,'w',TAG+'.log');
let best = loadW(SEED);
let bestFit = fitness(best, 30, 0.35, 1001);
let bestTh = 0.35;
console.log('seed 30 局复验 ' + JSON.stringify(bestFit));
saveW(best, path.join(__dirname,'w',TAG+'_best.json'));
for (let gen=1; gen<=GENS; gen++){
  let champ=null, champTh=bestTh;
  const ths = [0.3, 0.35, 0.4];
  for (const th of ths){ if (th !== bestTh) continue; }
  for (let i=0;i<POP;i++){
    const W = i===0?clone(best):mutate(best,SIG);
    const th = 0.35;
    const f = fitness(W, GAMES, th, 5000+gen*97);
    if (!champ || f.score>champ.f.score) champ={W,f,th};
  }
  let line='gen '+gen+' sigma '+SIG.toFixed(4)+' genbest '+JSON.stringify(champ.f);
  // 门控：代冠军必须与现任在 30 局上比较，胜出才替换
  const cand = fitness(champ.W, 30, 0.35, 9001+gen);
  line += ' 复验 '+JSON.stringify(cand);
  if (cand.score > bestFit.score + 0.05){
    best = champ.W; bestFit = cand; bestTh = 0.35;
    saveW(best, path.join(__dirname,'w',TAG+'_best.json'));
    line += '  [替换现任]';
  }
  SIG *= 0.95;
  console.log(line); fs.appendFileSync(logf, line+'\n');
}
console.log('final ' + JSON.stringify(bestFit));
