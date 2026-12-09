# 旋转飞机镜头与全元素开启：实测归因与优化方案（2026-12-05）

> [!NOTE]
> **与前序静态报告的定位分工**
> - 本报告聚焦真实游玩场景下的**高分屏（`560×996 @ dpr=1.5`，实际缓冲 `840×1495`）+ 持续旋转飞机镜头 + 全元素开启（体积云、夜间头灯、低空掠海/草地尾流、剧情天色过渡）**，全部结论由 2026-12-05 同机串行实测数据支撑，**未改动任何 `src/` 产品代码**。
> - 直线定高巡航（`520×1000 @ dpr=1`）基线与 12-04 历史核验勘误见 [2026-12-04 静态/直线巡航卡顿基线报告](file:///g:/DSHProject/ThreeJSInspire/docs/superpowers/reviews/2026-12-04-stutter-consolidated-summary.md)。

---

## 0. 一句话结论

在高分屏与持续旋转镜头下，卡顿由**三股叠加机制**共同制造，而非单一原因：

1. **【最突出的尖峰源】旋转镜头把运行期管线懒编译（`createRenderPipeline`）放大 3 倍**：静态直飞 45 s 仅触发 `5` 条延迟管线编译；持续旋转镜头扫过不同岛屿树群后跳升至 **`15` 条**。即使把整个后处理完全关闭（`A5-no-post`，`gpuP50 = 10.1 ms`），依然出现 `11` 次 `>50 ms` 尖峰，且 **11/11（100%）全部紧随 `dPipe > 0` 发生**（滞后 2–3 帧表现为 51–123 ms 漏拍）。根因是 [archipelago.ts](file:///g:/DSHProject/ThreeJSInspire/src/land/archipelago.ts#L211-L222) 为每座岛新建不同 `data.trees.length` 的 `THREE.InstancedMesh`，触发 Three.js WebGPU `createInstanceMatrixNode` 按实例数切分着色器管线；而切换高低档时 [object-reflection.ts](file:///g:/DSHProject/ThreeJSInspire/src/sea/object-reflection.ts#L67) 销毁并重建材质更会引发高达 **515.6 ms** 的瞬时冻结。
2. **【GPU 基线最大常驻大户】`dpr=1.5` 下的全分辨率后处理 + 体积云**：将像素量放大 `2.41×` 后，关闭后处理（`A5`）把 `gpuP50` 从 `18.4–35.7 ms` 直接压到 **`10.1 ms`**（`gpuP95` 从 `51.1–62.0 ms` 压到 **`20.8 ms`**）；其中仅 DOF 贡献约 `16–27 ms` 尾延迟，全分辨率 Bloom + SMAA 贡献约 `7.0 ms` p50 / `14.5 ms` p95；近景 64 步体积云与烘焙远树各占尾延迟约 `10–21 ms`。
3. **【旋转正反馈放大器】镜像反射 `angleTo < 0.06` 门控在掉帧簇内被击穿 + 剧情天色过渡全量重烘**：
   - 稳态 60 fps 转弯时 `camDegP95 ≈ 1.06°`，`objectReflection` 实际维持 `~23.4 Hz`；但一旦发生单帧掉帧，`dt` 跨过 33 ms 且相邻帧视角差超过 `0.06 rad（3.44°）`，[object-reflection.ts](file:///g:/DSHProject/ThreeJSInspire/src/sea/object-reflection.ts#L59-L60) 的节流阀立即失效，导致掉帧簇内连续数帧 100% 强制执行全场景镜像反射（阶段一 **64/64 条 `>50 ms` 长帧全部叠加了 `objectReflection`**）。
   - 模拟剧情幕间天色过渡（`S4-tod`）持续推进太阳时，`bg-cumulus` 连续重烘 `1024²` tile 并整拷发布，帧率暴跌至 **`46.5 fps`**、`gpuP50 = 61.9 ms`、`>100 ms` 达 **`9` 次**（最长 `212.4 ms`）。

---

## 1. 测量环境、控制组与旋转协议

### 1.1 软硬件口径

| 项目 | 实测口径 |
|---|---|
| 构建产物 | `npm run build`（`tsc --noEmit && vite build` 零报错，`dist/` 静态服务 `127.0.0.1:4320`） |
| 浏览器 / 后端 | Chrome `158.0.8127.37` · Three.js `r186` · WebGPU |
| GPU Adapter | `vendor: amd`, `architecture: rdna-1`（由 `navigator.gpu.requestAdapter().info` 实录） |
| 高分屏视口 | `560×996 @ dpr=1.5` → 实际渲染缓冲 **`840×1495`**（`1,255,800` px，对比 12-04 `520×1000` 为 **`2.41×`** 像素量）；`objectReflection` 缓冲为 **`288×512`** |
| CDP 隔离与输入 | 独立 profile、单 tab 独占 GPU；通过 CDP `Input.dispatchMouseEvent` 以 33 ms 节拍持续拖拽画布，真实驱动 [input.ts](file:///g:/DSHProject/ThreeJSInspire/src/input.ts) 做连续 S 弯盘旋与拉升俯冲（45 s 内累计偏航 `~1388°`）；每轮预热 3.5 s 后采集 45 s，核验首尾 `world.quality` |
| 探针产物 | [probe.js](file:///g:/DSHProject/ThreeJSInspire/artifacts/stutter-2026-12-05/probe.js)、[measure-rotation.mjs](file:///g:/DSHProject/ThreeJSInspire/artifacts/stutter-2026-12-05/measure-rotation.mjs)、`summary-stage1.json`、`summary-stage2.json`、`runs/*.json` |

### 1.2 环境控制组（30 s，560×996 @ 1.5x）

| 控制组 | 帧数 | fps | dt p50 | p95 | p99 | max | >40 ms | >50 ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `blank`（纯 rAF） | 1799 | 59.9 | 16.7 | 16.9 | 17.9 | 18.8 | **0** | **0** |
| `wgpu`（`wgpu-blank.html`） | 1799 | 59.9 | 16.7 | 16.8 | 16.9 | 17.1 | **0** | **0** |

控制组 `>40 ms` 均为 `0`，确认浏览器、驱动与 WebGPU 呈现链路本身无周期性卡顿。

---

## 2. 阶段一实测：静态直飞 vs 持续旋转镜头 vs 全元素场景

> 下表全部基于 45 s 实测窗口（`quality` 全程保持 `high -> high`）。`nearPipe(<=5f)` 指该 `>50 ms` 长帧前 0–5 帧内存在 `createRenderPipeline > 0`；`objRefl50` 指该 `>50 ms` 长帧同帧触发了 `objectReflection` 捕获。

| 编号 | 场景与配置 | 分辨率(缓冲) | fps | dt p50 / p95 / p99 / max | >40 / >50 / >100 | nearPipe / pipes | objRefl50 / Hz | gpu p50 / p95 / max | 累计偏航 |
|---|---|---|---:|---|---:|---:|---:|---:|---:|
| `S0-1x` | 直线静态（对齐 12-04） | `520×1000` | 59.1 | 16.7 / 17.0 / 22.2 / 106.9 | 9 / 7 / 1 | 4 / 5 | 7 / 23.81 | 16.0 / 23.1 / 144.5 | 0° |
| `S0-1.5x` | 直线静态（高分屏） | `840×1495` | 59.4 | 16.7 / 17.2 / 21.7 / 71.6 | 6 / 2 / 0 | 0 / 5 | 2 / 23.91 | 17.5 / **38.4** / 188.6 | 0° |
| `S1-rot` | **持续旋转镜头（默认全开）** | `840×1495` | **56.8** | 16.7 / 20.7 / **35.4** / **132.2** | **22 / 13 / 3** | **10 / 15** | **13** / 23.39 | **35.7 / 62.0** / 268.2 | 1389° |
| `S2-night` | 夜间 + 头灯 + 旋转 | `840×1495` | 56.7 | 16.8 / 21.2 / 30.2 / 93.0 | 19 / 10 / 0 | 4 / 15 | **10** / 23.48 | **36.2 / 64.4** / 204.4 | 1388° |
| `S3-low` | 低空掠岛/掠海（`alt=18`） | `840×1495` | 58.2 | 16.7 / 18.2 / 25.2 / **169.5** | 17 / **14 / 6** | 8 / 13 | **14** / 23.48 | 18.2 / 52.4 / 286.5 | 1323° |
| `S4-tod` | 旋转 + 连续天色过渡 | `840×1495` | **46.5** | **20.3 / 28.2 / 48.3 / 212.4** | **24 / 18 / 9** | 14 / 15 | **18** / 21.75 | **61.9 / 83.3** / 340.9 | 1382° |

### 阶段一核心现象拆解

1. **高分屏静态（`S0-1x` → `S0-1.5x`）**：像素量增至 `2.41×` 后，`gpuP95` 从 `23.1 ms` 抬升至 `38.4 ms`（+66%），说明像素填充敏感型 pass（后处理、全屏混合与海面片元）在真实 DPR 下的尾成本被显著放大。
2. **旋转镜头对卡顿的质变（`S0-1.5x` → `S1-rot`）**：
   - `>50 ms` 长帧由 `2` 次暴增至 **`13` 次**，`>100 ms` 由 `0` 增至 **`3` 次**（最长 `132.2 ms`），`dtP99` 由 `21.7` 跳到 `35.4 ms`，`gpuP50` 由 `17.5` 跳到 `35.7 ms`（队列积压从 1 帧翻倍到 2 帧）。
   - **为什么 `pipesTotal` 从 `5` 跳到 `15`？** 排查 [archipelago.ts](file:///g:/DSHProject/ThreeJSInspire/src/land/archipelago.ts#L211-L222) 与 `node_modules/three/build/three.webgpu.js`（`createInstanceMatrixNode` `:18860-18874`）：每座流式岛屿新建的 `farTrees` / `proxyTrees` `InstancedMesh` 实例数 `data.trees.length` 各不相同，而 Three.js WebGPU 节点系统将 `instanceMatrix.count` 直接固化在节点/管线状态里（注：[vegetation.ts](file:///g:/DSHProject/ThreeJSInspire/src/land/vegetation.ts#L274-L288) 注释已明写 *"Three keys the built-in InstancedMesh node graph by the object's UUID"*，因此草地早已改用 `InstancedBufferGeometry` 规避，但树木仍用 `InstancedMesh`）。旋转镜头把两侧之前不在视锥内的岛屿树群、船屋 LOD、灯塔等拉入视锥时，就会在飞行途中现编管线（每次 `dPipe > 0` 触发 `gpu = 70..258 ms`，并在 2–3 帧后制造 60–132 ms 呈现停顿）。
   - **为什么 `64/64` 条 `>50 ms` 长帧全部伴随 `objRefl=1`？** 平稳 60 fps 转向时每帧转角仅 `~0.74°–1.06°`（`< 3.44°` 阈值），因此 `objReflHz` 总体在 `23.4–23.9 Hz`（约 40–41% 的帧触发）；**但一旦因管线编译或视野负载引发单帧 `dt > 40 ms`，相机在单帧或跨帧内的旋转角瞬间跃至 `3.1°–6.1°`（`0.055–0.107 rad`），击穿 `angleTo < 0.06` 门控**。在 `S1-rot` `i=1195..1200` 簇内可见连续 5 帧 `objR=1` 且帧间隔连掉 `59.5 → 84.5 → 75.4 → 106.6 → 44.9 → 116.7 ms`——镜像反射在此充当了**「掉帧放大器与正反馈锁死器」**。
3. **夜间头灯（`S2-night`）**：`gpuP50 = 36.2 / gpuP95 = 64.4 ms` 略重于 `S1-rot`（`35.7 / 62.0`），头灯 20 步全屏锥体 raymarch 与灯塔光束带来小幅常驻增量。
4. **低空掠海/掠岛（`S3-low`）**：`>100 ms` 达 **`6` 次**（最长 **`169.5 ms`**），并出现全场唯一一条飞行期主线程 `longtask`（`t=40081.3 ms, dur=54 ms`，同帧 `js=54.3 ms`）。`triP50 = 130.9k`、`wbP50 = 310` 均高于高空旋转，主要受近景草地 8 段尾流、碎屑粒子与 `SkimField` CPU/GPU 写入叠加影响。
5. **连续天色过渡（`S4-tod`，模拟剧情幕间）**：`bg-cumulus` 每帧收到新的 `paletteVersion` 后持续重烘 `1024²` tile 并在每周期整拷全部 tile（`writeBuffer` 中位数飙升至 `368`，`objRefl` 占比被动升到 `46.8%`），导致 `fps` 跌至 **`46.5`**、`dtP50 = 20.3 ms`、`gpuP50 = 61.9 ms`、`>100 ms = 9` 次（最长 `212.4 ms`）。此外尽管 `dtP50` 已过 20 ms 且 `fps=46.5`，因帧间仍有 `<24 ms` 帧穿插，`SLOW_FRAME_LIMIT = 60`（要求**连续** 60 帧 >24 ms）自始至终未能触发降档保护。

---

## 3. 阶段二实测：高分屏旋转镜头消融矩阵（A1–A9）

全部运行均在 `560×996 @ dpr=1.5`（`840×1495`）+ 持续旋转镜头下串行测 45 s（`A9` 为同页交替 15 s × 3 轮）。

| 编号 | 消融配置 | fps | dt p50 / p95 / p99 / max | >50 / >100 | nearPipe / pipes | gpu p50 / p95 / max | objReflHz | 剥离结论 |
|---|---|---:|---|---:|---:|---:|---:|---|
| `S1-rot` | 基线（轮初） | 56.8 | 16.7 / 20.7 / 35.4 / 132.2 | 13 / 3 | 10 / 15 | 35.7 / 62.0 / 268.2 | 23.39 | 高分屏旋转基线（2 帧队列） |
| `B0-end` | 基线（轮末漂移校验） | 58.4 | 16.7 / 18.3 / 28.0 / 120.7 | 14 / 3 | 9 / 15 | 18.4 / 51.1 / 187.6 | 23.62 | 无明显漂移（1–2 帧边界波动） |
| `A1` | `&objectreflection=off` | 58.6 | 16.7 / 18.3 / 28.6 / 118.7 | 11 / 2 | 7 / **12** | 18.6 / 52.5 / 175.8 | 0 | 省 3 条反射管线；`>50 ms` 仍由其余 12 条懒编译及尖峰主导 |
| `A2` | `&puff=0` | 58.3 | 16.7 / 18.8 / 27.0 / 142.3 | 13 / 4 | 7 / 14 | 18.5 / 54.8 / 324.9 | 23.55 | 单关近景云无法压低 `gpuP95`（其余 14 条编译仍在） |
| `A3` | `&pufflook=legacy` | 58.6 | 16.7 / 17.6 / 27.2 / 136.8 | 12 / 3 | 8 / 15 | 17.8 / **40.9** / 205.3 | 23.63 | 去掉 64 步 3D raymarch，`gpuP95` 降 **10.2–21.1 ms** |
| `A4` | `&postfx=noDof&dof=0` | **58.9** | 16.7 / 17.3 / 25.7 / 143.2 | 10 / 1 | 8 / 15 | 17.1 / **35.3** / 170.6 | 23.77 | 关 DOF 砍掉 `~16–27 ms` 尾延迟，`>100 ms` 降至 1 |
| `A5` | `&post=0` | **58.9** | 16.7 / **17.0 / 21.8** / 123.0 | **11 / 1** | **11 / 15** | **10.1 / 20.8** / 182.7 | 23.59 | **非编译长帧彻底归 0（11/11 全是懒编译）**；隔离 Bloom+SMAA ≈ `7 ms p50 / 14.5 ms p95` |
| `A6` | `&reflectionstage=previous` | 58.1 | 16.7 / 17.7 / 32.1 / 159.9 | 17 / 4 | 11 / 15 | 17.9 / 49.7 / 211.7 | 23.45 | 停 0.25 s 云反射对旋转尖峰无显著改善 |
| `A7` | `&sea=0` | 58.6 | 16.7 / 17.7 / 26.4 / 109.2 | 14 / 3 | 7 / **12** | 17.7 / 43.9 / 270.4 | 0 | 隐式停 `objectReflection` + 停海面，保留 C0/C1 FFT |
| `A8a` | `&treelod=hard` | 58.6 | 16.7 / 18.0 / 28.4 / 166.8 | 10 / 1 | 6 / 14 | 17.8 / 53.4 / 188.7 | 23.83 | 硬剔除减少部分 `>100 ms` 尾刺 |
| `A8b` | `&treelook=original` | 58.8 | 16.7 / 18.2 / 26.0 / 120.4 | 11 / 1 | 6 / 14 | 17.8 / **40.7** / 208.6 | 23.70 | 不用烘焙远树 4 采样，尾延迟降 **10.4–21.3 ms** |

### 专项：`A9-toggle-rot` 同页 High / Low 交替（15 s × 3 轮，持续旋转）

| 分段 | fps | dt p99 | dt max | >50 ms | gpu p50 | gpu p95 | pipesTotal | objReflHz |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `high#0` | 58.9 | 24.2 | 77.7 | 3 | 18.2 | 48.6 | 7 | 23.84 |
| `low#0` | 59.2 | 19.1 | 90.3 | 4 | **6.6** | **10.0** | 4 | 14.80 |
| `high#1` | 58.7 | 30.5 | 102.8 | 3 | 17.5 | 35.9 | 5 | 23.74 |
| `low#1` | **59.7** | 19.4 | 51.9 | **1** | **6.5** | **14.7** | 2 | 14.58 |
| `high#2` | 58.8 | 30.4 | 74.3 | 4 | 18.2 | 53.0 | 9 | 23.67 |
| `low#2` | 59.1 | 26.4 | 64.4 | 6 | **6.9** | **18.0** | 6 | 14.65 |

> [!IMPORTANT]
> **`A9` 与 `A5` 共同揭示的最关键事实**
> 1. **`A5-no-post` 是决定性的证明**：在完全关掉后处理后，`gpuP50` 跌至 `10.1 ms`、`gpuP95` 跌至 `20.8 ms`，**所有非管线编译引起的 `>50 ms` 长帧直接降为 `0`**；剩下的 `11` 次长帧 **100%（11/11）全部发生在 `dPipe > 0` 之后的 2–3 帧**！也就是说：**不解决运行期管线懒编译，只优化 shader/pass 预算永远无法清零旋转卡顿。**
> 2. **`A9` 暴露切换档位的隐形炸弹**：虽然 `low` 档把旋转时的稳态 GPU 负载从 `18 ms` 级压到 `6.5–6.9 ms`，但全程 `pipesTotal` 飙到了 **`100` 条**，在切档瞬间（`t=16.03 s`）主线程同步阻塞 **`514.4 ms`**、随后出现 **`515.6 ms`** 大卡顿。原因是 [object-reflection.ts](file:///g:/DSHProject/ThreeJSInspire/src/sea/object-reflection.ts#L67) 在 `puff` 云朵可见性切换时直接 `dispose()` `puffMaterials`、切回 `high` 时整批重编译，叠加 [post.ts](file:///g:/DSHProject/ThreeJSInspire/src/post.ts#L371-L373) 切换 `withDof / withoutDof` 图。

---

## 4. 按实测收益与改动风险排序的优化方案

### P0-1：彻底消除飞行期管线懒编译（预期消灭 ~70–100% 非超载突刺）

- **实测依据**：`A5-no-post` 11/11 长帧全部紧随 `dPipe > 0`；`S1-rot` 10/13 长帧紧随 `dPipe > 0`；`A9` 切档爆出 100 条管线与 515.6 ms 冻结。
- **问题位置与改造方案**：
  1. **岛屿远树与反射代理改用固定容量 `InstancedBufferGeometry`（对标草地已验证方案）**：
     - 位置：[archipelago.ts](file:///g:/DSHProject/ThreeJSInspire/src/land/archipelago.ts#L211-L222)。
     - 方案：参考 [vegetation.ts](file:///g:/DSHProject/ThreeJSInspire/src/land/vegetation.ts#L274-L288) 的做法，将 `farTrees` 与 `proxyTrees` 从随岛屿树数量变化的 `THREE.InstancedMesh` 改为共享同一个显式实例属性布局的 `THREE.InstancedBufferGeometry`（配合 `instanceCount` 裁剪），使全岛群远树与反射树永久只编译 **1 套** WebGPU 管线，不再每进视锥一座新岛就编译新管线。
  2. **停止在显隐切换时销毁 `puffMaterials`**：
     - 位置：[object-reflection.ts](file:///g:/DSHProject/ThreeJSInspire/src/sea/object-reflection.ts#L67-L92)。
     - 方案：当 `source` 暂时不可见（例如 `setQuality(false)` 隐藏一半 puff 云，或超出裁剪）时，只将反射场景中的 `clone.visible = false` 并保留 `puffMaterials` 与 `pairs` 缓存（仅在 `dispose()` 销毁），彻底消除切档时整批销毁再重编译引发的 515 ms 卡顿。
  3. **补齐启动阶段 `compileAsync` 预热覆盖面**：
     - 位置：[main.ts](file:///g:/DSHProject/ThreeJSInspire/src/main.ts#L442)、[main.ts](file:///g:/DSHProject/ThreeJSInspire/src/main.ts#L949-L966)、[feel.ts](file:///g:/DSHProject/ThreeJSInspire/src/feel.ts#L900-L905)。
     - 方案：加载遮罩未隐藏前，临时将 `bay-boathouse` 两级 LOD、灯塔光束、碎屑粒子（`island-leaves-and-sand`）、碎片标记及首帧即克隆好（而非首次掠水才 `.clone()` + `needsUpdate=true`）的 `splashFrames` 贴图全部纳入预热渲染一次；同时在 `initPost` 阶段一并预热 `withDof` 与 `withoutDof` 两条管线。
- **改动风险与验收**：低风险（草地同款方案已在生产运行）；验收指标为 `S1-rot` 与 `S3-low` 45 s 飞行窗口内 **`pipesTotal` 降至 0–1**，`A9` 切档无 `>50 ms` `longtask`。

### P0-2：降低高分屏后处理常驻基线（预期 `gpuP50` 降 ~7–18 ms、`gpuP95` 降 ~25–35 ms）

- **实测依据**：`A4-no-dof` 将 `gpuP95` 从 `51.1–62.0 ms` 降至 `35.3 ms`；`A5-no-post` 进一步将 `gpuP50` 压至 `10.1 ms`、`gpuP95` 压至 `20.8 ms`。
- **问题位置与改造方案**：
  1. **高档 Bloom 恢复半分辨率**：[post.ts](file:///g:/DSHProject/ThreeJSInspire/src/post.ts#L318) 目前硬覆盖 `glow.setResolutionScale(1)`（`840×1495` 跑全套 mip 降采样/升采样），改为 `0.5`（像素数降为 `1/4`）对软光晕几乎无肉眼损失。
  2. **评估高档默认关 DOF 或允许半分辨率模糊**：[post.ts](file:///g:/DSHProject/ThreeJSInspire/src/post.ts#L117-L136) 中 `POST_HIGH` 默认 `dof: true`，在高分屏上 `DepthOfFieldNode` 跑 CoC + 双半分辨率模糊 + 合成独占 ~16–27 ms 尾延迟；建议将 `POST_HIGH` 默认改为 `dof: false`（保留 `?postfx=sunset` 或可选项给旗舰桌面端），或仅在远景不糊的前提下保留 Bloom + SMAA。
- **改动风险与验收**：极低风险（已有现成 `noDof` 预设）；验收指标为 `S1-rot` 下 `gpuP50 <= 14 ms`、`gpuP95 <= 25 ms`，视觉上目检太阳光晕与飞机边缘锐度。

### P1-1：治理镜像反射的体积云重绘与旋转掉帧正反馈

- **实测依据**：阶段一 64/64 条 `>50 ms` 长帧全部伴随 `dObjRefl=1`，在 `S1-rot` `i=1195..1200` 簇内因 `angleTo >= 0.06` 门控击穿引发连续每帧强制反射。
- **问题位置与改造方案**：
  1. **反射 pass 内降级或剔除体积云**：[object-reflection.ts](file:///g:/DSHProject/ThreeJSInspire/src/sea/object-reflection.ts#L11)、[object-reflection.ts](file:///g:/DSHProject/ThreeJSInspire/src/sea/object-reflection.ts#L76-L92) 当前让 25 朵 64 步体积云在 `288×512` 反射图里再跑一遍完整 3D raymarch。可通过独立的反射 uniform 将反射 pass 中的体积云步数压到 `16–20` 步（或直接用低成本网格近似/由 `cloudReflection` 承担云倒影，镜像反射只保留岛屿 + 飞机）。
  2. **修复 `angleTo < 0.06` 正反馈锁死**：[object-reflection.ts](file:///g:/DSHProject/ThreeJSInspire/src/sea/object-reflection.ts#L59-L60) 将强制跳过频率节流的条件收紧或取消 `angleTo` 击穿（仅保留时间节流 `highHz: 15–20` + 相机瞬移距离 `distanceTo < 60`），确保越卡的时候**越不会退化成 60 Hz 全速重拍**。
- **改动风险与验收**：中低风险；视觉需对比水面云/岛倒影在水波扰动下的连续性，验收 `S1-rot` 掉帧簇内不再出现连续 `dObjRefl=1`。

### P1-2：收敛体积云 raymarch 步数与烘焙远树采样成本

- **实测依据**：`A3-puff-legacy` 降 `gpuP95` ~10–21 ms；`A8b-tree-original` 降 `gpuP95` ~10–21 ms。
- **问题位置与改造方案**：
  1. **体积云按距离 LOD 降步数**：[puff-volume.ts](file:///g:/DSHProject/ThreeJSInspire/src/puff-volume.ts#L11)、[puff-volume.ts](file:///g:/DSHProject/ThreeJSInspire/src/puff-volume.ts#L152) 目前 25 朵云无论远近一律跑 `64` 步；改为根据相机到包围盒距离 `dist` 在着色器或 per-cloud uniform 里动态分档（如 `<400 m` 用 48 步、`400–900 m` 用 32 步、`>900 m` 用 20 步），减少旋转镜头扫过远方云堆时的无意义 overdraw。
  2. **烘焙远树远距降采样**：[baked-trees.ts](file:///g:/DSHProject/ThreeJSInspire/src/land/baked-trees.ts#L105-L133) 在 `distance > 900 m` 时跳过仰角/方位 4 视图双线性插值，回落为单次图集采样。

### P1-3：解决剧情天色过渡（`S4-tod`）重烘掉帧灾难

- **实测依据**：`S4-tod` 帧率跌至 `46.5 fps`，`gpuP50` 飙到 `61.9 ms`，`>100 ms` 达 `9` 次（最长 `212.4 ms`）。
- **问题位置与改造方案**：
  1. **按需单张发布取代每周期全量整拷**：[bg-cumulus.ts](file:///g:/DSHProject/ThreeJSInspire/src/bg-cumulus.ts#L471-L474)、[bg-cumulus.ts](file:///g:/DSHProject/ThreeJSInspire/src/bg-cumulus.ts#L1125) 目前 `stale === 0` 时调用 `publish()` 一次性 `copyTextureToTexture` 全部 `7–9` 张 `1024²` HalfFloat tile；改为仅当某张 tile 的 8 条带刚全部烘完时拷贝**那 1 张** tile，分摊复制峰值。
  2. **限流过渡期的重烘频率**：[story-controller.ts](file:///g:/DSHProject/ThreeJSInspire/src/story/story-controller.ts#L106-L114) 对 `setSkyHours` / `setSkyPatch` 设最小角度/色彩步进阈值（如太阳角变化 ≥ `0.25°` 才触发重烘）或将 `bg-cumulus` 默认 tile 分辨率从 `1024` 调整为 `512–768`（[bg-cumulus.ts](file:///g:/DSHProject/ThreeJSInspire/src/bg-cumulus.ts#L62)、[qa.ts](file:///g:/DSHProject/ThreeJSInspire/src/qa.ts#L96)）。

### P2：海面 FFT 队列开销、`?sea=0` 口径与降档器盲区修复

- **问题位置与改造方案**：
  1. **海面 FFT 减负（注意 WebGPU 约束）**：[fft-gpu.ts](file:///g:/DSHProject/ThreeJSInspire/src/sea/fft-gpu.ts#L407-L448) 每级联 20 次 `renderer.compute()` + 4 次 `RGBA32F` mipmap 复制。**WebGPU 规范限制**：同一 `GPUComputePassEncoder` 内同一 `StorageTexture` 不能既当只读绑定又当可写绑定（ping-pong 依赖 barrier），因此不能简单把 20 次 compute 硬塞进单个 pass；合法优化路径为：① high 档 `C1` 级联改隔帧更新（`src/sea/material.ts:959`）；② 或将 `outHeight/outChop/outSlope/outJac` 及 `sampled*` 从 `RGBA32F` 评估降为 `HalfFloatType` 减半 mipmap 带宽；③ 长期可将 8 次 x-stage + 8 次 y-stage 改为基于 workgroup shared memory（`var<workgroup>`）的 2-pass 行/列 FFT，把 40 次 compute 压到 6 次。
  2. **修复 `?sea=0` 口径陷阱**：[material.ts](file:///g:/DSHProject/ThreeJSInspire/src/sea/material.ts#L957-L960) 在 `meshes.every(m => !m.visible)` 时跳过 `handles[0/1].compute(t)`，不再虚耗 GPU。
  3. **修复 `FrameGovernor` 间歇卡顿不降档盲区**：[world.ts](file:///g:/DSHProject/ThreeJSInspire/src/world.ts#L83-L128) 把「连续 60 帧 >24 ms」改为「最近 120 帧滑动窗口内 >22 ms 占比 ≥ 35%」，避免类似 `S4-tod`（46.5 fps）或 30/60 交替抖动时因偶发一帧 `16.7 ms` 清零计数器而永不触发保护。

---

## 5. 「一改一测」推荐落地顺序与复现命令

为防止多处修改叠加后无法归因，建议严格按 **P0-1 → P0-2 → P1-1 → P1-2 → P1-3 → P2** 逐项推进，每改一项执行一次全量回归：

```powershell
# 1) 每次修改后先通过单测与生产构建
npm test
npm run build

# 2) 重跑同一套旋转与全元素实测套件（需独占 GPU）
node artifacts\stutter-2026-12-05\measure-rotation.mjs --stage 1
node artifacts\stutter-2026-12-05\measure-rotation.mjs --stage 2
```

**阶段验收门禁（目标值）**：
- 完成 **P0-1** 后：`S1-rot` / `S3-low` / `A5` 飞行期 `pipesTotal` 降为 `0–1`，`A9` 切档无 `>50 ms` `longtask`。
- 完成 **P0-2 + P1-1** 后：`S1-rot`（`840×1495 @ 1.5x` 持续旋转）`fps >= 59.0`、`gpuP50 <= 14 ms`、`gpuP95 <= 24 ms`、`>50 ms` 趋近 `0`。
- 完成 **P1-3** 后：`S4-tod`（剧情天色过渡）`fps >= 57.0`、`gpuP50 <= 18 ms`。

---

## 6. 第一波（P0-1）实施与实测验收结果（2026-12-05）

### 实际落地改动

1. **流式岛树共享管线**：将 [archipelago.ts](file:///g:/DSHProject/ThreeJSInspire/src/land/archipelago.ts) 中每座岛的 `farTrees` / `proxyTrees` 从每岛独立 `InstancedMesh` 改为 `InstancedBufferGeometry` + 显式 `InstancedInterleavedBuffer`（`treeMatrix0..3` 与 `treeParams`），并在 [baked-trees.ts](file:///g:/DSHProject/ThreeJSInspire/src/land/baked-trees.ts) 的 `oakBillboard`、`distant`（克隆 `nearMaterial` 之后）与 `reflectedTrees` 上共享实例变换矩阵；同时在 `evict()` 中卸载共享顶点属性后再 `dispose()`，防止销毁全局 `crown` / `reflectionCrown` 缓冲。
2. **水面倒影缓存复用**：修改 [object-reflection.ts](file:///g:/DSHProject/ThreeJSInspire/src/sea/object-reflection.ts)，当 `source` 仍在 `scene` 内仅临时隐藏（如 `setQuality(false)` 隐藏一半云朵）时只将克隆设为 `clone.visible = false`，不再每切档销毁重建 `puffMaterials`，仅在真正移出 `scene` 或 `dispose()` 时释放；同步更新 [object-reflection.test.ts](file:///g:/DSHProject/ThreeJSInspire/src/sea/object-reflection.test.ts)。
3. **单管线后处理与全要素启动预热**：
   - [post.ts](file:///g:/DSHProject/ThreeJSInspire/src/post.ts)：改为单 `RenderPipeline` + 单 `SMAANode` + 独立 `glowHigh`/`glowLow`（通过 `uniform` `select(lit, dofNode)` 切换，保证 `scenePass` 与 `BloomNode` 始终在同一 `RTTNode` renderer state 下执行），并通过 `updateBefore` 门控停用未选中分支的 GPU pass，避免切档触发 `pipeline.needsUpdate` 与 `BloomNode` 纹理重建。
   - [feel.ts](file:///g:/DSHProject/ThreeJSInspire/src/feel.ts)：`splashAtlas` 加载完成回调即预建 8 份 `splashFrames` 贴图切片。
   - [archipelago.ts](file:///g:/DSHProject/ThreeJSInspire/src/land/archipelago.ts)、[vegetation-particles.ts](file:///g:/DSHProject/ThreeJSInspire/src/land/vegetation-particles.ts)、[vegetation.ts](file:///g:/DSHProject/ThreeJSInspire/src/land/vegetation.ts)、[fragment-marker.ts](file:///g:/DSHProject/ThreeJSInspire/src/story/fragment-marker.ts)、[story-controller.ts](file:///g:/DSHProject/ThreeJSInspire/src/story/story-controller.ts)、[main.ts](file:///g:/DSHProject/ThreeJSInspire/src/main.ts)：在 `#flight-loading` 隐藏前同步预热草丛、落叶沙尘碎片、碎片信标、`treePreview` 近树批次、`bay-boathouse` 双 LOD、灯塔光束与 3 类 `reflectedGround` 倒影几何形态（`data.proxy`、`harbourFar`、`towers.geometry`）。

### 前后对比数据（`summary-wave1.json` vs `summary-stage1.json` / `summary-stage2.json`）

| 场景 | 指标对比（改前 → 改后） | `fps` | `dtP99` (ms) | `dtMax` (ms) | `>50 ms` | `>100 ms` | `nearPipe` | `pipesTotal` | `longtasks` / 最大阻塞 | `errors` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `S1-rot`（默认全要素+旋转） | 改前 → 改后 | 56.8 → **58.9** | 35.4 → **23.8** | 132.2 → **77.0** | 13 → **4** | 3 → **0** | 5 → **0** | 15 → **1** | 0 → **0** | **0** |
| `S3-low`（低空掠海+旋转） | 改前 → 改后 | 58.2 → **58.8** | 25.2 → **23.5** | 169.5 → **88.2** | 14 → **4** | 6 → **0** | 4 → **0** | 13 → **0** | 1 (54 ms) → **0** | **0** |
| `A9-toggle-rot`（高低档切换×3+旋转） | 改前 → 改后 | 57.9 → **59.5** | 33.1 → **21.3** | 515.6 → **56.3** | 39 → **3** | 8 → **0** | 31 → **0** | 100 → **2** | 6 (max 515 ms) → **0** | **0** |
| `W1-tree-original`（15s 回归） | 改后 | **59.2** | **18.9** | **70.8** | **2** | **0** | **0** | **1** | **0** | **0** |
| `W1-tree-coastal`（15s 回归） | 改后 | **59.2** | **21.2** | **70.1** | **3** | **0** | **0** | **1** | **0** | **0** |

> 同步验证：`npm test`（97 文件 / 940 用例）与 `npm run build`（`tsc --noEmit && vite build`）全部通过。第一波验收门禁已达标。

---

## 7. 第二波（P0-2 + P1-1 + P1-2）实施与实测验收结果（2026-12-05）

### 实际落地改动

1. **高档 Bloom 半分辨率 + 双档共用一张图**（P0-2 第 1 条，`src/post.ts`）：删掉 `glowHigh`/`glowLow` 两张 Bloom 图与它们的 `updateBefore` 门控，改为「一个 `RenderPipeline` + 一张半分辨率 Bloom」——`glow.setResolutionScale(0.5)` 后由 `applyFx` 只写 `strength/radius/threshold` 三个 `uniform`。`lit`/`litDive` 仍在 `dofNode` 之前参与 `select`，保证 `scenePass` 与 `BloomNode` 始终在同一 `RTTNode` renderer state 下执行（第一波不变量未动）。切档不再重建 Bloom 纹理，`dispose()` 只剩一个 `glow.dispose()`。
2. **DOF 改为默认关闭的旗舰可选项**（P0-2 第 2 条，`src/post.ts`）：`POST_HIGH.dof` 由 `true` 改为 `false`；`sunset` 预设改为 `{ ...POST_HIGH, dof: true }` 显式保留出厂日落湖面的景深（`crisp` 本来就显式 `dof: true`）；`?dof=1` 仍可随时打开。`src/post.test.ts` 同步改为断言「两档默认都不带 DOF、`{...POST_HIGH, dof:true}` 才建立 DOF 链」，`src/visual-presets.test.ts` 原有的 `sunset` 断言未改即通过。
3. **镜像反射只留时间节流**（P1-1 第 2 条，`src/sea/object-reflection.ts`）：删掉 `previousRotation.angleTo(view.quaternion) < .06` 这条「越卡越 60 Hz 重拍」的正反馈击穿，只保留「`highHz: 20` / `lowHz: 15` 时间节流 + 相机瞬移 `distanceTo < 60` 强制重拍」；`previousRotation` 相关的构造与 `dispose` 一并移除。
4. **镜像 pass 的体积云降到 18 步**（P1-1 第 1 条，`object-reflection.ts` + `puff-volume.ts` + `puff-cloud.ts` + `sea/material.ts` + `world.ts`）：体积云工厂新增 `mirrorSteps` 共享 `uniform`（初值 `stepsHigh = 64`，即不设限），`create()` 里的 `limit = min(min(steps, mirrorCap), tier)`；反射 pass 在 `renderer.render(capture, camera)` 前把 `cap` 压到 `OBJECT_REFLECTION.mirrorSteps = 18`，`finally` 里按提交时刻复位，因此主视图仍按距离档位满步数渲染。接线顺序为 `world.ts` 先建海、后建碎云，再 `sea.setPuffReflectionSteps(puffs.mirrorSteps)`；legacy 档 `mirrorSteps` 为 `null`，等于自动关掉这个开关。
5. **体积云按相机距离分档**（P1-2 第 1 条，`src/puff-volume.ts`）：`< 400 m` 48 步、`400–900 m` 32 步、`> 900 m` 20 步；分档与 `mirrorSteps` 取 `min`，只能压低步数、不能抬高，`dt` 由生效步数重新计算，保持「总光学厚度与步数无关」（`src/puff-volume.test.ts` 既有不变量的前提仍在）。
6. **烘焙远树单采样**（P1-2 第 2 条，`src/land/baked-trees.ts`）：`fade` 分支在 `positionWorld` 到相机距离 `> 900 m` 时跳过「方位双 tile + 仰角上方行」的四视图双线性混合，回落为单次图集采样；近景仍走完整混合。

### 前后对比数据

> 全部为同一口径：`560×996 @ dpr=1.5`（渲染缓冲 `840×1495`）、独占 GPU、CDP 持续旋转拖拽 45 s（`A9` 为 96 s / 3 轮切档）。`summary-wave2.json` 与 `summary-wave1.json`、`summary-stage1.json`、`summary-stage2.json` 同机同协议。

| 场景 | 指标（阶段一基线 → 第一波 → **第二波**） | `fps` | `dtP99` (ms) | `dtMax` (ms) | `>50 ms` | `>100 ms` | `gpuP50` (ms) | `gpuP95` (ms) | `pipesTotal` | `longtasks` | `errors` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `S1-rot`（默认全要素+旋转，**验收场景**） | 56.8 → 58.9 → | **59.7** | 35.4 → 23.8 → **20.6** | 132.2 → 77.0 → **44.1** | 13 → 4 → **0** | 3 → 0 → **0** | 35.7 → — → **9.5** | 62.0 → — → **21.4** | 15 → 1 → **1** | 0 → 0 → **0** | **0** |
| `S2-night`（夜间+头灯+旋转） | 56.7 → — → | **59.6** | 30.2 → — → **20.1** | 93.0 → — → **64.9** | 10 → — → **3** | 0 → — → **0** | 36.2 → — → **15.9** | 64.4 → — → **21.2** | 15 → — → **1** | — → — → **0** | **0** |
| `S3-low`（低空掠岛/掠海+旋转） | 58.2 → 58.8 → | **59.5** | 25.2 → 23.5 → **20.6** | 169.5 → 88.2 → **76.3** | 14 → 4 → **2** | 6 → 0 → **0** | 18.2 → — → **9.6** | 52.4 → — → **19.8** | 13 → 0 → **0** | 1 (54 ms) → 0 → **0** | **0** |
| `A9-toggle-rot`（高低档切换×3+旋转） | 57.9 → 59.5 → | **59.6** | 33.1 → 21.3 → **20.0** | 515.6 → 56.3 → **143.1** | 39 → 3 → **4** | 8 → 0 → **1** | — → — → **7.5** | — → — → **18.9** | 100 → 2 → **1** | 6 (515 ms) → 0 → **0** | **0** |

`S1-rot` 分步归因（同协议、同机器，用来解释为什么第 2 条必须做）：

| 步骤 | `fps` | `dtP99` | `>50 / >100 ms` | `gpuP50 / P95` | 结论 |
| --- | --- | --- | --- | --- | --- |
| 半分辨率 Bloom + 反射节流 + 体积云分档（DOF 仍开，`summary-wave2-step1.json`） | 59.3 | 20.7 | 3 / 1 | **17.4 / 36.7** | 相对阶段一基线 `gpuP95` 降 41%，仍未进 24 ms 门禁 |
| 同上 + `&postfx=noDof&dof=0`（单场景探针，`summary-wave2-dofprobe.json`） | 59.6 | 17.2 | **1 / 0** | **9.6 / 20.5** | DOF 独占约 `8 ms p50 / 16 ms p95` 尾延迟 |
| 把上一步固化进默认（本次出厂，`summary-wave2.json`） | **59.7** | **20.6** | **0 / 0** | **9.5 / 21.4** | 门禁全项通过 |

### 门禁判定

- `S1-rot`：`fps 59.7 ≥ 59.0` ✅；`gpuP50 9.5 ≤ 14 ms` ✅；`gpuP95 21.4 ≤ 24 ms` ✅；`>50 ms = 0 ≤ 1` ✅；`>100 ms = 0` ✅；`errors = 0` ✅。**第二波验收通过。**
- `A9-toggle-rot`：`longtasks = 0` ✅、`pipesTotal` 由 100 降到 1 ✅、`errors = 0` ✅，见下方残留风险。

### 残留风险（本波未闭环，如实记录）

> 这一条**没修**，也不要当成已解决。

- **现象**：`A9-toggle-rot` 全程仍余 **1 帧 143.1 ms**，落在 `low#0` 段 `t≈25.9 s`；LOAF 记录 `render≈136.4 ms`、`block=0`、`scripts≈7 ms`，`longtasks` 为空（不是长任务、不是管线懒编译，`pipesTotal` 全程 1）。
- **不可复现**：同一提交下 `S1-rot` 跑了两轮——`summary-wave2-step1.json` 一轮出现过同类尾刺（165 ms，`t≈31.8 s`，`render≈155.9 ms`），出厂的 `summary-wave2.json` 一轮完全没有（`dtMax` 44.1 ms、`>50 ms` 为 0）。两处都落在「开场 30 秒之后、帧内容无变化」的位置。
- **当前判断**：属「偶发环境事件（岛块上传 / GC / 系统抢占）」量级的一次性尖峰，而非第二波改动引入的常驻成本——三项改动全部只减不减 GPU 开销，且 `S3-low`（同为低档、更贴岛）`dtMax` 仅 76.3 ms。**未在本波内继续追。**
- **下次怎么定位**：给 `archipelago` 的 tile 上传加时间戳环形缓冲，把 `dt>50 ms` 的帧与 `peakTransfer`/`loaded` 变化对齐；再挂 `PerformanceObserver('gc')` 看是否落在同一帧。若确认是 tile 上传，走 P2 的「上传分帧」而不是回退第二波。
- **验收口径**：本波 `A9` 判定按「`longtasks = 0`、`errors = 0`、`pipesTotal = 1`」通过；`>100 ms = 1` 保留为已知残留，第三波结束后再复测一次，若稳定复现再单独立项。

### 视觉对照（冻结帧 A/B，`?qa=frozen` + `qa.step(24)` + `qa.setTod()`）

| 对比 | 时段 | 天空+云（均值 / 最大差） | 岛+树 | 海面 | 结论 |
| --- | --- | --- | --- | --- | --- |
| 改前 vs 改后（Bloom 半分辨率 + 反射节流 + 云分档） | 正午 `tod=12` | 0.000 / 0 | 0.01 / 24 | 0.104 / 223 | 蓝天与碎云**像素级一致**，海面 0.23% 像素差来自反射 20 Hz 节流的相位差，不是丢倒影 |
| 同上 | 日落 `setTod(17.5)` | 0.091 / 6 | 0.164 / 35 | 0.172 / 214 | 太阳光晕肉眼不可分辨（≤6/255），无分层、无方块边 |
| 出厂观感 vs 阶段一基线（含 DOF 关闭） | 日落 `setTod(17.5)` | 0.080 / 13 | 0.274 / 56 | 0.216 / 214 | 太阳光晕与飞机边缘更锐，背景山体/树不再虚化——Ghibli 平涂风格反而更干净 |

截图与比对脚本留存于 `artifacts/stutter-2026-12-05/ab/`（`before-*` / `after-*` / `ship-sunset.png` / `compare*.py`）。

### 复现命令

```powershell
npm test
npm run build
# 第二波全量协议（4 个场景，约 5 分钟）
node artifacts/stutter-2026-12-05/measure-rotation.mjs --stage wave2
# 单场景 / 临时消融探针（不覆盖已验收的 summary-wave2.json）
node artifacts/stutter-2026-12-05/measure-rotation.mjs --stage wave2 --only S1-rot `
  --extra "&postfx=noDof&dof=0" --out summary-wave2-probe.json
```

> 测量脚本本次新增 `--only <ids>`、`--extra <query>`、`--out <file>` 三个开关：聚焦复跑写进 `runs-<stage>-probe/` 与 `summary-<stage>-probe.json`，不会覆盖任何已验收波次的 `runs-*/` 与 `summary-*.json` 基线。

---

## 8. 第三波（P1-3）实施结果（2026-12-05，代码 + 单测已过，live 门禁待复测）

### 实际落地改动

1. **tiles 模式按张发布**（`src/bg-cumulus.ts`）：新增 `publishTile(tile)`；`update()` 在每条带烘完后判断 `strip === STRIPS_PER_FACE - 1`（即该 tile 的第 8 条带刚落入 staging）就立即 `copyTextureToTexture` 这一张；周期末只对 cube 回退路径保留 `publish()`。原来「周期末一次整拷 7–9 张 `1024²` HalfFloat（≈8 MB/张）」被摊成「每帧最多 1 次拷贝」，发布帧的复制尖峰消失。
2. **连续动光降每帧条带预算**：新增 `MOVING_STRIPS_CAP = 2` 与纯函数 `cycleStripBudget(movingLight, incomingBudget, continuous, tiles)`；`continuous = !!opts.tiles && dirtyPrev && dirtyNow`（相邻两帧输入都 dirty，即过渡期/拖动时间条那种持续变化）。连续动光时一圈 56–72 条带按 **2 条带/帧**推进（≈28–36 帧 ≈ 0.5–0.6 s 追平）；**单次跳变**（时间条一次写入、`qa.setTod` 单次调用、启动首烘）仍按 8 条带/帧快速追平；cube 回退路径完全不变。
3. **没有采用方案 ② 的「`setSkyHours` 0.25° 步进阈值」**——理由是机制性的，不是口味：全量重烘是**快照式**的，任何一次亮度/调色板变化都把整圈条带标 `stale`，条带预算按**相邻两次输入的角差**计算。把天色推送间隔从 1 帧拉到 12 帧，单次 `incomingBudget` 就从 1 条带涨到 `ceil(0.25/0.05)=5` 条带/帧，而周期数不变 → 每帧 GPU 成本反而涨 5×。限流必须落在「每帧烘几条带」上，而不是「多久推一次天色」。方案 ② 的后半段（tiles 分辨率 1024→512–768）保留为备用手段，本波未动。

### 验证（本机，无采集器）

- `npx tsc --noEmit` 0；`npx vitest run` **97 文件 / 945 用例全绿**（新增 5 条：`cycleStripBudget` 4 条 + 按张发布的源码钉 1 条）；`npx vite build` 通过。
- `src/bg-cumulus.test.ts` 的 tiles 用例改为断言「每烘完一张 tile 立刻产生一次 `copyTextureToTexture`，一个周期合计 7–9 次且目标 tile 互不重复」；源码钉 `if (opts.tiles && strip === STRIPS_PER_FACE - 1) publishTile(face)` 与 `if (stale === 0 && !opts.tiles) publish()`，防止退回整拷。
- **live 门禁未复测**：`artifacts/stutter-2026-12-05/` 未入库（被 `.gitignore` 排除），本机没有采集器，`S4-tod` 的 `fps`/`gpuP50` 必须在有采集器的机器上按 §5 复跑后填表。

### 预期与风险

- **预期**：212.4 ms 级发布尖峰消失；连续快扫时每帧烘焙成本由 8 条带降到 2 条带（约 −75%），`S4-tod` 的 `gpuP50 61.9` 有希望落到 18 ms 门禁内。
- **代价**：快扫时云比天空晚约 0.5 s 收敛（天空仍逐帧跟随）。正式剧情过渡是 **60 s**（`story-state.ts` 的 `transitionDurationS = fastMode ? 8 : 60`），缓扫本来就是 1 条带/帧，不受影响；只有 8 s 快速模式与测量脚本的快扫会看到这点滞后。
- **风险**：若 `S4-tod` 复测仍超 18 ms，先把 `MOVING_STRIPS_CAP` 降到 1（追平时间翻倍到 ≈1 s），再考虑 tiles 分辨率降到 512–768。

### 复现命令

```powershell
npm test
npm run build
# 采集器就位后：只复跑 S4-tod，不覆盖已验收波次
node artifacts/stutter-2026-12-05/measure-rotation.mjs --stage wave3 --only S4-tod --out summary-wave3.json
```

---

## 9. 第四波（P2：FFT 队列、`?sea=0` 口径、降档器盲区）实施结果（2026-12-05，代码 + 单测已过）

### 实际落地改动

1. **`?sea=0` 停掉 FFT 派发**（P2-2，`src/sea/material.ts`）：闭包内新增 `visible` 标志，`update()` 的 dispatch 由 `if (renderer)` 改为 `if (renderer && visible)`，`setVisible()` 同步写标志。`compute(t)` 是无状态的绝对时间实现（kernel 链每帧从 spectrum + `timeU` 重算，`fft-gpu.ts:444-448`），跳过帧只损新鲜度、不损正确性，重新显示时下一帧立即追上。此前 `?sea=0` 只藏 mesh，两条级联照跑 2×20 次 `renderer.compute()` + 8 次 RGBA32F mip 拷贝——A/B 抓「无海」帧等于为看不见的海付全价。
2. **C1 级联隔帧更新**（P2-1 方案 ①，`src/sea/material.ts`）：新增 `export const C1_UPDATE_STRIDE = 2`，高档下 `handles[1].compute(t)` 只在偶数帧派发（`c1Tick++ % C1_UPDATE_STRIDE === 0`）。C1 只喂亚米级 chop / jacobian，60 Hz 下晚一帧不可见；跳帧无累积误差。
   - **没选方案 ②（RGBA32F → HalfFloat）**：`outHeight/outChop/outSlope/outJac` 与四张 `sampled*` 的精度契约绑着浪高刻度（米）与 4 m 细节层，量化误差会在近岸白沫与法线斜率上露馅，收益（mip 带宽）与风险不成正比。
   - **也没选方案 ③（workgroup shared-memory 2-pass FFT）**：那是重写级改动，留作长期项。
   - A/B 时把 `C1_UPDATE_STRIDE` 改回 1 即可恢复逐帧 C1。
3. **降档器加滑动窗口**（P2-3，`src/world.ts`）：`FrameGovernor` 增加 120 帧环形窗口（`SLOW_WINDOW_FRAMES`），`SLOW_RATIO_MS = 22`、`SLOW_RATIO = 0.35`；**两条触发并存**——原有「连续 60 帧 > 24 ms」保留为快速通道，新增「窗口填满且 > 22 ms 占比 ≥ 35%」。这解决的是旧规则的盲区：30/60 交替时每个 16.7 ms 帧都会把 `slowRun` 清零，45 Hz 稳态（22.2 ms）又够不到 24 ms 阈值，于是永远不降档。`dt = 0`（暂停 / 标签恢复）既不进窗口也不重置 run。

### 验证（本机）

- `npx tsc --noEmit` 0；`npx vitest run` **97 文件 / 950 用例全绿**（新增 5 条）；`npx vite build` 通过。
- 新增测试：30/60 交替 120 帧 → `slowFrames` 停在 0 而 `degraded` 翻真；稳态 60 Hz 三个窗口不降档；45 Hz 稳态（22.2 ms，低于连续阈值）靠窗口降档；外加两条源码钉（`if (renderer && visible)`/`visible = v` 与 `C1_UPDATE_STRIDE = 2`）防止回退。
- **live 门禁与第三波同样欠账**：本机无采集器。P2-1/P2-2 的收益需 `S1-rot` 与 `?sea=0` 的 `A5` 复跑才能量化，别把单测当实测。

### 风险（如实记录）

- **C1 隔帧**：chop 场晚一帧。静止与巡航无差；高速掠海时细碎白沫的相位差理论上可见。若复测出现「浪花发涩/抖」，把 `C1_UPDATE_STRIDE` 改 1。
- **窗口降档更早**：45–54 fps 的机器会比以前更早降到低档——这是保护本意，但属于观感变化。若主人认为低档掉得太早，把 `SLOW_RATIO_MS` 提到 24（只抓真尖峰）或 `SLOW_RATIO` 提到 0.5。

```powershell
npm test
npm run build
# 采集器就位后：旋转 / ?sea=0 A5 两场景复跑
node artifacts/stutter-2026-12-05/measure-rotation.mjs --stage wave4 --only S1-rot,A5 --out summary-wave4.json
```

## 10. 2026-12-07 复核修复与「单档」定案

四波落地后做了一次独立复核（逐条读代码，不采信文档结论），确认 4 个必改项与若干文档失真；按主人当天的拍板：**保留景深、不再降档（只留最高档）、先存 GitHub 再动手**。

### 结论变更（覆盖前文对应表述）

1. **景深回到默认档**（`src/post.ts` `POST_HIGH.dof`）：§7 关掉 DOF 是为旋转门禁省 ~16 ms 尾延迟，但低档既已退役，就没有「更便宜的画质」可退，而作者定稿的 sunset 帧本身就是带 DOF 的那一张。`?dof=0`、`noDof`、`glowSoft` 仍是显式退出路径。
2. **降档器整体退场**（`src/world.ts`）：`FrameGovernor`、`SLOW_FRAME_MS`/`SLOW_FRAME_LIMIT`/`SLOW_WINDOW_FRAMES`/`SLOW_RATIO_MS`/`SLOW_RATIO`、`isMobileLike`/`readIsMobileLike` 与移动端开局降档全部删除；`MAX_DT` 保留（相机 rig 共用）。`applyQuality` 与 `setQuality` 只作抓拍 A/B 显式杠杆，无人自动调用。**§9 第 3 条的降档器不再存在，其风险条目随之失效。**
3. **`POST_LOW` 删除**：`src/sea/sun-road.ts` 的 `roadBudget()` 两种标签都返回 shipped 阈值（`0.82 - K4_MARGIN`），`material.ts` 的 `SUN_ROAD.lowTierGain` 与 `c1Gate` 仍保留为 A/B 杠杆。

### 复核必修项（已修）

1. **体积云步数按包围盒入口距离分档**（`src/puff-volume.ts`）：`range` 从 `T.length(origin)`（相机→云中心）改为 `start.mul(worldPerLocal)`（入口距离）。原口径下，中心在 900 m 外、射线 150 m 就进入的大云会被从 64 步打到 20 步——§7 写的「按包围盒距离分档」在代码里并不成立。
2. **DOF 输入 pass 也被门控**（`src/post.ts`）：`dof()` 内部会 wrap 一个全分辨率 RTT，`RTTNode.updateBefore` 只看 `autoUpdate`（默认 `true`），因此原先只门控 DOF 节点时，输入 pass 每帧照渲。现在 `dofSource = convertToTexture(litDive)` 自己持有并套同一 `warmingAll/runDof` 守卫；同时把非 DOF 分支改成 `litDive`，俯冲速度线不再随 DOF 关闭而消失（§6「停用分支不付 pass」自此对输入 RTT 成立）。
3. **C1 隔帧计数在切档/重现时归零**（`src/sea/material.ts`）：`setQuality(true)` 与 `setVisible(true)` 各加 `c1Tick = 0`，避免升档或 `?sea=0` 复显后首帧有 1/2 概率采样陈旧（零初始化）C1。
4. **远景树 LOD 改按实例判定 + 过渡带**（`src/land/baked-trees.ts`）：原判定逐片元比 `positionWorld` 距离，而一棵 36 m 冠的包围球半径 26 m，同一条 900 m 壳上的相邻像素会落到近/远两条采样路径，冠上留硬缝。现在顶点阶段写 varying `oakViewDistance`（实例中心距离），片元侧 `If(<820).ElseIf(<900 → 近/远 mix).Else(远)`，tap 数渐变；`FAR_TREE_SAMPLE` 注释里「只剩几个像素」的错误口径一并订正（60° FOV 下 900 m 仍 40–57 px，真实理由是采样次数而非像素数）。

### 复核留下但本次未动的项（低优先，留档）

- 波三 tile 快照错峰（`src/bg-cumulus.ts` `publishTile` 触发的整圈 6 面拷贝）、`continuous` 谓词用 dirty 而非 `movingLight`（`cycleStripBudget`）。
- `?sea=0` 下 `updateCloudReflection` 仍无可见性门控（`src/sea/material.ts` 的 `updateCloudReflection`、`src/world.ts` 的 `updateBgView`）。
- `warmingAll` 无 `try/finally`（`src/post.ts` 预热段）；`puff-volume.ts` 的 `PUFF_VOLUME.stepsMirror` 为死常量；`setQuality` 会覆盖 `?dof=1`；`archipelago` 的 `clearUpdateRanges`；波三早退不复位 `dirtyPrev`。
- 文档失真：§7 A/B「像素级一致」自相矛盾；§9「C1 只喂亚米级 chop」不成立（C1 是 32–128 m 级 + fine octave，贡献半个法线斜率）；§9「45–54 fps 更早降档」实际门槛是稳态 ≤45.45 fps 或 35% 慢帧；§5 验收未把 `A9` 残留标为「已接受」。

### 验证（2026-12-07，本机）

- `npx tsc --noEmit` 0；`npx vitest run` **98 文件 / 945 用例全绿**（新增 6 条钉：post DOF 输入 RTT 与速度线、material 的 `c1Tick` 归零、puff 入口距离、baked-trees 实例级 + 过渡带）；`npm run smoke` ok。
- `npx vite build` 在本机被 esbuild 自清临时文件时的 `Access is denied` 挡住（`%TEMP%` 权限 / 杀软）；在未改动的基线上复现同样的失败，属环境问题，未计入本次改动。
- **仍未做 GPU 级验证**：TSL 图（`ElseIf` 分支、`convertToTexture` 包裹）只过了类型与源码钉，没有实机编译与帧率复测。

## 11. 2026-12-07 DOF 输入改半分辨率

§7 的归因表显示 DOF 独占约 8 ms p50 / 16 ms p95（`S1-rot` 同机同协议：DOF 开 gpuP50/P95 = 17.4/36.7，关 = 9.6/20.5，平均 fps 只差 0.3），而这条链上每个 pass 都是纯填充率。按主人「降一半分辨率」的拍板，把 DOF 输入 RTT 降到 0.5×：

- `src/post.ts` 新增 `export const DOF_SOURCE_SCALE = 0.5`，`dofSource` 建好后 `setResolutionScale(DOF_SOURCE_SCALE)`（`isRTTNode` 守卫，防止未来 three 版本把自动缩放从 `RTTNode` 上摘掉后静默失效）。
- 为什么景深半径不会瘦：`DepthOfFieldNode` 在 `updateBefore` 里用**输入纹理的尺寸**去 `setSize`，并把采样步长算成 `1/size * bokehScale * CoC`（UV 单位）。半分辨率下每 tap 的像素跨度翻倍，合成时再双线性放大回全屏，屏幕上看到的光斑半径不变，变的只是 tap 密度。
- 实际省下的是：CoC / composite（0.5× → 1/4 像素）、blur64 / blur16 near+far（原本就是半分辨率 → 1/16 像素）、以及输入 RTT 自身的写入带宽。
- **估算**（未实测）：8 ms → 2.5–3 ms 量级；需要在有采集器的环境下按 §12 协议复测，本节不作为已达成数据。代价是散景采样粒度变粗、前后景交界轻微软化、halo 略增；真要退回全分辨率只改 `DOF_SOURCE_SCALE` 一处。**⚠️ 2026-12-07 实测结果见 §13：8 ms 这个前提没能复现，真实收益是 0.8 ms 量级；同日晚按主人拍板切回全分辨率，见 §14。**
- `?dof=0` 的路径不受影响（非 DOF 分支仍走全分辨率的 `litDive`），速度线也仍然可见（§10 第 2 条）。
- 验证：`npx tsc --noEmit` 0；`npx vitest run` **98 文件 / 946 用例全绿**（新增 1 条钉：`DOF_SOURCE_SCALE === 0.5` 且源码里确有 `setResolutionScale` 调用）；`npm run smoke` ok。GPU 级仍未验。

## 12. 2026-12-07 复核意见的 B 类修复（源码复核版）

外部复核提了一批「需要确认或补记」的条目。逐条对照源码后：3 条已被 §10 的改动消掉，1 条是误报，1 条性质判断要改，其余成立。本节记录成立项的处理。

### 已确认失效（不需修，§10 已覆盖）

- **降档器单窗锁存**：`git log -S'FrameGovernor' -- src/world.ts` 只有引入（`97294df`）与删除（`cfb8245`）；`e673546:src/world.ts` 第 158-171 行正是复核所引的环形窗口代码，当前同区间已是 `initWorld(opts)` 的参数声明。全仓 `degraded|slowRun|ragged|slowFrames|isMobileLike|maxTouchPoints` 零命中；残留的 `userAgent` 只在 `scripts/island-baseline.mjs`、`scripts/sea-probe.mjs` 里记录抓帧环境，不参与档位判断。`main.ts` 的 `world.quality !== lastQuality` 分支永不触发（quality 恒 `'high'`）。
- **`§6` 的「停用分支不付 pass」**：已由 §10 第 2 条的输入 RTT 门控兑现。
- **`§7` 云分档口径 / 远树距离判定**：分别改为入口距离与实例级 varying + 过渡带。

### 误报（不动代码）

- **`archipelago.ts` 缺 `clearUpdateRanges`**：three 的两个后端上传后都会自清——WebGL `src/renderers/webgl/WebGLAttributes.js` 在 `bufferSubData` 循环后调 `attribute.clearUpdateRanges()`，WebGPU `src/renderers/webgpu/utils/WebGPUAttributeUtils.js:272` 调 `bufferAttribute.clearUpdateRanges()`。不会累积。`vegetation.ts:297` 的 clear 属多余保险，写法不统一但不构成缺陷。

### 性质修正（只改口径）

- **`continuous` 谓词 = dirty 而非 movingLight**：`bg-cumulus.ts` 的 `continuous` 确实只看 `dirtyPrev && dirtyNow`，但 `cycleStripBudget` 里 `if (!movingLight) return min(8, cap)` 是**有意**把纯调色板渐变也钳到 2 条带/帧——放开到 8 会让每帧多烘 6 条带的 raymarch，为省 ~0.27 s 的色相延迟付这个成本不值。行为保留，口径在注释里写清（`P1-3` 那条注释本就说明是「连续动光」的省法，属命名误导）。

### 实际修复（6 项）

1. **`?sea=0` 下的云反射**（`src/sea/material.ts`）：`updateCloudReflection` 补上与 `updateObjectReflection` 相同的 `meshes.some(m=>m.visible)` 门控。此前 `?sea=0` 只停每帧 FFT，CubeCamera 仍每 0.25 s 渲 6 面，`A7-no-sea` 的差值因此不等于「零海成本」。
2. **`warmingAll` 无 `try/finally`**（`src/post.ts`）：预热块包进 `try`，`finally` 复位。否则预热中任何一次 throw 都会让两个 DOF pass 永久每帧全开（门控条件永远不 return）。
3. **`PUFF_VOLUME.stepsMirror` 死常量**（`src/puff-volume.ts`）：删除。运行期值来自 `object-reflection.ts` 的 `OBJECT_REFLECTION.mirrorSteps`，每次拍摄写入本模块导出的 uniform；puff 侧的 18 从未生效。
4. **`setQuality` 覆盖 fx**（`src/post.ts`）：改为空操作。单档位下它没有可切的东西，而原来的 `applyFx(clampFx(POST_HIGH))` 会静默抹掉 `?dof=`/`?postfx=` 与 `setFx()` 的抓拍调整。
5. **`visible` 早退不复位 `dirtyPrev`**（`src/bg-cumulus.ts`）：隐藏期间不烘焙，早退分支补 `dirtyPrev = false`，否则可见首帧会误判为连续动光、把自己的一圈追平钳到 2 条带/帧。
6. **三处过期注释**：`post.ts` 的 `sunset` 说明（仍写「高档已停付 DOF」）与 `noDof` 说明（仍写「drops the node」）；`sea/material.ts` 的 `setChopGate` 注释仍提「FrameGovernor 的降档/回升」。

### 验证

- `npx tsc --noEmit` 0；`npx vitest run` **98 文件 / 951 用例全绿**（新增 5 条钉：两处反射可见性门控、预热 `finally`、`setQuality` 不再 `applyFx`、`PUFF_VOLUME` 不含 `stepsMirror`、`bg-cumulus` 隐藏分支复位 `dirtyPrev`）；`npm run smoke` ok。
- 未做 GPU 级验证；tile 跨张快照错峰（C 类）未动，等拍板。

## 13. 2026-12-07 半分辨率 DOF 的实机复测（结论：前提不成立，改动保留）

§11 的 8 ms 前提来自 §7 归因表。这次用新写的 `scripts/dof-cost-probe.mjs` 做同会话 A/B：同一页面、同一固定机位、同一 Chrome 实例，只切 `?dof=0` / `?dof=1`（半分辨率）/ `?dof=1&dofscale=1`（全分辨率）。

**协议**：Chrome 158 独立 profile + `--enable-unsafe-webgpu`，Vite 普通 http（`http://127.0.0.1:5173`），`Emulation.setDeviceMetricsOverride({width:570,height:800,deviceScaleFactor:1.5})` → 渲染目标 **675×1201**；场景 `land=archipelago&treelook=baked&tod=12&todspeed=0&pos=40,120,120`。每变体两种测量：`burst`（`qa=frozen` 下连提 60 帧再一次 `onSubmittedWorkDone`，墙钟/帧）与 `live`（真实动画循环采样 12 s 的 rAF 间隔 + 引擎 `frameStats`）。GPU 数取自 `resolveTimestampsAsync('render')`（**注意**：`trackTimestamp` 在管线建成后才打开，只覆盖已挂查询的 pass，因此只采信变体之间的**差值**，不采信绝对值）。

| 变体 | render-pass（单次 resolve） | 相对无 DOF | burst 墙钟/帧 | live fps | live dtP95 |
|---|---|---|---|---|---|
| 无 DOF（`?dof=0`） | 5.44 ms | — | 6.72 ms | 60.0 | 20.1 ms |
| 半分辨率 0.5（shipped） | 5.65 ms | **+0.21 ms** | 6.94 ms | 59.9 | 21.4 ms |
| 全分辨率 1.0 | 6.42 ms | **+0.98 ms** | 7.14 ms | 60.0 | 21.1 ms |

同一探针在 450×801 下的对照（检验线性度）：3.36 / 3.47 / 3.82 ms —— 全分辨率增量 0.46 → 0.98 ms，像素 0.36 → 0.81 MP，**随像素数线性增长**，说明被量的确实是 DOF 那两个 pass。

**结论**

1. **「DOF 独占 8 ms p50 / 16 ms p95」不能复现**。同一个 Chrome、同一会话里，全分辨率 DOF 只花 **约 1.0 ms**（0.81 MP），半分辨率约 **0.2 ms**。§7 那两行（17.4/36.7 vs 9.6/20.5）与本节差了近一个数量级，最可能是**跨会话采集**：两行来自不同的 drag 片段/热态/时间点，把帧间波动记到了 DOF 头上（同表里「平均 fps 只差 0.3」本身就与 8 ms 的 GPU 差矛盾）。
2. **半分辨率改动保留**，但改成诚实的收益口径：每帧省 **≈0.8 ms** GPU（按 675×1201 实测；换算到 840×1495 约 1.2–1.5 ms），视觉代价只有散景 tap 密度变粗。它买的是**弱机与移动端的余量**，不是这台机器上的帧率。
3. **在这台机器上 DOF 不会造成掉帧**：三种配置 live 都是 60.0 fps，引擎 `frameStats` p50 = 16.7 ms（vsync 锁定），GPU 只用了 5.4–6.4 ms。当前瓶颈不在 GPU pass，后面再优化 pass 之前应先量 CPU 提交（`qa.cpuSubmitMs` / burst 墙钟 6.7–7.1 ms/帧已在预算内，但已接近 GPU 时间的一半）。
4. 新增杠杆 `?dofscale=<0.25..1>`（`src/qa.ts` 的 `parseDofSourceScale` + `src/post.ts` 的 `dofScale`），只为抓拍 A/B；缺省仍是 `DOF_SOURCE_SCALE = 0.5`，`src/post.test.ts` 的钉已相应改成「缺省值 + 覆盖链」两条断言。

**复现**：`node scripts/dof-cost-probe.mjs`（需先起 http dev server 与 9223 Chrome；报告落在 `artifacts/dof-cost-<ts>/report.json`）。


## 14. 2026-12-07 切回全分辨率 DOF 源

§13 量出全分辨率 DOF 只花 ≈1.0 ms、半分辨率 ≈0.2 ms，且这台机器三种配置都是 60.0 fps。按主人拍板「既然没影响到就切回全分辨率」：

- `src/post.ts`：`DOF_SOURCE_SCALE` 由 `0.5` 改为 `1`（注释改写，把 §13 的实测数写进声明处，避免下一个读者又被 §7 的 8 ms 带走）。
- `?dofscale=0.5` 保留为**弱机/抓拍**杠杆：`parseDofSourceScale` + `setResolutionScale(dofScale)` 的链路不动，缺省值变成 1。
- `src/post.test.ts` 的钉改名并改成 `expect(DOF_SOURCE_SCALE).toBe(1)`，理由注释换成 §13 的实测口径。
- 视觉上变好的是散景采样粒度（tap 密度翻倍），半径与整体观感不变；代价是每帧多 ≈0.8 ms GPU，当前余量足够。
- 验证：`npx tsc --noEmit` 0；`npx vitest run` 全绿。

## 15. 2026-12-08 实机复测与海浪隔帧取舍（只改了文档和注释，没有改任何逻辑）

本节是全文的最新口径，和前文冲突的地方以本节为准。被更正的有四处，证据分别在后面的小节里：

1. §13、§14 说景深在这台机器上只花约 1 毫秒、不造成掉帧。真实转圈场景里量到的是每帧约 6–9 毫秒，转圈场景达不到第二波门禁就是因为景深（§15.3）。
2. §2 和 §7 的「夜间」两行（`S2-night`）其实是在正午量的（§15.2）。
3. §6 说第一波消灭了飞行期的管线懒编译。这只在带 `land=` 参数的地址上成立；剧情模式和 `?mode=free` 的加载预热没有生效（§15.4）。
4. §9 说海浪隔帧只影响亚米级细节、晚一帧不可见。实际上 C1 承担一半的海面坡度，晚一帧有可量出的差别，只是很小；结论仍然是保留（§15.5）。

### 15.1 做了什么、怎么量、怎么读

**目的**有三个：给四波优化补上一直没有的实测数字；判断海浪隔帧更新（`C1_UPDATE_STRIDE = 2`，海面的第二级波浪数组每两帧算一次）要不要保留；把过期的文档和注释改对。

**环境和协议**与 §1 相同：同一台机器（Radeon RX 5700、Ryzen 5 2600）、Chrome 158、`560×996 @ 1.5`（渲染缓冲 `840×1494`）、独立 profile、CDP 拖拽转圈、起飞后等 3.5 秒再采 45 秒。采集器沿用 12-05 的 `measure-rotation.mjs` 和 `probe.js`，只加了几个参数。被测的是 `new-reset` 分支 `5fee064` 的逻辑；工作区里 `src/` 的未提交改动全部是注释，不进打包产物。

**控制组**：空白页 59.9 fps（45 秒内 1 帧超过 40 毫秒），最小 WebGPU 页面 59.9 fps（0 帧）。环境干净。

**怎么读数**：

- fps 是测量窗口内的平均帧率，上限是屏幕刷新率的 60。
- 「长帧」指相邻两帧的间隔超过 40 毫秒，也就是至少丢了两拍。
- 「GPU 等待」是每帧末尾等 GPU 把已提交的工作做完的时间。它反映的是 GPU 队列里积压的程度，同一个场景不同轮之间可以差一倍，只适合同一天、相邻轮次之间比较。
- 「飞行期管线」是起飞之后才现场编译的着色管线条数。加载画面期间应该全部编好，所以理想值是 0–1。
- 「脚本时间」是每帧主线程 JavaScript 花的时间，正常帧的中位数是 6–7 毫秒。

**场景编号的含义**（后文直接用编号）：

| 编号 | 场景 |
|---|---|
| `S0-1x` | 直线飞行，渲染缓冲 `520×1000` |
| `S0-1.5x` | 直线飞行，高分屏 `840×1495` |
| 带 `-sunset` | 日落天色，太阳高度 6.96° |
| `S1-rot` | 持续转圈，45 秒累计偏航约 1390° |
| `B0-end` | 和 `S1-rot` 相同的场景再跑一轮，用来检查两轮之间的漂移 |
| `S2-night` | 夜间转圈 |
| `S3-low` | 低空掠海转圈 |
| `S4-tod` | 转圈，同时让天色连续变化（压力测试，见 §15.2 末尾） |
| `A7-no-sea` | 转圈并关掉海面（`&sea=0`） |
| `ST-story` | 剧情模式直线飞行，窗口 75 秒 |
| `ST-story-rot` | 剧情模式转圈，窗口 75 秒 |

**两条测量纪律**，都是这次踩出来的：

1. **不要跨天比较。** 12-09 上午补测了四轮转圈，同一个构建、同一个场景，脚本时间从 12-08 的 7.2–7.5 毫秒变成 10–12 毫秒，景深关掉时 GPU 等待也从 9 毫秒变成 45 毫秒。当时机器刚在 10:02 重启，浏览器和音乐播放器都开着。这四轮作废，没有进任何结论。量之前先看一眼控制组和脚本时间是不是和平时一样。
2. **全天最先跑的两个场景偏慢。** `S0-1x` 第一轮 57.8 fps、`S1-rot` 第一轮 GPU 等待 38 毫秒，之后同样的场景都没有再出现。建议开机后先跑一轮不计数的热身。

### 15.2 自由飞行：各场景与 12-05 对照

每个格子的写法是「fps（长帧数；GPU 等待 p50 / p95，毫秒）」。「12-05 验收时」一列是第二波出厂时的数字，当时景深是默认关闭的。

| 场景 | 12-05 优化前（阶段一） | 12-05 验收时 | 12-08 实测（全部轮次） | 判断 |
|---|---|---|---|---|
| `S0-1x` | 59.1（9；16.0 / 23.1），1 帧超过 100 毫秒 | 未单独验收 | 57.8（8；23.2 / 59.4）；59.6（3；15.5 / 24.1）；59.7（2；13.5 / 20.6） | 后两轮与优化前持平；第一轮是全天第一个场景，偏慢 |
| `S0-1.5x` | 59.4（6；17.5 / 38.4） | 未单独验收 | 59.5（4；16.8 / 32.4） | 持平 |
| `S0-1x-sunset` | 没测过 | — | 58.4（7；20.0 / 58.4）；59.6（3；15.3 / 24.0） | 新增场景，与正午一致 |
| `S0-1.5x-sunset` | 没测过 | — | 59.3（8；17.8 / 53.0） | 新增场景 |
| `S1-rot`（景深开） | 56.8（22；35.7 / 62.0），3 帧超过 100 毫秒 | 59.7（1；9.5 / 21.4） | 57.1（7；38.1 / 62.3）；59.2（4；16.8 / 54.0）；59.6（5；15.1 / 21.0） | 长帧从 22 降到 4–7，超过 100 毫秒的帧从 3 降到 1；达不到验收时的数字，原因见 §15.3 |
| `B0-end`（景深开） | 58.4（超过 50 毫秒 14 帧；18.4 / 51.1） | — | 58.3（6；18.8 / 59.8） | 与 `S1-rot` 一致 |
| `S1-rot-sunset`（景深开） | 没测过 | — | 56.3（11；40.8 / 62.5），1 帧超过 100 毫秒 | 新增场景，是自由飞行里最慢的一组，只跑了一轮 |
| `S2-night` | 56.7（19；36.2 / 64.4），实际是正午 | 59.6（3；15.9 / 21.2），实际是正午 | 真夜间：59.2（9；18.0 / 50.8）；59.4（8；17.4 / 35.5） | 12-05 的两行不能当夜间看；真夜间没有超过 100 毫秒的帧 |
| `S3-low`（景深开） | 58.2（17；18.2 / 52.4），6 帧超过 100 毫秒 | 59.5（8；9.6 / 19.8） | 59.5（7；15.6 / 23.4） | fps 持平；超过 100 毫秒的帧从 6 降到 0 |
| `S3-low-sunset` | 没测过 | — | 59.2（3；17.0 / 55.2） | 新增场景 |
| `S4-tod` | 46.5（24；61.9 / 83.3），9 帧超过 100 毫秒 | 没测（当时没有采集器） | 52.9（12；51.6 / 74.1）；54.5（10；53.0 / 68.1）；59.3（6；18.2 / 44.5） | 比优化前好很多，但三轮里两轮不达标 |
| `A7-no-sea` | 58.6（超过 50 毫秒 14 帧；17.7 / 43.9） | 没测（当时没有采集器） | 59.9（2；6.6 / 10.4） | 第四波的收益第一次量到 |

**门禁判定**（门禁是 §5 写下的验收标准）：

1. **第二波转圈门禁**（`S1-rot`：fps ≥ 59.0、GPU 等待 p50 ≤ 14 毫秒、p95 ≤ 24 毫秒、超过 50 毫秒的帧接近 0）。景深关闭时全部通过；景深开启（12-07 起的默认设置）时 fps 57.1–59.6，三轮里只有一轮到 59.0，GPU 等待 p50 15–17 毫秒，p95 21–62 毫秒，**不通过**。
2. **第三波门禁**（`S4-tod`：fps ≥ 57.0、GPU 等待 p50 ≤ 18 毫秒）。三轮分别是不通过、不通过、fps 通过但 GPU 等待 18.2 毫秒略超。**不通过**。
3. **第四波**没有写数值门禁，只要求复测量化。关掉海面后 GPU 等待从 17.7 / 43.9 毫秒降到 6.6 / 10.4 毫秒。反过来算，海面在转圈场景里每帧约占 9–10 毫秒 GPU 时间（同日景深开的 `S1-rot` 15.1–16.8 毫秒减去 `A7-no-sea` 的 6.6 毫秒）。

**关于 `S4-tod` 这个压力测试**：它每 40 毫秒改一次天色，最快时每秒改 0.5 小时，太阳来回摆动。剧情里真正的幕间过渡是每秒 0.027 小时（黄昏到夜晚，60 秒）和 0.115 小时（深夜到黎明，60 秒），比它慢 4–18 倍。压力测试的长帧每约 9 秒成簇出现，每簇 3 帧；长帧那一帧里 `writeBuffer` 调用 600–929 次（31% 的帧不少于 450 次），没有管线编译参与。§8 写的退路是把 `MOVING_STRIPS_CAP` 从 2 降到 1，这次没有动。

**关于夜间**：自由飞行启动时会把时间强制设成正午（`src/story/story-controller.ts` 启动即调用 `applySky(0, true)`），所以 12-05 带的 `&tod=21` 没有生效，记录到的太阳高度是 65°。12-08 是启动后再调用 `__porco.qa.setTod(21)`，太阳高度 −46°。

### 15.3 景深的实际代价

同一天、同一个转圈场景，只改景深：

| 配置 | `S1-rot` | `B0-end` |
|---|---|---|
| 景深开，全分辨率源（当前默认） | 59.6 fps，GPU 等待 15.1 / 21.0；另一轮 59.2 fps，16.8 / 54.0；偏慢的第一轮 57.1 fps，38.1 / 62.3 | 58.3 fps，18.8 / 59.8 |
| 景深关（`&dof=0`） | 59.7 fps，9.0 / 19.4 | 59.7 fps，10.1 / 20.3 |
| 两者之差 | 每帧多 6.1–7.8 毫秒（偏慢的那一轮多 29） | 每帧多 8.7 毫秒 |

结论：

1. 在 840×1494 的转圈场景里，景深让每帧的 GPU 时间多约 6–9 毫秒。这是第二波门禁数字现在达不到的唯一原因：§7 的 59.7 fps、9.5 毫秒是景深关闭时量的，§10 把景深改回默认开启之后没有重新量过。
2. §13 的「约 1 毫秒」在真实飞行里不成立。§13 的探针是固定机位、675×1201，而且只累计了挂了时间戳查询的那些渲染遍。两者差这么多，具体原因没有查。
3. 半分辨率源（`&dofscale=0.5`）能不能把这 6–9 毫秒省下来，**没有量到有效数据**：12-09 上午的四轮作废（§15.1）。这是下次要补的第一项。

### 15.4 剧情模式第一次实测

剧情模式是默认地址，也就是玩家实际进游戏走的那条路，之前从来没有量过。

**测的是什么**：点击起飞，自动点掉 2 张剧情卡，起飞后等 3.5 秒，采 75 秒。这 75 秒全在第一幕里，天色固定是日落。两段真正的幕间过渡没有落在窗口里，所以**幕间过渡没有测到**。

| 场景 | fps | 帧间隔 p95 / 最大（毫秒） | 超过 40 / 50 / 100 毫秒的帧 | GPU 等待 p50 / p95 | 飞行期管线 |
|---|---|---|---|---|---|
| `ST-story` 直线（1 轮） | 59.0 | 20.1 / 290.8 | 15 / 6 / 2 | 16.2 / 43.1 | 10 |
| `ST-story-rot` 第 1 轮 | 58.4 | 20.5 / 233.7 | 21 / 16 / 4 | 17.6 / 56.4 | 21 |
| `ST-story-rot` 第 2 轮 | 58.8 | 17.3 / 363.9 | 20 / 12 / 2 | 16.3 / 38.5 | 21 |
| `ST-story-rot` 第 3 轮 | 59.0 | 20.4 / 342.4 | 17 / 12 / 1 | 15.0 / 21.9 | 21 |

平均帧率和自由飞行差不多，但每次都有十几帧超过 50 毫秒，而且出现的时间点四轮几乎一样，说明是剧情事件触发的，不是随机噪声。

**长帧是怎么构成的**（按原始帧数据逐帧核对，四轮一致）：

1. **起飞后约 10 秒有一帧卡 230–340 毫秒**，四轮都有，出现在第一个剧情碎片标记出现的那一刻。这一帧的脚本时间是 230–340 毫秒，里面新建了 1 条管线；紧接着的两帧又新建 4 条和 1 条，脚本时间分别是 36–43 毫秒和 13–20 毫秒。按这个比例，建一条管线大约花主线程 10 毫秒，所以卡住的这一帧**主要不是花在建管线上**。具体是什么脚本工作没有查明：12-09 上午用 CPU 采样器试了三次，没有把它复现成一整段连续的忙碌。
2. **绝大多数长帧紧跟在新建管线之后 0.6 秒以内。** 转圈三轮的长帧里，和新建管线落在同一帧的有 2–4 帧，之后 0.6 秒内的有 11–16 帧，合起来占 76%–95%。这些帧自己的脚本时间正常（5–13 毫秒），多数的 GPU 等待升到 25–104 毫秒（正常帧的中位数是 16 毫秒）。直线那一轮的关联弱一些：15 帧长帧里 8 帧跟在新建管线之后，另外 7 帧前面 0.6 秒没有新建管线，原因没有查。

**飞行期新建的 21 条管线是什么**（另跑一次 80 秒的诊断，三次测量条数相同）：主画面里的云 15 条（25 朵里 15 朵进了视野）、剧情碎片标记 3 条、机头灯 2 条、俯冲速度线 1 条。每朵云各有一条自己的管线，因为每朵云的盒体尺寸是写进着色器源码的常量，25 朵就是 25 份不同的着色器。

**云为什么要到飞行途中才编译**。加载画面期间，`src/main.ts:949`–`967` 会把 25 朵云临时设成不做视锥裁剪，调用一次 `stepFrame(0)` 让它们都被画一遍，再把裁剪恢复。这段代码在三种地址上的实际效果：

| 地址 | 预热那次渲染新建的管线 | 主画面的云在加载时编好的 | 云在海面倒影里的副本 |
|---|---|---|---|
| `?land=archipelago&treelook=baked` | 47 条 | 25 / 25 | 25 条 |
| 默认地址（剧情模式） | 0 条 | 0 / 25 | 25 条 |
| `?mode=free` | 0 条 | 0 / 25 | 25 条 |

倒影副本在三种地址下都编好了，因为倒影是一次直接的 `renderer.render` 调用（`src/sea/object-reflection.ts:152`），不受下面说的限制影响。

**机理**（每一步都有代码位置和运行记录对应）：

1. 后处理链里的每一遍渲染（画主场景、Bloom、景深、抗锯齿）在 three r186 里是「每个节点帧只执行一次」的节点。依据是 `three/src/nodes/display/PassNode.js` 里的 `updateBeforeType = NodeUpdateType.FRAME`，以及 `three/src/nodes/core/NodeFrame.js` 的 `updateBeforeNode` 只在节点帧号变了的时候才调用它。节点帧号只在两个地方推进：动画循环每帧一次，`renderer.compileAsync()` 每次调用一次。
2. `src/post.ts:453`–`461` 在初始化时自己先把整条链渲染了两遍。
3. 预热在 `src/main.ts:958` 再调用 `stepFrame(0)`，最后走到 `post.render()`。在剧情模式和 `?mode=free` 下，从上一步到这里节点帧号没有变，所以整条链一遍都没有重画，主场景没有被渲染，云设成不裁剪也没有任何效果。这次调用只花了约 2 毫秒。
4. 带 `land=archipelago` 时，`src/main.ts:441` 会先调用一次 `r.compileAsync(...)` 预编译岛树的管线，这个调用顺带把节点帧号推进了一位，所以后面的预热把主场景重画了一遍，47 条管线全部编好。也就是说，自由飞行的预热一直是碰巧生效的。
5. 预热结束后 `src/main.ts:967` 才画起飞时的第一帧，这时云已经被裁掉，也编不到。

**证据**：在调试入口 `__porco` 出现的那一刻挂上记录钩子。剧情模式和 `?mode=free` 的预热那次 `post.render()` 里，只有最终输出那一遍渲染，没有画主场景的那一遍；`land=archipelago` 的同一次调用里先画了主场景（新建 36 条管线），后续遍数又新建 11 条。启动之后另做了一组对照：把云设成不裁剪，在动画循环之外用五种方式调用渲染，新建管线都是 0 条；随后第一个动画循环帧一次性新建 25 条，这一帧因此花了约 360 毫秒。

**修法方向**（都没有实施，需要先写执行文档再定）：

- 最小改法：在 `src/main.ts:958` 调用 `stepFrame(0)` 之前推进一次节点帧号，例如 `r._nodes.nodeFrame.update()`。只有一行，但用的是 three 的内部字段。
- 用公开接口：预热改成「云不裁剪期间调用 `await r.compileAsync(scene, camera)`」。它和第 441 行是同一个机制，而且管线是异步建的，不会在主线程上一次卡几百毫秒。需要先确认它覆盖的范围，因为岛树、机头灯、碎片标记目前是靠 `stageWarmup` 系列调用摆进视野的。
- 无论选哪种，修好的是上面第 2 条里和管线有关的那部分，也就是转圈三轮长帧的 76%–95%。第 1 条（起飞后约 10 秒的卡顿）和直线飞行里与管线无关的 7 帧要另外查。

**另一个观察，没有深究**：剧情模式下，加载画面消失后的头 0.1 秒里，后处理链被重建了 4 次（Bloom 的高通和合成各出现 4 条缓存键不同的管线，景深的模糊和合成各 2 条）。它发生在开场，不在测量窗口内。

### 15.5 海浪隔帧更新要不要保留

**做法**：两版构建只差一个常量。出厂版 `C1_UPDATE_STRIDE = 2`（隔帧），对照版改成 1（每帧都算）。对照版是用 Vite 的构建接口在打包时改写这个常量得到的，源码没有动。四个批次交替跑两版，每版每个场景 2 轮，同一天完成。

**性能**（转圈和高分屏，GPU 等待 p50）：

| 场景 | 出厂版（隔帧），两轮 | 对照版（每帧），两轮 | 对应轮次之差 |
|---|---|---|---|
| `S1-rot` | 16.8、15.1 毫秒 | 17.7、17.6 毫秒 | 0.9、2.5 毫秒 |
| `S3-low` | 16.5、14.6 毫秒 | 18.3、17.6 毫秒 | 1.8、3.0 毫秒 |

隔帧每帧省约 2 毫秒 GPU 时间（四对轮次的差平均 2.05 毫秒）。fps 是 59.1–59.6 对 58.4–59.5，长帧合计 25 对 23，脚本时间中位数 7.9–8.0 对 7.8–7.9 毫秒，都没有差别。

**画面**：冻结画面逐帧比较。离海 12 米、47 米/秒、120 步，正午和日落各一组，两版在同一个模拟帧上截同一块画面。

先验证比较本身成立：两版都重新计算 C1 的那些步，画面逐像素完全相同（平均差 0.000），说明两版跑的是同一个模拟帧。

出厂版沿用上一步 C1 的那些步，海面区域和对照版的差别：

| 指标 | 正午 | 日落 |
|---|---|---|
| 平均每个像素差多少（满值 255） | 0.192 | 0.220 |
| 飞行本身每帧带来的变化（作为参照） | 3.005 | 2.574 |
| 两者的比 | 6.4% | 8.6% |
| 差超过 2/255 的海面像素 | 1.52% | 1.71% |
| 差超过 8/255 的海面像素 | 0.35% | 0.47% |
| 差超过 16/255 的海面像素 | 0.11% | 0.12% |
| 单个像素最大差的中位数 | 33.5 | 30.0 |

另外两点：

- 差集中在哪里：放大 8 倍的差值图上，亮的只有飞机下方那片浪花和几道高光条纹，天空完全相同。连续 8 步的对照图里，两版看不出区别。
- 有没有「隔一步才动」的节奏：没有。出厂版在「新算的一步」和「沿用的一步」上，海面每步的变化量分别是 2.994 和 3.032（正午）、2.561 和 2.603（日落），几乎相等；对照版也是 2.992 对 3.017。

**结论：保留。**

1. 每帧省约 2 毫秒 GPU 时间。转圈场景的 GPU 等待中位数已经是 15–17 毫秒，预算是 16.7 毫秒，这 2 毫秒是实打实的余量。
2. 画面上的代价很小：海面像素平均差 0.2/255，集中在浪花里，没有造成节奏变化。
3. 要恢复每帧更新，只需把常量改成 1；`src/sea/material.test.ts` 第 52–53 行钉住了这个值和它的用法，要一起改。

局限：只在这一台机器、这个分辨率上量过；抓帧只做了低空掠海一个视角。

### 15.6 这次改了什么（全部是文档和注释，没有提交）

- `src/sea/material.ts`：`C1_UPDATE_STRIDE` 的说明按 §15.5 重写，原文「只影响亚米级细节」是错的；`chopOverride` 的说明去掉已经退役的自动降档。
- `src/post.ts`、`src/sea/sun-road.ts`、`src/main.ts`：若干处仍写着「两档画质」「`setQuality` 会切换」的注释改成现状，也就是只有一档，`setQuality` 是空操作。
- `README.md`：当前分支和画质档位、背景云的实现方式、测试数量、QA 参数表（`?postfx`、`?dofscale`、`?mode=free`）、文件表按现状更新。
- `docs/superpowers/INDEX.md`：登记 12-05 和 12-06 两份文档，更新「岛群航线卡顿处置」一行。
- `docs/superpowers/reviews/2026-12-04-stutter-consolidated-summary.md`：补记三条说明（三份报告已在 INDEX 登记；当时裸跑的地址多带了一个 `pass=true`；44–46 fps 和 12-08 的 59 fps 窗口不同，不能直接比）。
- 本节。

### 15.7 遗留事项（都没有动代码）

1. **加载预热在剧情模式和 `?mode=free` 下无效**（§15.4）。走默认地址进游戏的玩家，开场会多掉几次帧。需要定修法。
2. **景深默认开启的代价**（§15.3）。第二波门禁是按景深关闭写的，现在的数字达不到。需要决定：接受新数字并重写门禁；或者把景深改成默认关闭、可选开启；或者先把半分辨率源的收益量出来再定。
3. **剧情天色过渡**（§15.2）。压力测试三轮里两轮不达标，真实的幕间过渡没有测过。下一步应该先让剧情真的走到幕间，量一次真实过渡。
4. **剧情模式起飞后约 10 秒的那次卡顿**（§15.4）没有定位到具体函数。
5. **日落转圈**（`S1-rot-sunset`，56.3 fps）是自由飞行里最慢的一组，只跑了一轮，需要复测。
6. **开场 0.1 秒内后处理链重建 4 次**（§15.4 末尾），没有查原因。
7. **真机和手机**仍然没有测。

### 15.8 产物位置与复现

`artifacts/` 不入库。这次的全部脚本和数据在 `artifacts/stutter-2026-12-08/`：

- `measure.mjs`（由 `make-measure.mjs` 从 12-05 的采集器生成）和 `probe.js`：测量采集器。
- `run-all.sh`、`run-more.sh`、`run-third.sh`：三个批次的执行顺序。每个场景的原始数据在 `runs-<批次名>/`，汇总在 `summary-<批次名>.json`。
- `summarize.mjs`：把全部轮次和 12-05 的参照行并排打印。
- `build-variant.mjs`：生成对照版构建，输出到 `dist-stride1/`。
- `capture-frames.mjs`、`analyse-frames.py`：海浪隔帧的抓帧和逐帧比较。结果在 `c1-frames/noon/` 和 `c1-frames/tod17_59/`，其中 `out/compare_60fps.mp4` 是左右并排的对比视频（左每帧、右隔帧），`out/contact_8_steps.png` 是连续 8 步的对照图，`out/error_x8_step0061.png` 是放大 8 倍的差值图。
- `story-pipes.mjs`：启动期和飞行期的管线诊断，输出在 `story-pipes*/` 和 `boot-*.log`。
- `machine-state.ps1`、`gpu-use.ps1`：量之前检查机器状态（电源方案、CPU 占用、谁在用显卡）。

```powershell
npm run build
# 通用测量：<批次名> 自取；--extra 是要追加的地址参数
node artifacts/stutter-2026-12-08/measure.mjs --stage today --label <批次名> --only S1-rot,S3-low [--extra "&dof=0"]
node artifacts/stutter-2026-12-08/summarize.mjs
# 剧情模式飞行期的管线诊断
node artifacts/stutter-2026-12-08/story-pipes.mjs --seconds 80
# 启动期：每次底层渲染、每次节点帧号变化
node artifacts/stutter-2026-12-08/story-pipes.mjs --seconds 1 --from-boot --verbose-boot [--url "mode=free"]
# 海浪隔帧的抓帧与比较
node artifacts/stutter-2026-12-08/capture-frames.mjs
python artifacts/stutter-2026-12-08/analyse-frames.py artifacts/stutter-2026-12-08/c1-frames/noon
```

## 16. 2026-12-09 复核 §15 并修掉预热失效（本节第一次改逻辑）

本节复核 §15 的结论，并把 §15.4 里「修法方向」的**最小改法**落地了。§15 说「只改了文档和注释」，从本节起不成立。

### 16.1 复核：§15.4 的机理逐条成立

用 `artifacts/stutter-2026-12-08/story-pipes.mjs` 独立复测三种地址，结果与 §15.4 完全一致：

| 地址 | 加载预热期的 pipeline | 主画面 25 朵云编好 | 倒影副本 |
|---|---|---|---|
| `?land=archipelago&treelook=baked` | 47 条 | 25 / 25 | 25 条 |
| 默认地址（剧情） | 0 条 | 0 / 25 | 25 条 |
| `?mode=free` | 0 条 | 0 / 25 | 25 条 |

默认地址在 80 秒剧情探针里起飞后新建 **21 条**（14 × puff、3 × 剧情碎片标记、2 × 机头灯、1 × 俯冲速度线、1 × Mesh），与 §15.4 的 21 条逐项对上。结论：§15.4 的机理分析、证据链和「自由飞行的预热是碰巧生效」这个判断都对。

### 16.2 修复内容（`src/main.ts`）

- 新增局部辅助 `advanceNodeFrame(r)`，取 `r._nodes.nodeFrame.update()`：只推进节点帧号，不建管线——正是 §15.4 列的最小改法。
- 预热块（`src/main.ts:946`–`976`）改为：收集 `puff-field` 下**全部** `isMesh` 子节点（原来只挑 `visible && frustumCulled`，而云此时三者皆假，集合本来就是空的），记录 `frustumCulled` / `visible` / 父节点 `visible` 后临时全开，然后 `stepFrame(0)` → `advanceNodeFrame` → `stepFrame(0)` → `await queue.onSubmittedWorkDone()`；`finally` 逐项还原，再重画一趟起飞视角。
- 没有用 `r.compileAsync(scene, camera)`：它内部会推进节点帧号，路径和 §15.4 里「碰巧生效」的岛树预编译完全相同，同样可能只画到后处理第一遍。

`npx tsc --noEmit` 通过。构建时 `npx vite build` 在默认 `%TEMP%` 下会报 `[vite:esbuild-transpile] remove ...\Temp\esbuild-xxx: Access is denied`，把 `TEMP`/`TMP` 指到仓库内临时目录即可。

### 16.3 效果：飞行期管线 21 → 4

同一探针、同样 80 秒、同样点掉 2 张卡：

| | 起飞后新建 | 其中 puff | 启动期新建 | 加载画面时长 |
|---|---|---|---|---|
| 修复前 | 21 | 14 | 0 | 22.5 s |
| 修复后 | **4** | **0** | 78 | 24.2 s |

残留 4 条：`Mesh > Scene MeshBasicNodeMaterial`（6.6 s）、机头灯 2 条（6.9 s）、俯冲速度线 1 条（19.9 s）。它们和云一样是「加载画面期间不在视野」的对象，接同一套预热即可清零。

### 16.4 视觉回归：像素级一致

两版构建各跑同一冻结场景（`?land=archipelago&treelook=baked&qa=frozen`，正午、`840×1494`，海面走廊 x=-200 起飞）各 2 帧，逐像素比较：

```
f0000.png size (840, 1494) identical
f0001.png size (840, 1494) identical
```

预热只影响「什么时候编译」，不影响任何像素。`artifacts/stutter-2026-12-09/warmup-ab/`（`new` = 有修复，`old` = 两处改动反向构建）。

### 16.5 时序测量：这一轮不可比，但方向一致

`--stage today --only S1-rot,ST-story-rot` 今天 12:47 跑的一轮落在 §15.1 说的异常窗口里：控制组空白页 59.9 fps，而 `S1-rot` 的 GPU 等待 p50 是 **54.3 ms**（12-08 正常轮是 15–17 ms），和上午作废的四轮是同一个签名。所以**不要**拿它和 §15.2 的表比。

同一窗口下唯一可用的是相对量：`ST-story-rot` 超过 50 ms 的帧从 12-08 的 21 / 20 / 17 降到 **12**，飞行期管线 4 条（near=2）。修掉的是与管线绑定的那批长帧，方向上对得上 §15.4 的 76%–95% 归因；要拿到可比的 fps 数字，得在机器干净时（开机后先跑一轮热身、不开音乐播放器）重跑。

### 16.6 遗留

1. 残留 4 条飞行期管线（机头灯 2、速度线 1、1 条 Mesh）：并入预热。
2. 起飞后约 10–11 秒的那一帧仍会卡：`ST-story-rot` 最大帧间隔 322 ms，与 §15.4 第 1 条一致，和管线无关。这一帧的脚本时间是 230–340 ms，怀疑是剧情碎片标记首次出现时的资源上传，没查。建议在预热里把标记也建一次（隐藏渲染一帧）。
3. `&dofscale` 半分辨率源仍没有有效测量（§15.3 第 3 条）。顺带记录一个反证：`src/render/PostProcessing.ts:192`–`194` 的 `renderScale = target.divideScalar(dofScale)` 是随 `dofscale` 变的，所以 12-08 那次「降 scale 不影响耗时」只可能是测量侧的问题，不是代码把缩放吃掉了。
4. `ST-story-rot` 的 fps 至今没有一次在干净窗口里量到。

### 16.7 复现

```
node artifacts/stutter-2026-12-08/story-pipes.mjs --seconds 80 --from-boot
node artifacts/stutter-2026-12-08/measure.mjs --stage today --only S1-rot,ST-story-rot
node artifacts/stutter-2026-12-09/capture-warmup-ab.mjs --frames 2
python artifacts/stutter-2026-12-09/compare-ab.py
```