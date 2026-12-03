# 故事项目指南：《正午之前》（旧暂名《记忆碎片》）

## 项目概览

本项目是依托 Three.js 飞行体验的中文互动故事《正午之前》（旧暂名《记忆碎片》），已完成 22 张纪念卡正文与全套外围界面文案定稿。本文件仅面向故事创作相关 Agent；代码开发与渲染管线说明见 [README.md](README.md)。

## 作者区与只读参考

以下既有文件为只读参考，故事创作 Agent 不得直接修改：

- [docs/superpowers/specs/2026-11-28-memory-fragment-story-outline.md](docs/superpowers/specs/2026-11-28-memory-fragment-story-outline.md) — 历史第四稿大纲存档（只读参考）。当前经作者终审定稿的第五稿见 [work/drafts/story-outline-v5.md](work/drafts/story-outline-v5.md)，已确认的设定与 22 张纪念卡正文已同步入库 `kb/`。
- [docs/superpowers/specs/2026-11-28-memory-fragment-gameplay-design.md](docs/superpowers/specs/2026-11-28-memory-fragment-gameplay-design.md) — 玩法设计参考，用于了解故事载体与交互边界（如三幕天色、记忆碎片与纪念卡展示、收集册、纸鸟群交互）。
- `src/`、`assets/`、`public/`、`scripts/` 与其他 `docs/superpowers/` 文档 — 游戏代码与工程文档。尤其是 [src/subtitles.ts](src/subtitles.ts) 里的 8 条飞行状态字幕独立于剧情文本，故事工作不得修改。

## 知识库结构（`kb/`）

`kb/` 采用轻量结构，**只记录作者明确确认的设定与定稿事实**；所有脑暴、探索中的大纲、未定稿件和审稿意见一律放在 `work/`：

- [kb/vocab.md](kb/vocab.md) — 统一术语表、已定稿专名与易混概念边界。
- `kb/canon/` — 已定稿的硬设定与经作者确认的剧情事实（见 [kb/canon/story-core.md](kb/canon/story-core.md)）。
- `kb/characters/` — 人物定稿档案，每人一页（[林川](kb/characters/lin-chuan.md)、[林海生](kb/characters/lin-haisheng.md)、[吴玉珍](kb/characters/wu-yuzhen.md)）。
- `kb/world/` — 物件、核心母题、梦境载体规则等设定页（见 [kb/world/memory-objects.md](kb/world/memory-objects.md)）。
- `kb/timeline/` — 经确认的故事时间线（见 [kb/timeline/main-timeline.md](kb/timeline/main-timeline.md)）。
- `kb/samples/` — 经作者认可、代表目标声音的样稿与定稿界面文案（见 [22 张纪念卡正文](kb/samples/memory-fragment-final-cards.md) 与 [外围及界面文案](kb/samples/ui-and-peripheral-copy.md)）。
- `kb/styles/` — 由认可样稿与作者确认的文风目标提炼出的文风档案（见 [kb/styles/narrative-voice.md](kb/styles/narrative-voice.md)）。
- `kb/issues/` — 跨片段/跨幕追踪的叙事问题、口癖或连贯性问题（当前为空）。

工作区 `work/` 分为 `work/outline/`、`work/drafts/`、`work/critique-reports/`、`work/brainstorm/`，存放全部进行中的内容。

## 文风与声音

- **当前状态**：已完成 22 张定稿纪念卡样本与全套外围界面文案入库（[kb/samples/memory-fragment-final-cards.md](kb/samples/memory-fragment-final-cards.md)、[kb/samples/ui-and-peripheral-copy.md](kb/samples/ui-and-peripheral-copy.md)），并已提炼出项目文风档案（[kb/styles/narrative-voice.md](kb/styles/narrative-voice.md)）。
- **核心基调**：克制、写实、留白的第一人称物象白描，自然生活口语（不加显性地域方言词，正文统一用“我 / 爸 / 妈”），按“少年 → 青年 → 二十六岁”三幕分层递进，不写说教总结句或煽情台词。
- **可选留白项**：老家具体城市暂未锁定，后续若需确立再补充进 `kb/`。

## 协作约定

- **语言与命名**：正文、知识库与工作文档统一使用简体中文；文件名使用语义化名称（如 `protagonist.md`、`act-1-v1.md`），不按会话序号命名。
- **定稿边界**：未获作者明确拍板的内容不得写入 `kb/canon/` 或覆盖其他 `kb/` 页面。作者的直接编辑拥有最高优先级；若与已有记录冲突，先提示再处理。
- **不越界**：故事创作流程仅在 `AGENTS.md`、`kb/`、`work/` 内读写，不改动游戏源码与工程测试。

## 共享术语

完整定义、别名与区分边界见 [kb/vocab.md](kb/vocab.md)。当前最易混淆、需严格区分的词包括：**记忆碎片**（世界中追逐/收取的载体）、**纪念卡**（收取碎片后弹出并承载剧情文本的界面）、**收集册**（可重读已收集碎片的面板）、**坏情绪 / 纸鸟群**（干扰追逐的意象）、**飞行字幕**（`src/subtitles.ts` 的既有飞行提示，与剧情文本无关）。
