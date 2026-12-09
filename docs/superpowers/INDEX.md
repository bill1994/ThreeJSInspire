# docs/superpowers — 索引与状态

本仓库有 **120 份**计划/设计/审查文档（48 计划 + 13 设计 + 59 评审，2026-12-08 目录实测；12-05 时点是 118 份）。它们不是同级关系：有的是当前任务清单，有的是已经死掉的方向的执行记录。

本文是唯一的状态来源 —— **不确定某份文档还能不能信，先看这里，再决定读不读。**

> **2026-11-08 记账**：本索引此前停在 20 份（2026-11-06 口径），漏登 4 条 ——
> `plans/2026-11-05-land-flight-0-to-1.md`、`plans/2026-11-07-in-cloud-volumetric-pass.md`、
> `reviews/2026-11-07-frame-composition-review.md`、`reviews/2026-11-07-sea-wave-scale-review.md`。
> 已按工作树实测补齐；**数量以本节为准，不再沿用旧口径**。§0 的基线描述也已标注为历史快照
> （海面早已重建，原文「没有海」不再是现状）。
>
> **2026-11-11 记账（补）**：穹顶云两线已收尾并登记（上表 11-09、11-10 两行），提交 `ae44ce7..1e97a05`，
> 评审 `artifacts/dome-audit/2026-11-10-dome-cloud-p15-p2-review.md`。
>
> **2026-11-11 记账（三，docs 对账）**：`specs/` 三份设计已补进 §1（穹顶 P1、穹顶 P1.5/P2、
> 飞行手感 v1.1）；飞行三档的提交拆账、实装值与验收映射写进该文 §8；R18 在 §6 挂了待拍板占位。
> **同日审计结论**：这三份「已完成」并不等价于「已验收」，修复总账见 §2 的
> [`2026-11-11-audit-repair-list.md`](plans/2026-11-11-audit-repair-list.md)（42 条，含 5 条 P0 阻塞）。
> 当时仍未逐条登记的：`2026-11-09-dome-cloud-p1-review.md`、调色板调研、11-10 三文档审计系列五份，
> 以及更早的个别漏登 —— **已于 2026-12-05 全部补登**，见下方 2026-12-05 记账。
> （本节其余内容描述的是 2026-11-11 的记账状态，历史保留。）

> **2026-12-05 记账（补登 11-13 → 12-05）**：`plans/` + `specs/` + `reviews/` 目录实测 **48 + 13 + 57** 份，
> 而本索引此前只完整记账到 2026-11-11（顶部「49 份」是 11-06 时点的数，早已失效）。
> 本次补登：§1 补 5 份设计、§2 补 18 份计划、§3 补 50 份评审（11-13 之后逐条，10-29→11-10 的 Phase-B 期按批）。
> 补登条目的「一句话」取自各文件标题与首段，**是摘要不是验收结论**——引用前请回到原文。
> **数量以本节为准**，不再沿用任何旧口径。

状态图例：

| 状态 | 含义 | 怎么用 |
| --- | --- | --- |
| **LIVE** | 当前方向，代码正在按它走 | 改代码前必读，数值以它为准 |
| **PARKED** | 做到一半主动停下的线，将来可能续 | 只在回到那条线时读，别让它的设计混进主线 |
| **SUPERSEDED** | 被后续文档取代，方向已放弃 | 只用来查「当初为什么这么做」，**不要**照它改代码 |
| **HISTORY** | 已完成任务的执行/评审记录，只读 | 查证据和决策出处 |

---

## 0. 删除型重构基线（2026-11-06）— **历史快照，不是当前状态**

> **当前状态（2026-11-09，HEAD `2f05b25`）**：海面已按
> [`plans/2026-11-06-stylized-fft-ocean.md`](plans/2026-11-06-stylized-fft-ocean.md) 重建
> （`src/sea/` 全套回归 + 细八度 4–27.5 m + 太阳路 v2），昼夜天空（调色板轨道 + Preetham 能量场 + 海霾/灯/太阳联动）在 11-08 落地，
> 近景 puff 云没被删过。穹顶云仍待重做。
> 闸门：`vitest run` 47 文件 / 396 用例全绿（2026-11-09 实测）、`tsc --noEmit` 干净。
> 本节保留的是 **2026-11-06 删除动作当时的快照**（记账时对应 HEAD `16f59a7`），
> 不是现在的模块盘 —— 读下文时记住这是「当初为什么删」的台账。

分支 `rebuild/sea-dome-reset`（从 `reconstruct` @ `a842657` 切出）。这个基线的定义只有一句话：

> **没有海，没有穹顶云，只剩天穹 + 近景 puff 云 + 飞机 + post + HUD + 音频。**

- **海面整体删除**：`src/sea/`（waves / lod / bands / surface-material / detail-grain / foam /
  depth-hooks 及全部单测）、`src/sun-road.ts`、`SEA_PALETTE`、`artifacts/sea-audit/`、
  两份 sea 归档、7 份海面计划/设计与 4 份海面评审
- **穹顶云残留删除**：`horizon.ts` 里的 `CLOUD_HAZE` / `cloudHaze` / `domeCloudHaze` /
  `horizonHaze`，`palettes.ts` 的 `CLOUD_PALETTE`，`artifacts/archive/dome-cloud-era/`，
  穹顶时代的技术说明与评审
- **搬走的两个值**（不是删，是换主人）：
  - `SEA_PALETTE.foam` → `palettes.ts` 的 `WAKE_FOAM`（`feel.ts` 的掠海浪花用）
  - `CLOUD_HAZE` 的 `NEAR/FAR/MAX` → `puff-cloud.ts` 的 `PUFF_HAZE`（近景云自己的空气透视）
- **活下来的云是唯一的云**：`puff-cloud.ts` / `puff-field.ts` / `puff-shape.ts` /
  `in-cloud.ts`，一行没动逻辑，只是不再向穹顶借常量
- 启动条现在读 `sky + puffs`（云建不起来时 `sky only`）

闸门在本次删除后复跑通过：`tsc --noEmit` exit 0 · `vitest run` 全绿 · `smoke ok`。

拆除后（2026-11-06）的模块盘 —— **历史，海面已回归，勿对照它改代码**：

```
src/world.ts        世界总装（只装近景云）+ FrameGovernor
src/far-field.ts    天穹壳跟相机 + 近景云环面回收（三路 tow 只剩这一路）
src/horizon.ts      天穹辉光/日盘的纯函数参考（海雾与云穹顶雾已删）
src/palettes.ts     色彩单源：天穹 / 机库涂装 / 浪花色
src/puff-cloud.ts   近景云材质与装配（含自带的 PUFF_HAZE）
```

**当时的下一步**（已完成）：海和云的重做从零开始。云的设计种子仍是
`plans/2026-11-02-puff-cluster-cloud.md` 与 `specs/2026-11-02-puff-cluster-cloud-design.md`。

---

## 1. 设计文档（specs/）

