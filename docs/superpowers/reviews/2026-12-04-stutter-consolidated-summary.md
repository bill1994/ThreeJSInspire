# 岛群航线「静态/直线巡航」卡顿基线报告（2026-12-04，已按代码核验修订）

> [!NOTE]
> **2026-12-05 代码核验与报告定位说明**
> - 本文定位为**静态/直线巡航基线报告**（测试条件：`520×1000 @ dpr=1`、无转向拖拽、无旋转镜头、晴日/正午为主）。
> - 针对真实游玩中**「高分屏 `dpr=1.5` + 持续旋转飞机镜头 + 全元素开启（体积云/夜间头灯/低空草地尾流/天色过渡）」**的专项实测与优化方案，见独立续篇：[2026-12-05 旋转镜头与全元素实测及优化方案](2026-12-05-camera-rotation-full-elements-optimization-plan.md)。
> - 2026-12-05 对照源码核验后，本文件已修正原 12-04 汇总中几处被代码证伪的归因（`?todspeed=0` 伪收益、`?sea=0` 与 `all-cheap` 统计口径、`setQuality(false)` 实际裁剪项、`object-reflection` 材质缓存、不存在的岛屿阴影项）。原始测量读数保持不变。

**合并来源**（同日、同机、两套独立仪器 + 本轮 lead 复测）：

| 文档 | 仪器 | 覆盖 | 状态 |
|---|---|---|---|
| [reviews/2026-12-04-archipelago-stutter-attribution.md](2026-12-04-archipelago-stutter-attribution.md) | `artifacts/stutter-2026-12-04/`（CDP 注入探针、逐帧 rAF/dt/js、cube 绑定差分、longtask、CPU profile） | 15 次生产构建运行、URL 矩阵、两个消融、冻结普查 | HISTORY（只测不改） |
| [reviews/2026-12-04-island-flight-periodic-stutter-attribution.md](2026-12-04-island-flight-periodic-stutter-attribution.md) | `artifacts/stutter-investigation/`（`onSubmittedWorkDone()` GPU 排空、LoAF、空白页/最小 WebGPU 控制组、同页切档 A/B、消融矩阵） | 环境基线、主因排序、处置候选 | HISTORY（只测不改） |
| **本文** | 两报告 + dev server 上的 `runs/lead-confirm-1.json` | 结论、证据、口径、处置清单合并 | 唯一的入口文档 |

**结论状态**：帧级归因已闭合（主线程 / GPU / 呈现三分）；**产品代码一行未改**。

---

## 0. 一句话结论

不是「某个系统周期性重建」，而是 **high 档每帧 GPU 预算常年越线**：

> 正常帧 GPU 排空 **p50 = 17.3 ms**（vsync 预算 16.7 ms）→ 队列常年积压 1–3 帧 → 任何一笔一次性 GPU 增量不再是「多花一点」，而是「把排到队尾的那一帧挤出去」→ 表现为 33 / 50 / 67 / 117 ms 的漏拍，成簇出现，2–7 s 复发一次。

观感上的「周期性」是错觉：hitch 间距自相关 lag≥4 ≈ 0，没有 12/15/30/60 Hz 定时器。所谓规律来自**成簇**（一次越线连续丢 1–4 帧）+ 触发点按飞行距离（`plan()` 每 24 m）与太阳角（云条带烘焙）不规则到来。

---

## 1. 复现基线

### 1.1 用户给的形态比文档配方更重

| 组 | URL | fps | dt p95 | 长帧 >50 ms | >100 ms | drawCalls p50 | 三角 p50 |
|---|---|---|---|---|---|---|---|
| 裸组 ×3 | `?land=archipelago&treelook=baked&bench=1` | **43.8 / 45.5 / 45.9** | 33.5 | 22 / 21 / 15 | 7 / 6 / 6 | 124 | 105.0k |
| aerial ×3 | `?land=archipelago&pass=aerial&…&frameprobe=1&bench=1` | 52.6 / 59.0 / 57.8 | 16.8 | 8 / 3 / 9 | 3 / 0 / 0 | 117–118 | 73–75k |

