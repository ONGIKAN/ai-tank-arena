// 40 维观测 + 96-64-8 策略网络（tanh 两层），纯 JS 手写前向 / 反向 / Adam
const NIN = 40, NH1 = 96, NH2 = 64, NOUT = 8;

function nnRay(walls, x0, y0, ang, maxd){
  const dx = Math.cos(ang), dy = Math.sin(ang);
  let best = maxd;
  for (let i = 0; i < walls.length; i++){
    const w = walls[i];
    let tmin = 0, tmax = best;
    if (Math.abs(dx) < 1e-9){ if (x0 < w.x || x0 > w.x + w.w) continue; }
    else {
      let t1 = (w.x - x0) / dx, t2 = (w.x + w.w - x0) / dx;
      if (t1 > t2){ const tt = t1; t1 = t2; t2 = tt; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
    }
    if (Math.abs(dy) < 1e-9){ if (y0 < w.y || y0 > w.y + w.h) continue; }
    else {
      let t1 = (w.y - y0) / dy, t2 = (w.y + w.h - y0) / dy;
      if (t1 > t2){ const tt = t1; t1 = t2; t2 = tt; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
    }
    if (tmax >= tmin && tmin > 0 && tmin < best) best = tmin;
  }
  return best;
}
function c1(v){ return v > 1 ? 1 : (v < -1 ? -1 : v); }

// 40 维观测（与线上 NEURO-1 完全一致的 v2 版）
function features(s, out){
  const self = s.self, es = s.enemies, bs = s.bullets;
  const WW = s.W || 1720, HH = s.H || 1160;
  out[0] = self.x / WW; out[1] = self.y / HH;
  out[2] = Math.cos(self.a); out[3] = Math.sin(self.a);
  out[4] = Math.min(1, Math.max(0, self.cool / 0.55));
  let bd = 1e9, bi = -1, bd2 = 1e9, b2i = -1;
  for (let i = 0; i < es.length; i++){
    const e = es[i], dx = e.x - self.x, dy = e.y - self.y, d = Math.sqrt(dx * dx + dy * dy);
    if (d < bd){ bd2 = bd; b2i = bi; bd = d; bi = i; }
    else if (d < bd2){ bd2 = d; b2i = i; }
  }
  if (bi >= 0){
    const e = es[bi], dx = e.x - self.x, dy = e.y - self.y;
    const br = Math.atan2(dy, dx) - self.a;
    out[5] = 1; out[6] = dx / 600; out[7] = dy / 600;
    out[8] = Math.min(1, bd / 900);
    out[9] = Math.sin(br); out[10] = Math.cos(br);
    out[11] = s.util.los(self.x, self.y, e.x, e.y) ? 1 : 0;
  } else { for (let i = 5; i <= 11; i++) out[i] = 0; }
  out[12] = Math.min(1, es.length / 8);
  let b1 = -1, bb2 = -1, d1 = 1e9, d2 = 1e9;
  for (let i = 0; i < bs.length; i++){
    const b = bs[i]; if (b.own) continue;
    const dx = b.x - self.x, dy = b.y - self.y, d = dx * dx + dy * dy;
    if (d < d1){ d2 = d1; bb2 = b1; d1 = d; b1 = i; }
    else if (d < d2){ d2 = d; bb2 = i; }
  }
  for (let k = 0; k < 2; k++){
    const idx = 13 + k * 4, id = k === 0 ? b1 : bb2;
    if (id < 0){ out[idx] = 0; out[idx + 1] = 0; out[idx + 2] = 0; out[idx + 3] = 0; }
    else {
      const b = bs[id];
      out[idx] = (b.x - self.x) / 400; out[idx + 1] = (b.y - self.y) / 400;
      out[idx + 2] = Math.cos(b.a) * 0.2; out[idx + 3] = Math.sin(b.a) * 0.2;
    }
  }
  for (let k = 0; k < 8; k++) out[21 + k] = Math.min(1, nnRay(s.walls, self.x, self.y, self.a + k * Math.PI / 4, 320) / 320);
  out[29] = (bi >= 0 && out[11] > 0.5 && bd < 520 && Math.abs(Math.sin(Math.atan2(es[bi].y - self.y, es[bi].x - self.x) - self.a)) < 0.12) ? 1 : 0;
  if (bi >= 0){
    const e = es[bi], lp = s.util.lead(e, bd / 340);
    const br2 = Math.atan2(lp.y - self.y, lp.x - self.x) - self.a;
    out[30] = Math.sin(br2); out[31] = Math.cos(br2);
    out[32] = s.util.los(self.x, self.y, lp.x, lp.y) ? 1 : 0;
  } else { out[30] = 0; out[31] = 0; out[32] = 0; }
  out[33] = Math.min(1, Math.max(0, (self.hp === undefined ? 3 : self.hp) / 3));
  if (bi >= 0){
    const e = es[bi], dx = e.x - self.x, dy = e.y - self.y;
    const ux = dx / Math.max(1e-6, bd), uy = dy / Math.max(1e-6, bd);
    const vx = e.vx || 0, vy = e.vy || 0;
    out[34] = c1(vx / 112); out[35] = c1(vy / 112);
    out[36] = c1(-(vx * ux + vy * uy) / 112);
    out[37] = Math.min(1, nnRay(s.walls, self.x, self.y, Math.atan2(dy, dx), bd) / Math.max(1, bd));
  } else { out[34] = 0; out[35] = 0; out[36] = 0; out[37] = 0; }
  if (b2i >= 0){
    const e = es[b2i];
    out[38] = Math.min(1, bd2 / 900);
    out[39] = c1(Math.sin(Math.atan2(e.y - self.y, e.x - self.x) - self.a));
  } else { out[38] = 1; out[39] = 0; }
  return out;
}

function zeros(n){ return new Float64Array(n); }
function randn(){ return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()); }

function newNet(scale){
  const sc = scale || 0.08;
  const W = {
    w1: zeros(NH1 * NIN), b1: zeros(NH1),
    w2: zeros(NH2 * NH1), b2: zeros(NH2),
    w3: zeros(NOUT * NH2), b3: zeros(NOUT),
    dims: { nin: NIN, nh1: NH1, nh2: NH2, nout: NOUT }
  };
  for (let i = 0; i < W.w1.length; i++) W.w1[i] = randn() * sc;
  for (let i = 0; i < W.w2.length; i++) W.w2[i] = randn() * (sc * 1.2);
  for (let i = 0; i < W.w3.length; i++) W.w3[i] = randn() * (sc * 1.5);
  return W;
}

const CACHE = { h1: zeros(NH1), h2: zeros(NH2), z: zeros(NOUT) };

function forward(W, f, cache){
  const c = cache || CACHE;
  for (let j = 0; j < NH1; j++){
    let sum = W.b1[j]; const o = j * NIN;
    for (let i = 0; i < NIN; i++) sum += W.w1[o + i] * f[i];
    c.h1[j] = Math.tanh(sum);
  }
  for (let j = 0; j < NH2; j++){
    let sum = W.b2[j]; const o = j * NH1;
    for (let i = 0; i < NH1; i++) sum += W.w2[o + i] * c.h1[i];
    c.h2[j] = Math.tanh(sum);
  }
  for (let j = 0; j < NOUT; j++){
    let sum = W.b3[j]; const o = j * NH2;
    for (let i = 0; i < NH2; i++) sum += W.w3[o + i] * c.h2[i];
    c.z[j] = sum;
  }
  return c.z;
}

const HEADS = [[0, 3], [3, 3], [6, 2]];
function softmax(z, from, n, temp, out){
  let m = -1e9;
  for (let i = 0; i < n; i++){ const v = z[from + i] / temp; if (v > m) m = v; }
  let s = 0;
  for (let i = 0; i < n; i++){ const e = Math.exp(z[from + i] / temp - m); out[i] = e; s += e; }
  for (let i = 0; i < n; i++) out[i] /= s;
  return out;
}

const P = [zeros(3), zeros(3), zeros(2)];
function sample(logits, temp){
  const acts = [0, 0, 0], logp = [0, 0, 0], ent = [0, 0, 0];
  for (let k = 0; k < 3; k++){
    const [from, n] = HEADS[k];
    const p = softmax(logits, from, n, temp, P[k]);
    let r = Math.random(), a = n - 1;
    for (let i = 0; i < n; i++){ r -= p[i]; if (r <= 0){ a = i; break; } }
    acts[k] = a; logp[k] = Math.log(Math.max(1e-9, p[a]));
    let h = 0; for (let i = 0; i < n; i++) if (p[i] > 0) h -= p[i] * Math.log(p[i]);
    ent[k] = h;
  }
  return { turn: acts[0] - 1, move: 1 - acts[1], fire: acts[2] === 1, a: acts, logp, ent };
}

// 反传：给定 dz(8)，累加到 W 的 grad 结构
function backward(W, f, cache, dz, G){
  for (let j = 0; j < NOUT; j++){
    G.b3[j] += dz[j];
    const o = j * NH2;
    for (let i = 0; i < NH2; i++) G.w3[o + i] += dz[j] * cache.h2[i];
  }
  const dh2 = G._dh2 || (G._dh2 = zeros(NH2));
  for (let i = 0; i < NH2; i++){ let s = 0; for (let j = 0; j < NOUT; j++) s += W.w3[j * NH2 + i] * dz[j]; dh2[i] = s; }
  const d2 = G._d2 || (G._d2 = zeros(NH2));
  for (let i = 0; i < NH2; i++) d2[i] = dh2[i] * (1 - cache.h2[i] * cache.h2[i]);
  for (let j = 0; j < NH2; j++){
    G.b2[j] += d2[j];
    const o = j * NH1;
    for (let i = 0; i < NH1; i++) G.w2[o + i] += d2[j] * cache.h1[i];
  }
  const dh1 = G._dh1 || (G._dh1 = zeros(NH1));
  for (let i = 0; i < NH1; i++){ let s = 0; for (let j = 0; j < NH2; j++) s += W.w2[j * NH1 + i] * d2[j]; dh1[i] = s; }
  const d1 = G._d1 || (G._d1 = zeros(NH1));
  for (let i = 0; i < NH1; i++) d1[i] = dh1[i] * (1 - cache.h1[i] * cache.h1[i]);
  for (let j = 0; j < NH1; j++){
    G.b1[j] += d1[j];
    const o = j * NIN;
    for (let i = 0; i < NIN; i++) G.w1[o + i] += d1[j] * f[i];
  }
}

function gradBuf(W){
  const G = { w1: zeros(W.w1.length), b1: zeros(W.b1.length), w2: zeros(W.w2.length), b2: zeros(W.b2.length), w3: zeros(W.w3.length), b3: zeros(W.b3.length) };
  return G;
}
function zeroGrad(G){
  for (const k of ['w1','b1','w2','b2','w3','b3']) G[k].fill(0);
}

function makeAdam(W, lr){
  const m = gradBuf(W), v = gradBuf(W);
  let t = 0;
  const b1 = 0.9, b2 = 0.999, eps = 1e-8;
  const keys = ['w1','b1','w2','b2','w3','b3'];
  return {
    step: function(G, scale){
      t++;
      const c1 = 1 - Math.pow(b1, t), c2 = 1 - Math.pow(b2, t);
      for (const k of keys){
        const p = W[k], g = G[k], mk = m[k], vk = v[k];
        for (let i = 0; i < p.length; i++){
          const gi = g[i] * scale;
          mk[i] = b1 * mk[i] + (1 - b1) * gi;
          vk[i] = b2 * vk[i] + (1 - b2) * gi * gi;
          p[i] -= lr * (mk[i] / c1) / (Math.sqrt(vk[i] / c2) + eps);
        }
      }
    }
  };
}

function clipWeights(W, lim){
  for (const k of ['w1','w2','w3','b1','b2','b3']){
    const p = W[k];
    for (let i = 0; i < p.length; i++){ if (p[i] > lim) p[i] = lim; else if (p[i] < -lim) p[i] = -lim; }
  }
}

module.exports = { NIN, NH1, NH2, NOUT, features, forward, sample, backward, gradBuf, zeroGrad, makeAdam, newNet, zeros, clipWeights, HEADS, softmax };