| 文档 | 状态 | 一句话 |
| --- | --- | --- |
| [`2026-11-02-puff-cluster-cloud-design.md`](specs/2026-11-02-puff-cluster-cloud-design.md) | **LIVE** | 近景云的球簇做法。云现在是活的，这份仍然有效，也是下一轮云重做的起点 |
| [`2026-11-03-puff-shell-fusion-design.md`](specs/2026-11-03-puff-shell-fusion-design.md) | **PARKED** | 把「球簇」融成「整体贝壳」以消掉球缝。设计与探针脚本齐全（已归档），代码未动 |
| [`2026-11-09-dome-cloud-volumetric-design.md`](specs/2026-11-09-dome-cloud-volumetric-design.md) | **已取代（2026-11-13）** | 穹顶云体积化 P1 的设计稿：slab + 盒壁几何、Beer-Lambert + HG + powder、三层密度。写作时与代码一致；实施顺序见 §2 的 11-09 计划行。**已随穹顶云删除归档 HISTORY（2026-11-13）**：dome 模块已按 [云层收敛设计](specs/2026-11-13-cloud-layer-reduction-design.md) 整体删除（见其 §10），只用来查「当初为什么这么做」 |
| [`2026-11-10-dome-cloud-p15-p2-design.md`](specs/2026-11-10-dome-cloud-p15-p2-design.md) | **已取代（2026-11-13）** | P1.5 质感 + P2 soft/flat 双 look 的设计稿。门 4 判据已按 round3 改为「受光/背光双峰分离，不规定极性」；「暗底」属风格化，见 §6 开口项 R18。**已随穹顶云删除归档 HISTORY（2026-11-13）**：dome 模块已按 [云层收敛设计](specs/2026-11-13-cloud-layer-reduction-design.md) 整体删除（见其 §10），只用来查「当初为什么这么做」 |
| [`2026-11-10-flight-feel-improvement-design.md`](specs/2026-11-10-flight-feel-improvement-design.md) | **LIVE（已落地 2026-11-11；主观体感未签收）** | 飞行手感 v1.1：pushover 顶点改出／海垫钳制／云内碎抖／3D 风絮／失速预告／海面四层粒子／桨反馈／舒适开关／云门／G 黑边／低档裁剪。提交 `696f518..113861a`，拆账与 §6 映射见文内 §8。**验收只有无头模拟**：§6 勾 5 条、留 3 条（白雾贴边、巡航速度感、低档真机帧率） |
| [`2026-11-12-toon-look-toggle-design.md`](specs/2026-11-12-toon-look-toggle-design.md) | **LIVE（期 1 已落地 2026-11-13；期 2 未动）** | 三渲二 Look 总闸（海+天+云整体，主人已拍板）：`uToon` 总闸、`skyColorTsl` 出口档位化（双镜像同步，海天铁律不破）、dome 光照量化、hue-shifted 调色层走 `applyToonLook` 载体（D1 定案，非 setTrackPatch——整字段替换会短路轨道插值，修订注记见文内 T4）。默认 0 逐位不变；描边/rim 一期不做。亮度档位 6 档已生效（主人 2026-11-12 确认）。期 1 六门收口见 §2 同日 phase1 行（两项抓帧发现：夜档暗锚**仍在账**；dome 阈值标定**已随穹顶删除作废** 2026-11-13） |
| [`2026-11-13-cloud-layer-reduction-design.md`](specs/2026-11-13-cloud-layer-reduction-design.md) | **已落地（2026-11-13，9 Task 全绿）** | 云层收敛 5→2 的设计稿：背景层（bg-cloud，恒距环 1300–1700 m、y 带 60–650 m world-fixed、每朝向 bin 8–14 团封顶 14）+ 穿云层（puff 三壳 + 近场淡出），dome 体积链整体删除。§6 保留 `?tod=12` 只关 bg 的隔离验证与 `VEIL_INNER` 0.96→0.93 兜底修法（实测**均未触发**：硬边随 dome 删除消失、白纱进云无硬切断层）；§7 留给 builder 的决策全部按最小改造执行（新写 `bg-cloud.ts`、puff 25 朵不动、背景层不吃 haze）；§10 文档关系随 Task 8 收口（dome 三份设计/计划行已标「随穹顶云删除归档」） |
| [`2026-11-13-painted-valley-style-alignment.md`](specs/2026-11-13-painted-valley-style-alignment.md) | **LIVE（对齐研究，2026-11-13；非任务计划）** | 第三方参考仓 `painted-valley`（`G:\DSHProject\refs\painted-valley`，MIT 代码 + CC0 美术）的逐层拆解与本仓对照。**核心结论**：它是「少色数（2–3 平涂 + 仅一条硬边）+ 笔触重采样 + 静态物一次烘焙」，不是后处理滤镜；我们目前只有 4 档等距量化（L* 步长 7.3/7.6/7.4），它是不等距 8.8/18.4/16.6。给出 P0–P5 分期（puff 2+1、dome 6 带→2 带、远海接管、陆地 B3 改写、Kuwahara/ink）、四道验收闸门与 kill 条件、8 条反面清单、参考仓文件索引。**每期开工前另出 fail-first 任务计划**。**2026-11-13 更新**：P2（dome 6 带→2 带，§5.2）已由 [云层收敛设计](specs/2026-11-13-cloud-layer-reduction-design.md) 取代（dome 已删，§5.2 已标作废）；P1 与云的视觉语言仍以 §5.1 为准 |
| [`2026-11-17-alignment-status-handoff.md`](specs/2026-11-17-alignment-status-handoff.md) | **HISTORY（交接书）** | 「云 / 海 / 陆地 对齐现状」交接书：给接手者一份当前进度与已知偏差的盘点。跨会话接手先读它，再读当天计划 |
| [`2026-11-17-look-investigation-sea-puff-bgcloud.md`](specs/2026-11-17-look-investigation-sea-puff-bgcloud.md) | **HISTORY（调查报告）** | 三件套视觉调查：海面 / puff 近云 / bg-cloud 大理石纹三处观感问题的归因记录，与 11-16 诊断卡、11-17 海面绘画计划同期 |
| [`2026-11-25-far-tree-transparent-sort-contract-design.md`](specs/2026-11-25-far-tree-transparent-sort-contract-design.md) | **LIVE（契约设计）** | 透明排序契约：把 `renderOrder` 升级为具名图层，并让远树批次拥有真实位置。是 11-24 远树穿透 puff 云根因报告的落地设计（对应 `VIEW_LAYER.FAR_TREE = -960` 那一族改动） |
| [`2026-11-28-memory-fragment-gameplay-design.md`](specs/2026-11-28-memory-fragment-gameplay-design.md) | **LIVE（玩法 2026-12-01 定稿）** | 《记忆碎片》玩法设计：三幕天色、记忆碎片与纪念卡、收集册、纸鸟群；2026-11-29 定了一局时长与滑杆、被碰到时东西怎么散。故事另立大纲（下条），**入口未定** |
| [`2026-11-28-memory-fragment-story-outline.md`](specs/2026-11-28-memory-fragment-story-outline.md) | **HISTORY（第四稿，已被 v5 取代）** | 《记忆碎片》故事大纲第四稿（2026-12-02 按批注修正年代、照片归属、手机与信封情节）。**当前定稿是 `work/drafts/story-outline-v5.md`**（[AGENTS.md](../../AGENTS.md) 口径），本文件只作历史；玩法联动见上条 |

`specs/assets/ref-0{1,2,3}-*.png` 是全部美术对齐的**参考真身**，任何配色/造型争议以它们为准。别删。

---

## 2. 计划（plans/）