裸 URL 比文档配方重 **24–26%**：不设航线 → 低空贴岛飞；默认 `tod=17.59` 日落 → 体积云更贵；多一个反射岛。**对外引用拍数请用裸组**，那是用户真实看到的形态。

### 1.2 本轮 lead 复测（dev server，2026-12-04 20:44）

`http://127.0.0.1:5173/?pass=aerial&land=archipelago&treelook=baked&frameprobe=1&bench=1`，60 s 窗口 3499 帧：

| 指标 | 读数 |
|---|---|
| fps | 58.3 |
| dt p50 / p95 / p99 / max | 16.7 / 16.8 / **33.4** / **116.7 ms** |
| 长帧 >50 ms / >100 ms | **11 / 2** |
| 长帧内 `js` | **7–11 ms（占该帧 8–21%）** |
| 内置面板 | `60/60 秒 · 长帧 12 · 最长 117 ms`（与本表逐条一致） |
| `describe()` | `high` 档、resident 19、tiles 75、loaded 34、evicted 15、reflectionIslands 1 |
| 环境 | Chrome 158.0.8127.37 · r186 · AMD rdna-1 · 520×1000 · dpr 1 |

11 条长帧的位置：`z = -207, -493, -630, -636, -638, -999, -1176, -2009, -2080, -2447, -2449`。

其中 `-1176` 与 `-2009` 在当天另一套仪器、另一个进程里出现在 `-1175` / `-2007` —— **不同进程、不同启动耗时、同一米级坐标**，说明这条卡顿可稳定复现，不是随机抖动。

---

## 2. 三分归因

| 判定 | 现象 | 本次读数 |
|---|---|---|
| 主线程 / JS | `js` 高（≥20 ms）或 longtask>0，GPU 低 | **不成立**：hitch 帧 `js` 5.8–14.0 ms；飞行窗口 longtask 0–3 条（≤82 ms）；启动期同观测器能记到 32–35 条、最长 1.6–2.6 s，证明观测器有效 |
| GPU / 呈现 | `js` 低、longtask≈0、hitch 帧 GPU 排空 ≥60 ms | **成立**：正常帧排空 p50 17.3 / p90 35.4 / p99 64.9 ms；hitch 帧 196.9 / 125.1 / 100.7 / 67.1 / 61.4 ms，同帧 JS ≤14 ms |
| 环境 | 控制组也 >40 ms 帧 | **不成立**：纯 rAF 页 59.9 fps、p99 24.8、>40 ms 帧 **0**；最小 WebGPU 页 59.9 fps、p99 17.0、>40 ms 帧 **0** |

补充读数：hitch 帧 LoAF `duration ≈ 117 ms`，其中 `scripts` 合计 12.3 ms，`renderStart` 落在 105 ms —— 脚本早跑完，主线程在等 GPU。每帧 `queue.submit` 85.6 次、`writeBuffer` 221.7 次，但单次 `submit` 最大 0.3 ms，**提交从不阻塞**。

---

## 3. 主因排序（按实测可测贡献）

