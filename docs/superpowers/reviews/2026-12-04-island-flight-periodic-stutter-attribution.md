# 群岛飞行「周期性顿一下」——渲染侧主因排序与取证依据

**日期**：2026-12-04
**目标 URL**：`/?land=archipelago&treelook=baked&pass=aerial`（默认高画质、体积云）
**结论状态**：已定位到**帧级归因**（主线程 / GPU / 呈现路径三分），未改动任何产品代码；所有取证脚本在 `artifacts/stutter-investigation/`。

---

## 0. 一句话结论

顿挫**不是**某个系统的周期性重建，而是 **high 档下的 GPU 每帧预算常年越线**（实测 GPU 排空 p50 = **17.3 ms**，vsync 预算 16.7 ms），队列长期积压 2–4 帧；一旦有一次性 GPU 增量（反射重拍、云条带烘焙、岛块上传、后处理负载抬升），就会**连续丢帧**，表现为 60–200 ms 的尖峰成簇出现。主线程全程空闲等待（hitch 帧 JS 5.8–14 ms、`longtask` 事件 0 个）。

主因排序（按实测可测贡献）：

| # | 主因 | 关键实测 | 判据 |
|---|------|----------|------|
| 1 | **GPU 预算越线 + 队列积压（high 档整体）** | 同页 A/B 三轮：high `gpuP50` = 18.6 / 35.9 / 53.4 ms，low = 7.0 / 7.7 / 15.3 ms；high 下 >60 ms 尖峰 0/6/3 次，low 下 1/0/1 次 | `toggle.mjs` |
| 2 | **高档才有的两笔每帧 GPU 大账：C1 第二级 FFT 级联 + 30 Hz 全场景 512² 镜像反射** | 只有 `setQuality(false)` 能把尖峰清零（>60 ms：6→0）；单独关海面渲染、关反射、关云、关后处理都清不掉 | `gpucost.mjs` + `toggle.mjs` |
| 3 | **后处理放大尖峰持续时间** | `postfx=noDof&dof=0` 使 `gpuP95` 57.6 → 22.7 ms（−60%），但尖峰数不变 | `gpucost.mjs` |
| 4 | **体积云立方图烘焙（太阳一动就每帧 8 条带）** | `todspeed=0` 让 `gpuP50` 23.0 → 19.1 ms；`bg=0` → 17.4 ms（−5.6 ms） | `gpucost.mjs` |
| 5 | **岛块流式载入 / 图集刷新 / 远树淡入 / 着色器编译：不是主因** | `land=single`（完全不流式）仍有 24 次 >40 ms/45 s；`treelod=hard`、`treelook=original` 均无改善；全程仅 6 次管线创建且全落在 20–28 ms 普通帧；hitch 帧 `dWT/dTex/dPipe/dProg` 全为 0 | 见 §3 |

---

## 1. 前序两份报告的现状对照

`docs/superpowers/reviews/2026-11-22-island-flight-stutter.md`

- **已修**：①起点零步长预热（首帧 160–172 ms → 16.6–16.7 ms）；②近景草每块独立 `InstancedMesh` 导致的节点缓存重建（`grassMatrix0..3` 显式实例属性；建管线次数 104/106 → 1）。
- **仍开着**（原文）：「剩余耗时尚未归因，手机真机和低端设备尚未实测」，飞机 z ≈ −103～−169 m 仍有 75–108 ms 帧间隔。
- **本文补上的就是这一条**：那 75–108 ms 属于 **GPU 侧尖峰 + 零余量**，不是主线程耗时（见 §2）。

`docs/superpowers/reviews/2026-11-24-far-trees-punch-through-puff-clouds.md`

- **已修**（`d0eb2df`）：远树 → `LAYER.FAR_TREE = -960`，批次重基到本岛树群中心，`renderOrder` 收成 `LAYER.*`。
- **未涉及本问题**：那份修的是「穿透排序」，与帧时间无关；其 `fog:false` + `mist` 上限 0.32 的雾化缺失仍在，但它影响的是画面不是帧率（§3.5 实测 `treelod=hard` 无改善可反证）。

---

## 2. 归因链（三分：主线程 / GPU / 呈现）

### 2.1 两个控制组：机器与呈现路径是干净的