| 文档 | 状态 | 一句话 |
| --- | --- | --- |
| [`2026-11-06-stylized-fft-ocean.md`](plans/2026-11-06-stylized-fft-ocean.md) | **已执行（2026-11-07，12/12 Task）** | 海面重建的实施计划：世界取模 FFT 场 + 同心方环 + 四档平涂，WebGPU-only。QA 量测项（bloom 峰值表、两档太阳路 99 分位、debug 覆盖率反解、目检）推迟到浏览器 QA pass |
| [`2026-11-07-in-cloud-volumetric-pass.md`](plans/2026-11-07-in-cloud-volumetric-pass.md) | **已执行（2026-11-07，6 Task）** | 穿云体积感：现场瓣近距淡出从「3–12 m 归零」改软曲线（1.2–10 m、下限 0.3）+ 相机锚定兜底瓣 + DOM 白纱封顶降到 0.45 并按视线-太阳夹角混色。验收回写在 [`reviews/2026-11-07-frame-composition-review.md`](reviews/2026-11-07-frame-composition-review.md) §五 |
| [`2026-11-07-sun-road-sparkle-anti-solar.md`](plans/2026-11-07-sun-road-sparkle-anti-solar.md) | **已执行（2026-11-07，v2 重写后 4 Task + round-2 验收帧）** | 太阳路 knee 预算（ROAD_CEILING≈0.757）+ GLINT_COS_THRESHOLD 斜率阈值闪光 + 背阳天空端压暗（AWAY_GAIN 0.75 / #5a3f60）+ 海面反射剔盘去重。v1 被 [`reviews/2026-11-07-sun-road-plan-review.md`](reviews/2026-11-07-sun-road-plan-review.md) 否决后重写（复审 §5 全吸收）；复审建议的天空值 0.55/#7f4f7e 经复算弃用。提交 48cdc06/d3e34a0/af462eb/ffcd7eb + 补丁 a665325/87ac421 |
| [`2026-11-08-day-night-sky.md`](plans/2026-11-08-day-night-sky.md) | **LIVE（待执行）** | 昼夜天空第一步（黄昏↔夜）：调色板轨道 × Preetham 比率能量场混合模型，参考档恒等，海霾/云/灯随轨道联动，星点层，夜档 bloom 预算。计划评审 [`reviews/2026-11-08-day-night-sky-plan-review.md`](reviews/2026-11-08-day-night-sky-plan-review.md)（12 处发现 + 元核查勘误）已全部修入 |
| [`2026-11-08-sea-nearfield-octave.md`](plans/2026-11-08-sea-nearfield-octave.md) | **LIVE（待执行；约束 1 钉死在昼夜计划 Task 1–8 全验收之后）** | C1 补 4–27.5 m 细带八度（11-07 海浪尺度审查 P1「近场波形消失」的修复）：子带逐位不动、细带独立归一逐格相加、顶点位移 32 m 低通；`?sea=nochop` A/B 钩子顺带补上 60 m 环缝证据链缺的 c1Gate A/B 工具 |
| [`2026-11-09-debug-color-panel.md`](plans/2026-11-09-debug-color-panel.md) | **已执行（2026-11-11，3 Task）** | 调色 Debug 面板（`?debug=color`）：qa 层轨道补丁／haze 锁／端点／chop 门／复现导出 + 悬浮面板（裸 DOM，动态 import）。默认路径逐位不变（同会话 A/B 字节级证实）；面板动作↔复现命令对照表与整体验收 ①④ 实测记录见计划进度段 |
| [`2026-11-09-dome-cloud-volumetric.md`](plans/2026-11-09-dome-cloud-volumetric.md) | **已执行（2026-11-11，Task 1–9）** | 穹顶云体积化 P1：slab+盒壁几何／分层漂移步长／Beer-Lambert+HG+powder 光照／三层密度体积／`?dome=0` 开关／装配／world 接线／性能仪器／验收。外部复审 7 处问题已修入计划。**成果已随 dome 模块删除而失效（2026-11-13）**：dome 已按 [云层收敛设计](specs/2026-11-13-cloud-layer-reduction-design.md) 整体删除，本计划归档 HISTORY，只作执行记录查证 |
| [`2026-11-10-dome-cloud-p15-p2-horizon.md`](plans/2026-11-10-dome-cloud-p15-p2-horizon.md) | **已执行（2026-11-11，Task 0.5–9）** | P1.5 质感（雾洗/octave/cloudlook/shape/march/profile）＋ P2 soft/flat 双 look ＋地平线 patch＋DOF 远端钳制＋16 帧验收矩阵。提交 `ae44ce7..1e97a05`；评审 `artifacts/dome-audit/2026-11-10-dome-cloud-p15-p2-review.md`；遗留 R18（暗底视觉语言待 ref-01）。**成果已随 dome 模块删除而失效（2026-11-13）**：dome 已按 [云层收敛设计](specs/2026-11-13-cloud-layer-reduction-design.md) 整体删除，本计划归档 HISTORY；其遗留 R18 已作废（见本文件 §6） |
| [`2026-11-11-audit-repair-list.md`](plans/2026-11-11-audit-repair-list.md) | **执行中（Phase 0 + Phase 1 完成 2026-11-12；Phase 2 待开）** | 三份"已完成"文档的审计修复总账：5 条 P0 阻塞（`FLT-01` GLB 螺旋桨空转／`FLT-02` 低档裁剪未接自动路径／`FLT-03` 失速预告分流／`DOME-01` horizon 未验收／`DOME-02` 门 1/2/5 换判据）＋ P1/P2 清单。**Phase 1 四条已关闭**（`DOME-01` 判据经主人接受改为三条合判，收口记录见 §1 末）。**每条动工前须扩成带 fail-first 测试的任务计划**，不是可直接照做的 step-level 计划 |
| [`2026-11-12-repair-phase1.md`](plans/2026-11-12-repair-phase1.md) | **已完成（四条 P0 全部关闭 2026-11-12；DOME-01 判据经主人接受）** | 修复清单四条 P0 的实施计划：FLT-01 螺旋桨兜底 pivot ✅（`e59728f`，浏览器门 3.91× PASS）/ FLT-02 自动低档接线 ✅（`4075e76`）/ FLT-03 失速预警/事件双态 ✅（`5898433`，ego 真机三帧 PASS）/ DOME-01 horizon：`d84a9fc` 的 gate FAIL **作废**（Step 9 证伪七处缺陷：rect 偏 69px、deck +11.8 抵消 patch −6.59、探针带掺 HUD、7/8 团在视野外、地平线锁错 100px）。Step 10 修体量：方位 40°→20°、数量 3–8→5–9、`MAX_PATCHES` 派生，9/9 团全在屏；Step 11 对比度一刀：`PATCH_SILHOUETTE_DARKEN=0.5` 只压背光侧（9 团 lit01 全≈0），同批次干净 A/B 行均值 2.297→4.003、p99 15.28→21.27、max 22.85→30.29（666 用例绿）。**判据已接受**：legacy row-mean>20 不可达，改为行均值≥2.5 / p99≥15 / 覆盖≥4% 三条合判（能区分控制组与压暗组）。证据 `p15-horizon-gate-v3/v4/v6.json` |
| [`2026-11-12-day-night-planB.md`](plans/2026-11-12-day-night-planB.md) | **执行中（期 1 已收口 2026-11-13；期 2 未开工）** | 昼夜轮转 + 月亮方案 B 分期计划：期 1 轨道补档+月盘（=方案 A，M）→ 期 2 时间轴（S–M）→ 期 3 月光/月相（M）。含 R1–R8 已定案技术决定、调色派生策略与跨期验收门；每期开工前另出任务级 fail-first 计划。**3 条已拍板（2026-11-12）**：R8 夜归零 ✓ / 默认 todSpeed=0（慢转 opt-in）✓ / 月光路碎闪 ✓。2026-11-12 审核修正 R2 缺省 t0（17.5→17.59 反解值）；B2/B3 已由期 1 计划吸收（B2 = Task 3 静态映射；B3 登记在期 1 计划「跨期注意」） |
| [`2026-11-13-day-night-planB-phase1.md`](plans/2026-11-13-day-night-planB-phase1.md) | **已执行（2026-11-13，6 Task 全绿；Task 6 Step 4 文档债于当日补齐）** | planB 期 1 任务级 fail-first 计划（6 Task）：tod 纯函数+解析器（**AZ_OFFSET≈−71.76° 反解推导写死在 Interfaces，防拿 12.09 当偏移**）→ bloom 网格扩 65°（钳位基线行）→ 静态 tod 接线（?sun= 胜 ?tod=、frozen 安全）→ KEYS +15/30/45/65°（R4 派生+人工 12 色）→ 月盘（uMoonDir 反相、日侧不可见）→ 采集矩阵+五项目检+INDEX.md:101 过期标注收口。B3 登记在「跨期注意」归期 3。**收口实测**：`tsc --noEmit` 0 · `vitest run` 68 文件 / 749 用例全绿；帧证据 `artifacts/daynight/matrix/`（tod ∈ {6,9,12,15,17.5,20,23} + `?tod=12` on/off，sidecar 全）。**两项 CONDITIONAL PASS 已记账**：① 夜海偏亮——走 −8 亮海先例，机理为 B3 已记录的 `main.ts:331` `lightEl = Math.max(el, 2)` 钳制、深夜档超设计域，**承接期 3**；② 人工 12 色——向阳帧与 Task 4 键一致，反日 navy 属 R1 方位设计行为，yaw 向阳复拍为非门 follow-up |
| [`2026-11-12-toon-look-toggle-phase1.md`](plans/2026-11-12-toon-look-toggle-phase1.md) | **已执行（2026-11-13，7 Task + 计划裁定 docs 修订；六门收口同批）** | 三渲二 Look 期 1 任务级 fail-first 计划（7 Task）：基准帧 → uToon 三件套 → 天海出口档位化（双镜像，JS 先行）→ dome 量化（三条 pin）→ `applyToonLook` 调色层 → bloom toon 行 + banding 留痕 → 六门收口。定案 D1/D2/D3 已随定稿生效（D1 批准留痕在设计稿 T4 注记 + 计划定案段）；DOME-01 收口后复核修正量具引用与 cloudBands 四层影响面（36b86fe）；6 档已生效；同会话成对 A/B 协议钉入计划（528a350，Task 1 裁定）。**提交** `0be8720`/`f523c49`/`2dc1c5d`/`cab7bc6`/`322f6c8`/`bd5d697`/`a5df4b0`/`05cd8d8` + 本收口提交。**六门**：G1 默认逐位（同会话成对三机位 BYTE-IDENTICAL + run 内稳定性门；跨会话辅证 toon0 sha 链与 Task 4 时代逐字节同）/ G3 镜像 pin / G4 参考档恒等三 describe 字节级未动 + 全量 65 文件 693 用例绿 / G5 toon 行峰值全落锚 max 0.75<0.82 / G6 repro URL+console 双通道夜档字面量太阳字节级重放——全绿。G2 天（ref 6 档 / 海平线 4 档）/ 海（7/9/6）/ 过渡帧 0.5（7 档）/ 接缝（翻转 control 已有、toon 未引入且 excess 6.95→5.23）绿。**两项发现待拍板**（证据 `artifacts/toon-audit/ab-evidence-task6/`）：①夜档天区 clean window 仅 2 档（<3，暗锚坍缩——T4 影子锚 0.44× 传播的抓帧复评输入；夜档目检结构成立不破相，整体偏暗；锚重选走标定流程）②dome 四件套 tierStructure 阈值（Task 3 定：3× 梯度 / step≥15）在 Task 4 调色层合成后的最终帧上 ref/horizon 不再命中（control 中位数跨会话逐位不变、toon1 减半）——**该条已于 2026-11-13 随穹顶删除作废**：阈值与其量具随 `dome-cloud.ts` 一并消失，不需要重标；若将来重做体积云再按新管线重立。**环境契约**：采集 Chrome 须带 `--disable-features=CalculateNativeWinOcclusion` 启动（原生遮挡检测在本桌面会卡死 hidden，rAF 停摆、抓帧挂起），配方 `artifacts/toon-audit/task6-scratch/launch-chrome2.ps1` |
| [`2026-11-12-render-perf-pass1.md`](plans/2026-11-12-render-perf-pass1.md) | **执行中（P1 任务级计划已出 2026-11-13，见同日 p1-measure 行）** | 渲染性能初步优化：固化 2026-11-12 实测口径与瓶颈排序。**关键数据**：high 档 p50 20.8 ms / **p95 27.9**（≈48 fps，vsync 3:2 节拍）；关 puff 云 p95→14.1（**掉帧元凶**）、关后处理→20.6、关海/穹顶→p50 13.9（地板）。**口径纪律**：焦点+档位双断言（失焦节流 rAF、governor 自动降档会污染段）、13.9 ms 是 vsync 地板不能当收益、p50/p95 双口径（常态分散 / 尾部元凶单一）、画面不许退化。方向排序 P1 puff overdraw → P2 后处理 → P3 海面片元（**不是远端**）→ P4 纹理内存（**有量具前置门**：memory 字段仓内不存在，dsh 外部诊断口径未入库）。2026-11-12 审核七处已修入（结论 3 双口径、§1.1 补钩子清单 + Chrome `[::1]` 写法、P4 前置门 + 删幻影天空 LUT） |
| [`2026-11-13-render-perf-p1-measure.md`](plans/2026-11-13-render-perf-p1-measure.md) | **待执行（已出计划 2026-11-13）** | 性能 P1（puff overdraw）量测先行任务计划（3 Task，**零 src 改动**）：绘制形态静态盘点（含 ?puff=0 级联语义核实）→ 运行时量测（`?puff=0` 差分覆盖率 + overdraw 估 + 距离分带计数，非 puff 区全等先验）→ 手段选择门（候选表按数据填判 + 优化计划大纲）。优化实施另出任务计划 |
| [`2026-11-14-bg-cumulus-baked-raymarch.md`](plans/2026-11-14-bg-cumulus-baked-raymarch.md) | **已执行（2026-11-14 全天收口，提交链 `0e9e12c..6dc9dab`；708 绿 + tsc 0、真机 60 fps；原列的 Task 6/7 GPU 补跑当日已齐）** | 背景远云整体替换：旧 8–14 块软边矩形面片环（主人 2026-11-14 目检裁定「太小太密、billboard 太假」）→ painted-valley 式 cubemap 烘焙 raymarch 积云（球堆 SDF + billow 3D 噪声 + 画师硬边上色，7–9 朵宽 1.5–9 km）。**取代主 spec §7 反面清单第 2/3 条对本层的适用**（穿云归 puff 承担；重烘禁令由限速条带追平承接）。太阳/月亮移动联动：cloudBands/cloudHaze 五色映射 + 反相位月光方向混合；限速 1–8 条带/帧、静止停烘、40 条带 ≤8 帧收敛。Task 0 spike 实证：CubeRT 逐面/sampler3D/Loop-Var 可行，rt.scissor/renderer.scissor/viewport 三条硬件裁剪路径被 WebGPU 后端忽略 → 条带烘焙用 shader 侧 Discard 掩码 + autoClear=false。旧 bg-cloud.ts/bg-cloud.test.ts 已删（主人点名 billboard 层退场）。**执行终局（2026-11-15 记账）**：晚间主人报「看不到云」后逐层取证，六处静默失败全修（天空侧采样恒黑 / 面→方向分支链 ±Z 不赋值 / 立方图 t 轴与采样约定相反 / 不透明烘焙强制 alpha=1 / march 起点越界 / `setCloudPalette`→`setLight` 拼写），另补相机锚定重烘 `REBAKE_METRES=250` 与烘焙视口 save/restore；**遗留三项**（布局角宽/仰角/步长美术收口、p50/p95 双口径正式门、飞行目检三项目）由下行 visibility 计划接走。**勘误（2026-11-15）**：Task 6b「AMD RX 5700」归因系执行 agent 误记——本机单卡 NVIDIA RTX 3060，编译挂起 >25 s 实测发生在 3060 上；测量值成立、9×16 预算保留，代码注释与本计划尾注已更正 |
| [`2026-11-14-bg-cumulus-visibility-and-variants.md`](plans/2026-11-14-bg-cumulus-visibility-and-variants.md) | **执行中（2026-11-15 深夜暂停于 Task 4 后，主人指令 checkpoint + 停机；Task 1–4 + 裁定插入的 Task 3.5 全部审查通过；Task 5–7 待续）** | 让烘焙积云在真实视野里成立（出生可见/方位角宽与布局一致/无泛白/散落变体有层级）的 SDD 执行：Task 1 测量台（`src/cloud-metrics.ts` 纯函数 + `scripts/cloud-probe.mjs` CDP 探针——钉视口/藏 HUD/真步进抓帧/frameP50+P95）；Task 2 标定台（`?bgforce=single` 五参透传，镜像取证锚测量系）；Task 3 方位/仰角对齐（`bakeFaceDirection`/`FACE_AXIS` 单源表 + 采样侧 x 取反预补偿 + recentre `.y→.z` 笔误 + `layoutAzToXz` 镜像归位；az ±2° 闸由 3.5 实测满足 91.85/err 1.85°）；**Task 3.5（裁定插入）** puff 数据路径纹理化 + `.toVar()` 快照——终结「每朵云只有一个球」的先存缺陷，**真因改判：WGSL LoopNode 循环变量名遮蔽**（每层恒名 `i`，外层片段内联进内层体解析到内层计数器；非 uniformArray 索引问题；`three.webgpu.js:19683/19710/19797` 逐点证实）；Task 4 软边 alpha 收进包围球（`veilAlpha` + `inside` any-pass；基线即 0，结构护栏零行为回归）。**三起前提/归因证伪已平反**：单球缺陷先存（6dc9dab 起）、「泛白=软边泄漏」实为抓帧对逐帧渲染差、「AMD RX 5700」系误记——计划书内已留执行勘误。**恢复点与遗留裁决**：①Task 5 派工先加固探针差分协议（on-on/off-off 双参照钉噪声地板）；②Task 6 带 perf 子步（真实体积 march 后 live p50 17.8→32.3 ms，与 Task 7 门 frameP50Ms ≤ 16.7 冲突——优化或带数字重锚交主人拍板）；③SDD 账本 `.superpowers/sdd/2026-11-14-bg-cumulus-visibility-and-variants/progress.md`（git-ignored）存全部裁定与 deferred minors。**提交链** `3eca1ed..5677781`（3eca1ed 勘误基线 → T1 `647254a` → T2 `ba032c6` → T3 `de0a9c6`/`479b16b` → T3.5 `530da55` → T4 `5677781`） |
| [`2026-11-13-cloud-layer-reduction.md`](plans/2026-11-13-cloud-layer-reduction.md) | **已执行（2026-11-13，9 Task 全绿）** | 云层收敛 5→2 的任务级 fail-first 计划：sunColorFor 搬家 → bg-cloud 自持改名+带常量 → 背景环散布（bin 8–14）→ `?bg=0` 杠杆（`?dome=` 别名）→ dome 链删除 → 三壳细化 → 近场淡出 `PUFF_FADE_NEAR=3.5` → 文档关系收口 → 采集矩阵+七门验收。**提交** `861fcf6`/`fb9e9fb`/`97f83b0`/`4d3de6c`/`6ba2a29`/`6759532`/`257f40f`/`45662f1` + 收口提交。**收口实测**：`tsc --noEmit` 0 · `vitest run` 65 文件 / 696 用例全绿；帧证据 `artifacts/cloud-layers/matrix/`（tod 4 档 × {本档, `?puff=0`, `?bg=0`} 12 帧 + 360° **真飞行**扫掠 16 帧——CDP 拖拽注入舵量真转弯，静态转相机绕过 bin 滑窗的两次失败协议留痕在 capture.mjs 头注 + sidecar + task-9-report；alt 两高度 + 穿云拦截 50 帧）+ perf 三段（high 档 p50 17.6 / **p95 18.2** ≤ 27.9 基线，焦点+档位双断言段前段后全过；三配置同钉 ~17.6 ms 合成器节拍，`renderer.info` 在 Chrome/WebGPU 下不分场景——归一量具缺口记给同日 p1-measure 行）。**七门全 PASS**：任意朝向若干团不连成片 / 穿云三件套（峰值白纱 0.45=WHITEOUT_MAX 满值、飞机可见、瓣层有厚度）/ `?tod=12` 硬边消失且 `?tod=12&bg=0` 隔离帧归因干净 / 白纱进云无硬切断层（`VEIL_INNER` 兜底未动）/ 高低 alt 仍见团 / 反目标不空 / perf 达标。**遗留**：65° 地平线绿带属 INDEX §6「65° 档超域两症」(a)（seaHazeEndpoints 串色），不在本计划范围 |
| [`2026-11-13-painted-valley-look-master.md`](plans/2026-11-13-painted-valley-look-master.md) | **LIVE（总案，2026-11-13；未开工）** | 风格化改造**总案**（umbrella，非任务计划）：对标 [painted-valley 对齐研究](specs/2026-11-13-painted-valley-style-alignment.md)。只定顺序/隔离/闸门/回退，不写实现。依赖图 `P0 量尺 → P1 puff → P2 dome → P5 收尾`，`P3 海`并行，`P4 陆地`独立仓。**Task 0 是隔离与基线**（当前工作树脏：9 文件 +290/−19 未提交，必须先 checkpoint 再开分支/worktree，否则「退回去」会连 WIP 一起退）。P1 = 最小可证伪实验（一文件、零新增采样），不过则中止全案。每期开工前另出 fail-first 任务计划；每期收尾打 `look-P<n>` tag（回滚单位是 commit+tag，不是分支）。**2026-11-13 更新**：依赖图中的 P2（dome）已由 [云层收敛设计](specs/2026-11-13-cloud-layer-reduction-design.md) 作废——dome 模块已删，见该设计 §10 |
| [`2026-11-02-puff-cluster-cloud.md`](plans/2026-11-02-puff-cluster-cloud.md) | **LIVE** | 云簇重做，已落地，仍在被引用；云重做从这里读起 |
| [`2026-10-31-capture-protocol.md`](plans/2026-10-31-capture-protocol.md) | **LIVE** | 抓帧契约：四态机位、冻结帧、复现门。这个机位定义现在还在用 |
| [`2026-10-31-sky-technical-note.md`](plans/2026-10-31-sky-technical-note.md) | **LIVE** | 天穹的实际算法说明。天穹没被删，这份仍然对；**背阳端的现值看文末附录 A**（10-31 正文的 `AWAY_*` 已过期） |
| [`2026-11-05-land-flight-0-to-1.md`](plans/2026-11-05-land-flight-0-to-1.md) | **LIVE（路线图，非任务计划）** | 陆地飞行场景 0→1 的**阶段级** roadmap（2026-11-05 定调「先海后陆、上下两卷」）。行动仓是 `G:\DSHProject\ThreeJSInspire-reconstruct`，本仓只作 A/B 像素对照；每个里程碑开工前另出任务级计划。⚠ 它引用的 `reviews/2026-11-02-tonemap-hull-resolution.md` 在本分支不存在，取原文用 `git show master:docs/superpowers/reviews/2026-11-02-tonemap-hull-resolution.md` |
| [`2026-11-03-puff-shell-fusion.md`](plans/2026-11-03-puff-shell-fusion.md) | **PARKED** | 上面那份 shell 设计对应的实施计划。脚本与曲线数据在 `artifacts/archive/puff-shell-fusion/` |
| [`2026-11-06-0to1-rebuild.md`](plans/2026-11-06-0to1-rebuild.md) | **DRAFT** | 另一条思路：复制出一个干净的 `0to1` 新仓库再清理。本次改走「同仓库新分支」，本文件仅作方案留档，**不要照它执行** |
| [`2026-10-30-puff-scatter.md`](plans/2026-10-30-puff-scatter.md) | SUPERSEDED | 云散布初版，被 cluster-cloud 重做取代 |
| [`2026-10-31-ref-gap-audit.md`](plans/2026-10-31-ref-gap-audit.md) | SUPERSEDED | 参考图差距审计。量法仍有效，结论针对已删的实现 |
| [`2026-10-31-scorecard-gaps-technical-note.md`](plans/2026-10-31-scorecard-gaps-technical-note.md) | SUPERSEDED | AAA 图形评分卡的四项自动指标。**量法可复用**，分数针对旧实现 |
| [`2026-10-29-phaseB-nine-improvements.md`](plans/2026-10-29-phaseB-nine-improvements.md) | HISTORY | Phase B 九项改进 |
| [`2026-10-29-porco-sunset-dogfight.md`](plans/2026-10-29-porco-sunset-dogfight.md) | HISTORY | 最初总计划。约束章节（竖屏、缺资源降级）至今有效 |
| [`2026-11-02-sea-shape-displacement.md`](plans/2026-11-02-sea-shape-displacement.md) | SUPERSEDED（未执行） | 把海面从「纯高度场」升级成「带水平位移的可形变表面」（浪尖前倾 / 锐化 / 可折叠，Jacobian + 移动端档位）。海面后来按 11-06 stylized-fft-ocean 路线重建，本方案未采用，只留思路 |
| [`2026-11-09-debug-color-ui-research.md`](plans/2026-11-09-debug-color-ui-research.md) | HISTORY（调研输入） | 调色 Debug UI 的参数清单调研（dayStops / nightStops / nightWeight / awayColor / awayGain / awayHeight / glowPow / glowGain / sunTint / disc）。是 `?debug=color` 面板的输入材料，不是设计稿 |
| [`2026-11-13-land-b2-single-patch.md`](plans/2026-11-13-land-b2-single-patch.md) | 已执行（实验体） | 陆地 B2：单块 512 m 实验体（导出面 + 接缝零），用来标定岛块尺度与拼接 |
| [`2026-11-16-bg-cumulus-marble-diagnosis.md`](plans/2026-11-16-bg-cumulus-marble-diagnosis.md) | HISTORY（诊断卡） | 背景积云大理石纹的归因排查卡：先立归因假设与判据，交由同日的 c3-puff 执行文档收口 |
| [`2026-11-16-bg-cumulus-marble-c3-puff.md`](plans/2026-11-16-bg-cumulus-marble-c3-puff.md) | 已执行 | 大理石纹终修：C3 噪声配比 + puff 特征放大（修订 v2），上条的落地 |
| [`2026-11-17-stylized-sea.md`](plans/2026-11-17-stylized-sea.md) | 已执行 | 海面风格化执行计划（分支 `new-reset`，代码审阅基线 `faf16ba`）：绘画海体的宽波底色 + 亮纹/白沫转风向波，末尾交接云阶段 |
| [`2026-11-19-visual-refinement-stages.md`](plans/2026-11-19-visual-refinement-stages.md) | 已执行（逐阶段等反馈） | 画面优化总计划：每阶段先预览、完成即停等反馈。stage1 云构图 → stage2 海面 → stage3 全天配色 → stage4 动态 → stage5 环境反射 → stage6 夜航前照灯（六阶段执行记录见 §3） |
| [`2026-11-20-procedural-islands-plan-handoff.md`](plans/2026-11-20-procedural-islands-plan-handoff.md) | 已执行（交接） | 程序化岛群实施计划 + 新会话交接书；成文时「尚未开始陆地实现」 |
| [`2026-11-22-flight-feel-clouds-and-water.md`](plans/2026-11-22-flight-feel-clouds-and-water.md) | 已实施（**真机未测**） | 群岛飞行体验优化之一：首轮 + 云型补充均已实施，桌面 WebGPU 已复核，目标手机待测 |
| [`2026-11-22-flight-visual-effects.md`](plans/2026-11-22-flight-visual-effects.md) | 已实施（**真机未测**） | 计划二：俯冲动态模糊与近水画面表现。桌面已验证 |
| [`2026-11-22-procedural-archipelago-atmosphere.md`](plans/2026-11-22-procedural-archipelago-atmosphere.md) | 已实施（**真机未测**） | 计划三：程序化群岛的光、空气与地标 |
| [`2026-11-22-procedural-islands-session-handoff.md`](plans/2026-11-22-procedural-islands-session-handoff.md) | HISTORY（交接） | 岛群与植被交接书：岛群 / 近岸倒影 / 手绘草坡已推 `new-reset`，停在「空中植被预览，用户未确认这版风格」 |
| [`2026-11-22-stylized-island-trees.md`](plans/2026-11-22-stylized-island-trees.md) | 已执行 | 低开销风格化树木：先做一棵风偏海岸阔叶树放回 110 m 正午进场航线；按「海上先认树冠与林缘高低、越岸才看分叉」分配三角面 |
| [`2026-11-23-coastal-flight-atmosphere.md`](plans/2026-11-23-coastal-flight-atmosphere.md) | 已实施 | 黄昏海湾低空飞行氛围三项（远岸 / 海面 / 翼旁），手绘群岛已启用；可按第 2/6/10 秒依次比较 |
| [`2026-11-23-low-flight-surface-interaction.md`](plans/2026-11-23-low-flight-surface-interaction.md) | 已实施（两轮） | 低空飞行与植被、沙滩、海面的交互；验收镜头为约 8 秒越岸飞行，执行报告见 §3 同名评审 |
| [`2026-11-23-selective-island-shadows.md`](plans/2026-11-23-selective-island-shadows.md) | 已实施（桌面验收） | 群岛低开销阴影：水陆机影 + 船屋墙脚阴影。**注意版权局限**：没有「只关阴影」的 URL 钩子，12-04 卡顿消融未能覆盖它 |
| [`2026-12-03-flight-feel-v2.md`](plans/2026-12-03-flight-feel-v2.md) | 已实施（默认） | 飞行手感 v2：拉起 / 俯冲有分量、松杆回平有余韵、镜头「飞机先动、镜头后跟」、修世界轴死区。**新手感是默认值**，`?feel=v1` 回退旧手感 |
| [`2026-12-03-before-noon-story-integration.md`](plans/2026-12-03-before-noon-story-integration.md) | LIVE（跨会话接续） | 《正午之前》剧情接入后续实施计划的接续入口。故事侧文本与设定在 `kb/`、`work/`，本文件只管接入游戏的那一半 |

