// 用最终页面里的 neuro 代码本体跑 14 台混战，验证交付物真实表现
const fs=require('fs'),E=require('./engine');
const html=fs.readFileSync('../ai-tank-arena.html','utf8');
const s0=html.indexOf('<script>'),s1=html.indexOf('</script>',s0);
const SRC=html.slice(s0+8,s1);
const key='const BRAINS = ';const p=SRC.indexOf(key);
let i=p+key.length,d=0,is=false,esc=false,start=i;
for(;i<SRC.length;i++){const c=SRC[i];if(is){if(esc)esc=false;else if(c==='\\')esc=true;else if(c==='"')is=false;}else{if(c==='"')is=true;else if(c==='[')d++;else if(c===']'){d--;if(d===0){i++;break;}}}}
const brains=JSON.parse(SRC.slice(start,i));
const nb=brains.find(b=>b.short==='neuro');
const decide=new Function(nb.code+'\n;return decide;')();
const API=E.load();API.setUseTrained(false);API.setMapRandom(true);API.setRounds(5);
const GAMES=parseInt(process.argv[2]||'6',10);
let k=0,dd=0,sd=0,zero=0,shots=0,hits=0,rankSum=0;
for(let g=0;g<GAMES;g++){
  API.newMatch();
  const tk=API.tanks();const L=tk.find(t=>t.brain.short==='neuro');
  L.api.decide=decide;L.api.every=0.05;L.api.noAssist=true;
  let phase=API.state().phase,guard=0;
  while(guard++<60000){API.step(1/15);const s=API.state();if(s.phase!==phase&&s.phase==='done')break;phase=s.phase;}
  k+=L.kills;dd+=L.deaths;sd+=L.selfDeaths;shots+=L.shots;hits+=L.hits;
  if(L.deaths===0)zero++;
  const sorted=tk.slice().sort((a,b)=>(b.kills-a.kills)||(a.deaths-b.deaths));
  rankSum+=sorted.findIndex(t=>t===L)+1;
}
console.log(JSON.stringify({games:GAMES,killsPerRound:+(k/GAMES).toFixed(2),deathsPerRound:+(dd/GAMES).toFixed(2),selfDeaths:sd,zeroDeathGames:zero,hitRatePct:+(100*hits/Math.max(1,shots)).toFixed(1),avgRank:+(rankSum/GAMES).toFixed(2)}));
