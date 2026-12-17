// 把 40 维输入层权重扩到 44 维（前 40 列原样保留，新增 4 列小随机），用于热启动
const fs=require('fs');
const src=process.argv[2], dst=process.argv[3];
const r=JSON.parse(fs.readFileSync(src,'utf8'));
const NH1=r.b1.length, OLD=r.w1.length/NH1, NEW=44;
if(OLD!==40) throw new Error('源权重不是 40 维: '+OLD);
const w1=new Array(NH1*NEW);
for(let j=0;j<NH1;j++){
  for(let i=0;i<40;i++) w1[j*NEW+i]=r.w1[j*OLD+i];
  for(let i=40;i<NEW;i++) w1[j*NEW+i]=(Math.random()*2-1)*0.02;
}
const o={w1,b1:r.b1,w2:r.w2,b2:r.b2,w3:r.w3,b3:r.b3};
fs.writeFileSync(dst,JSON.stringify(o));
console.log('expanded '+src+' -> '+dst+' (NH1='+NH1+')');