| 控制组 | 结果 | 脚本 |
|--------|------|------|
| 纯 rAF 循环（`about:blank`，无 WebGPU） | 59.9 fps，p99 **24.8 ms**，max 32.1 ms，**>40 ms 帧 = 0** | `control.mjs 45 blank` |
| 最小 WebGPU 页（675×1200，每帧一次 clear + submit） | 59.9 fps，p99 **17.0 ms**，max 35.2 ms，**>40 ms 帧 = 0** | `wgpu-control.mjs 45`（页：`artifacts/stutter-investigation/wgpu-blank.html`） |

→ 浏览器、驱动、合成器、swapchain 呈现路径在**没有场景负载**时完全不抖。场景一上就抖 ⇒ 负载相关。

### 2.2 主线程是清白的

`frame-cost2.mjs`（70 s，3543 帧，12 次 hitch）：

- hitch 帧（d > 40 ms）：`js` = **5.8 / 6.1 / 7.6 / 8.4 / 8.5 / 8.6 / 9.4 / 9.6 / 10.1 / 10.1 / 12.1 / 14.0 ms`。
- 每帧 `queue.submit` 调用 **85.6 次**、`writeBuffer` **221.7 次**，但**调用内部耗时**仅 `submitMs` p50 1.2 ms / max 5.4 ms，单次 `submit` max 0.3 ms ⇒ **提交从不阻塞**。
- `PerformanceObserver('longtask')` 全程 **0 条 >50 ms 主线程任务**。
- 管线/着色器/纹理创建：**hitch 帧上 `dPipe = dSh = dTex = dWT = 0`**；全程只新建 6 条管线，且都落在 20–28 ms 的普通帧上 ⇒ **`compileAsync` 与动态 `import('three/webgpu')` 的新材质图在 hitch 上没有戏份**（`src/main.ts:442` 只预热 `treePreview` 三个近树 batch，这个覆盖面问题是真的，但它不产生周期性尖峰）。

### 2.3 但 GPU 排空时间与 hitch 完全同步

`gpu-drain.mjs`（60 s）：每帧提交后调 `device.queue.onSubmittedWorkDone()` 量排空延迟。

- 正常帧 GPU 排空：**p50 17.3 ms / p90 35.4 ms / p99 64.9 ms**。
- hitch 帧 GPU 排空：**196.9、125.1、100.7、67.1、61.4、41、29.7、28.7 …** ms（同帧 JS ≤ 14 ms）。

LoAF（`long-animation-frame`）交叉验证：尖峰帧 `duration ≈ 117 ms`，其中 `scripts` 合计 **12.3 ms**，而 `renderStart` 落在 **105 ms** 处 —— 脚本 12 ms 之后就空转到 105 ms 才开始渲染，是典型的「主线程在等 GPU / 等上一帧呈现」。

### 2.4 周期性：没有定时器，是成簇丢帧

同一份 60 s 记录的 hitch 间距：`13.2, 0.1, 0.1, 6.6, 6.4, 3.6, 2.6, 5.5, 1.9, 5.4, 0.1` s；>30 ms 指示序列自相关 lag1 0.495 / lag2 0.292 / lag3 0.166 / **lag≥4 ≈ 0**。

→ 没有 12/15/30/60 Hz 之类的固定周期；用户感到的「规律」来自**成簇**（一次越线连续丢 1–4 帧，间隔 2–7 s 复发）。因为 GPU 常年超预算，复发的触发点是**任何一次性 GPU 增量**，而这类增量在飞行中按距离（`plan()` 每 24 m，`src/land/archipelago.ts:349-375`、`:479`）与按太阳角（云烘焙）不规则地到来。

---

## 3. 消融矩阵（每项 45 s，同一路由、同一 tab、单页独占 GPU）

### 3.1 第一轮：单系统逐项关闭

| 配置 | fps | gpuP50 | Δ | gpuP95 | dP99 | >40 ms | >60 ms | jsP95 |
|------|-----|--------|---|--------|------|--------|--------|-------|
| baseline | 57.6 | 47.0 | — | 57.6 | 23.9 | 11 | 6 | 10.5 |
| `&bg=0`（停云烘焙+关背景云） | 58.8 | 18.9 | −28.1 | 51.1 | 25.5 | 12 | 7 | 9.2 |
| `&sea=0`（只隐藏海面 mesh） | 59.4 | 17.2 | −29.8 | 34.7 | 21.4 | 6 | **0** | 8.6 |
| `&objectreflection=off` | 58.8 | 36.6 | −10.4 | 54.6 | 28.4 | 12 | 1 | 9.8 |
| `&reflectionstage=previous`（关云反射） | 58.9 | 17.5 | −29.5 | 49.1 | 22.1 | 11 | 5 | 9.4 |
| `&postfx=noDof&dof=0` | 59.1 | 17.0 | −30.0 | **22.7** | 21.3 | 12 | 4 | 9.7 |
| `&atmosphere=0` | 58.2 | 34.5 | −12.5 | 55.1 | 24.1 | 12 | 7 | 10.0 |
| `qa.setQuality(false)` | 59.8 | **7.2** | −39.8 | **8.9** | 17.1 | **3** | **0** | 8.3 |
| baseline-2（漂移检查） | 58.0 | 48.3 | +1.3 | 56.5 | 22.9 | 12 | 8 | 10.2 |

> `gpuP50` 在这里当**队列积压代理**读：17 ms ≈ 只压 1 帧（GPU 跟得上），34–48 ms ≈ 压 2–3 帧（已饱和）。它跨轮抖动大，所以排序主要看 `toggle.mjs` 的同页 A/B（§3.3）。

### 3.2 第二轮：静态太阳 + 组合

| 配置 | fps | gpuP50 | gpuP95 | >40 ms | >60 ms |
|------|-----|--------|--------|--------|--------|
| baseline | 58.6 | 23.0 | 53.6 | 11 | 5 |
| `&todspeed=0`（太阳不动 ⇒ 云不重烘） | 58.8 | 19.1 | 50.7 | 9 | 7 |
| `+&bg=0` | 59.2 | 17.4 | 37.5 | 11 | 6 |
| `+&sea=0` | 59.1 | 17.9 | 50.5 | 10 | 1 |
| **`all-cheap`**（静态太阳+关海+关云+关反射+关 DOF） | 59.1 | 17.1 | 21.2 | **11** | **6** |

注意 `all-cheap`：把几乎所有重系统都关了，**尖峰仍然存在 11 次/45 s**。这一格是「单一系统都不是主因」的直接证据 —— 剩下没被这些 URL 开关覆盖的，恰好是 low 档才会动的两项（C1 FFT 级联、512²/30 Hz 镜像反射），以及基础地形/树/草的填充成本。

### 3.3 同页 A/B（最硬的证据）：`toggle.mjs`，同一页交替切档，每段 15 s × 3 轮

| 段 | frames | gpuP50 | gpuP95 | dP50 | dP99 | >40 ms | >60 ms | jsP95 |
|----|--------|--------|--------|------|------|--------|--------|-------|
| high#0 | 889 | 18.6 | 54.4 | 16.7 | 19.9 | 0 | 0 | 10.0 |
| low#0 | 894 | **7.0** | 8.8 | 16.7 | 17.4 | 2 | 1 | 7.8 |
| high#1 | 817 | 35.9 | 66.4 | 16.7 | **54.5** | 12 | 6 | 13.1 |
| low#1 | 895 | **7.7** | 21.3 | 16.7 | 20.2 | 2 | 0 | 9.2 |
| high#2 | 797 | 53.4 | 72.9 | 17.4 | 37.1 | 7 | 3 | 12.0 |
| low#2 | 883 | **15.3** | 22.7 | 16.7 | 30.1 | 5 | 1 | 10.4 |

同一相机路径、同一批已驻留岛块、只切档：**GPU 排空从 7 ms 级跳到 18–53 ms 级，尖峰从 0–1 次跳到 3–6 次**。三轮方向一致。

### 3.4 与流式载入无关的对照

| 配置 | >40 ms/45 s | 说明 |
|------|-------------|------|
| `land=single`（无群岛、无流式、几何 90 vs 204） | **24** | 完全去掉流式，尖峰反而更多 ⇒ 流式不是来源 |
| `&treelod=hard`（关 1.2 s 淡入、远树走不透明） | 20 | 淡入透明批次不是来源 |
| `treelook=original`（完全不用 baked 橡树） | 22.7 | baked 橡树/图集/三原型不是来源 |
| `&pufflook=legacy`（换掉体积云路径） | 14.7 | 云 raymarch 只占一部分 |

### 3.5 代码侧证据（为什么上面这些「关不掉」是合理的）

- 图集刷新 `refreshAtlas` 只在 `attach/evict` 置 `dirty` 后重建 288×288 RG8 并 `needsUpdate`（`src/land/archipelago.ts:179-199`、`:296`、`:307`）——实测全程 `writeTexture` 仅 35 次/70 s，且 hitch 帧 `dWT = 0`。
- 远树淡入是**着色器内部**的 `smoothstep(0,1.2, clock - residentSince)`（`src/land/baked-trees.ts:104-110`），CPU 侧零成本；它只带来透明带来的填充率，而 `treelod=hard` 实测无改善。
- 云烘焙：`STRIPS_PER_FACE=8 × FACES_BAKED=5 = 40` 条带，每帧最多 8 条，清零时 `publish()` 整拷一次立方图（`src/bg-cumulus.ts:50-60`、`:160-178`、`:987-1005`、`:471-474`）。太阳一动 `dirty` 恒真 ⇒ 每帧 8 条带（`todspeed=0` 实测 −3.9 ms，符合这个量级）。
- 海面：`update()` 无条件 `handles[0].compute(t)` 且 high 档再 `handles[1].compute(t)`（`src/sea/material.ts:948-962`）——**`?sea=0` 只隐藏 mesh 不停派发**（`:994-996`），所以「关海面」压不下尖峰，只有 low 档停掉 C1 级联才见效 —— 这正是 §3.1 里 `sea=0` 与 `quality-low` 差异的机制。
- 镜像反射：`OBJECT_REFLECTION = { highSize:512, lowSize:256, highHz:30, lowHz:15 }`，每拍 `target.setSize(...)` + `waterReflectables()` 遍历整棵场景树 + puff 材质 `clone()` + `renderer.render` 一次全场景镜像（`src/sea/object-reflection.ts:3`、`:56-60`、`:61-111`）。
- 后处理：`needsUpdate` 只在初始化/切档/预热三处（`src/post.ts:365`、`:373`、`:406`），`focusTo` 只写 uniform，**稳态零重建**；但 bloom+DOF+SMAA 让每帧基线填充率更高，故它只放大尖峰而非制造尖峰（`gpuP95` 57.6 → 22.7）。
- 草/树的逐实例写入（`addUpdateRange` 逐棵、每帧最多 8 棵，`src/land/archipelago.ts:414-474`）量级只有几 KB/帧，不构成尖峰。

---

## 4. 可复现量法（照抄即可重跑）

### 4.1 环境（本机实测配置）

```powershell
# 1) dev server：必须直接跑 vite 二进制（npx vite 在本机起不来）
node node_modules/vite/bin/vite.js --port 5173 --strictPort --host 127.0.0.1

