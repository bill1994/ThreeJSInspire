# 项目术语表

本页收录目前已经明确的项目级、玩法交界概念与经作者终审确认的故事内部专名，用来避免不同 Agent 在载体、界面、人物称呼与叙事通道之间混用名称。

## 载体与界面术语

### 记忆碎片

- **标准名称（Canonical name）**：记忆碎片
- **定义（Definition）**：飞行世界里供玩家追逐与收取的叙事载体；它指涉的是世界空间中带光柱的物件本身，而不是收取后弹出的文字界面。
- **别名（Aliases）**：碎片、记忆物件（初稿中曾泛称为“东西”）
- **来源（Source）**：[2026-11-28-memory-fragment-gameplay-design.md](../docs/superpowers/specs/2026-11-28-memory-fragment-gameplay-design.md)
- **关联页面（Related pages）**：[AGENTS.md](../AGENTS.md)

### 纪念卡

- **标准名称（Canonical name）**：纪念卡
- **定义（Definition）**：收取记忆碎片后从画面下方升起、暂停游戏并承载剧情文案与物件小图的展示界面；开场引子、幕名切换与结尾文案也使用该卡片形式展示。它不是可追逐的世界物体，也不是飞行状态字幕。
- **别名（Aliases）**：卡片、剧情卡
- **来源（Source）**：[2026-11-28-memory-fragment-gameplay-design.md](../docs/superpowers/specs/2026-11-28-memory-fragment-gameplay-design.md)
- **关联页面（Related pages）**：[AGENTS.md](../AGENTS.md)

### 收集册

- **标准名称（Canonical name）**：收集册
- **定义（Definition）**：通过画面右上角图标打开的暂停回看面板，按三幕分页陈列本局已经收取的记忆碎片及其文案并支持放大重读；仅收录记忆碎片，不收录开场引子、幕名卡与结尾卡。
- **别名（Aliases）**：图鉴、回看面板
- **来源（Source）**：[2026-11-28-memory-fragment-gameplay-design.md](../docs/superpowers/specs/2026-11-28-memory-fragment-gameplay-design.md)
- **关联页面（Related pages）**：[AGENTS.md](../AGENTS.md)

### 纸鸟群

- **标准名称（Canonical name）**：纸鸟群
- **定义（Definition）**：玩法中守在记忆碎片周围、靠近后拦截飞机并将碎片推远、拖慢飞机的具象化“坏情绪”障碍群。剧情正文中是否直接称作“纸鸟”或根本不出现该意象，仍由故事创作阶段决定。
- **别名（Aliases）**：坏情绪、小黑片、黑纸群
- **来源（Source）**：[2026-11-28-memory-fragment-gameplay-design.md](../docs/superpowers/specs/2026-11-28-memory-fragment-gameplay-design.md)
- **关联页面（Related pages）**：[AGENTS.md](../AGENTS.md)

### 飞行字幕

- **标准名称（Canonical name）**：飞行字幕
- **定义（Definition）**：工程中既有的 8 条飞行状态提示（对应起飞、穿云、失速、掠海、俯冲等飞行状态），独立于《记忆碎片》剧情文案通道。故事创作与纪念卡文案不得占用、修改或复用该通道。
- **别名（Aliases）**：状态字幕、系统字幕
- **来源（Source）**：[subtitles.ts](../src/subtitles.ts)、[2026-11-28-memory-fragment-gameplay-design.md](../docs/superpowers/specs/2026-11-28-memory-fragment-gameplay-design.md)
- **关联页面（Related pages）**：[AGENTS.md](../AGENTS.md)

## 已定稿故事专名

以下故事内部命名与界面外围专名已由作者在 2026-12-03 终审确认：

### 作品正式标题

- **标准名称（Canonical name）**：**《正午之前》**（界面纯文本标题：`正午之前`）
- **定义（Definition）**：本互动飞行故事项目的正式作品标题，呼应主角林川从傍晚靠纸箱睡沉到次日正午醒来拨通视频的一整夜航程。
- **别名（Aliases）**：《记忆碎片》（早期开发与历史文档暂名，已退役为内部/历史参考称呼）
- **来源（Source）**：[ui-and-peripheral-copy.md](samples/ui-and-peripheral-copy.md)
- **关联页面（Related pages）**：[story-core.md](canon/story-core.md)、[AGENTS.md](../AGENTS.md)

### 人物专名与正文称呼

- **标准名称（Canonical names）**：**林川**（主角，26 岁，小名**小川**）、**林海生**（70 后爸爸）、**吴玉珍**（70 后妈妈）
- **定义（Definition）**：三位核心家庭成员的正式设定姓名。在 22 张纪念卡正文内部统一使用第一人称“我”与“爸”“妈”，不直呼大名或硬插小名。
- **别名（Aliases）**：我 / 爸 / 妈（正文称呼）；旧草案中的占位符 `[主角名]`、`[爸爸名]`、`[妈妈名]` 已退役。
- **来源（Source）**：[story-outline-v5.md](../work/drafts/story-outline-v5.md)
- **关联页面（Related pages）**：[lin-chuan.md](characters/lin-chuan.md)、[lin-haisheng.md](characters/lin-haisheng.md)、[wu-yuzhen.md](characters/wu-yuzhen.md)

### 三幕幕名

- **标准名称（Canonical names）**：**第一幕 · 少年**（黄昏）、**第二幕 · 青年**（入夜到深夜）、**第三幕 · 二十六岁**（清晨到正午）
- **定义（Definition）**：分别对应三个阶段的心态切片与梦境天色阶段；幕名卡展示幕名，收集册按三幕分页陈列。
- **来源（Source）**：[story-outline-v5.md](../work/drafts/story-outline-v5.md)
- **关联页面（Related pages）**：[story-core.md](canon/story-core.md)、[main-timeline.md](timeline/main-timeline.md)

### 五样记忆物件

- **标准名称（Canonical names）**：**碗**、**手电筒**、**信封**、**手机**、**照片**
- **定义（Definition）**：贯穿三幕、在每一幕对应不同人生阶段物理状态的五样日常物件（共 15 件记忆碎片）。收集册中分别使用对应的 15 个物理状态短名（详见[外围与界面文案](samples/ui-and-peripheral-copy.md)）。
- **来源（Source）**：[story-outline-v5.md](../work/drafts/story-outline-v5.md)
- **关联页面（Related pages）**：[memory-objects.md](world/memory-objects.md)、[memory-fragment-final-cards.md](samples/memory-fragment-final-cards.md)、[ui-and-peripheral-copy.md](samples/ui-and-peripheral-copy.md)

### 外围与界面文案

- **标准名称（Canonical name）**：**开场入口**（`正午之前` + `起飞`）、**幕名卡**（主标题 + 天色副标小字）、**纪念卡角标**（`第X幕 · N/5`）、**操作提示**（`轻触继续` / `轻触返回`）、**收集册短名**（15 件物理状态短名）
- **定义（Definition）**：游戏界面与流程节点使用的定稿短文案集合；通关后直接进入正午海面自由飞行，不设落幕尾卡。
- **来源（Source）**：[ui-and-peripheral-copy.md](samples/ui-and-peripheral-copy.md)
- **关联页面（Related pages）**：[memory-fragment-final-cards.md](samples/memory-fragment-final-cards.md)、[memory-objects.md](world/memory-objects.md)

## 待定故事专名

以下项目前暂留空白，不影响当前版本制作，待后续需要时再补充定稿：

- 主角老家的具体省市名称（当前仅区分“老家”与“外地”，对白维持自然生活口语、不加显性地域方言词）