| # | 主因 | 关键读数 | 判据来源 |
|---|---|---|---|
| 1 | **GPU 预算整体越线 + 队列积压（high 档）** | 同页 A/B：high `gpuP50` 18.6 / 35.9 / 53.4 ms，low 7.0 / 7.7 / 15.3 ms；>60 ms 尖峰 high 0/6/3 次，low 1/0/1 次；三轮方向一致 | `toggle.mjs` |
| 2 | **高档下的多项每帧 GPU 大账（含被 `all-cheap` 遗漏的项）**：`setQuality(false)` 实测将 `>60 ms` 清零 | `setQuality(false)` 同时砍掉体积云（25→12 朵、64→40 步）、Bloom 分辨率（1.0→0.5）+ DOF、C1 FFT 级联、30 Hz 512² 镜像反射（→15 Hz 256²）及草地密度；单关海/云/DOF 均因口径遗漏未能独立清零 | `gpucost.mjs` + `toggle.mjs` + 源码核验 |
| 3 | **后处理 DOF 放大尖峰持续时间**（全分辨率 Bloom + SMAA 未计入） | `?postfx=noDof&dof=0`：`gpuP95` 57.6 → 22.7 ms（−60%），但仍保留了全分辨率 Bloom（`scale=1`）与 SMAA | `gpucost.mjs` |
| 4 | ~~**云立方图烘焙（`?todspeed=0`）**~~ **（2026-12-05 核验已证伪）** | 源码中 `todSpeed` 仅写入未消费（`src/main.ts:351-353`），自由飞行太阳静止；`?todspeed=0` 测到的 `23.0 → 19.1 ms` 属跨轮波动，并非云烘焙收益。`?bg=0` 降幅来自关闭远景云 tile 渲染 | 源码核验 + `gpucost.mjs` |
| 5 | **云反射 cube 捕获（每 0.25 s 一次）** | 238 次/60 s；捕获帧 dt p95 **33.3** vs 其余帧 **16.8**（基线宽松的运行里直接翻倍）；关掉后 p99 33.3 → 16.9，但尖峰数不降 | 探针 `cubeBindings` 差分 |
| 6 | 岛块流式 / 图集刷新 / 远树淡入 / 着色器编译（静态直飞下） | **在直线巡航下不是主因**：`?land=single` 后 >40 ms 反而 24 次/45 s；`treelod=hard`、`treelook=original` 无改善；全程仅 6 条管线且都落在 20–28 ms 普通帧；hitch 帧 `dPipe/dSh/dTex/dWT` 全 0（注：旋转镜头下懒编译行为见 12-05 报告） | 见 §4 |

---

## 4. 消融矩阵（每项 45 s，单 tab 独占 GPU）

| 配置 | fps | gpuP50 | Δ | gpuP95 | >40 ms | >60 ms |
|---|---|---|---|---|---|---|
| baseline | 57.6 | 47.0 | — | 57.6 | 11 | 6 |
| `&bg=0` | 58.8 | 18.9 | −28.1 | 51.1 | 12 | 7 |
| `&sea=0` | 59.4 | 17.2 | −29.8 | 34.7 | 6 | **0** |
| `&objectreflection=off` | 58.8 | 36.6 | −10.4 | 54.6 | 12 | 1 |
| `&reflectionstage=previous` | 58.9 | 17.5 | −29.5 | 49.1 | 11 | 5 |
| `&postfx=noDof&dof=0` | 59.1 | 17.0 | −30.0 | **22.7** | 12 | 4 |
| `&atmosphere=0` | 58.2 | 34.5 | −12.5 | 55.1 | 12 | 7 |
| `qa.setQuality(false)` | 59.8 | **7.2** | −39.8 | **8.9** | 3 | **0** |
| `all-cheap`（静态太阳+关海+关云+关反射+关 DOF） | 59.1 | 17.1 | — | 21.2 | **11** | **6** |

`all-cheap` 这一格在原报告中的解读**存在口径遗漏**（2026-12-05 核验修正）：`gpucost.mjs:22` 的 `all-cheap` 并没有传入 `puff=0` 或 `pufflook=legacy`（默认仍开着 25 朵 × 64 步的 3D 体积云 `puff-volume`），也没有关闭全分辨率 Bloom（`setResolutionScale(1)` + SMAA）。同时 `&sea=0` 虽未停 FFT compute，但因 `updateObjectReflection` 会检测海面可见性，实际隐式跳过了镜像反射渲染。

