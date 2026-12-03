# 《正午之前》剧情接入后续实施计划（跨会话接续用）

- **创建日期**：2026-12-03
- **当前分支**：`new-reset`
- **故事与文案唯一真源**：
  - 定稿 22 张纪念卡正文：[memory-fragment-final-cards.md](../../../kb/samples/memory-fragment-final-cards.md)
  - 外围与界面文案总表：[ui-and-peripheral-copy.md](../../../kb/samples/ui-and-peripheral-copy.md)
  - 五样物件三幕状态表：[memory-objects.md](../../../kb/world/memory-objects.md)
  - 玩法接口与数值细节：[2026-11-28-memory-fragment-gameplay-design.md](../specs/2026-11-28-memory-fragment-gameplay-design.md)

---

## 一、已完成基线（Stage 1，已落地并实测全绿）

已完成主流程与纯逻辑内核闭环（`npm test` **93 个文件 / 903 条测试全绿**，`npm run build` 与 `npm run smoke` 通过）：

1. **已清理**：删除 `src/subtitles.ts`、`src/subtitles.test.ts` 及 `src/game.ts` 中的 8 条飞行状态字幕；隐藏 `src/hud.ts` 底栏 `DRAG TO STEER` 提示；新增 `setTimeControlVisible`（局内藏时间滑杆，通关回正午恢复）。
2. **已创建 `src/story/` 核心模块**：
   - [story-data.ts](../../../src/story/story-data.ts)（+ 单测）：22 张定稿卡、3 张幕名卡、15 件收集册短名、阅读时长公式
   - [story-state.ts](../../../src/story/story-state.ts)（+ 单测）：状态机、同种子幕内乱序洗牌、暂停不计入飞行计时、收集册 3×5、`?frag=N` / `?fast=1` / `?mode=free` / `?collect=clear`
   - [story-sky.ts](../../../src/story/story-sky.ts)（+ 单测）：黄昏 → 入夜 → 深夜 → 冷淡清晨补丁 → 正午曲线
   - [story-math.ts](../../../src/story/story-math.ts)（+ 单测）：`600–900m` 生成、`>1500m` 飞丢重构、9:16 投影与边缘十米取整箭头、`30m` 点取 / `12m` 自动捡
   - [story-ui.ts](../../../src/story/story-ui.ts)：入口页（`正午之前` + `起飞`，无存档入口）、暗拍 + 纪念卡（纯白占位缩略图）、3 秒幕名卡、边缘箭头 + 30m 细环、右上角收集册
   - [fragment-marker.ts](../../../src/story/fragment-marker.ts)：Stage 1 占位发光菱形信标 + 暖色光柱 + 3m 吸附爆开
   - [story-controller.ts](../../../src/story/story-controller.ts)：主协调器（点击优先级 `卡片 > 收集册 > 30m 碎片 > 拖拽转向`）
3. **已确认且锁定的产品裁决**：
   - 开场入口页无存档，只有 `起飞`；通关结尾第 4 张卡收走后**无落幕尾卡**，直接回正午自由飞行。
   - 默认进剧情，带 `?mode=free` / `?qa=frozen` / `?land=` / `?debug=` / `?pass=` 自动进自由飞行。
   - 纪念卡与收集册左侧小图目前使用**纯白占位方块**，待后续美术出图后再替换。

---

## 二、改代码前必守的 5 条工程硬边界

