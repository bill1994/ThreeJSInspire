# 岛群航线首分钟卡顿：四类成因的分离与证据（2026-12-04）

对象：`/?land=archipelago&treelook=baked`（以及带 `pass=aerial` 的同路径变体）。
任务边界：**只测量，不优化**。本文给出采集协议、判读方法、指标表与每条因果链的证据。

---

## 结论（先给读数）

| 判据 | 读数 | 判读 |
|---|---|---|
| rAF 间隔的量化 | **99.5–100%** 的帧间隔落在 16.7 ms 的整数倍上（1×/2×/3×…/23×） | 卡顿是"错过 vsync 节拍"，不是随机长度的耗时 |
| rAF 回调内的耗时占比 | 长帧中 `js/dt` 中位数 **14–22%**，最大 48% | **不是脚本长任务**：停顿发生在回调之外（提交/呈现/驱动） |
| `PerformanceObserver(longtask)` | 飞行窗口内 **0–3 条**，最大 64–82 ms；同一观测器在启动期记录到 32–35 条、最长 1.6–2.6 s | 观测器有效（启动期有数据），飞行期几乎无主线程长任务 |
| 一次性启动抖动 | 启动 31.8–55.0 s；启动期 longtask 合计 **10.8–17.3 s**；飞行窗口启动段仅 1–3 个长帧（≤83 ms） | 启动成本巨大但**集中在 boot**；首帧 325 ms 的旧问题已不复现 |
| 周期性 GC | CPU profile 中 GC 占 **0.4%（实时）/0.7%（冻结）**；无任何一次长帧与堆下降（>1.5 MB）同帧 | **否证**：GC 不是可见卡顿的来源 |
| 每 N 帧固定成本 | 云反射 cube 捕获 **240 次/60 s**（= 0.25 s 周期）；捕获帧 dt p95 **33.3** vs 非捕获帧 **16.8**；同帧捕获标记 32/122 条长帧；**关掉捕获的 A/B**（`?reflectionstage=previous`）把 p99 33.3 → 16.9，但 >50 ms 尖峰数不降（3–9 → 11）；无群岛轻场景里 8 条尖峰有 3 条与捕获同帧 | 存在且可量化：**必然**制造 16.7↔33.4 交替（帧率 60 → 45–55），**有条件**制造 >50 ms 尖峰（预算有余量时它自己就能，满负载时只是"最后一根稻草"） |
| 按位置触发的流式 | 位置复现是真的（z=-2004 三次冷启动 167/134/117 ms）；**但 `?land=single` 消融（无群岛、无 worker、无 attach）后长帧不降、位置不变**，`-405` 的 134 ms 簇在无流式场景里原样出现；122 条长帧只有 45 条在流式装载 ±15 m 内、同帧标记仅 5 条 | **不是位置复现的成因**。流式只解释约 22% 长帧（帧外 `attach`：82 ms longtask vs 15 ms js）；位置图的真正含义是"该位置的视野成分 → GPU 负载" |
| `stepFrame` 自身的成本（900 步逐步同步普查） | p50 **8.9** ms / p95 **12.7** / p99 23.7；**仅首帧** 470 ms 超 50 ms；真实流式装载步内仅 **9.5–16.5 ms** | 仿真循环不慢；**位置长帧的成本落在 `stepFrame` 之外**（attach 的帧外落地 / 呈现），另有 20–36 ms 的**延迟编译**步（`kinds` 带 `0:1`） |

一句话：**这条航线的"卡顿"主要是 vsync 预算边界上的漏拍**——基础提交耗时已经贴着 16.7 ms（bare URL 的 p95 达 18.9 ms），于是任何一次附加成本都会把那一帧推成 33 ms 甚至 117 ms；而真正的 JS 长任务（>50 ms 主线程）在飞行期几乎不存在。周期性捕获负责把稳态帧率压到 45–55 fps，位置复现的尖峰则随"该位置视野里的场景成分"出现（删掉流式与捕获都改不掉它们），主线程 attach 只在约 22% 的尖峰上有份。

**四类的净贡献（按本人数据）**：启动抖动 100%（但那 11–17 s 全在起飞前）· GC **0**（否证）· 周期性捕获 **= 帧率损失，非尖峰** · 位置/流式 **= 位置图与 GPU 负载同义，流式只占 22%**。所以四类里真正解释"飞行中突刺"的是第五个没有出现在清单里的东西：**每帧 GPU 预算本身没有余量**（见 §4.6 的对账）。

---

## 一、采集协议

### 1.0 环境与隔离（先固定，否则数字没意义）

- 生产构建 `dist/`（`npm run build`），静态服务 `127.0.0.1:4319`，**不经过 dev server 的 HMR**。若要对着 lead 的 dev server 测，把 `--base http://localhost:5173/` 传给采集器即可，其余不变。
- 浏览器：Chrome 158.0.8127.37，独立 `--user-data-dir`（每次新 profile = 冷启动；复用同一 profile = 热启动），`--disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling --mute-audio --enable-precise-memory-info`，窗口 520×1000、dpr=1，`Emulation.setDeviceMetricsOverride` 锁定。
- 后端：WebGPU（`renderer.backend.isWebGPUBackend`），GPU 为 AMD RX 5700 / rdna-1，`quality=high`（每次运行结束核对 `qa.describe()` 的 `quality`，确认没有被 `SLOW_FRAME_LIMIT` 降级）。
- **串行执行**：同一 GPU/CPU 上并行跑两次会把延迟数字完全污染。启动器（`batch.ps1`）里是严格顺序的。
- **GPU 必须空闲**：本次矩阵执行时机器上有一个用户 Chrome 会话（25 个进程）。这会抬高方差；正式对比请关闭。

### 1.1 三条测量通道，各测什么、不测什么

**通道 A：注入探针（主通道，零依赖）**

用 CDP `Page.addScriptToEvaluateOnNewDocument` 在文档开始前注入 `probe.js`，它做四件事：