---

## 3. 评审记录（reviews/）

57 份，**绝大多数 HISTORY**。它们是决策台账：为什么 128² 不是 256²、哪一版在哪块 GPU 上黑屏、
哪次白雾把帧糊死。写代码不需要读，**但任何「当初为什么」的问题答案都在这**。

2026-11-07 新增两份，都是「代码已改、结论待复核」的类型，**别当成已修好的验收报告**：

- [`2026-11-07-frame-composition-review.md`](reviews/2026-11-07-frame-composition-review.md) ——
  太阳光路黑洞的二分取证（9 组结构性删除实验，定案为「色带 mix 链 + 大数值加法」的通道湮灭），
  以及重写后的光路 knee / 背阳天空验收回写（§六，含 Round 1→2 的实测表）。**跨三个时点，
  顶部有时效分层表**：§一 的 P1–P5 与 §二 的定案都跑在已被替换的旧实现上（黑洞在 §四 已经消失），
  只有 §四（重写复核）与 §五/§六（体积感、光路验收）是现状。文末 §七 是 QA 入口表，
  含「`world.sea` 没有单变量关 C1 的钩子」这条已知缺口。留了「常量绿加法」tripwire：
  任何「某通道整体归零 / 出现紫斑」先跑它再怀疑调参。
- [`2026-11-07-sea-wave-scale-review.md`](reviews/2026-11-07-sea-wave-scale-review.md) ——
  海面波浪尺度的美术审核，**v2 修订版，结论「不通过（需返工）」**：2×P1（近场波形消失、
  4–32 m 八度缺位）+ 2×P2 + 1×P3。v2 自己撤回了 v1 的 20 m 环缝证据（实为 debug 等高线）、
  更正「没有透视加密」的误判，并把坡度论证降级为脚注。**判据 3（60 m 直线做 `c1Gate` 几何
  A/B）目前跑不了**——`c1Gate` 没有公开写入钩子，`setQuality(false)` 会连带改 `tierGain`
  并停 C1 派发（详见文内备注）。翼展有 9.8 / 10.9 / 11.4 m 三套口径，比值按区间读。
  v1 原件备份在 `artifacts/sea-review/report-backup-2026-11-07-orig.md`。

