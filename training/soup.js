// 权重汤（等权平均多个快照），输出到指定文件
const fs=require('fs');
const out=process.argv[2], list=process.argv.slice(3);
function load(p){const r=JSON.parse(fs.readFileSync(p,'utf8')),W={};for(const k of ['w1','b1','w2','b2','w3','b3'])W[k]=Float64Array.from(r[k]);return W;}
const W=load(list[0]);
for(let i=1;i<list.length;i++){const W2=load(list[i]);for(const k of ['w1','b1','w2','b2','w3','b3'])for(let j=0;j<W[k].length;j++)W[k][j]+=W2[k][j];}
for(const k of ['w1','b1','w2','b2','w3','b3'])for(let j=0;j<W[k].length;j++)W[k][j]/=list.length;
const o={};for(const k of ['w1','b1','w2','b2','w3','b3'])o[k]=Array.from(W[k]);
fs.writeFileSync(out,JSON.stringify(o));
console.log('soup -> '+out);