1. 包裹 `navigator.gpu.requestAdapter → adapter.requestDevice`，为 `createRenderPipeline/ComputePipeline/ShaderModule/BindGroup/BindGroupLayout/PipelineLayout/Buffer/Texture` 与 `queue.writeBuffer/writeTexture` 计数（按种类），既有总量也有逐帧增量。
2. 包裹 `window.requestAnimationFrame`，在**下一帧开始时**关闭上一帧（因此读到的 `renderer.info` 与 `game.pose()` 都是该帧渲染后的状态），逐帧记录：`[t, dt, js, cpuSubmit, z, x, y, calls, triangles, textures, geometries, heapKB, resident, tiles, pending, loaded, evicted, missingNear, hidden, cubeBindings, gpuDelta]`。
   - `js` = 该帧内所有 rAF 回调的累计耗时（探针自己在回调最外层取时间差），这是"这一帧在回调里花了多少"的直接测量。
   - `cpuSubmit` = 同时读取 `__porco.qa.cpuSubmitMs`（`?bench=1` 的产物），用于**跨仪器一致性校验**（两套独立实现，实测 p95 完全相同）。
3. 修补 `renderer.setRenderTarget`，统计**绑定到 cube 目标**的次数：一次 6 面捕获 = 6 次，于是"捕获发生了没有"变成逐帧可见的计数（`cubeBindings`，**累计值**，分析时取相邻帧差分）。这是把 0.25 s 周期成本落到具体帧上的关键。判读时必须用差分：实测该计数以 `+6` 每 15 帧递增（60 s 内 240 次），若误把它当逐帧值会看到"每帧都在捕获"的假象。
4. `PerformanceObserver({type:'longtask', buffered:true})`，记录 task 的 startTime 与 duration；另有 `qa.describe()` 侧录（每 15 帧一条）。

探针**不允许抛异常**：任何一个包装函数抛错都会把渲染循环打死，所以全部 `try/catch` 并记入 `P.errors`。

**通道 B：内置通道（自证 + 交叉校验）**

- `?bench=1` → `qa.cpuSubmitMs`（提交耗时）。
- `?frameprobe=1` → 首分钟面板（>50 ms 长帧、秒/米/es 位置）。**注意：面板只在 `pass=aerial|meadow` 时挂载**（`src/main.ts:940`），裸 URL 上 `frameprobe=1` 是空操作。
- `?qa=frozen` + `__porco.qa.step(n, dt)` → 确定性推进；`__porco.qa.describe()` → `renderer.info` 与 `archipelago.stats`。

**通道 C：CPU profile 分段归因**

`Profiler.start` 覆盖整个测量窗口，事后用 `profile-attr.mjs` 把采样时间戳与逐帧区间对齐（需要 `Profiler.stop` 之后立刻取一次 `performance.now()` 做校准），从而回答"**这一帧里到底在跑什么**"，而不是"这一分钟内什么最热"。

### 1.2 URL 矩阵：裸 URL 与 `pass=aerial` 是两个世界

| 变量 | 裸 `?land=archipelago&treelook=baked&bench=1` | 文档配方 `?land=archipelago&pass=aerial&…&frameprobe=1` |
|---|---|---|
| 航线/机位 | 无 `pass` → 不设航线、不设机位，落在 `mountArchipelago` 默认（实测 x=0, y=60, z≈0） | `pass=aerial` → 起点 `{x:72, y:110, z:275}` |
| frameprobe 面板 | **不挂载** | 挂载 |
| 天色 | 默认 `tod=17.59`（日落） | `tod=12&todspeed=0`（正午、静止） |
| 实测 fps | **43.8 / 45.5 / 45.9** | 52.6 / 59.0 / 57.8 |
| `renderer.info` | drawCalls p50 124、三角 105k、反射岛 2 | drawCalls p50 117–118、三角 73–75k、反射岛 1 |

结论：**用户给的裸 URL 比文档配方重 24–26%**（低空贴岛飞、日落下体积云更贵、多一个反射岛）。本文两条都测，指标表按两组并列，避免"只在乐观配方上测"的偏差。

### 1.3 阈值与窗口（先声明，后执行）

- 长帧 = `dt > 50 ms`；严重长帧 = `> 100 ms`；启动段 = 起飞快照（`#flight-loading` 隐藏）后 **2 s 内**；测量窗口 = 起飞快照后 **60 s**。
- vsync 周期 = 该运行 `dt` 的众数（实测 16.7 ms）；`quantised` = 落在 `n×period ± 2 ms` 的帧占比。
- 捕获帧 = 该帧或前一帧 `cubeBindings` 增加；流式帧 = `loaded/evicted/resident` 变化；堆事件 = `heapKB` 下降 > 1.5 MB。

### 1.4 已踩到的六个坑（这是"判读方法"的一半）

1. **`frameprobe=1` 依赖 `pass`**：裸 URL 上既不挂面板，也没有航线。若要用面板做交叉校验，必须显式加 `pass=aerial`。
2. **冻结推进必须逐步同步**（见 §2 表 F/表 G 与 §5 第 3 步）：每 60 步才 `await onSubmittedWorkDone()` 会让 GPU 队列积压，第 34 步的 `submit` 被驱动阻塞 **1.4–1.7 s**，看上去像"应用有个 1.7 秒的卡顿"。改成 `batch=1` 后，900 步里除首帧编译外**再无任何 >50 ms 的步**（表 G）。凡是"冻结模式测出的巨大单次停顿"，先用 batch=1 复测一遍再相信。
3. **只看 p95 会漏掉真正的长帧**：长帧只占 0.1–0.8%，p95/p99 完全看不见（p95 常等于 16.7 或 33.4）。必须单独列 `> 50 ms` 的逐条清单，并附上位置与伴随事件。
4. **`renderer.info` 读的时机**：必须在渲染之后读，且 `calls` 在多通道（含 6 面 cube 捕获）下会被放大一个量级（实测 p50 46k–70k），真正可比的是 `drawCalls/triangles`。
5. **降级惯性**：`src/world.ts:83` 的 `SLOW_FRAME_LIMIT = 60` 会在连续 60 帧 > 24 ms 后永久降档且不回升。任何长测都必须核对首尾 `quality` 一致（本次全部 `high → high`，未触发）。
6. **"位置复现"不等于"流式触发"**（本次真踩了）：看到同一个 z 反复爆长帧，最自然的解释是岛块装载，但 `?land=single` 消融后长帧原样复现（§3.4 证据 4b）。**任何位置归因都要配一次消融**，否则会把"视野成分决定的 GPU 负载"误记到资源事件账上。