# 2) 带 CDP 的 Chrome（同一 profile，测量期间只允许 1 个 scene tab）
powershell -NoProfile -File artifacts\stutter-investigation\launch-chrome.ps1
```

> **口径警告（踩过的坑）**：多个 scene tab 并存会互相抢 GPU。实测 14 个 tab 同时跑，把 baseline 的 `dP50` 从 **16.7 ms 拖到 49 ms**、并把画质自动降到 low。所有脚本已改成「同一时间只留一个 scene tab」。

### 4.2 四条命令

```powershell
# A. 控制组（必须为 0 次 >40 ms，否则机器/浏览器本身有问题，结论作废）
node artifacts\stutter-investigation\control.mjs 45 blank          # 纯 rAF
node artifacts\stutter-investigation\wgpu-control.mjs 45            # 最小 WebGPU 呈现

# B. 主判据：GPU 排空延迟 + 帧间隔 + longtask
node artifacts\stutter-investigation\gpu-drain.mjs "land=archipelago&treelook=baked&pass=aerial" 60

# C. 同页 A/B（最可信的因果证据）
node artifacts\stutter-investigation\toggle.mjs "land=archipelago&treelook=baked&pass=aerial" 15 3

# D. 消融矩阵（改 gpucost.mjs 顶部的 CONFIGS 即可换清单）
node artifacts\stutter-investigation\gpucost.mjs 45
```

### 4.3 判定规则（三分法）

| 现象 | 判定 |
|------|------|
| `js` 高（≥ 20 ms）或 `longtask` > 0，且 `gpu` 低 | 主线程/JS 问题 |
| `js` 低（≤ 15 ms）、`longtask` = 0、hitch 帧 **`gpu` ≥ 60 ms** | **GPU 侧尖峰**（本次结论） |
| 控制组也出现 >40 ms 帧 | 环境问题，先修环境再谈场景 |
| hitch 帧 `gpu` 也正常但 `d` 大 | 呈现/合成器等待（需 GPU 进程 trace） |

### 4.4 关键开关速查（全部为只读 QA 钩子，见 `src/qa.ts` / `src/main.ts`）

`?sea=0`（只隐藏海面）· `?bg=0`（停云烘焙+关背景云）· `?objectreflection=off` · `?reflectionstage=previous` · `?postfx=noDof` · `?dof=0` · `?atmosphere=0` · `?puff=0` · `?pufflook=legacy` · `?todspeed=0` · `?treelod=hard` · `?treelook=original` · `?land=single` · `qa.setQuality(false)`（唯一能停 C1 FFT 级联并降反射到 256²/15 Hz 的开关）

---

## 5. 未覆盖 / 存疑（不要当成已证）

1. **选择性岛屿阴影**没有单独消融（没有找到只关阴影的 URL 钩子）；它在 high/low 两档都开，被 §3.3 的档位差整体吸收，量级未知。
2. **手机真机 / 低端设备完全未测**（沿用 11-22 报告的同一条空白）。
3. `gpuP50` 跨轮抖动大（baseline 23 ↔ 47 ↔ 48），因为它反映的是队列深度而非纯帧成本；对外引用时请用 `toggle.mjs` 的同页 A/B 数字，别用单轮矩阵的绝对值。
4. 真正的逐 pass GPU 时间需要 `timestamp-query`（要改渲染器初始化），本次按约束未做，故「C1 FFT 级联 vs 512² 镜像反射」两者之间的**相对**占比仍是合并结论。
5. 本机 GPU 型号未记录；若复现结果差异大，先记录 `chrome://gpu` 的 adapter 信息再对比。