而 `qa.setQuality(false)` 一次性改变了 6 组子系统，并非仅停 C1 FFT 与降反射：
1. **近景体积云**：云朵数 `25 → 12`（`src/puff-cloud.ts:60-61, 472-480`），raymarch 步数 `64 → 40`（`src/puff-volume.ts:11, 104`）；
2. **后处理**：Bloom 从全分辨率降至半分辨率 `setResolutionScale(0.5)` 且关闭 DOF（`src/post.ts:129-136, 419-422`）；
3. **海面与反射**：停 C1 FFT 派发、`objectReflection` 从 `512 / 30 Hz` 降至 `256 / 15 Hz`、`cloudReflection` 从 `0.25 s` 降至 `0.5 s`、停用 `SkimField`（`src/sea/material.ts:944-992`）；
4. **岛屿植被与碎屑**：草地可视距 `145 m → 98 m`、实例数减为 `62%`（`src/land/vegetation.ts:256-266`），碎屑容量 `96 → 48`（`src/land/vegetation-particles.ts:59-64`）；
5. **头灯与飞行特效**：头灯 raymarch 步数 `20 → 12`（`src/headlight.ts:11, 102`），关闭喷雾/水雾并减半风线与海岸水滴（`src/feel.ts:926-929`、`src/wind-streaks.ts:179`、`src/sea/mist-drops.ts:68`）。

> `gpuP50` 在这里是**队列积压代理**：17 ms ≈ 只压 1 帧（GPU 跟得上），34–48 ms ≈ 压 2–3 帧（已饱和）。它跨轮抖动大（baseline 23 ↔ 47 ↔ 48），排序只用同页 A/B 的数字。

---

## 5. 被排除的候选（附否证方式）

| 候选 | 否证 |
|---|---|
| 图集刷新 `refreshAtlas` | 只在 `attach/evict` 置 `dirty`（`src/land/archipelago.ts:179-199/:296/:307`）；全程 `writeTexture` 仅 35 次/70 s；hitch 帧 `dWT = 0` |
| 远树 1.2 s 淡入 | 纯着色器内 `smoothstep(0,1.2, clock - residentSince)`（`src/land/baked-trees.ts:104-110`），CPU 零成本；`?treelod=hard` 实测无改善 |
| 岛块流式装载 | `?land=single` 完全去掉 worker / `plan()` / `attach` 后：长帧 8 次、>100 ms **4** 次、max 133.5，`-404` 处 134 ms 簇**原样复现**（对照 `-405`）。流式只解释约 22% 长帧（帧外 `attach`：82 ms longtask vs 同帧 `js` 15 ms） |
| 着色器编译 | 全程仅 6 条管线，全部落在 20–28 ms 普通帧；冻结普查里「位置复现的 23–36 ms 步」`kinds` 显示 `0:1`（新建 pipeline），属**延迟编译**，机制不是流式。判别硬信号：`0:n` = 编译，只有 `3/4/8` = 资源流式 |
| 周期性 GC | profile 中 GC 占 0.4%（实时）/ 0.7%（冻结）；无任何长帧与堆下降（>1.5 MB）同帧 |
| 后处理重建 | `needsUpdate` 只在初始化 / 切档 / 预热三处（`src/post.ts:365/:373/:406`）；`focusTo` 只写 uniform。它是放大器不是元凶 |
| `stepFrame` 自身慢 | `batch=1` 逐步同步 900 步：p50 8.9 / p95 12.7 / p99 23.7 ms，仅 s0 = 470 ms（22 pipeline + 821 writeBuffer 预编译）；真实流式装载步内 9.5–16.5 ms |

---

## 6. 代码侧机制（2026-12-05 核验修正版）