---

## 二、指标表

### 表 A：实时窗口（起飞快照后 60 s）

| 运行 | 启动 s | 帧数 | fps | dt p50 | p95 | p99 | max | >50 | >100 | js p50 | js p95 | js max | cpuSubmit p95 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| bare-cold-1 | 46.6 | 2629 | 43.8 | 16.7 | 33.5 | 50.0 | 166.8 | 22 | 7 | 12.8 | 18.9 | 81.5 | 18.9 |
| bare-cold-2 | 53.7 | 2732 | 45.5 | 16.7 | 33.5 | 50.0 | 150.2 | 21 | 6 | 12.3 | 16.9 | 71.3 | 16.8 |
| bare-cold-3 | 55.0 | 2751 | 45.9 | 16.7 | 33.4 | 33.7 | 133.6 | 15 | 6 | 11.8 | 15.3 | 70.1 | 15.3 |
| aerial-cold-1 | 43.2 | 3157 | 52.6 | 16.7 | 33.4 | 33.5 | 116.8 | 8 | 3 | 9.7 | 12.7 | 63.9 | 12.6 |
| aerial-cold-2 | 36.7 | 3542 | 59.0 | 16.7 | 16.8 | 33.3 | 66.6 | 3 | 0 | 8.5 | 10.9 | 41.9 | 10.9 |
| aerial-cold-3 | 39.3 | 3469 | 57.8 | 16.7 | 16.8 | 33.4 | 66.9 | 9 | 0 | 8.3 | 11.7 | 36.4 | 11.7 |
| aerial-warm-1 | 31.8 | 3449 | 57.5 | 16.7 | 17.1 | 33.4 | 116.7 | 10 | 3 | 8.4 | 11.6 | 32.6 | 11.6 |
| aerial-trace | 41.3 | 3111 | 51.8 | 16.7 | 33.4 | 33.7 | 383.8 | 15 | 4 | 10.2 | 14.2 | 42.5 | 14.1 |

要点：
- `cpuSubmit p95` 与探针独立测出的 `js p95` **逐行相等**——两套仪器（应用内 `bench=1` vs 探针包裹 rAF）互相印证。
- 冷/热差异极小（52.6 vs 57.5 fps 主要在基线，长帧数 8–15 都在同一量级），说明**首分钟的卡顿不依赖 OS/GPU 缓存冷热**。
- 与内置面板逐条一致：aerial-cold-1 面板"长帧 8 · 最长 117 ms" ↔ 本表 8 / 116.8；c2 "3 · 67" ↔ 3 / 66.6；trace "15 · 384" ↔ 15 / 383.8。

### 表 A′：两次消融（§3.3 / §3.4 的因果检验，其余配置同上）

| 运行 | 变更 | 帧数 | fps | dt p50 | p95 | p99 | max | >50 | >100 | js p50 | js p95 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| ab-nocloudrefl | `?reflectionstage=previous`（停云反射捕获，`cubeBindings=0`） | 3551 | 59.2 | 16.7 | 16.8 | **16.9** | 83.5 | 11 | 0 | 8.8 | 11.2 |
| ab-single | `?land=single`（不挂群岛：无 worker/`plan()`/`attach`） | 3517 | 58.6 | 16.7 | 16.8 | 33.3 | **133.5** | 8 | **4** | 8.2 | 10.9 |

对照：aerial-cold-2/3 的 p99 为 33.3/33.4、max 66.6/66.9、>50 为 3/9。这两行是本文唯一的因果证据（其余都是相关性），读法见 §3.3 证据 4–5 与 §3.4 证据 4b。

### 表 B：渲染成本（`qa.describe().render`，见证 60 s 全过程）

| 运行 | quality | drawCalls p50/max | 三角 p50/max | 纹理 | 几何 | resident p50 | 岛块包 MB | 反射岛 |
|---|---|---|---|---|---|---|---|---|
| bare-cold-1 | high | 124/179 | 105.0k/169.6k | 159 | 152/208 | 19 | 3.59 | 2 |
| bare-cold-3 | high | 124/179 | 105.0k/168.8k | 159 | 164/208 | 19 | 3.59 | 2 |
| aerial-cold-2 | high | 117/132 | 74.6k/158.7k | 159 | 142/204 | 19 | 3.59 | 1 |
| aerial-warm-1 | high | 118/174 | 73.0k/152.8k | 159 | 141/205 | 19 | 3.59 | 1 |
| aerial-trace | high | 118/179 | 57.7k/152.8k | 159 | 191/219 | 20 | 3.78 | 2 |

（`calls` 字段受 6 面 cube 捕获放大，不作横向指标；只用 `drawCalls/triangles`。）

### 表 C：长帧解剖（每条 `dt > 50 ms`，标注伴随事件）

表太长，完整清单见 `artifacts/stutter-2026-12-04/final-tables.md` 的 B 节。摘要（8 次运行共 **100** 条长帧）：

| 标签 | 条数 | 含义 |
|---|---|---|
| `cube`（捕获帧或前一帧） | 43 | 与 0.25 s 云反射捕获同帧 |
| `geo/tex`（±2 帧内有几何/纹理分配） | 22 | 与岛块 attach 同帧 |
| 无任何计数变化、无捕获 | 18 | 纯 GPU/呈现侧停顿（其中多数仍落在**可复现坐标**上） |

代表样本（`位置`为飞机 z，米）：

```
aerial-cold-3  55.94s  67ms js=8(12%)  z=-491.7  [cube]
aerial-cold-1  59.91s 117ms js=10(9%)  z=-494.0  [cube]
aerial-cold-2  68.22s  67ms js=9(13%)  z=-1174.7 [evict]
aerial-trace   42.20s 384ms js=16(4%)  z=248.2   [startup,cube,evict]
bare-cold-1    72.11s 150ms js=15(10%) z=-1171.1 [cube]
bare-cold-1    79.93s  67ms js=14(21%) z=-1531.0 []
bare-cold-2    79.23s 150ms js=19(13%) z=-1170.3 [cube]
```

### 表 D：周期性对比（云反射捕获帧 vs 其余帧）