1. **`src/time-of-day.test.ts`**：[main.ts](../../../src/main.ts) 的 `stepFrame` 函数体内**严禁出现 `\btod\b` 或 `todSpeed`**，且 `todSpeed` 全文件只能出现 2 处。对天空的控制必须通过 `stepFrame` 外部注入的 `setSkyHours` / `setSkyPatch` 回调完成。
2. **`src/hud.test.ts`**：[hud.ts](../../../src/hud.ts) 中 `applyCollapsed()` 必须恰好出现 3 次，且 `.porco-hud--collapsed` 不得隐藏 `.porco-stall` / `.porco-sub`。
3. **`src/module-graph.test.ts`**：任何非测试 `.ts` 文件严禁静态 `import 'three/webgpu'` 或 `'three/tsl'`。所有 `src/story/` 3D 代码必须只用标准 `three` 基础几何与材质（如需节点材质必须动态 `await import()`）。
4. **`src/render-layers.ts` & `src/render-layers.test.ts`**：透明光柱/粒子严禁写死魔法 `renderOrder`，必须引用 `LAYER` 常量且透明物设置 `depthWrite: false`。
5. **`scripts/smoke.mjs`**：每次在 `src/story/` 新增 `.ts` 模块，必须同步登记到 [smoke.mjs](../../../scripts/smoke.mjs) 的 `modules` 数组。

---

## 三、待完成的 4 个后续阶段

### 剩余阶段 1：五样日常物件 × 三幕 3D 几何轮廓与吸附光尾

**目标**：替换当前占位菱形体，让世界里飘浮的记忆碎片本身一眼能认出“碗 / 手电筒 / 信封 / 手机 / 照片”及其三幕状态，并在 30m 点取吸附时带出一条短光尾。

- **[NEW] `src/story/fragment-meshes.ts`**：
  - 按 [memory-objects.md](../../../kb/world/memory-objects.md) 构建 5×3 程序化 `THREE.Group` 预制体工厂（纯标准 `THREE` 几何体 + 材质，只求轮廓清楚可辨识、不追求精细模型）：
    - **碗（`bowl`）**：第一幕反扣厚白瓷碗（底朝上半球+圈足、带微暖光）；第二幕正放白瓷碗（口朝上带碗内菜色圆盘）；第三幕偏暗泡面碗（纸碗斜口+叉子条）。
    - **手电筒（`flashlight`）**：圆筒+喇叭灯头+暖黄光锥（第一幕掉漆铁灰带暖光；第二幕偏冷暗；第三幕细长旧筒稳光）。
    - **信封（`envelope`）**：第一幕齐整牛皮纸矩形带角标线；第二幕厚封口未拆加折痕条；第三幕开口露出多张浅绿/粉红纸钞边缘与断橡皮筋环。
    - **手机（`phone`）**：第一幕直板按键机（长方机壳+冷白小方屏+九宫格按键块）；第二幕大屏智能机（深屏+侧静音红条）；第三幕锁屏暗屏+顶部通知栏+红点。
    - **照片（`photo`）**：微倾相纸卡片；第一幕平整海边色块+红色小飞机剪影；第二幕微卷角发黄边框；第三幕嵌在手机相册黑框里的卷边合照缩略面。
  - 统一归一化包围尺度（约 `3.5–4.5 m` 可视直径，飞行远观清楚，不挡视线），暴露 `buildFragmentObject(act, objectKind): THREE.Group` 与完整 `disposeObjectGroup`。
- **[MODIFY] `src/story/fragment-marker.ts`**：
  - 支持 `setFragmentVisual(act, objectKind)` 动态切换 3D 物件实例并销毁旧实例；
  - 30m 点取吸附期间增加一条从起始点拉向机头的**短光尾**（`THREE.Line` 或渐变细长片，`LAYER.OVERLAY`、`depthWrite: false`），到达机头前 3m 时 0.1s 爆开收尾。
- **[MODIFY] `src/story/story-controller.ts`**：
  - 每次生成或切换 `currentFragment(state)` 时同步调用 `marker.setFragmentVisual(def.act, def.objectKind)`。
- **[NEW] `src/story/fragment-meshes.test.ts`**：
  - 在 Node 下校验 5×3 共 15 个组合都能正常构建非空 `THREE.Group` 且能无报错 `dispose`。
- **同步 `scripts/smoke.mjs`**：加入 `'src/story/fragment-meshes.ts'`。

---

### 剩余阶段 2：纸鸟群（坏情绪）拦截模拟与渲染