- **海面与隐式反射门控**：`update()` 无条件 `handles[0].compute(t)`，high 档再加 `handles[1].compute(t)`（`src/sea/material.ts:948-962`）；**`?sea=0` 只隐藏 mesh，不停 FFT 派发**（`src/sea/material.ts:994-996`），但 `updateObjectReflection`（`:1025-1027`）在海面全部隐藏时会跳过镜像反射渲染。因此 `&sea=0` 测得的是「停海面片元 + 停镜像反射，但保留双级联 FFT compute」的混合结果。
- **镜像反射**：`OBJECT_REFLECTION = { highSize: 512, lowSize: 256, highHz: 30, lowHz: 15 }`（`src/sea/object-reflection.ts:3`）。注意两处关键实现：
  1. 并非每拍重建材质：`puffMaterials` Map 会缓存克隆材质（`:77-91`），仅在物体移出可见集合时 `dispose()`（`:67`），尺寸不变时 `target.setSize(...)` 亦无分配；但每拍仍做全场景遍历与一次镜像 `renderer.render`（包含 `puff-field` 25 朵 64 步体积云，并生成 HalfFloat mipmap）。
  2. **旋转镜头门控击穿**：`:59-60` 的节流条件要求 `previousRotation.angleTo(view.quaternion) < 0.06`（约 3.4°），玩家持续转弯/旋转镜头时会绕过 `hz` 限制，迫使镜像反射逼近每帧重绘。
- **背景云烘焙（`bg-cumulus.ts`）**：
  - 默认 `bgSpatial = true`（`src/main.ts:294`、`src/world.ts:258`）走 **`tiles` 模式**（7–9 张 `1024²` tile、共 56–72 条带，见 `src/bg-cumulus.ts:463-477`），而非 5 面 cubemap（40 条带）。
  - `src/main.ts:351-353` 的 `todSpeed` 目前**仅写入、未被任何循环读取**；自由飞行下太阳静止，`bg-cumulus` 稳态零烘焙（仅在剧情模式幕间天色过渡调用 `qa.setTod` 或手动拖动时间条时触发，且慢速变化按 `1 条带/帧` 推进，非恒定 8 条带/帧，见 `src/bg-cumulus.ts:1099-1125`）。
- **流式频率**：`plan()` 每 24 m 一次（`src/land/archipelago.ts:349-375`、`:479`）；首分钟 14 次装载 + 14 次驱逐，五个独立进程在**同一世界坐标**触发同一装载（确定性调度）。
- **降档惯性**：`SLOW_FRAME_LIMIT = 60`（`src/world.ts:83-123`）—— 连续 60 帧 >24 ms 后**永久降档且不回升**；但若帧间隔在 `16.7 / 33.4 ms` 间抖动（哪怕平均只有 45 fps），`slowRun` 会不断清零，导致降档器在已明显卡顿时不触发。
- **预编译覆盖面**：`compileAsync` 只预热 `treePreview` 三个近树 batch（`src/main.ts:442`），未覆盖船屋、灯塔、碎屑粒子、低空水花克隆贴图与碎片标记；在直线航线内表现温和，但在旋转镜头/低空切入时可能触发延迟管线编译。

---

## 7. 处置候选（原 12-04 静态清单；实测重排后见 12-05 报告）

> 原清单第 3 条（`MAX_STRIPS_PER_FRAME 8 → 4`）经核验对自由飞行静止太阳**零收益**；且未涵盖**旋转镜头反射门控击穿、高分屏体积云 / Bloom 开销与延迟管线编译**。完整实测排序的 P0/P1/P2 优化方案请直接参考 [2026-12-05 旋转镜头与全元素实测及优化方案](2026-12-05-camera-rotation-full-elements-optimization-plan.md)。