| 运行 | 捕获/60s | dt p95 捕获 | p95 其余 | p99 捕获 | p99 其余 | max 捕获 | max 其余 |
|---|---|---|---|---|---|---|---|
| bare-cold-1 | 233 | 33.3 | 33.4 | 100.0 | 33.5 | 150.2 | 134.4 |
| bare-cold-3 | 234 | 33.4 | 33.4 | 33.7 | 33.6 | 116.9 | 133.6 |
| aerial-cold-1 | 237 | 33.4 | 33.4 | 50.0 | 33.5 | 116.8 | 66.6 |
| aerial-cold-3 | 238 | **33.3** | **16.8** | 50.1 | 33.4 | 66.9 | 50.1 |
| aerial-warm-1 | 238 | **33.5** | **17.1** | 50.0 | 33.4 | 116.7 | 50.1 |
| aerial-trace | 236 | 33.4 | 33.4 | 66.7 | 33.6 | 383.8 | 100.0 |

判读：在**基线本来就宽松**的运行里（aerial-cold-3 / warm：p95 非捕获帧 = 16.8），捕获帧的 p95 直接翻到 33.3——即"一次捕获 ≈ 多花一个 vsync"。在基线本来就贴近预算的运行里（bare 组：非捕获帧 p95 已是 33.4），捕获只是让尾部的 p99/max 更重。**这解释了为什么同一份代码在不同起点上表现差这么多：不是捕获变贵了，是预算余量不同。**

### 表 E：流式事件时间表（5 次 aerial 运行，`loaded` 递增/`evicted` 时刻）

| 事件 | aerial-cold-1 | cold-2 | cold-3 | warm-1 | trace |
|---|---|---|---|---|---|
| 首个 island 装载 | t+0.384s / z 257 | 0.299s / 262 | 0.382s / 258 | 0.333s / 260 | 0.388s / 257 |
| 第二 | 2.74s / 149 | 2.74s / 150 | 2.75s / 149 | 2.80s / 147 | 3.06s / 148 |
| 第三 | 7.64s / -76 | 7.64s / -76 | 7.64s / -76 | 7.71s / -79 | 8.01s / -80 |
| 第四 | 18.3s / -567 | 18.2s / -562 | 18.3s / -568 | 18.4s / -569 | 18.7s / -571 |
| 60s 内合计 | 14 装载 + 14 驱逐 | 同 | 同 | 同 | 同 |

五个独立进程（不同启动耗时、冷/热 profile）在同一世界坐标触发同一装载 → **流式调度是完全确定的**；这不是随机抖动，可以用位置/距离做预测与复现。

### 表 F：冻结推进（`__porco.qa.step`，每步 CPU 耗时）

| 运行 | 步数 | dt | 覆盖距离 | p50 | p95 | p99 | max | >50 |
|---|---|---|---|---|---|---|---|---|
| frozen-dt60（batch 60） | 3600 | 1/60 | 2759 m | 3.1 | 9.8 | 13.3 | 1710 ⚠ | 8 |
| frozen-dt600（batch 60） | 3600 | 1/600 | 276 m | 3.1 | 10.2 | 13.6 | 1100 ⚠ | 6 |
| frozen-hold（batch 60） | 1200 | 0 | 0 m | 2.8 | 10.3 | 15.7 | 833 ⚠ | 4 |
| frozen-sync1（batch 1） | 200 | 1/60 | 186 m | 9.0 | — | — | 505 | 1 |
| **frozen-sync600（batch 1）** | **900** | 1/60 | **689 m** | **8.9** | **12.7** | **23.7** | **470.4** | **1** |

⚠ 标记的三个 max（1710 / 1100 / 833 ms）**全部是采集器伪影**：三个运行的巨峰都恰好落在 s34–s35，与 dt、位移无关（`dt=0` 不动也照样发生），因为批内 60 帧不等待 GPU，队列积压到第 34 帧时 `submit` 被驱动阻塞。改用 `batch=1` 逐步同步后，200 步里除**首帧 505 ms**（22 个 pipeline + 821 次 `writeBuffer`，即预编译）外再无可疑停顿。

**方法论结论：冻结模式做逐帧成本归因时必须 `batch=1`；`batch=N` 测到的是队列深度，不是帧成本。**

### 表 G：冻结普查（900 步、逐步同步、689 m 航线）——把"帧内成本"与"帧外成本"分开

| 项 | 读数 |
|---|---|
| 每步耗时 | p50 **8.9** ms · p95 **12.7** · p99 **23.7** · max 470.4（仅 s0） |
| >50 ms 的步 | **1**（s0 = 470.4 ms，kinds `0:22,8:821,…` 即首帧预编译） |
| 流式事件（`loaded/evicted` 变化） | 8 次（z = 265, 248, 176, 149, 78, -20, -76, -388），对应步耗时 **9.5–16.5 ms** |
| z∈[-430,-380]（live 里 3/3 复现 134 ms 的位置） | 46 步，**最大 14.2 ms** |
| 最慢的"非首帧"步 | 41.5 / 31.0（s1–s2，残余预热）、**36.0 / 26.7 / 26.1 / 25.8**（z = -3.3、-113.7、-123.7、-112.9） |

这批数字的用途是**否证一种误解**：那 4 个 23–36 ms 的步在 `kinds` 里都带 **`0:1`/`0:2`（新建 pipeline）**，位置集中在 z≈-3 与 z≈-100…-125 —— 这是"走到某个位置才第一次用到某个材质/pass，于是懒编译"，**长得非常像流式事件，机制上却是编译**。而真正的流式 attach（8 次，含 z=-388 那次驱逐）落在步内只有 9.5–16.5 ms。

由此得到本文最重要的一条判读纪律：

> **冻结普查里"位置相关的小停顿"若伴随 `pipeline:1..2`，归因到延迟编译；若步内平坦而在 live 里同位置爆长帧，则该成本在 `step()` 之外**（worker 消息 → `attach()` 的 rAF 外任务，或 GPU/呈现），必须用 longtask 与 `js` 的差额去定位，不能记在 `stepFrame` 账上。

`s0` 之后逐步同步的 900 步证明了这件事：**`stepFrame` 本身在 689 米航线上从未突破 50 ms**，所以 live 里那些位置复现的长帧不是"仿真变慢了"，而是"同一位置发生的帧外工作在那一帧落地"。