2026-11-08 新增四份：

- [`2026-11-07-sun-road-plan-review.md`](reviews/2026-11-07-sun-road-plan-review.md) ——
  sun-road v1 计划的外部复审：5 处执行硬伤 + 8 项机制错配（E1–E5/M1–M8），另附可重跑量测
  `artifacts/sun-road-review/`。§5 重写方向是 v2 计划的蓝本，v1 从未被执行。
- [`2026-11-08-day-night-sky-plan-review.md`](reviews/2026-11-08-day-night-sky-plan-review.md) ——
  昼夜天空计划的独立代码对照审查（12 处发现全部修入计划）+ 元核查勘误段；海面细八度计划的
  二审落文同批。
- [`2026-11-08-sky-sun-sea-linkage-review.md`](reviews/2026-11-08-sky-sun-sea-linkage-review.md) ——
  天空盒/太阳/海面联动审查：两条坐标系错误（穹顶世界原点视线、far-field 只拖 X/Z）+
  太阳无运行时状态的架构缺口。修复已入库（`src/sun-state.ts` 等），文末留 4 条人工目检门。
- [`2026-11-08-sky-sun-sea-linkage-change-report.md`](reviews/2026-11-08-sky-sun-sea-linkage-change-report.md) ——
  上述修复的逐文件更改报告（9 个既有文件 +216/−51、4 个新文件 +562），含复查手册与 6 条风险。

2026-11-09 新增一份（**未被 git 跟踪，纯审阅汇总**）：

- [`2026-11-09-9701c7e-2f05b25-consolidated-issues.md`](reviews/2026-11-09-9701c7e-2f05b25-consolidated-issues.md) ——
  15 个提交、9701c7e→2f05b25（天空昼夜 / 海面细八度 / 太阳路跨 era）的双审阅员汇总：无 Critical，Important 5 条（TSL 天顶角上钳、能量比率除零守卫、`?sea=nochop` 与 FrameGovernor 无互斥、太阳路 PASS 跨 era 红利混杂、顶点 LOD 小数语义未验证）+ Minor 8 条 + 已确认通过项 + 遗留欠条。纯审阅结论，未改动任何代码。**文件未被 git 跟踪**。

