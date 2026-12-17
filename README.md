# AI 坦克大乱斗（AI Tank Arena）

一个单文件、纯前端、无任何依赖的 2D 坦克混战游戏：17 台坦克同场乱斗，其中 13 台是手写的战术 Bot，4 台是基于神经网络策略的 **NEURO-迭代版** 系列。整个游戏（引擎 + 全部 AI 源码 + 神经网络权重）打包在一个 HTML 文件里，双击即可运行。

## 玩法

**在线试玩：** https://ongikan.github.io/ai-tank-arena/ ｜ **源码：** https://github.com/ONGIKAN/ai-tank-arena

不带任何构建步骤，把 `game/index.html` 下载下来双击也能玩，效果完全一致。页面右下角有回仓库的入口。

直接用浏览器打开 `game/index.html`。没有服务器、没有外部资源、没有网络请求。

- 14 类坦克（17 台：13 台手写模型 + NEURO-迭代版 + 3 个变体）在缩圈地图里 5 回合混战
- 每回合一条命、3 滴血，血量见底或被缩圈淘汰即出局
- 引擎会给所有坦克补火、推着走；NEURO 系列用 `NO_ASSIST` 关掉这些辅助，动作 100% 来自网络

## NEURO-迭代版

一个 40 → 96 → 64 → 8 的小型策略网络（纯 JS 前向推理，手写反向传播离线训练），三个头分别是转向 3 分类、移动 3 分类、开火 2 分类。

- 观测：40 维，自身状态 / 最近与次近敌车 / 两发最近敌弹 / 八方向避险射线 / 射界窗口 / 提前量方位等
- 训练方式：行为克隆（13 台手写坦克当老师）→ REINFORCE 自对弈微调 → **权重空间门控进化**（同代候选打同一批地图，冠军必须在 30 局独立复验中赢过现任才替换）
- 开火头用 `p(fire) > 0.35` 判定而不是 argmax：示范里“开火”是少数类，argmax 会让它几乎永不开火，这是本项目修掉的一个真 bug

线上最新一代（第 14 代）在 14 台混战的同口径实测：

| 版本 | 场均击杀 | 场均阵亡 | 命中率 | 平均名次 |
| --- | --- | --- | --- | --- |
| 初始 8 万局自对弈 | 4.00 | 4.83 | 28.0% | 7.50 |
| BC + 阈值开火 | 4.17 | 5.00 | 37.2% | 7.67 |
| **NEURO-迭代版 第14代** | **5.7** | 4.9 | **41%** | **5.2** |
| 手写最强 ds2048（参考上限） | 8.4 | 4.1 | 49% | 4.1 |

一场 = 5 回合合计；样本 24–30 局，±0.5 级噪声。

## 训练与评测

`training/` 下是一整套离线研究栈，全部跑在 Node 上、不需要 GPU：

```
training/net.js       40 维观测 + 96-64-8 网络前向/反向/Adam
training/engine.js    把 game/index.html 里的引擎装进 Node 跑无头对局
training/bc.js        行为克隆（老师示范 → 在线交叉熵）
training/train2.js    REINFORCE + 优势标准化 + 熵正则
training/dagger.js    DAgger（学生开车、老师标注）
training/evo4.js      权重空间进化（同代配对地图 + 30 局复验门控）
training/eval*.js     14 台/17 台混战横评、1v1 对拼、同种子配对比较
training/mkpage.js    把权重注入页面，生成新的 index.html
training/variants.js  把多个变体作为独立坦克加进名单
training/ship.sh      一条命令：生成页面 → 发布 → 轮询发布状态
```

需要注意：`engine.js` 读取的 `engine_src.js` 是**从页面里抽出来的引擎源码**，仓库不重复存放这一份（它就是 `game/index.html` 里的 `<script>` 内容）。用 `training/extract.js` 可以从页面重新抽出。

典型流程：

```bash
node extract.js                       # 从 game/index.html 抽出 engine_src.js
node eval14.js weights/neuro-iter14.json 30      # 14 台混战评测
node mkpage.js weights/neuro-iter14.json "第14代" 0.35   # 重新生成页面
node variants.js out.html out.html "neuro-bc:weights/neuro-bc.json:NEURO-迭代版 BC:#22d3ee"
```

## 目录

```
game/index.html      完整游戏（引擎 + 全部 AI + 权重，单文件）
weights/             NEURO 各代权重（JSON，40 维输入层）
training/            训练、评测、构建脚本
docs/                训练记录与实验结论
```

## 已知边界（如实说明）

- 零死亡率没有做到：每回合一条命、14 台近距离混战，最强的 ds2048 也场均阵亡 4.1 次，NEURO 为 4.9 次。把生存权重加到 10 倍，阵亡只从 4.9 压到 4.7，击杀却一起掉——不改成“全程逃命不开火”就到不了 0。
- 纯 RL 无示范（2–3k 局）命中率只有 2%，会退化；BC 让命中率上到 35–44%，这是关键一步。
- 把缩圈信息加进观测（40 → 44 维）后命中率能到 50–56%，但击杀掉到 1.9–2.7，配对复验不占优，未采用。

更多实验细节见 `docs/训练记录.md`。

## 许可

本项目采用 **Apache License 2.0**，全文见 `LICENSE`。使用时请保留版权与许可声明。
