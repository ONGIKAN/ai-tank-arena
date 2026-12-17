// 无头引擎：把线上页面的脚本装进 Node，导出 step / tanks / state / newMatch(plan)
// 用法：const E = require('./engine'); E.TAIL 等
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, process.env.ENGINE_SRC || 'engine_src.js'), 'utf8');

const noop = function(){};
function ctxStub(){
  const grad = { addColorStop: noop };
  return new Proxy({}, {
    get: function(t, k){
      if (k === 'measureText') return function(){ return { width: 24 }; };
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return function(){ return grad; };
      if (k === 'canvas') return { width: 1, height: 1 };
      if (k in t) return t[k];
      return noop;
    },
    set: function(t, k, v){ t[k] = v; return true; }
  });
}
function elStub(){
  return {
    classList: { add:noop, remove:noop, toggle:noop, contains:function(){ return false; } },
    style: {}, dataset: {}, children: [], innerHTML: '', textContent: '',
    width: 0, height: 0, clientWidth: 320, clientHeight: 132,
    addEventListener: noop, removeEventListener: noop,
    querySelector: function(){ return elStub(); }, querySelectorAll: function(){ return []; },
    prepend: noop, appendChild: noop, removeChild: noop, setAttribute: noop,
    getBoundingClientRect: function(){ return { left:0, top:0, width:1, height:1 }; },
    getContext: function(){ return ctxStub(); },
    closest: function(){ return null; }, parentElement: null
  };
}
const documentStub = {
  getElementById: function(){ return elStub(); },
  createElement: function(){ return elStub(); },
  querySelector: function(){ return elStub(); },
  querySelectorAll: function(){ return []; },
  addEventListener: noop, body: elStub(), currentScript: null
};
const windowStub = { devicePixelRatio: 1, addEventListener: noop, innerWidth: 1440 };

const TAIL = '\n;return {'
  + 'step: step, state: function(){ return state; }, tanks: function(){ return tanks; },'
  + 'setRounds: function(n){ RUN_ROUNDS = n; }, setDec: function(v){ DEC_BASE = v; },'
  + 'setMapRandom: function(v){ MAP_RANDOM = v; }, setUseTrained: function(v){ USE_TRAINED = v; },'
  + 'newMatch: function(p){ newMatch(p); },'
  + 'walls: function(){ return wallRects; },'
  + 'setAutoFire: function(v){ if (typeof AUTO_FIRE !== "undefined") AUTO_FIRE = v; },'
  + 'setTwins: function(n){ if (typeof TWINS !== "undefined") TWINS = n; },'
  + '};';

function load(){
  const API = (new Function('document','window','location','performance',
    'requestAnimationFrame','cancelAnimationFrame','setInterval','clearInterval','setTimeout','clearTimeout',
    SRC + TAIL
  ))(documentStub, windowStub, { hash:'', search:'' }, { now: function(){ return Date.now(); } },
     function(){ return 0; }, noop, function(){ return 0; }, noop, function(){ return 0; }, noop);
  return API;
}

function brains(){
  // 从 engine_src 里再解析一次 BRAINS，供训练/评测挑选对手
  const key = 'const BRAINS = ';
  const p = SRC.indexOf(key);
  let i = p + key.length, depth = 0, inStr = false, esc = false, start = i;
  for (; i < SRC.length; i++){
    const c = SRC[i];
    if (inStr){
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
    } else {
      if (c === '"') inStr = true;
      else if (c === '[') depth++;
      else if (c === ']') { depth--; if (depth === 0) { i++; break; } }
    }
  }
  return JSON.parse(SRC.slice(start, i));
}

module.exports = { load, brains };