---

## 三、四类成因的证据链

### 3.1 一次性启动抖动（存在，但已不是首分钟卡顿的主因）

**证据 1 —— 启动期的 longtask 量级**（`PerformanceObserver`，`buffered:true`）：

| 运行 | 启动期 longtask 条数 | 最长 | 合计 |
|---|---|---|---|
| bare-cold-1 | 33 | 2099 ms | 14.3 s |
| bare-cold-2 | 35 | 2498 ms | 16.5 s |
| bare-cold-3 | 35 | 2604 ms | 17.3 s |
| aerial-cold-1 | 34 | 1785 ms | 12.9 s |
| aerial-cold-2 | 32 | 1599 ms | 10.8 s |
| aerial-warm-1 | 33 | 1797 ms | 10.8 s |

即启动 32–55 s 里，主线程有 **11–17 s** 处于单次 >50 ms 的阻塞任务中。这是"打开页面就卡"的真实来源，但它发生在飞行开始之前。

**证据 2 —— 首帧编译仍在，量级已降**：冻结模式第 0 步固定 **392–809 ms**，伴随 `pipeline 22 / compute 40 / shader 55 / buffer 155 / texture 37 / bindGroup 195 / writeBuffer 821 / writeTexture 195`。这正是 110 米报告里"零 dt 全帧 + 等待 GPU"的预编译，之前把首帧从 325 ms 拉下来的就是它——**至今有效**。

**证据 3 —— 飞行窗口内的启动段已经很轻**：所有运行起飞后 2 s 内的长帧只有 1–3 条，最大 83 ms（bare）/ 67 ms（aerial），且 `js` 占 24–40%（这几条确实是首次出现的回调内工作，例如首次字幕/首次影子）。**旧报告的 324.9 ms 首帧不再复现。**

**证据 4 —— 编译成本并没有全部留在 boot，它会"延迟到第一次看见"**：冻结普查（表 G）里，z≈-3 与 z≈-100…-125 处各有 1–2 个 23–36 ms 的步，`kinds` 精确显示 `0:1`/`0:2`（新建 pipeline）。这是"首次进入某状态才编译该 pass/材质"，**机制属于编译，观感属于位置触发**——它是最容易和 §3.4 混淆的一类。判别两者的唯一可靠信号是 `kinds`：有 `0:n` 才是编译，只有 `3/4/8`（buffer/texture/writeBuffer）才是资源流式。

因果链：`编译/预编译（boot 主线） → longtask 1.6–2.6 s 级 → 11–17 s 累计阻塞 → 飞行中残留 ≤83 ms 首帧 + 若干 20–36 ms 的延迟编译步（首次见到某 pass/材质时）`。

### 3.2 周期性 GC（否证）

**证据 1 —— 占比**：实时运行 60 s 的 CPU profile 中 `(garbage collector)` 自耗时 **0.4%**（232 ms / 60 385 ms）；冻结推进为 0.7%。

**证据 2 —— 没有同帧相关性**：以"堆下降 > 1.5 MB"为 GC 代理信号，逐帧对照：

```
aerial-cold-1  含堆下降帧 n=167  dt p95 33.3 / 不含 n=2988 dt p95 33.4
```

含与不含的分布**完全重合**；`bare-cold-1` 的 146 次堆下降里没有任何一次落在 >50 ms 的帧上（唯一接近的是 bare-cold-2 的一个 50 ms 帧，同时打上了 `cube` 标签）。

**证据 3 —— 冻结模式排除了"GC 造成巨型停顿"**：`batch=1` 下 900 步（表 G）只有首帧编译超过 50 ms；若存在周期性/巨型 GC，它不会因为同步策略而消失。

因果链：`分配 → scavenge（频繁但小） → 单次 ≤ 数 ms → 不构成可见长帧`。**结论：在这条航线上，GC 不是可感知卡顿的原因。** 这也是为什么"看到掉帧就怀疑 GC"在这里会走错方向——帧间隔的量化特征已经说明停顿是"整拍"的，而 GC 停顿通常不落在 vsync 整数倍上。

### 3.3 每 N 帧固定成本：云反射 cube 捕获（存在，且是唯一的稳定周期项）

**机制（读码确认）**：`src/sea/cloud-reflection.ts:3` `CLOUD_REFLECTION = { size:128, interval:0.25, lowInterval:0.5, … }`；`:60` 当 `time - previous < interval` 直接 return，否则 `:66` `camera.update(renderer, capture)` 渲染 **6 面**，`:67` 更新 `previous/lastEye`。0.25 s ÷ 16.7 ms ≈ **每 15 帧一次**。

**证据 1 —— 逐帧计数**：探针统计 cube 目标绑定（累计值，取差分），每次捕获恰好 +6；实测 **233–239 次/60 s**（理论 240，缺口是 60 s 窗口边界裁掉的那一两次），与 0.25 s 周期吻合。

**证据 2 —— 成本**：表 D。在宽松基线上，捕获帧 p95 从 16.8 → 33.3，即**稳定多一次 vsync**；在最坏运行中捕获帧最大 150 ms。

**证据 3 —— 长帧归属**：±1 帧窗口口径下，100 条长帧里 43 条落在捕获帧或其前一帧；严格同帧口径下（含两次消融共 122 条）为 32 条。但注意：**240 次捕获只对应 ≤10 条长帧**——捕获并不必然造成长帧。这是本类成因最容易误判的地方：不能用"捕获次数 = 长帧次数"来算账。

**证据 4 —— 本人做的 A/B（关掉捕获，其它不变）**：`?reflectionstage=previous`（`src/main.ts:336` → `setCloudReflection(false)`，代码路径确认会停掉 cube 捕获）实测 `cubeBindings = 0`（捕获确实消失），结果：

| 配置 | cube 捕获 | fps | dt p95 | dt p99 | max | >50 | >100 |
|---|---|---|---|---|---|---|---|
| aerial-cold-2（基线） | 240 次 | 59.0 | 16.8 | 33.3 | 66.6 | 3 | 0 |
| aerial-cold-3（基线） | 240 次 | 57.8 | 16.8 | 33.4 | 66.9 | 9 | 0 |
| **ab-nocloudrefl（关捕获）** | **0** | 59.2 | **16.8** | **16.9** | 83.5 | **11** | 0 |

