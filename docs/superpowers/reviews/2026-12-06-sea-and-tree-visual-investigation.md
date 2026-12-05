# 2026-12-06 海面纯色 / 植被闪烁 视觉问题排查

作者反馈：优化之后海面像纯色、植物一闪一闪。结论：**四波优化没有改变该机位下的任何像素**；观感差异来自拉取进来的 camera-rig-v2 视角与原代码路径无关，另有相当一部分很可能是排查过程中在共享浏览器里来回切旧源码造成的瞬时画面。

## 1. 复现环境

- `node node_modules/vite/bin/vite.js --port 5180 --strictPort --host 127.0.0.1`
- 抓帧 URL：`/?qa=frozen&land=archipelago&treelook=baked&pos=260,14,-40`，等 `window.__porco.qa` 就绪后 `qa.step(40)`，等 900 ms 再截图。
- `?qa=frozen` 下 `qa.step()` 仍会推进飞机与相机（`stepFrame` → `story.stepFlight`），所以跨版本同 URL 的「同机位」只在同一版相机代码内成立；抓帧还可能拿到上一帧的合成结果，因此每次都要等一帧落地。

## 2. 关键证据

| 对照 | 结果 |
| --- | --- |
| HEAD（四波）vs `ce2031b`（拉取后、四波前），同 URL 同步数 | **逐字节相同**（sha256 `2c815a79db46`，mean diff 0） |
| HEAD vs `c234a4b`（P2 前，`?pos=260,14,-40`） | **逐字节相同**（`893d7c…`）——P2 的 C1 隔帧、`visible` 门控不改画面 |
| 拉取前 `b3382b8` vs 现在 | 相机机位、FOV、俯角全变（camera-rig-v2），海面着色代码在两版之间**没有改动**（`src/sea/material.ts` 只多了 `setPuffReflectionSteps` 接口，`src/world.ts` 只接了镜像云步数预算） |
| 远树单采样 A/B：`FAR_TREE_SAMPLE` 900 → 1e9（`src/land/baked-trees.ts`） | 同机位仅 **28 像素**差值（mean 0.0024），不是可见闪烁源 |

## 3. 已排除

- `parseSeaVisible(raw)` = `raw !== '0'`，缺省可见；`setSeaVisible` 唯一调用点 `src/main.ts:332`（`?sea=0`）。P2-2 的 `visible` 门控不会误关。
- `sea.update()` 仍每帧派发 `handles[0]`，`C1_UPDATE_STRIDE = 2` 只影响第二级联。
- P1-3 只动背景积云烘焙与发布节奏，与海/树无关。
- 远树 900 m 单次采样只影响 28 像素。

## 4. 观感差异的真实来源

1. **相机视角**：拉取的 `camera-rig-v2` 让追逐机位更高、更远。海面细节法线由 `detailWeight()`（`src/sea/bands.ts`）按屏幕足迹淡出，机位抬高后同一片海落在更小的屏幕足迹上，细节更早归零 → 远处海面看起来是一块平滑的青绿，只剩被拉长的泡沫条。
2. **排查噪声**：排查期间在共享浏览器里 `git checkout b3382b8/ce2031b -- src` 做 A/B，页面会被 Vite 热重载到旧源码（旧相机、旧树缓冲），中间态可能出现植被跳动与异常海面。作者看到的多半是这一段。

## 5. 若要继续调（可选）

- 海面：给 `detailWeight` 在近/中距离设一个下限（例如 ≤250 m 保底 0.15），让抬高机位后仍有一点法线起伏；或提高低档 `tierGain`。
- 植被：把 `FAR_TREE_SAMPLE` 的判定从 `positionWorld.distance` 改成分级淡出（900–1100 m 之间把单采样权重渐变到 1），避免 900 m 处的硬切换。