**目标**：落实玩法设计中“守在碎片周围、靠近出击、小转向角可错开、撞击只推远碎片与拖慢 1 秒”的完整交互闭环。

- **[NEW] `src/story/paper-birds-sim.ts` + `src/story/paper-birds-sim.test.ts`**：
  - 纯函数/纯状态模拟（无 DOM / 无 Three.js），严格遵循玩法设计数值：
    - 每件碎片固定一群，分 `4–5` 个随机守点布在碎片周围（第二幕约 `20–24` 片、第一幕约 `14` 片、第三幕约 `10` 片）。
    - 状态机：`Guard`（守在原地）→ `Alert`（飞机距碎片 `≤ 500 m`）→ `Launch`（先放出 1 个守点的 `3–5` 片迎向飞机，每隔 `2 s` 再补放 1 个守点，**最多同时 2 个守点在飞**）→ `Return`（散开飞回原守点，进入 `10 s` 冷却）。
    - 单只追击速度 `55 m/s`，最大转向角较小（急转弯或全速 `78 m/s` 可轻松甩开）。
    - 命中判据：任意在飞纸鸟与飞机距离 `≤ 10 m` → 触发命中事件（发射 `hit`），空中正在飞的纸鸟立即散开回守点并进入 `10 s` 冷却（未起飞的守点不动）。
    - **碎片被裹挟推远状态**：命中后碎片进入 `wrapped` 态，由一撮纸片裹着沿飞机前方方向推远 `300–500 m`（耗时 `6–8 s`，全程可见）；裹挟期间 `wrappedByBirds = true`（30m 点取环变暗、不可点取），且不触发 `1500 m` 飞丢重构；**空中飞机追入 `12 m` 可直接截走**；落定后恢复可点取与 `1500 m` 判定。
- **[NEW] `src/story/paper-birds-mesh.ts`**：
  - 使用单 `THREE.InstancedMesh` 渲染整群三角/折纸片（零每帧对象分配，每片带独立翻飞相位 `sin` 扑动）。
  - 随天色切换颜色：黄昏深灰紫；入夜接近黑并带淡蓝边（或叠加一层略大微透明淡蓝轮廓/自发光边以保证夜空可读性）。
- **[MODIFY] `src/story/story-ui.ts` & `src/story/story-controller.ts` & `src/main.ts`**：
  - `story-ui.ts`：新增瞬时碰撞暗拍层（画面暗一拍约 `0.5 s` 回亮）。
  - `story-controller.ts`：每帧推进 `paperBirdsSim`、更新 `paperBirdsMesh`、把 `wrappedByBirds` 传给 `collectModeForDistance` 与 `ui.updateHudTarget`（决定 30m 细环是否变暗不可点）；命中时触发：
    1. `opts.addTrauma(0.45)`（透传 `game.addTrauma`，`game.ts` 已预留接口）
    2. `opts.applySlowdown(1.0)`（压到最低速 `34 m/s` 约 1 秒后可重新加速，`game.ts` 已预留接口）
    3. UI 0.5 秒暗拍闪烁
  - `main.ts`：在 `initStory` 配置里接通 `addTrauma: (v) => game?.addTrauma(v)` 与 `applySlowdown: (s) => game?.applySlowdown(s)`。
- **同步 `scripts/smoke.mjs`**：加入 `paper-birds-sim.ts` 与 `paper-birds-mesh.ts`。

---

### 剩余阶段 3：剧情专属音效与分幕音乐

**目标**：在不破坏现有 `src/audio.ts` 混音总线和滑块联动的前提下，接入全部故事声效与分幕情绪变调。

- **[MODIFY] `src/audio.ts`**（最薄暴露）：
  - 在 `AudioHandle` 增加一个可选的底层接线方法或音频上下文桥接（例如 `storyBridge(): { ctx: BaseAudioContext; sfxBus: AudioNode; uiBus: AudioNode; musicBus: AudioNode } | null`），让剧情音频模块自动受 `HUD` 的 `MASTER / SFX / UI / MUSIC` 滑块与 `AudioContext` 首次手势解锁控制，而不改原有飞行声效测试契约（`src/audio.test.ts`）。