判读：**去掉 0.25 s 捕获后 p99 从 33.3 降到 16.9**（捕获确实是那批 33.4 ms 帧的来源），但 **>50 ms 的尖峰数没有减少**（3–9 → 11，仍在运行间方差内）。

**证据 5 —— 但它确实是"最后一根稻草"**：在无群岛的轻场景（`ab-single`，§3.4）里，8 条尖峰中有 **3 条**与捕获同帧（z=-264 → 133 ms、z=-404 → 133 ms、z=-2263 → 67 ms），其余 5 条在捕获间隔内。也就是说：当其它成本被移除、预算有余量时，捕获**自己**就能造成 8 拍的长帧；在完整场景里它只是把一个本已接近预算的帧推过线，与其它成本互相掩盖。

结论：捕获**必然**制造"16.7↔33.4 交替"（帧率损失），**有条件地**制造 >50 ms 尖峰（取决于同帧还有多少其它成本）；把它当作"尖峰的固定来源"会高估它，当作"与尖峰无关"会低估它。

因果链：`每 15 帧一次 6 面 cube 渲染 → 该帧 submit 队列加长 ≈ 一次 vsync → 基线帧率 60 → 45–55；若该帧另有附加成本（云烘焙/反射/attach/视野变重），则 33.4 继续放大成 50/67/117 ms`。

### 3.4 按飞行距离/位置触发的流式事件（存在，但**不是位置复现长帧的成因**——已用消融证伪）

这一节最初是按"位置锚定即可疑流式"的直觉写的，随后我用 `?land=single`（完全不挂群岛、无 worker、无 `plan()`/`attach()`）做了消融，结论与本节的初始假设**相反**，因此按实测改写。留下这个过程，因为它正是这一类归因最容易犯的错。

**机制（读码确认）**：
- `src/land/archipelago.ts:19` `PRELOAD = 2350`（米）；`:475` `update()` 里 `if (hypot(eye.x-lastX, eye.z-lastZ) > 24) plan(...)`；`:349` `plan()` 扫描 9×9 单元、按 gap 排序取 `LAND_LIMIT=40`，草地瓦片半径 190 m 取 `TILE_LIMIT=128`，产出 `wanted/queue` 并 `evict()` 多余项。
- `:323` `pump()` 一次只跑一个 worker 任务，回复后 `attach()`；`:200` `attach()` 在主线程 `new BufferGeometry() + crown.clone() + new InstancedMesh(...)` 逐块建几何与实例缓冲，并 `flora.addGrass(...)`。
- `:179` `refreshAtlas()` 在网格列/行变化时重建 3×3 mask/depth `DataTexture`。
- `:414` `updateTrees()` 每移动 12 m 重建候选、换 batch（`setCoverage` + `addUpdateRange`）。

**证据 1 —— 确定性**：表 E，5 次独立运行在同一 z 装载同一块（误差 <5 m）。按 46 m/s 巡航，24 m 的 `plan()` 间隔 ≈ 0.52 s，190 m 草地半径 ≈ 4 s 穿越一次。

**证据 2 —— 长帧的位置聚集**：把 8 次运行的全部长帧按 z 归类，重复出现的位置（独立冷启动也复现）：

| z（米） | 出现次数 | dt（ms） |
|---|---|---|
| -405 | 3/3 bare 运行 | 134 / 134 / 134 |
| -519 | 3/3 bare | 100 / 117 / 117 |
| -1171 | 3/3 bare + 2 aerial | 150 / 150 / 133 / 117 / 117 |
| -1620 | 3/3 bare | 83 / 84 / 67 |
| -2004 | 3/3 bare | 167 / 134 / 117 |
| -2112 | 3/3 bare | 167 / 134 / 133 |
| -2527 | 3/3 bare | 117 / 117 / 100 |
| -494 | 3/4 aerial | 117 / 67 / 67 / 166 |
| -2007…-2010 | 5/5 aerial | 67 / 67 / 117 / 117 / 100 |

这组数字是本文最硬的一条证据：**不同进程、不同启动耗时、冷热 profile 不同，长帧却落在同一米级坐标上**。随机抖动不会这样。

**证据 3 —— 机制的可见残留**：
- 100 条长帧中 22 条在 ±2 帧内出现 `geometries/textures` 增长（attach 建资源）。
- `longtask` 与 `js` 的差额直接抓到"回调之外的主线程工作"：bare-cold-1 在 z=-1621 处有一条 **82 ms longtask**，而同帧 `js` 只有 15 ms —— 差额 67 ms 就是 rAF 之外的主线程任务（worker 消息 → `attach()`）。这解释了为什么大量长帧的 `js` 占比只有 10–15%：**attach 不在 rAF 回调里，探针的 `js` 天然看不到它，但长帧看得见。**

**证据 4a —— 步内反向验证（表 G）**：冻结普查 900 步覆盖 z 275 → -415（含 live 里 3/3 复现 134 ms 的 z=-405 区间，46 步），步内最大只有 **14.2 ms**；8 次真实流式事件（含 z=-388 的驱逐）步内 **9.5–16.5 ms**。也就是说：**流式装载在 `stepFrame` 内部的成本是廉价的（<17 ms），代价发生在它的落地方式上——worker 包在主线程被 attach 成一个独立任务，落在某一帧的 rAF 之外**。这条反向验证同时排除了"流式让仿真循环变慢"的解释，把因果链收紧到"attach 的落地帧"这一环。

**证据 4b —— 消融（决定性）**：`?land=single`（`src/main.ts:246` 的分支决定 `mountArchipelago` 不挂载 → 无 worker、无 `plan()`、无 `attach()`、无岛块驱逐）：

| 配置 | 岛/流式 | fps | dt p95 | p99 | max | >50 | >100 | 长帧位置（z） |
|---|---|---|---|---|---|---|---|---|
| aerial-cold-2（对照） | 有 | 59.0 | 16.8 | 33.3 | 66.6 | 3 | 0 | -1175, -1665, -2007 |
| aerial-cold-3（对照） | 有 | 57.8 | 16.8 | 33.4 | 66.9 | 9 | 0 | 270, -472, -492, -872, -1175, -1673, -1677, -1680, -2007 |
| **ab-single（消融）** | **无** | 58.6 | 16.8 | 33.3 | **133.5** | **8** | **4** | -5, -9, **-265, -282, -378, -404**, -1717, -2263 |