| # | 改动 | 位置 | 预期（核验校正） | 验收方法 |
|---|---|---|---|---|
| 1 | 镜像反射 30 Hz → 15 Hz（或 high 档 512 → 384 / 剔除体积云） | `src/sea/object-reflection.ts:3` | 直线与旋转下均大幅降载（旋转需同步处理 `angleTo` 门控） | 同页 A/B high 段 `gpuP50`、`>50/60 ms` |
| 2 | C1 级联改隔帧派发 / 降通信提交次数 | `src/sea/material.ts`、`src/sea/fft-gpu.ts` | 减少每帧 compute 与 HalfFloat/Float mipmap 开销 | `gpuP50` 与 `>60 ms`；视觉需 A/B 目检 |
| 3 | ~~云烘焙上限 8 → 4 条带/帧~~（仅剧情过渡有效） | `src/bg-cumulus.ts:54` | 自由飞行静止太阳下无收益；仅剧情天色渐变时降重烘带宽 | 剧情过渡态 `S4-tod` 下 `gpuP50` |
| 4 | 低端档默认 `postfx=noDof`（高分屏需同步评估 Bloom `0.5`） | `src/post.ts` | `gpuP95` 57.6 → 22.7 ms | `gpuP95` |
| 5 | 给 `?sea=0` 补「同时停 FFT 派发」语义 | `src/sea/material.ts` | 让取证开关不再骗人 | 复跑 `sea=0` 消融 |
| 6 | `compileAsync` 预热补全近树与动态显隐对象 | `src/main.ts:442, 949` | 消除旋转镜头/低空首次出现时的延迟管线编译尖峰 | 飞行期 `dPipe` 与长帧计数 |

**建议顺序**：一次只动第 1 条 → 复跑同一套采集器 → 拿到干净 A/B，再决定第二条。一次改四条会让归因失效。

---

## 8. 判读纪律与已知坑（照抄，别再踩）

1. **`?frameprobe=1` 依赖 `pass`** —— 裸 URL 上既不挂面板也没有航线（`src/main.ts:940`），是空操作。
2. **冻结推进必须 `batch=1`** —— `batch=60` 会在第 34 步被驱动阻塞 1.4–1.7 s，那是 GPU 队列积压伪影，不是应用停顿。
3. **只看 p95 会漏掉真长帧** —— 长帧只占 0.1–0.8%，p95 常等于 16.7 或 33.4；必须单独列 >50 ms 的逐条清单并附位置与伴随事件。
4. **`renderer.info.calls` 被 6 面 cube 捕获放大**（p50 46k–70k），横向比较只能用 `drawCalls / triangles`。
5. **同一时间只允许 1 个 scene tab** —— 实测 14 个 tab 并发把 `dP50` 从 16.7 拖到 49 ms 并触发自动降档，那一轮矩阵已作废。
6. **「位置复现」≠「流式触发」** —— 必须配一次 `?land=single` 消融；位置图其实是「该位置视野成分 → GPU 负载」的地图。
7. **`localStorage` 之外的启动口径**：dev server 直接跑 `node node_modules/vite/bin/vite.js --port 5173 --strictPort --host 127.0.0.1`；Vite 默认只监听 `::1`，用 `localhost` 连 CDP 采集会 `ERR_CONNECTION_REFUSED`（本轮踩到）。

---

## 9. 复现命令

```powershell
# 0) 生产构建（测量必须针对 dist，避免 HMR）
npm run build

# A. 控制组（必须 0 次 >40 ms，否则先修环境）
node artifacts\stutter-investigation\control.mjs 45 blank
node artifacts\stutter-investigation\wgpu-control.mjs 45

# B. 主判据：GPU 排空延迟 + 帧间隔 + longtask
node artifacts\stutter-investigation\gpu-drain.mjs "land=archipelago&treelook=baked&pass=aerial" 60

# C. 同页 A/B（最硬的因果证据）
node artifacts\stutter-investigation\toggle.mjs "land=archipelago&treelook=baked&pass=aerial" 15 3

# D. 消融矩阵（改 gpucost.mjs 顶部 CONFIGS）
node artifacts\stutter-investigation\gpucost.mjs 45

# E. 探针式采集（本轮 lead 复测用的就是这条；--base 指向自己的 server）
node artifacts\stutter-2026-12-04\collect.mjs live --name aerial-cold-1 --seconds 60 --pass aerial ^
  --extra "land=archipelago&treelook=baked&frameprobe=1&bench=1" --base http://127.0.0.1:5173/

# F. 确定性推进（必须 batch=1）
node artifacts\stutter-2026-12-04\collect.mjs frozen --name frozen-sync600 --steps 900 --batch 1 ^
  --pass aerial --extra "land=archipelago&treelook=baked"
```