海面与穹顶云相关的 5 份评审（`cloud-sea-sun-audit` / `four-fixes` / `sea-fbm-*` /
`sea-techart`）已在 2026-11-06 随实现一起删除 —— 它们描述的对象已经不存在，
留着的价值低于误读的成本。原始内容仍在 git 历史里：`git show a842657:docs/...`。

### 2026-11-13 → 11-24（补登，逐条）

**海与云的两条主干**
- [`2026-11-17-stylized-sea-review.md`](reviews/2026-11-17-stylized-sea-review.md) — 海面绘画候选的实现与桌面验证：宽波维持柔和底色，亮纹与白沫转到过滤后的风向波高度/坡度/曲率上。
- [`2026-11-18-bg-cloud-flight-stability.md`](reviews/2026-11-18-bg-cloud-flight-stability.md) — 背景云飞行稳定性：此前 250 m 重烘同时移动云布局与其观察者，两者保持相对关系。
- [`2026-11-18-daylight-and-time-control.md`](reviews/2026-11-18-daylight-and-time-control.md) — 昼夜与时间控制：`+ UI` 面板加 00:00–24:00 一分钟步进滑杆 + 四个 shortcut。
- [`2026-11-18-puff-distant-scatter.md`](reviews/2026-11-18-puff-distant-scatter.md) — puff 远场补云：仍在用旧遭遇门实验（每 10 秒放行一朵）。
- [`2026-11-19-bg-cloud-spatial-review.md`](reviews/2026-11-19-bg-cloud-spatial-review.md) — **背景云视差与远雾回收**：背景云从整张固定天空立方图改为有独立世界位置的远景云片；默认启用，`bgmotion=fixed` 回到旧固定模式。

**画面优化六阶段（11-19，`visual-refinement-stages` 的逐阶段记录）**
- stage1 [`cloud-composition-stage1`](reviews/2026-11-19-cloud-composition-stage1.md)（新增 16 张极远背景云卡片，复用中型云烘焙纹理）→ stage2 [`sea-refinement-stage2`](reviews/2026-11-19-sea-refinement-stage2.md) → stage3 [`scene-grade-stage3`](reviews/2026-11-19-scene-grade-stage3.md) → stage4 [`motion-style-stage4`](reviews/2026-11-19-motion-style-stage4.md) → stage5 [`cloud-reflection-stage5`](reviews/2026-11-19-cloud-reflection-stage5.md) → stage6 [`headlight-stage6`](reviews/2026-11-19-headlight-stage6.md)。stage2–6 均「实现与回归完成，等画面反馈」，**未记录最终拍板**。

**11-20 九份（云 / 海 / 相机 / 天际）**
- [`cloud-layout-video-review`](reviews/2026-11-20-cloud-layout-video-review.md) — 用户录屏反馈抽帧（`屏幕录制 2026-11-20 145730.mp4`，490×730，2.2 s）：云层排列与尺寸层次。
- [`low-flight-cloud-repairs`](reviews/2026-11-20-low-flight-cloud-repairs.md) — 低空高光、贴海尾迹与背景云斜切线；固定 17:00、60 m→7 m 逐项关闭，结论「大片浅色主要来自太阳光路」。
- [`night-reflection-cloud-scatter`](reviews/2026-11-20-night-reflection-cloud-scatter.md) — 夜间云倒影更明显但不整体提亮海面；bg-cloud / puff 避免成批跳出。
- [`offscreen-clouds-object-reflection`](reviews/2026-11-20-offscreen-clouds-object-reflection.md) — 屏幕外补云、云心遮挡与物体反射；旧版 0.9 s 放行一朵但淡入需 4 s，且未用真实相机视锥。
- [`player-experience-camera`](reviews/2026-11-20-player-experience-camera.md) — 独立 Chrome WebGPU 标签 + CDP 真实鼠标按下/拖动/松开来触发生产输入，复核俯仰相机。
- [`puff-reflection-softness`](reviews/2026-11-20-puff-reflection-softness.md) — puff 倒影像贴片、有突然出现感（用户反馈）。
- [`sea-ring-seam`](reviews/2026-11-20-sea-ring-seam.md) — 海面断续横线根因：`holeInset` 只参与位移 mip 混合，网格索引仍按原始 `inner` 挖孔，前两道交界实际相切。
- [`solar-meridian-line`](reviews/2026-11-20-solar-meridian-line.md) — 15:53 天空与水面黑色虚线（`tod=15.883333333` 复现）。
- [`upper-sky-scatter`](reviews/2026-11-20-upper-sky-scatter.md) — 开局抬头的上方云覆盖：固定远景只覆盖约 1.5–7° 低空地平线。

**11-21 岛群四阶段 + 两轮复测（`procedural-islands` 的验收链）**
- 阶段 0 [`island-baseline`](reviews/2026-11-21-island-baseline.md)（`new-reset`，起点 `431f393`）→ 阶段 1 [`single-island`](reviews/2026-11-21-single-island.md) → 阶段 2 [`island-vegetation`](reviews/2026-11-21-island-vegetation.md) → 阶段 3 [`archipelago`](reviews/2026-11-21-archipelago.md)。
- [`meadow-flight`](reviews/2026-11-21-meadow-flight.md) — 岛群草坡与树林首次绘制复测。
- [`aerial-field-shading`](reviews/2026-11-21-aerial-field-shading.md) — 110 m 越岸 A/B（同种子同机位各 160 帧，终点 (72, 110, −215.667)）。

**11-22 两份（树与卡顿的第一次交手）**
- [`baked-island-oaks`](reviews/2026-11-22-baked-island-oaks.md) — 110 m 航线上「预生成叶簇树」vs「风偏阔叶树」同起点对照。
- [`island-flight-stutter`](reviews/2026-11-22-island-flight-stutter.md) — **卡顿第一次归因**：110 m 航线首分钟 75–108 ms 长帧；已修「零步长预热」与「近景草逐块 InstancedMesh 导致管线重建 104/106 → 1」；遗留「剩余耗时未归因 + 真机未测」。

**11-23 → 11-24**
- [`cloud-clearance-and-flight`](reviews/2026-11-23-cloud-clearance-and-flight.md) — 群岛云型、云底净空与低空飞行复核（在阴影提交 `0c8b653` 上继续，360×576）。
- [`flight-clouds-water-and-atmosphere`](reviews/2026-11-23-flight-clouds-water-and-atmosphere.md) — 11-22 三份计划的执行记录。
- [`low-flight-surface-interaction`](reviews/2026-11-23-low-flight-surface-interaction.md) — 低空越岸与树冠侧飞，两轮执行报告（每 8 模拟帧采一张）。
- [`selective-island-shadows`](reviews/2026-11-23-selective-island-shadows.md) — 船屋航线水陆机影与墙脚阴影（基线 `aec9c76`，九秒并排录像）。
- [`2026-11-24-far-trees-punch-through-puff-clouds.md`](reviews/2026-11-24-far-trees-punch-through-puff-clouds.md) — **远景树穿透 puff 云根因**：不是 billboard 深度算错、也不是构图交错，`positionNode` 全量重建了位置。修法见 [`11-25 透明排序契约`](specs/2026-11-25-far-tree-transparent-sort-contract-design.md)。

### 2026-12-04 卡顿调查三份（**当前唯一入口是合并文档**）

一晚上的三分归因，读起来有先后依赖，**先读合并文档再回源报告**：

1. [`2026-12-04-archipelago-stutter-attribution.md`](reviews/2026-12-04-archipelago-stutter-attribution.md) — 性能基准侧（40 KB）：15 次运行 + 两次消融 + 冻结普查，把长帧分成「启动一次性 / GC / 周期捕获 / 位置流式」四类。**核心修正**：`?land=single` 消融证明按位置复现的尖峰不是岛块流式（去掉流式后反而更多）。
2. [`2026-12-04-island-flight-periodic-stutter-attribution.md`](reviews/2026-12-04-island-flight-periodic-stutter-attribution.md) — 技术美术侧（17 KB）：同一 URL 同页 A/B。**核心判据**：正常帧 GPU 排空 p50 = 17.3 ms 已越过 16.7 ms vsync 预算，队列常年积压 1–3 帧；hitch 帧 JS 只有 5.8–14 ms，主线程无罪。附消融矩阵九格与「`?sea=0` 不停 FFT compute」这条机制陷阱。
3. [`2026-12-04-stutter-consolidated-summary.md`](reviews/2026-12-04-stutter-consolidated-summary.md) — **合并入口（11 节）**：结论 / 复现基线 / 三分归因 / 主因排序 / 消融矩阵 / 被排除候选 / 代码侧机制 / 处置候选六条 / 判读纪律七条 / 复现命令 / 未覆盖项。要办案、要复测、要给下一个 agent 交接，只读这份。

**判读纪律（两轮调查都踩过，写在这里防复发）**：① `npm run dev` 的 Vite 只监听 `::1`，采集器用 `localhost` 会 `ERR_CONNECTION_REFUSED`，要用 `--host 127.0.0.1`；② `frameCost`/帧内计时区间必须先确认真的覆盖飞行窗口，否则全是 0；③ 一次只动一条消融，两条同开无法归因。

### 2026-12-05 → 12-08 渲染优化与复测（入口是优化方案文档）