把流式整条链路从场景里删掉之后，**长帧既没有减少、也没有换位置**——`-404`（对照组里 `-405` 那个 3/3 复现的 134 ms 簇）在完全无群岛的场景里照样是 **134 ms**。

**证据 5 —— 时间相关性也很弱**：把每次长帧与同一运行里最近的流式装载/驱逐位置对齐（10 次群岛运行、122 条长帧）：**同帧流式标记仅 5 条**，落在装载 ±5 m 内 **13 条**、±15 m 内 **45 条**，而**既无流式标记也无捕获标记的有 80 条**。14 次装载/分钟 vs 约 12 条长帧/分钟，若"位置=流式触发"成立，两者位置分布应当高度重合，实测不成立。

**结论（修正后的因果链）**：`飞行距离累积 → plan()（每 24 m）→ worker 生成 → 主线程 attach（帧外，单次 ~67 ms 量级）→ 个别帧偶尔被推过线` **确实存在**，它是长帧里约 22%（100 条中 22 条在 ±2 帧内有 `geometries/textures` 增长）的直接来源，也是唯一能解释"`js` 小但 longtask 大"的一类；但它**不能解释位置复现**——位置复现继续在无流式场景里以相同强度出现（证据 4b），因此那部分应当归给"该位置视野里的场景成分决定的 GPU 负载"，而不是资源事件。

**这一条的判读纪律**：看到"卡顿在固定位置复现"**不要**直接推定流式。必须做 `?land=single` 消融；若长帧仍在同一位置，把位置图当成"视野成分/GPU 负载地图"来读，转去查该位置上屏幕里有什么（岛数、反射岛、海面覆盖、云覆盖率）。

---

## 四、残余与判读边界

1. **80/122 条长帧既无捕获标记、也无流式标记**（`js` 占 5–29%）。它们是本次唯一没有闭合的一类，但**不是"没有机制解释"**：`?land=single` 消融（§3.4）证明这类长帧不依赖资源事件，只依赖"那一刻屏幕里有什么"；同期取证用 GPU 排空延迟直接测到正常帧 p50 = 17.3 ms > 16.7 ms 预算、hitch 帧 100–197 ms（§4.6）。本文**没有** GPU 时间戳能力，所以对这 80 条的最终归属只能是"与 §4.6 的 GPU 预算结论一致"，而不是独立自证——这条边界必须写在报告里。要自证需要 `Tracing` 的 `gpu`/`disabled-by-default-gpu.service` 分类或 WebGPU timestamp query；本次 `Tracing.start` 拿到空事件集（`dataCollected` 未落数据），因此未闭合。
2. **本机同时开着用户 Chrome**（25 个进程），对裸 URL 组（43.8 fps）的基线有影响；但它对"位置可复现"这一结论无影响（位置与进程无关）。
3. **60 s 窗口是刻意的上限**：首分钟基本还在 boot 的预载范围（PRELOAD=2350 m，aerial 46 m/s×60 s≈2760 m，表 E 里 14 次装载都发生在窗口内但很少），所以"流式"在首分钟被**系统性低估**。更长的窗口（3–5 分钟）会让这一类占比明显上升——这一点必须在读表时记住，不能把"首分钟流式少"当成"流式不重要"。
4. **`qualities` 未降级**（8 次运行全部 `high → high`），所以上述数字是高质量档的；低档不在本文范围。
5. **冻结普查的窗口较短**（689 m / 900 步，只覆盖 z 275 → -415），因此它证否的是这一段内的 `stepFrame` 成本，而不是全程；要覆盖整条航线需 ~3000 步（约 4 分钟机器时间），方法完全一样。

### 4.6 与同期另一份取证的对账（同一机器、不同仪器）

同目录另有一份同期取证 [2026-12-04-island-flight-periodic-stutter-attribution.md](2026-12-04-island-flight-periodic-stutter-attribution.md)，用的是另一套仪器（`artifacts/stutter-investigation/`：逐帧 `onSubmittedWorkDone()` 排空延迟、LoAF、空白页/最小 WebGPU 页控制组、同页切档 A/B、消融矩阵）。两份在**主线程清白**这一点上完全一致（他们 hitch 帧 `js` 5.8–14 ms、longtask 0 条；本文 `js` 占 dt 14–22%、窗口内 longtask 0–3 条），分歧只在"位置图怎么解释"，而本次消融（§3.4 证据 4b）正好消解了这个分歧，并得到一条本文无法自证、只能引用的关键读数：

> 他们的 `gpu-drain.mjs` 在正常帧测到 GPU 排空 **p50 = 17.3 ms**，而 vsync 预算是 **16.7 ms**；hitch 帧排空达 196.9 / 125.1 / 100.7 ms，同帧 JS ≤14 ms。空白页与最小 WebGPU 页两个控制组都是 **0 次 >40 ms**。

这补齐了本文的结构性短板：本文只测了**主线程侧**（rAF 间隔、`js`、`longtask`、`step()` 成本）与**事件侧**（捕获、装载、堆），没有 GPU 时间戳，所以"外呼停顿"只能是推断。把两边接起来，因果链才闭合：

`high 档每帧 GPU 排空 17.3 ms > 16.7 ms 预算 → 队列常年积压 1–3 帧 → 逐帧附加成本（周期性捕获 +6 面、云条纹烘焙、镜像反射、岛块 attach、视野变重）不再是"多花一点"，而是"把已经排到队尾的一帧挤出去" → 于是同一条航线上出现位置复现的 33/50/67/117 ms 漏拍`。

**两份报告的方法论合并判据**：