- **[NEW] `src/story/story-audio.ts` + `src/story/story-audio.test.ts`**：
  - **5 种纯 WebAudio 合成音效**（无需外部采样文件）：
    1. `pickupAuto`：很轻的一声叮（12m 自动拾取）
    2. `pickupTap`：上行小铃双音（30m 点取成功）
    3. `cardFlip`：很轻的短促滤波噪声纸响（纪念卡／收集册开关）
    4. `birdHit`：低频闷响（撞到纸鸟群）
    5. `birdFlutter(pan, proximity01)`：纸片哗啦声 + `StereoPannerNode`（根据鸟群相对飞机左右方位实时偏移声像）
  - **分幕音乐管理器**：
    - 优先异步尝试加载 `public/audio/act1.mp3`、`act2.mp3`、`act3.mp3`（Google Flow Music 生成后直接放进去即可生效），换幕时交叉淡入淡出，进入 `ending` / 通关后音乐淡出。
    - **缺文件自动降级**：若 `public/audio/act*.mp3` 返回 404（当前还没放音频文件），自动无报错切换为驱动现有程序化配乐的分幕明暗滤波与强度偏移（第二幕收暗、第三幕提亮），零报错不阻塞。
- **[MODIFY] `src/story/story-controller.ts` & `src/main.ts`**：
  - 在「起飞」点击时确保触发一次音频解锁；在拾取、点取、翻卡、鸟群靠近与碰撞、换幕、通关节点调用 `storyAudio`。
- **同步 `scripts/smoke.mjs`**：加入 `'src/story/story-audio.ts'`。

---

### 剩余阶段 4：内测调优、图片资产替换口、文档同步与最终验收

**目标**：根据你的实机内测反馈打磨手感，对齐所有规范文档，封版验收。

1. **实机内测调优项**：
   - 根据真机/桌面体验微调：碎片生成距离与 8 分钟整局总时长匹配、清晨 `buildDawnTrackPatch` 实机观感、纸鸟群躲避难度与推远距离、收集册与 `+ UI` 按钮在窄屏手机（如 `375×667` / 刘海屏）上的安全区对齐。
2. **图片占位符替换接口**（当后续准备好 15 张纪念卡插图或 5 个 GLB 时）：
   - 在 `src/story/story-data.ts` 增加可选 `thumbUrl?: string` 字段，`story-ui.ts` 有图加载图片、无图保持纯白占位方块，零侵入完成美术替换。
3. **同步玩法设计文档**：
   - 更新 [2026-11-28-memory-fragment-gameplay-design.md](../specs/2026-11-28-memory-fragment-gameplay-design.md) 中的 3 处历史描述：作品标题（《正午之前》）、五样物件三态对照（同物演化 + 跨阶段对照）、入口无存档（只有 `起飞`）与结尾无落幕尾卡直接进正午自由飞行。
4. **最终交付闸门**：
   - `npm test` 全绿
   - `npm run build`（`tsc --noEmit && vite build`）全绿
   - `npm run smoke` 输出 `smoke ok`
   - 浏览器完整飞完一局（含 `?fast=1` 与正常 8 分钟模式）确认零控制台报错。

---

## 四、如何在新对话里一键接续

开启新对话后，直接发送下面任意一句即可无缝继续：

- **继续做第 2 个大模块（3D 物件轮廓）**：  
  `请读取 docs/superpowers/plans/2026-12-03-before-noon-story-integration.md，先确认代码现状并直接开始实施「剩余阶段 1：五样日常物件 × 三幕 3D 几何轮廓与吸附光尾」。`
- **如果刚内测完 Stage 1 有手感修改意见**：  
  `请读取 docs/superpowers/plans/2026-12-03-before-noon-story-integration.md，我刚内测了 Stage 1，先把这几个调整改掉：[你的反馈]，然后再推进剩余阶段 1。`