1. [`2026-12-05-camera-rotation-full-elements-optimization-plan.md`](reviews/2026-12-05-camera-rotation-full-elements-optimization-plan.md) — **LIVE**。高分屏、持续转圈、全元素开启三个条件下的卡顿归因，以及四波优化的实施记录（§6–§9）、12-07 的复核修复与单档定案（§10）、景深分辨率的两次实测反复（§11–§14）、12-08 的实机复测与海浪隔帧取舍（§15，最新口径）。前文被后文推翻的地方很多，**读数一律以文末最新一节为准**；开头仍写着「未改动任何 src/ 产品代码」，那是 12-05 上午的状态。
2. [`2026-12-06-sea-and-tree-visual-investigation.md`](reviews/2026-12-06-sea-and-tree-visual-investigation.md) — **HISTORY**。作者反馈「优化之后海面像纯色、植物一闪一闪」的排查。结论：四波优化没有改变该机位下的任何像素，与四波前的提交逐字节相同；差异来自 camera-rig-v2 抬高了机位，以及排查期间页面被热重载到旧源码的瞬时画面。文末两条可选调整里，树的那条已由 §10 的 820–900 m 渐变带覆盖，海面那条（给近处法线起伏设下限）未做。

### 2026-10-29 → 11-10 Phase-B 期十四份（按批登记，HISTORY）

Phase-B 九项改进（Task 7–15）与渲染管线的执行/审核链：
- [`2026-10-29-phaseB-nine-improvements-review.md`](reviews/2026-10-29-phaseB-nine-improvements-review.md) — 对 [`plans/2026-10-29-phaseB-nine-improvements.md`](plans/2026-10-29-phaseB-nine-improvements.md)（423 行）的逐条评审。
- [`2026-10-29-task16-post-pipeline-review.md`](reviews/2026-10-29-task16-post-pipeline-review.md) — Task 6.5 / 6.6 / 16 rev.3 的后处理管线评审。
- [`2026-10-30-phaseB-tasks7-15-audit.md`](reviews/2026-10-30-phaseB-tasks7-15-audit.md) — `git diff 55bf796..HEAD` 式审计（11 commits）。
- [`2026-11-01-frame-acceptance-run1.md`](reviews/2026-11-01-frame-acceptance-run1.md) / [`run2`](reviews/2026-11-01-frame-acceptance-run2.md) — 帧级验收两轮，**run2 推翻了 run1 的三条结论**。
- [`2026-11-01-post-pipeline-dof-blank-frame.md`](reviews/2026-11-01-post-pipeline-dof-blank-frame.md) — `POST_HIGH` + `dof:true` 整帧均匀棕褐色，`?post=0` 正常。
- [`2026-11-01-progress-handoff.md`](reviews/2026-11-01-progress-handoff.md) — 8 个提交的推送前交接。
- [`2026-11-02-tonemap-hull-resolution.md`](reviews/2026-11-02-tonemap-hull-resolution.md) — 「海面饱和凸包矛盾」被证明是量测假象。
- [`2026-11-09-dome-cloud-p1-review.md`](reviews/2026-11-09-dome-cloud-p1-review.md) — 穹顶云 P1 达成「能渲染、能量测、可调」，视觉仍是薄纱；**随 dome 整体删除而作废**。
- [`2026-11-10-three-docs-audit.md`](reviews/2026-11-10-three-docs-audit.md) 及 [`-round2`](reviews/2026-11-10-three-docs-audit-round2.md) / [`-round3`](reviews/2026-11-10-three-docs-audit-round3.md) / [`-round3-fixes`](reviews/2026-11-10-three-docs-audit-round3-fixes.md) / [`-fixes`](reviews/2026-11-10-three-docs-audit-fixes.md) 四份 — 三份文档三轮交叉审核与修复指南。

---

## 4. 证据与工具（artifacts/）

目录分层原则：**`artifacts/` 只放证据和仪器，不放叙述**。叙述在 `docs/`。

### 活的部分

| 路径 | 内容 |
| --- | --- |
| `cloud-audit/*.py` `*.mjs` | 量测仪器：`audit.py --parity` 一张全表、`ref_gap_three.py` 三对基线、`sky_band_probe.py` 天穹分带、`scorecard_metrics.py` 评分卡四项、`puff-coverage.py` 云占比、`color_sample.py` 彩度剖面 |
| `cloud-audit/protocol/` | 抓帧契约的冻结帧 + `capture-protocol.json` + `baseline-*.json` 的 102 个钉值 |
| `cloud-audit/protocol-2026-11-01/` | 同上一次采集 + `measure.json`。puff 验收的机位来源 |
| `cloud-audit/ref/` | 参考图裁切（`centre_column.png` / `left_bank.png`），造型对齐的真身 |
| `cloud-audit/qa-shots/` | 天穹辉光与 HUD 的 A/B 帧 |
| `cloud-audit/puff-*.{json,jpg}` | 云簇预算与 hero 帧 |
| `ghibli-audit/*.py` | 参考图量测：`edge-loops.py` 轮廓弧、`solve-ramp.py` **反解 NeutralToneMapping**（屏上目标色的正解，别自己手推）、`measure-bands2.py`、`palette-span.py` |
| `sea-review/` | 海面波浪尺度审核（2026-11-07）的整包证据：18 张冻结帧（含 560×995 真 9:16 复拍）、`capture.mjs` / `motion.mjs` / `measure.py` / `details.py`、`capture*.json`（逐帧 `describe()` 与可重放 URL）、`measurements.json` / `details.json`，以及 `report-backup-2026-11-07-orig.md`（v2 修订前的原件）。量具口径注意：`row_stripes` 数的是「行均值梯度 >3 的行数」，不是可见条纹条数 |
| `sun-road-review/` | 太阳路 knee + 背阳端压暗的验收证据：`A3-r2.png` / `B3-r2.png` / `C3-fall.png` 三机位帧、`measure_bands.py`（分带 p50/p95/blown%，按地平线行切带）、`measurements-round2.json`。**带定义仍跨天际线**，复用前先看 frame-composition review §六「遗留」 |
| `dsh-setup/` | 工具链与 harness 的本地配置记录 |

> `cloud-audit/` 保留是刻意的：里面的仪器**多数与海无关**（天穹分带、评分卡、云占比、调色反解），
> 但 `protocol*/` 的冻结帧是海面时代拍的，只作历史对照 —— 新的海重做后要重新抓一套。

### 归档的部分

`artifacts/archive/` 装的是**已删实现的证据**。不删是因为「当初为什么否定它」比结论更值钱。

| 路径 | 内容 | 为什么是死的 |
| --- | --- | --- |
| `archive/puff-shell-fusion/` (8) | **PARKED 线**：`shell-probe.mjs`（半径包络可行性探针）、`shell-bench.mjs`（25 朵壳生成耗时）、`shell-plot.py`（极坐标对比图）、4 组 `shell-curve-*.json`、1 张探针图 | 不是死的，是**停的** |

海面（`sea-fft-fbm-era/`、`sea-detail-attempt/`）与穹顶云（`dome-cloud-era/`）的证据帧
已于 2026-11-06 一并删除；需要时从 `git show a842657:artifacts/...` 取。

### 不在库里（本地临时）

`artifacts/cloud-audit/live/` 被 `.gitignore` 排除，是现场抓帧的暂存区。
某些早期数字只在它里面可复核，删了就真没了 —— 想清磁盘先想清楚这一条。

---

## 5. 清理记录

### 2026-11-06 — 海面与穹顶云整体删除

一次删除型重构，目标是「零负担起点」。删的东西：

- `src/sea/` 全部 15 个文件（7 模块 + 8 单测）、`src/sun-road.ts` + 单测
- `horizon.ts` 的 `HORIZON.HAZE_NEAR/HAZE_FAR`、`horizonHaze`、`CLOUD_HAZE`、
  `cloudHaze`、`domeCloudHaze`（天穹辉光/日盘保留）
- `palettes.ts` 的 `SEA_PALETTE`、`CLOUD_PALETTE`
- `artifacts/sea-audit/`、`archive/sea-fft-fbm-era/`、`archive/sea-detail-attempt/`、
  `archive/dome-cloud-era/`
- 7 份计划/设计（stylized-sea ×2、sea-surface-lod、sea-technical-note、
  sea-fbm-band-continuity、clouds-technical-note、cloud-sea-sun-audit、
  porco-flight-sea-cloud-design）+ 4 份评审

接线改了三处：`world.ts` 只装云（`update(t, dt)` 不再吃相机/角预算）、`main.ts` 去掉
`perPixelRadians` 与 sea 分支、`feel.ts` 的浪花 tint 改读 `WAKE_FOAM`。
`smoke.mjs` 白名单同步删掉 6 条，`puff-cloud.test.ts` 的「穹顶配色不被改」守卫一并删除
（它守的那个对象已经不存在）。

**刻意没删**（判断留档，不同意就说）：

- `subtitles.ts` 里「黄昏的海面」这类**叙事文案**——那是剧情，不是实现
- `audio.ts` 的 wave ambience 层（`seaSrc` 带通噪声）——是场景声音，删了会静场
- `camera-rig.ts` 的 `CAM_MIN_Y`、`puff-field.ts` 的 `SEA_CLEAR`——名字带 sea，语义是
  「y=0 基准面」，海回来后仍然对

---

## 6. 开口项（等拍板 / 等手飞）

登记原则：**代码已完成、但需要人做决定或动手体感验收的，放这里**，不要散落在各计划正文里被误读成"已验收"。