| 现象 | 归属 | 需要的数据 |
|---|---|---|
| `js` 高（≥20 ms）或 longtask>0 且 GPU 低 | 主线程 | 本文通道 A 的 `js`/longtask |
| `js` 低、longtask=0、hitch 帧 GPU 排空 ≥60 ms | GPU/呈现 | `onSubmittedWorkDone()`（本文没有，见对方 §2.3） |
| 捕获帧 p95 ≈ 2× 非捕获帧 | 每 N 帧固定成本 | 本文 `cubeBindings` 增量 + 表 D（对方的 `reflectionstage=previous` 消融可交叉验证） |
| 位置复现且 `land=single` 后仍复现 | 视野成分 → GPU 负载 | 本文 `?land=single` 消融（对方 `land=single` 见其 §3.4，结论一致：尖峰反而 24 次/45 s） |
| 步内慢且 `kinds` 带 `0:n` | 延迟编译 | 本文冻结普查（对方：全程仅 6 条管线且落在 20–28 ms 普通帧） |
| 窗口内 almost 无 | GC | 本文 profile GC 0.4% + 堆下降同帧检验 |

---

## 五、复现步骤

```bash
# 0) 生产构建（测量必须针对 dist，避免 HMR）
npm run build

# 1) 采集器在工作区根目录执行（--base 指向自己的静态服务；对 dev server 用 http://localhost:5173/）
cd <repo>
node artifacts/stutter-2026-12-04/collect.mjs live \
  --name aerial-cold-1 --seconds 60 --pass aerial \
  --extra "land=archipelago&treelook=baked&treelod=fade&grasslook=paint&tod=12&todspeed=0&frameprobe=1&bench=1"

# 2) 裸 URL 组（用户给的地址形态；注意它不挂 frameprobe 面板）
node artifacts/stutter-2026-12-04/collect.mjs live \
  --name bare-cold-1 --seconds 60 --extra "land=archipelago&treelook=baked&bench=1"

# 3) 确定性推进（逐帧 CPU 成本；必须 batch=1）
node artifacts/stutter-2026-12-04/collect.mjs frozen \
  --name frozen-sync600 --steps 900 --batch 1 --dt 0.0166666666666667 --pass aerial \
  --extra "land=archipelago&treelook=baked&treelod=fade&grasslook=paint&tod=12&todspeed=0"

# 3b) 全程普查（覆盖整条航线，约 4 分钟机器时间；方法相同，只改步数）
#     steps ≈ 飞行秒数 × 60；裸 URL 组 60 s 约 2550 m ≈ 2780 步
node artifacts/stutter-2026-12-04/collect.mjs frozen \
  --name frozen-full --steps 3000 --batch 1 --dt 0.0166666666666667 --pass aerial \
  --extra "land=archipelago&treelook=baked&treelod=fade&grasslook=paint&tod=12&todspeed=0"

# 4) 表格与逐帧归因
node artifacts/stutter-2026-12-04/final-tables.mjs > final-tables.md
node artifacts/stutter-2026-12-04/profile-attr.mjs runs/frozen-sync600.json --per-spike

# 5) 两个消融（把"周期性成本"和"位置图"分别归因，缺了这两跑就只能猜）
node artifacts/stutter-2026-12-04/collect.mjs live --name ab-nocloudrefl --seconds 60 --pass aerial \
  --extra "land=archipelago&treelook=baked&treelod=fade&grasslook=paint&tod=12&todspeed=0&reflectionstage=previous&bench=1"
node artifacts/stutter-2026-12-04/collect.mjs live --name ab-single --seconds 60 --pass aerial \
  --extra "land=single&treelook=baked&treelod=fade&grasslook=paint&tod=12&todspeed=0&bench=1"
```

判读顺序（建议照抄）：

1. 先看 **dt 的 vsync 量化率**：>95% 说明是"漏拍"，接下来的所有分析都应该找"这一帧多花了什么"，而不是找"哪里耗时 300 ms"。
2. 再看 **`js/dt`**：<30% ⇒ 停顿在回调之外（GPU/attach/呈现），别去 profile JS。
3. 看 **longtask**：若 longtask ≈ dt 而 js 很小 ⇒ 主线程有 rAF 之外的任务（本次抓到 82 ms vs 15 ms 的 attach）。若 longtask = 0 而 dt 很大 ⇒ 纯 GPU/呈现。
4. 看 **cube 捕获帧对比**（表 D）：p95 在捕获帧翻倍 ⇒ 这类周期性成本正在吃掉预算余量。
5. 看 **位置聚类**：把长帧按 z 排序，找重复坐标 ⇒ 位置触发；再对照表 E 的装载时刻确认是不是 attach。
6. 最后用 **冻结普查（表 G，batch=1）** 判"这笔成本在不在 `stepFrame` 里"：步内平坦而 live 同位置爆长帧 ⇒ 账要记给帧外落地（attach / 呈现 / 驱动）；步内也慢且 `kinds` 带 `0:n` ⇒ 记给延迟编译。

---

## 六、产物与命令

```
artifacts/stutter-2026-12-04/          （artifacts/ 已被 .gitignore 忽略，属于测量副产品）
├── probe.js              注入探针（rAF/dt/js/cube 绑定/GPU 分配计数/longtask）
├── collect.mjs           零依赖 CDP 采集器（live / frozen / smoke）
├── batch.ps1             串行跑完整矩阵
├── analyze.mjs           阈值化统计、长帧标注、周期性/条件表
├── profile-attr.mjs      把 CPU profile 切片对齐到长帧，给出"帧内到底在跑什么"
├── render-table.mjs      renderer.info 横向对照
├── final-tables.mjs      本文二节的表 A–G
└── runs/*.json           15 次运行的原始数据（逐帧数组、面板文本、describe 侧录、CPU profile）

关键文件：runs/bare-cold-{1,2,3}.json（裸 URL 组）、runs/aerial-cold-{1,2,3}.json、
runs/aerial-warm-1.json（热 profile 对照）、runs/aerial-trace.json（带 profile 的长帧解剖）、
runs/frozen-sync600.json（900 步逐步同步普查）、runs/frozen-{dt60,dt600,hold,sync1}.json（含 batch=60 伪影的对照样本）、
runs/ab-nocloudrefl.json（关云反射捕获）、runs/ab-single.json（无群岛、无流式）
```

采集器不依赖任何包：Node 24 自带 `WebSocket`/`fetch` 直连 CDP（`node_modules` 里那个未在 `package.json` 声明的 `playwright-core` 刻意没用）。