---

## 10. 未覆盖 / 口径边界（2026-12-05 核验补全）

1. ~~**选择性岛屿阴影没有单独消融**~~：**全项目不存在任何 ShadowMap 或 `castShadow = true` 阴影 pass**；云影（`src/archipelago-light.ts`）与飞机投影（`src/aircraft-shadow.ts`）均为几行纯解析式计算，不构成待排查大户。
2. **高分屏 DPR 1.5、旋转镜头与重负载场景未被 12-04 测量覆盖**：12-04 全程锁在 `520×1000 @ dpr=1` 直线定高巡航（实际高分屏 `pixelRatio` 上限为 `1.5`，像素数 ≥ `2.25×`），且未测**持续旋转镜头、夜间头灯（`headlight=on`）、低空掠海草地尾流、剧情天色过渡**——上述场景的实测数据均在 [2026-12-05 旋转镜头与全元素实测及优化方案](2026-12-05-camera-rotation-full-elements-optimization-plan.md) 中补齐。
3. **手机真机 / 低端设备完全未测**（沿用 2026-11-22 那条空白）。
4. **逐 pass GPU 时间未做** —— 需要 WebGPU `timestamp-query`（要改渲染器初始化），所以 12-04 两份报告内部不具备逐 pass GPU 时间戳能力。
5. **60 s 窗口系统性低估流式** —— PRELOAD 2350 m，aerial 46 m/s×60 s ≈ 2760 m，首分钟装载 14 次；3–5 分钟窗口下这一类的占比会明显上升。
6. **`gpuP50` 绝对值跨轮抖动大**（23↔47↔48），对外引用请用同页 A/B 的数字。
7. 本机 GPU 型号为 `amd / rdna-1`（`chrome://gpu` adapter 未逐项记录）；换机器复现前先记录 adapter 再对比。

---

## 11. 产物清单

| 路径 | 内容 |
|---|---|
| `artifacts/stutter-2026-12-04/collect.mjs` | 零依赖 CDP 采集器（`live` / `frozen` / `smoke`） |
| `artifacts/stutter-2026-12-04/probe.js` | 注入探针：rAF/dt/js/cpuSubmit/cube 绑定差分/GPU 分配计数/longtask |
| `artifacts/stutter-2026-12-04/{analyze,profile-attr,final-tables,render-table}.mjs` | 统计、长帧内 CPU 归因、表格、renderer.info 对照 |
| `artifacts/stutter-2026-12-04/runs/*.json` | 15 次运行 + 本轮 `lead-confirm-1.json` 的逐帧原始数据 |
| `artifacts/stutter-investigation/{gpu-drain,toggle,gpucost,control,frame-cost2}.mjs` | GPU 排空、同页切档 A/B、消融矩阵、控制组、分阶段计时 |
| `artifacts/stutter-investigation/*.json` | 各轮原始记录 |

> `artifacts/` 已被 `.gitignore` 忽略，属测量副产品；`dist/` 由 `npm run build` 生成。

**登记状态**：本文与两份源报告尚未写入 [`docs/superpowers/INDEX.md`](../INDEX.md)（该索引最后记账停在 2026-11-11），待统一补登时一并处理。

> 2026-12-08 补记：三份报告已于 2026-12-05 登记进 INDEX §3，上一句是 12-04 当天的状态。另有两点在 12-08 复测时查明，拿本文数字和 12-05 之后的数字比较前请先看：① 裸组三次运行的地址里带了一个多余的 `pass=true`（采集器把空的 `--pass` 写成了 `true`），与 12-05 优化方案里的 S0-1x 不是同一个地址；② 两边采集方式不同：本文是起飞后头 60 秒、不做预热，12-05 仪器是起飞后等 3.5 秒再采 45 秒。同一份代码上，本文读到 44–46 fps，12-05 仪器读到 59.1 fps。