| 项 | 内容 | 卡在谁 | 现状与影响 |
| --- | --- | --- | --- |
| **R18** | 穹顶云「暗底亮顶」这个视觉语言要不要做。门 4 现只判「受光/背光双峰分离，**不规定极性**」，是刻意留的中性判据 | **已作废（2026-11-13）**——穹顶云链条按 [`cloud-layer-reduction-design`](specs/2026-11-13-cloud-layer-reduction-design.md) 整体删除，R18 失去主语。本行与「主人 2026-11-13 答复可以要」一并只作历史留档，**不要**再排期 | 无影响。dome 模块删除后门 4 与其极性判据一起消失；若将来重做体积云，届时按新设计重新立项，**不要**把这条捞回来当既有决定 |
| **飞行 §6 三条** | ① 穿云白雾贴边不闪（目检）② 巡航 30s 能否说出"变快/变慢"（手飞）③ 低档机真机帧率（需真机） | 需主人手飞 / 真机 | 机制均已单测 pin 住，观感与真机未验收。详见 `specs/2026-11-10-flight-feel-improvement-design.md` §8.3。**① 2026-11-13 手飞回归并修复**：主人报「离得还有点距离还是会白」——根因是 `whiteout01` 把 prox **线性**映射成整屏白纱（d=1.5 即 30 m 云外 15 m 处仍有 0.225），与 `IN_CLOUD` 注释声称的「硬触发」相反；已收紧为近场带 `VEIL_INNER=0.96`（≈d 1.075 / 30 m 云约 2.5 m）+ 兜底瓣起点 `INTERIOR_FADE.START` 0.7→0.88，单测新增 d=1.35/1.5 处必须为 0 的回归守卫（750 用例绿）。**手飞验推迟（主人 2026-11-13 裁定）**：云本身马上要重做，白纱「进云是否断层」并入减层之后的验收（[云层收敛计划](plans/2026-11-13-cloud-layer-reduction.md) Task 9），现在不单独排期。**① 2026-11-14 冻结帧验收已过**：云层收敛 Task 9 gate 4 穿云拦截序列（入口白纱 0→0.345→0.45 两拍爬升、无单帧跳变、无空间硬切断层，峰值 0.45=WHITEOUT_MAX），证据 `artifacts/cloud-layers/matrix/probe/intercept-*`——**主人手飞体感签收仍待**，冻结帧证据只作机制验收记账 |
| **65° 档超域两症**（2026-11-13 实跑发现） | `?tod=12`（el=65°）帧上有两个不合应然的现象，**默认参考档 6.97° 实测都没有**（`?qa=frozen` 对照帧干净）：**(a) 地平线绿带**——地平线上方约 24 px 的青→绿→黄过渡，行剖面 hue 214.5→162.5→123.2→62.1→33.0，sat 仅 0.08–0.13 但 lum 0.43–0.53 反高于上方紫空 0.31–0.34；65° 键 `dayStops` 是 `#e78b51/#d98aa5/#7d63b4/#57408a`（无绿），故绿色不可能来自 ramp，疑为 `seaHazeEndpoints` 能量比在超域处串色。**(b) 穹顶硬分界**——天空出现带笔直斜边与水平硬线的紫色楔形；`?dome=0` A/B 确认属穹顶家族（关掉即消失，近景 puff 原样保留），而 `dome-cloud.ts:18-19` 写着「盒壁处 `fadeEnd` 已经让云全透明，所以看不见盒子边」——该不变式在 65° 档失效（`fadeEnd` 按**相机距离**淡出，管不到视线在 slab 内的**路径长度**） | 待定级：绿带走一次 `seaHazeEndpoints(65°)` 直读 A/B；硬边需确认是 slab 出射面还是 deck 实体边缘（两者都关在 `?dome=0` 下，目前无分档杠杆），再决定加路径长度渐隐还是收 `fadeEnd` | 不阻塞默认交付：默认 6.97° 档逐位不变（G1/G4 已证），`?tod` 为 opt-in 路径。两症同源（都在新补的 65° 档），**建议合并成一条「65° 档收口」任务**再动。证据帧：本地 `ab-dome-on/off.png`、`ref-tod-default-frozen.png` + 行剖面探针（尚未入 `artifacts/`） |
| **岛群航线卡顿处置**（2026-12-04 定性 → 2026-12-05 三波落地） | `/?land=archipelago&treelook=baked` 上的「一顿一顿」已定性：high 档 GPU 每帧预算常年越线（正常帧 GPU 排空 p50 = 17.3 ms > 16.7 ms vsync 预算，p90 35.4 / p99 64.9），队列积压 1–3 帧，任何一次性 GPU 增量就把队尾那帧挤出去 → 漏拍成簇；后续实测又抓出三股叠加机制：旋转镜头放大运行期管线懒编译、`dpr=1.5` 全分辨率后处理 + 体积云常驻开销、镜像反射 `angleTo` 门控击穿与剧情天色过渡「整拷全部云 tile」的重烘尖峰。 | 卡在：① 真机/手机完全未测；② 2026-12-08 复测之后还剩三件事：(a) 加载画面的预热在剧情模式和 `?mode=free` 下没有生效，云的着色管线要到飞行途中才现编，是开场后头 20 秒里多次掉帧的原因之一，原因已经定位，修法没有定；(b) 景深在 12-07 改回默认开启后，转圈场景达不到第二波写下的门禁数字，需要决定是接受新数字还是调整景深；(c) 剧情真正的幕间天色过渡没有测过，目前只有压力测试，三次里两次不达标；③ `A9` 残留 1 帧 143.1 ms（不可复现，未处理） | 现状：第一波 P0-1（岛树共享管线 / 反射克隆复用 / 单管线预热）与第二波 P0-2+P1-1+P1-2（半分辨率 Bloom、DOF 默认关、反射 20/15 Hz 只留时间节流、反射云 18 步、体积云距离分档、远树单采样）已落地并通过 `S1-rot` 门禁（59.7 fps / gpuP50 9.5 / gpuP95 21.4 / >50 ms 0 / pipes 1）；第三波 P1-3（云 tile 按张发布 + 连续动光 2 条带/帧）与第四波 P2（`?sea=0` 停 FFT 派发、C1 级联隔帧、降档器 120 帧滑动窗口）代码与单测已过（97 文件 / 950 用例），两波的实测数字到 12-08 才补上（见本格末尾）。2026-12-07 复核修掉 4 个必改项（体积云改按入口距离分档、DOF 输入 pass 也门控并把速度线接回非 DOF 路径、C1 隔帧计数在切档/复显时归零、远树 LOD 改实例级判定加 820–900 m 过渡带），并据主人拍板**单档化**：DOF 回默认、低档与自动降档器（含移动端开局降档）整体退役——§10 是最新口径，§6–§9 中关于 DOF 默认关与降档器的表述以 §10 为准。§11：按主人拍板把 DOF 输入 RTT 降到半分辨率（`DOF_SOURCE_SCALE = 0.5`），景深半径因采样步长按 UV 推导而保持不变，§13 已实机复测：**8 ms 前提不成立**——同会话 A/B（675×1201）里全分辨率 DOF 只花 ≈1.0 ms、半分辨率 ≈0.2 ms；三种配置 live 都是 60.0 fps，瓶颈不在 GPU pass。据此 §14 按拍板把 `DOF_SOURCE_SCALE` 切回 1（`?dofscale=0.5` 留作弱机杠杆）。2026-12-07 第二轮源码核验后，另 6 项 B 类修复落地（`?sea=0` 云反射门控、`warmingAll` try/finally、`PUFF_VOLUME.stepsMirror` 死常量、`setQuality` 覆盖 fx、`bg-cumulus` 隐藏期 `dirtyPrev`、三处过期注释），逐条依据见 §12。**2026-12-08 实机复测**（同机同协议；全部轮次和细节在优化方案文档 §15，那里是最新口径）：

1. 四波优化的效果第一次量到。直线飞行 59.5–59.7 fps，每 45 秒 2–4 帧超过 40 毫秒；低空转圈 59.5 fps，超过 100 毫秒的帧从 6 帧降到 0；关掉海面后 GPU 等待从 17.7 毫秒降到 6.6 毫秒，也就是海面每帧约占 9–10 毫秒。
2. 第二波的转圈门禁数字（59.7 fps、GPU 等待 9.5 毫秒）是在景深关闭时量的。景深现在默认开启，同一场景是 57.1–59.6 fps、GPU 等待 15–17 毫秒；同一天把景深关掉再量，又回到 59.7 fps、9.0 毫秒。差的就是景深，转圈时每帧约 6–9 毫秒。§13 说的「约 1 毫秒」在真实飞行里不成立。
3. 剧情天色过渡的压力测试（`S4-tod`，转圈同时快速改天色）三次里两次不到 57 fps 的门禁（52.9、54.5、59.3）。剧情真正的幕间过渡还没有测过。
4. 12-05 记录的「夜间」场景其实是在正午量的，因为自由飞行启动时会把时间强制设成正午。真正夜间的实测是 59.2–59.4 fps，没有超过 100 毫秒的帧。
5. 剧情模式（默认地址）第一次实测：直线 59.0 fps；转圈三次 58.4–59.0 fps，每次 12–16 帧超过 50 毫秒。四次测量里，起飞后约 10 秒都有一帧卡 230–340 毫秒，出现在第一个剧情碎片标记出现的那一刻，这一帧主要不是花在建管线上，具体是什么没有查明。其余长帧的脚本时间正常，是 GPU 等待变长，其中大部分紧跟在新建管线之后。飞行途中共新建 21 条管线，其中 15 条是主画面里的云：加载画面的预热在剧情模式下一朵都没编译，它们在第一次进入视野时才现编；带 `land=archipelago` 的自由飞行地址预热正常，25 朵全部在加载时编好。机理：后处理链的每一遍渲染在每个「节点帧」里只执行一次，预热那次渲染和更早的一次落在同一个节点帧里，主画面没有被重画。带岛群参数的地址之所以正常，是因为那里的一个预编译调用顺带把节点帧推进了一位。
6. 海浪隔帧更新（`C1_UPDATE_STRIDE = 2`，海面的第二级波浪数组每两帧算一次）建议保留：每帧省约 2 毫秒 GPU，画面差异平均 0.2/255。

入口：[12-05 旋转与全元素优化方案](reviews/2026-12-05-camera-rotation-full-elements-optimization-plan.md)（§5 门禁、§6–§9 四波记录、§15 的 12-08 复测）、[12-04 合并报告](reviews/2026-12-04-stutter-consolidated-summary.md)（§7 被排除候选、§8 处置候选）。 |
