#!/usr/bin/env bash
# 一条命令上线：权重 + 代数 -> 生成 17 台页面 -> 发布 -> 轮询到 finished
# 用法：./ship.sh <权重.json> <代数> [阈值]
set -e
W="$1"; GEN="$2"; TH="${3:-0.35}"
ROOT=/home/user/Doubao/chats/38460489540070146
cd "$ROOT/nn-research"
Z44=1 node mkpage.js "$W" "第${GEN}代" "$TH" >/dev/null
cp "$ROOT/ai-tank-arena.html" "$ROOT/ai-tank-arena-super.html"
node variants.js "$ROOT/ai-tank-arena-super.html" "$ROOT/ai-tank-arena-super.html" \
  "neuro-bc:w/bcaim.json:NEURO-迭代版 BC:#22d3ee" \
  "neuro-rl:w/rlaim.json:NEURO-迭代版 RL:#f59e0b" \
  "neuro-evo:w/evoA_best.json:NEURO-迭代版 EVO:#a855f7" >/dev/null
python3 - "$ROOT/ai-tank-arena-super.html" "第${GEN}代" <<'PY'
import sys
p, gen = sys.argv[1], sys.argv[2]
s = open(p, encoding='utf8').read()
s = s.replace('"name":"NEURO-1"', '"name":"NEURO-迭代版 %s"' % gen)
s = s.replace('NEURO-1 · 真·神经网络坦克', 'NEURO-迭代版 %s · 真·神经网络坦克' % gen)
open(p, 'w', encoding='utf8').write(s)
PY
cp "$ROOT/ai-tank-arena-super.html" "$ROOT/ai-tank-arena.html"
cd "$ROOT"
OUT=$(lark-cli apps +deploy --file-path ./ai-tank-arena.html --app-id app_17kz4knz1h7)
RID=$(echo "$OUT" | python3 -c "import sys,json,re; t=sys.stdin.read(); m=re.search(r'\{[\s\S]*\}', t); print(json.loads(m.group(0))['data']['release_id'])")
echo "release $RID"
for i in $(seq 1 12); do
  sleep 6
  ST=$(lark-cli apps +release-get --app-id app_17kz4knz1h7 --release-id "$RID" | grep -o '"status": *"[a-z]*"' | tail -1)
  echo "$ST"
  echo "$ST" | grep -q finished && break
done