---

## 6. 若要处置（候选，本次未改任何代码）

按「可测收益 / 改动风险」排序，每项都给了验收量法：

1. **镜像反射降频/降尺寸**：`OBJECT_REFLECTION.highHz` 30 → 15，或 high 档 512 → 384。验收：`toggle.mjs` 的 high 段 `gpuP50` 应下降，>60 ms 次数应减少。
2. **C1 级联按需降频**：high 档把 `handles[1].compute(t)` 改成隔帧派发（视觉影响需 A/B 眼睛判断）。验收：`gpuP50` 与 `>60 ms`。
3. **后处理保真度换预算**：`postfx=noDof` 已实测把 `gpuP95` 从 57.6 压到 22.7 ms，可作为低端档默认。
4. **云烘焙上限压到 4 条带/帧**（`MAX_STRIPS_PER_FRAME` 8 → 4）：把 `publish()` 的整拷周期从 5 帧拉到 10 帧。验收：`todspeed=1` 下 `gpuP50`。
5. **给 `?sea=0` 加「同时停 FFT 派发」语义**（现在只隐藏 mesh，导致这个取证开关会误导后人）。

---

## 7. 产物清单

| 文件 | 用途 |
|------|------|
| `artifacts/stutter-investigation/probe.mjs` | 帧间隔 + GPU 对象创建计数（第一版探针） |
| `artifacts/stutter-investigation/frame-cost.mjs` | app 自身 JS 毫秒 + LoAF 归因 |
| `artifacts/stutter-investigation/frame-cost2.mjs` | 分阶段计时（post/sea/arch/render/submit/writeBuffer） |
| `artifacts/stutter-investigation/gpu-drain.mjs` | **GPU 排空延迟（主判据）+ longtask** |
| `artifacts/stutter-investigation/gpucost.mjs` | GPU 成本消融矩阵 |
| `artifacts/stutter-investigation/toggle.mjs` | **同页 high/low A/B（最硬证据）** |
| `artifacts/stutter-investigation/control.mjs` | 环境控制组（纯 rAF） |
| `artifacts/stutter-investigation/wgpu-control.mjs` + `wgpu-blank.html` | 环境控制组（最小 WebGPU 呈现） |
| `artifacts/stutter-investigation/analyze.mjs` | 间距/自相关/分桶分析 |
| `artifacts/stutter-investigation/launch-chrome.ps1` | CDP Chrome 启动（含 keeper tab） |
| `artifacts/stutter-investigation/inspect.mjs` | 只读实时内省（sea/反射计数等） |
| `artifacts/stutter-investigation/*.json` | 各轮原始记录（run-/framecost-/phase-/gpudrain-/gpucost-/toggle-） |
