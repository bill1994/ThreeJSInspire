# 飞行手感 v2（升降 + 运镜）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让拉起/俯冲有分量、松杆回平有余韵、镜头有"飞机先动、镜头后跟"的层次，并修掉世界轴死区等运镜缺陷；新手感为默认，`?feel=v1` 可切回旧手感。

**Architecture:** 新增 `FeelMode = 'v1' | 'v2'`，从 `main.ts` 解析后经 `initGame` 下发。飞行模型仍在 `game.ts`，`stepFlight` 末尾加 `mode` 参数（缺省 `'v1'`，旧测试零改动）；v2 的纯数学放进新文件 `src/flight-v2.ts`。镜头 v2 是独立的新文件 `src/camera-rig-v2.ts`，实现与旧版相同的 `CameraRigHandle` 接口，旧 `camera-rig.ts` 行为保持不变。

**Tech Stack:** TypeScript 5.5、three 0.186、vitest 2.1（`npx vitest run <file>`）。

**Spec:** 本文"设计决策"一节（来自 2026-12-03 会话的手感诊断与作者确认；诊断探针脚本见会话 scratch 目录下的 `feel-probe.ts`）。

## 设计决策（已与作者确认）

| # | 决策 |
|---|---|
| 上线方式 | v2 为默认；`?feel=v1` 切回旧手感。旧逻辑与旧测试原样保留，v2 另写测试 |
| 松杆 | 保留自动回平，但回平更慢（约 3/s 的观感），并带约 10% 的轻微过冲后稳住 |
| 悬停推镜 | 保留，改为有意设计的短暂前推（约 3 m）再拉回，作为"到顶了"的演出 |
| 设备 | 以手机触屏为主，鼠标拖拽沿用同一套参数 |
| 镜头距离 | **修正会话中的估算**：v1 名义距离 30 m，但巡航时实测机位到飞机约 40 m（含约 8 m 平滑滞后）。v2 去掉滞后后，按速度显式设定距离，并让巡航实测距离仍约 40 m，保证画面里飞机大小不变 |

九个改进点与任务的对应：①机头/轨迹分离→Task 4；②慢回平+过冲→Task 3；③输入曲线→Task 2；④失速渐变+低速抬头权限→Task 4、5；⑤死区→Task 6；⑥镜头上下分段+轨迹前瞻→Task 6；⑦转弯前瞻→Task 7；⑧显式距离+悬停推镜→Task 6；⑨震动局部坐标+速度颤动→Task 8。

## Global Constraints

- `?feel=v1` 下的飞行、输入、镜头、震动必须与改动前逐位一致：现有所有 `*.test.ts` 不得修改且全绿。
- 热路径零分配：每帧调用的函数不得 `new` 对象或数组，scratch 对象在 init 时一次性分配（沿用 `camera-rig.ts` / `feel.ts` 的写法）。
- 所有平滑都必须与帧率无关（`expAlpha` 指数平滑，或固定子步长积分），dt 上限沿用 `MAX_DT = 0.1`。
- NaN / 非有限输入一律回落到安全值，不得把 NaN 写进相机或飞行状态（沿用现有 `finite()` / `Number.isFinite` 惯例）。
- `src/subtitles.ts` 不得修改。
- 工作区里有作者未提交的故事文件（`AGENTS.md`、`kb/`、`work/` 等）：每次提交只 `git add` 本任务列出的文件，禁止 `git add -A` / `git add .`。
- 注释沿用文件现有语言风格（中英混写可以），常量要写明单位与理由。

## Review Focus

1. **低空俯冲撞水**：轨迹滞后于机头，贴海俯冲可能比 v1 更容易触发 `waterHit`。→ Task 9 测试 `v2 dive does not hit the water more often than v1`。
2. **30 fps 手机**：弹簧和速度相关平滑在 dt=1/30 下必须与 1/60 同轨。→ Task 3、9 的帧率一致性测试。
3. **群岛地形镜头穿地**：v2 机位必须保留旧版的吊臂离地采样与 `CAM_MIN_Y`。→ Task 6 测试 `keeps the camera above terrain`。
4. **飞机滑出竖屏**：竖屏横向视野只有约 36°，转弯前瞻和垂直滞后叠加时飞机可能出画。→ Task 9 的屏幕坐标上限断言（|x|、|y| ≤ 0.35）。
5. **切后台回来的大 dt / NaN 输入**：弹簧、相机弹簧与转弯速率估计在 dt=0.1 或 NaN 下不得发散或产生 NaN。→ Task 3、6、7 各自的 NaN/大 dt 测试。

---

### Task 1: 手感开关 `FeelMode`

**Files:**
- Create: `src/feel-mode.ts`
- Create: `src/feel-mode.test.ts`
- Modify: `src/main.ts`（约 L363–379，`initGame({...})` 调用处）
- Modify: `src/game.ts`（`initGame` 的 opts 类型，约 L702–726）

**Interfaces:**
- Produces: `export type FeelMode = 'v1' | 'v2'`；`export function parseFeelMode(raw: string | null): FeelMode`；`initGame` opts 新增可选字段 `feelMode?: FeelMode`（缺省按 `'v2'` 处理）。

- [ ] **Step 1: 写失败测试** `src/feel-mode.test.ts`

```ts
it('defaults to v2', () => {
  expect(parseFeelMode(null)).toBe('v2');
  expect(parseFeelMode('')).toBe('v2');
  expect(parseFeelMode('garbage')).toBe('v2');
});
it('only the exact v1 token selects the legacy feel', () => {
  expect(parseFeelMode('v1')).toBe('v1');
  expect(parseFeelMode('V1')).toBe('v1');      // 大小写不敏感
  expect(parseFeelMode(' v1 ')).toBe('v1');    // 去首尾空白
  expect(parseFeelMode('v2')).toBe('v2');
});
```

- [ ] **Step 2: 运行确认失败** — `npx vitest run src/feel-mode.test.ts`，预期 FAIL（模块不存在）。
- [ ] **Step 3: 实现 `parseFeelMode`**；在 `game.ts` 的 opts 类型里加 `feelMode?: FeelMode`，函数体开头取 `const feelMode: FeelMode = opts.feelMode ?? 'v2';`（本任务只取值，后续任务再使用）；`main.ts` 传入 `feelMode: parseFeelMode(qaParams.get('feel'))`。
- [ ] **Step 4: 运行确认通过** — `npx vitest run src/feel-mode.test.ts`，以及 `npx tsc --noEmit` 无报错。
- [ ] **Step 5: 提交** — `git add src/feel-mode.ts src/feel-mode.test.ts src/main.ts src/game.ts && git commit -m "feat(feel): add ?feel= mode switch (v2 default, v1 legacy)"`

---

### Task 2: 输入指数曲线（点③）

**Files:**
- Modify: `src/input.ts`
- Modify: `src/input.test.ts`
- Modify: `src/game.ts`（L754 `initInput(canvas)`）

**Interfaces:**
- Consumes: `FeelMode`（Task 1）。
- Produces: `export const INPUT_EXPO = 0.65`；`export function expoCurve(v: number, k?: number): number`，公式 `sign(v)·|v|·((1−k) + k·v²)`；`initInput(canvas, radiusPx?, opts?: { expo?: number })`，缺省 `expo = 0`（即 v1 线性）。

- [ ] **Step 1: 写失败测试**（追加到 `src/input.test.ts`）

```ts
describe('expoCurve', () => {
  it('pins the ends and the centre', () => {
    expect(expoCurve(0)).toBe(0);
    expect(expoCurve(1)).toBeCloseTo(1, 9);
    expect(expoCurve(-1)).toBeCloseTo(-1, 9);
  });
  it('softens the middle for fine altitude trims', () => {
    expect(expoCurve(0.5)).toBeCloseTo(0.5 * (0.35 + 0.65 * 0.25), 9); // 0.25625
    expect(expoCurve(0.1)).toBeLessThan(0.04);
  });
  it('is odd and monotonic', () => {
    for (let v = -1; v < 1; v += 0.05) {
      expect(expoCurve(-v)).toBeCloseTo(-expoCurve(v), 9);
      expect(expoCurve(v + 0.05)).toBeGreaterThan(expoCurve(v));
    }
  });
  it('k = 0 is the identity and NaN reads as 0', () => {
    expect(expoCurve(0.37, 0)).toBeCloseTo(0.37, 9);
    expect(expoCurve(Number.NaN)).toBe(0);
  });
});
```

- [ ] **Step 2: 运行确认失败** — `npx vitest run src/input.test.ts`。
- [ ] **Step 3: 实现**：在 `applyRadial` 里把 `drive` 替换为 `expoCurve(drive, expo)` 后再按方向分解（作用在径向幅度上，保持斜向不被吸到轴上）；`initInput` 读 `opts.expo ?? 0`。`game.ts` 改为 `initInput(canvas, STEER_RADIUS_PX, { expo: feelMode === 'v2' ? INPUT_EXPO : 0 })`。
- [ ] **Step 4: 运行确认通过** — `npx vitest run src/input.test.ts`，旧用例不变且全绿。
- [ ] **Step 5: 提交** — `git add src/input.ts src/input.test.ts src/game.ts && git commit -m "feat(input): radial expo curve for v2 feel"`

---

### Task 3: 俯仰弹簧——输入快、回平慢且带过冲（点②）

**Files:**
- Create: `src/flight-v2.ts`
- Create: `src/flight-v2.test.ts`

**Interfaces:**
- Produces:
  - `export const FLIGHT_V2 = { PITCH_OMEGA_CMD: 9, PITCH_ZETA_CMD: 0.9, PITCH_OMEGA_REL: 4.2, PITCH_ZETA_REL: 0.6, SPRING_SUBSTEP: 1/120, GAMMA_RATE: 4, GAMMA_SPEED_MIN: 0.35, GAMMA_SPEED_MAX: 1.4, AOA_MAX: 0.35, NOSE_UP_FLOOR: 0.35, HOVER_BLEED_T: 0.15, RECOVER_RAMP_T: 0.25 } as const`（Task 4/5 的常量一并在此定义）
  - `export interface PitchSpring { pitch: number; vel: number }`
  - `export function stepPitchSpring(s: PitchSpring, target: number, dt: number, omegaScale?: number): PitchSpring`——原地修改并返回 `s`。`|target| < |s.pitch|` 时为"回平"，用 `_REL` 参数，否则用 `_CMD` 参数；按 `SPRING_SUBSTEP` 切子步做半隐式欧拉：`vel += (ω²(target−pitch) − 2ζω·vel)·h; pitch += vel·h`。`omegaScale`（缺省 1）供 Task 4 的顶棚缓冲把 ω 乘 0.6。

- [ ] **Step 1: 写失败测试** `src/flight-v2.test.ts`

```ts
const run = (s: PitchSpring, target: number, secs: number, dt = 1 / 60, log?: number[]) => {
  for (let t = 0; t < secs - 1e-9; t += dt) { stepPitchSpring(s, target, dt); log?.push(s.pitch); }
  return s;
};
it('commands crisply: 0 -> 0.6 rad reaches 90% within 0.35 s, overshoot <= 2%', () => {
  const log: number[] = [];
  run({ pitch: 0, vel: 0 }, 0.6, 1.0, 1 / 60, log);
  expect(log[Math.round(0.35 * 60) - 1]).toBeGreaterThanOrEqual(0.54);
  expect(Math.max(...log)).toBeLessThanOrEqual(0.612);
});
it('releases slowly with a small overshoot: 0.6 -> 0', () => {
  const log: number[] = [];
  run({ pitch: 0.6, vel: 0 }, 0, 2.5, 1 / 60, log);
  expect(log[Math.round(0.5 * 60) - 1]).toBeGreaterThan(0.03);  // v1 在 0.3 s 时已低于 0.05
  expect(Math.min(...log)).toBeGreaterThanOrEqual(-0.08);
  expect(Math.min(...log)).toBeLessThanOrEqual(-0.02);           // 可见的过冲
  expect(Math.abs(log[Math.round(2.0 * 60) - 1])).toBeLessThan(0.017);
});
it('flies the same curve at 30 and 60 fps', () => {
  const a = run({ pitch: 0.6, vel: 0 }, 0, 1.2, 1 / 60);
  const b = run({ pitch: 0.6, vel: 0 }, 0, 1.2, 1 / 30);
  expect(Math.abs(a.pitch - b.pitch)).toBeLessThan(0.01);
});
it('survives a 0.1 s hitch and NaN input', () => {
  const s = run({ pitch: 0, vel: 0 }, 1.2, 1, 0.1);
  expect(Number.isFinite(s.pitch) && Math.abs(s.pitch - 1.2) < 0.05).toBe(true);
  stepPitchSpring(s, Number.NaN, 1 / 60);
  expect(Number.isFinite(s.pitch) && Number.isFinite(s.vel)).toBe(true);
});
```

- [ ] **Step 2: 运行确认失败** — `npx vitest run src/flight-v2.test.ts`。
- [ ] **Step 3: 实现 `FLIGHT_V2` 与 `stepPitchSpring`**；NaN target 视为保持当前 `pitch`，NaN/≤0 dt 直接返回。
- [ ] **Step 4: 运行确认通过。** 若过冲或回平时间不达标，只调 `PITCH_*` 常量，不改测试阈值。
- [ ] **Step 5: 提交** — `git add src/flight-v2.ts src/flight-v2.test.ts && git commit -m "feat(flight-v2): asymmetric pitch spring with soft release overshoot"`

---

### Task 4: 机头与轨迹分离 + 低速抬头权限（点①、④后半）

**Files:**
- Modify: `src/flight-v2.ts`、`src/flight-v2.test.ts`
- Modify: `src/game.ts`（`FlightState`、`createFlightState`、`stepFlight`、`stepCruise`、`integrate`）

**Interfaces:**
- Consumes: `FLIGHT_V2`、`stepPitchSpring`（Task 3）；`FeelMode`（Task 1）。
- Produces:
  - `export function gammaFollow(gamma: number, pitch: number, speed: number, dt: number, cruiseSpeed: number): number`——轨迹角向机头角做指数逼近，速率为 `GAMMA_RATE · clamp(speed/cruiseSpeed, GAMMA_SPEED_MIN, GAMMA_SPEED_MAX)`，返回前把 `|pitch − γ|` 钳到 `AOA_MAX` 以内。
  - `export function noseUpAuthority(speed: number, stallSpeed: number, cruiseSpeed: number): number`——`NOSE_UP_FLOOR + (1 − NOSE_UP_FLOOR)·smoothstep((speed − stall)/(cruise − stall))`；NaN 返回 `NOSE_UP_FLOOR`。
  - `FlightState` 新增 `gamma: number`（飞行轨迹俯仰角，rad）、`pitchVel: number`、`recoverRamp: number`；`createFlightState` 均初始化为 0。
  - `stepFlight(state, dt, input, groundHeight?, mode: FeelMode = 'v1')`。**v1 路径的唯一新增**：在 `stepFlight` 每个 return 前执行 `state.gamma = state.pitch; state.pitchVel = 0;`，让下游统一读 `gamma`。

- [ ] **Step 1: 写失败测试**（追加到 `src/flight-v2.test.ts`）

```ts
it('path lags the nose ~0.25 s at cruise, slower when slow', () => {
  const t63 = (speed: number) => { let g = 0, t = 0;
    while (g < 0.5 * 0.632 && t < 3) { g = gammaFollow(g, 0.5, speed, 1 / 60, 46); t += 1 / 60; } return t; };
  expect(t63(46)).toBeGreaterThan(0.22); expect(t63(46)).toBeLessThan(0.28);
  expect(t63(23)).toBeGreaterThanOrEqual(0.45);
});
it('caps the visible angle of attack', () => {
  expect(Math.abs(1.0 - gammaFollow(0, 1.0, 46, 1 / 60, 46))).toBeLessThanOrEqual(0.35 + 1e-9);
});
it('nose-up authority: full at cruise, floor at stall, monotonic', () => {
  expect(noseUpAuthority(46, 22, 46)).toBeCloseTo(1, 9);
  expect(noseUpAuthority(22, 22, 46)).toBeCloseTo(0.35, 9);
  expect(noseUpAuthority(10, 22, 46)).toBeCloseTo(0.35, 9);
  expect(noseUpAuthority(30, 22, 46)).toBeLessThan(noseUpAuthority(40, 22, 46));
  expect(noseUpAuthority(Number.NaN, 22, 46)).toBeCloseTo(0.35, 9);
});
it('v2 half pull-up builds climb with weight (vs v1 13.6 m/s at 0.1 s)', () => {
  const s = createFlightState(120); let prevY = s.pos.y; const climb: number[] = [];
  for (let i = 0; i < 60; i++) { stepFlight(s, 1 / 60, { x: 0, y: -0.5 }, undefined, 'v2'); climb.push((s.pos.y - prevY) * 60); prevY = s.pos.y; }
  expect(climb[5]).toBeLessThanOrEqual(8);          // t = 0.1 s
  expect(climb[47]).toBeGreaterThanOrEqual(14);     // t = 0.8 s；expo 后半杆约 0.26 杆量
  expect(s.pitch - s.gamma).toBeGreaterThanOrEqual(0); // 机头领先于轨迹
});
it('v1 mode keeps gamma pinned to pitch', () => {
  const s = createFlightState(120);
  for (let i = 0; i < 30; i++) stepFlight(s, 1 / 60, { x: 0, y: -0.5 });
  expect(s.gamma).toBe(s.pitch);
});
```

> 注：Task 4 的测试直接调用 `stepFlight`，不经过 `input.ts`，因此 `{y:-0.5}` 就是杆量 0.5，没有 expo。爬升率下限 14 m/s 按此计算；若实测偏差，调 `GAMMA_RATE`，不要放宽 `climb[5]` 的上限。

- [ ] **Step 2: 运行确认失败。**
- [ ] **Step 3: 实现。** `stepCruise` 的 v2 分支：
  - 杆量指令：`stickPitch = −MAX_PITCH·sy`，若为正（抬头）再乘 `noseUpAuthority(speed, STALL_SPEED, CRUISE_SPEED)`；
  - `descent`、`safePitch`、`climbRate`（顶棚缓冲判据）的计算改用 `gamma`（轨迹才代表真实升降）；海面缓冲的地板逻辑保持不变，仍作用在指令上；
  - 俯仰用 `stepPitchSpring` 替代 `attack(d, pitchAttack)`；顶棚缓冲条件成立时传 `omegaScale = 0.6`；
  - 失速压头（`STALL.NOSE_DROP`）仍作用在 `pitch` 上，之后再调用 `gamma = gammaFollow(...)`；
  - 能量方程里的 `sin(state.pitch)` 改成 `sin(state.gamma)`；进入悬停的条件仍用 `pitch`。
  - 非 cruise 相位（hover / pushover / fall）在 v2 下每步末尾执行 `gamma = pitch; pitchVel = 0`（轨迹只在巡航中与机头分离）。
  - `integrate(state, d, mode)`：`flightForward(yaw, mode === 'v2' ? gamma : pitch, _fwd)`；撞水抬头时 v2 同时执行 `gamma = max(gamma, WATER_PULLUP_PITCH)`。
  - `initGame` 的 `update()` 接线：L911 改为 `stepFlight(state, d, input.steer, opts.groundHeight, feelMode)`；L917 **继续保持 `plane.setPitch(state.pitch)`**（渲染机头姿态看 `pitch`，才能看到机头先抬起）；L945 `descent` 与 L1041 `sinkNow` 改用 `state.gamma`（v1 下 `gamma === pitch`，结果逐位一致）。
- [ ] **Step 4: 运行确认通过** — `npx vitest run src/flight-v2.test.ts`，以及全部旧飞行测试 `npx vitest run src/flight-*.test.ts src/game.test.ts` 不改动且全绿。
- [ ] **Step 5: 提交** — `git add src/flight-v2.ts src/flight-v2.test.ts src/game.ts && git commit -m "feat(flight-v2): separate nose attitude from flight path; speed-gated nose-up"`

---

### Task 5: 失速段速度渐变（点④前半）

**Files:**
- Modify: `src/game.ts`（`enterHover`、`stepHover`、`enterPushover`、`stepPushover`，均只在 v2 分支）
- Modify: `src/flight-v2.test.ts`

**Interfaces:**
- Consumes: `FLIGHT_V2.HOVER_BLEED_T`、`RECOVER_RAMP_T`、`FlightState.recoverRamp`（Task 3/4）。
- Produces: 无新导出。v2 下：
  - `enterHover` 不再把速度清零；`stepHover` 期间速度以固定斜率 `FLIGHT.STALL_SPEED / FLIGHT_V2.HOVER_BLEED_T` 线性降到 0，速度 > 0 时照常 `integrate(state, d, mode)`。
  - `enterPushover` 不再把速度瞬间置为 18，而是设 `state.recoverRamp = FLIGHT_V2.RECOVER_RAMP_T`；`stepPushover` 期间若 `state.recoverRamp > 0`，先减 `state.recoverRamp = Math.max(0, state.recoverRamp - d)`，再在 `state.speed < FLIGHT.RECOVERY_SPEED` 时向上斜坡补速 `state.speed = Math.min(FLIGHT.RECOVERY_SPEED, state.speed + (FLIGHT.RECOVERY_SPEED / FLIGHT_V2.RECOVER_RAMP_T) * d)`（仅在低于 `RECOVERY_SPEED` 时补，避免从巡航按死杆重入或提前推杆出悬停时把本已高于 18 的速度往下截断），之后照常叠加原有能量项。
  - `vy = −5`、`freeze`、`apexCooldown` 等其余行为不变。

- [ ] **Step 1: 写失败测试**

```ts
it('v2 pinned stick: no single-frame airspeed jump, still reaches the apex', () => {
  const s = createFlightState(120); let prev = s.speed, maxJump = 0, sawHover = false;
  for (let i = 0; i < 60 * 8; i++) {
    stepFlight(s, 1 / 60, { x: 0, y: -1 }, undefined, 'v2');
    maxJump = Math.max(maxJump, Math.abs(s.speed - prev)); prev = s.speed;
    if (s.phase === 'hover') sawHover = true;
  }
  expect(sawHover).toBe(true);
  expect(maxJump).toBeLessThanOrEqual(6);           // v1: 23.5 -> 0 一帧完成
});
it('v2 pushover does not climb back up after the hang (v1: +3 m)', () => {
  const s = createFlightState(120);
  while (s.phase !== 'pushover') stepFlight(s, 1 / 60, { x: 0, y: -1 }, undefined, 'v2');
  const y0 = s.pos.y; let maxY = y0;
  while (s.phase === 'pushover') { stepFlight(s, 1 / 60, { x: 0, y: 0 }, undefined, 'v2'); maxY = Math.max(maxY, s.pos.y); }
  expect(maxY - y0).toBeLessThanOrEqual(1.0);
});
it('v2 re-climb after recovery is speed-gated (v1: ~60 deg at 16 m/s)', () => {
  const s = createFlightState(120); let cruiseAgain = false, worst = 0;
  for (let i = 0; i < 60 * 10; i++) {
    stepFlight(s, 1 / 60, { x: 0, y: -1 }, undefined, 'v2');
    if (s.hadPushover && s.phase === 'cruise') cruiseAgain = true;
    if (cruiseAgain && s.phase === 'cruise' && s.speed < 30) worst = Math.max(worst, s.pitch);
  }
  expect(worst).toBeLessThanOrEqual(0.5);
});
```

- [ ] **Step 2: 运行确认失败。**
- [ ] **Step 3: 实现**（全部放在 `mode === 'v2'` 分支内，v1 分支逐字保留）。
- [ ] **Step 4: 运行确认通过**，并运行 `npx vitest run src/flight-*.test.ts` 确认 v1 全绿。不达标时只调 `HOVER_BLEED_T` / `RECOVER_RAMP_T` / `NOSE_UP_FLOOR`。
- [ ] **Step 5: 提交** — `git add src/game.ts src/flight-v2.test.ts && git commit -m "feat(flight-v2): ramp airspeed through the apex hang and pushover"`

---

### Task 6: 镜头 v2 骨架——去死区、上下分段跟随、轨迹前瞻、显式距离与悬停推镜（点⑤⑥⑧）

**Files:**
- Create: `src/camera-rig-v2.ts`
- Create: `src/camera-rig-v2.test.ts`
- Modify: `src/camera-rig.ts`——仅把 `poseKey` 里吊臂离地采样的 8 步循环抽成导出函数 `liftBoomForGround`，v1 改为调用它，行为不变
- Modify: `src/game.ts`（L755 选择 rig；L1004–1008 组装 pose）

**Interfaces:**
- Consumes: `expAlpha`、`clampTuning`、`CameraTuning`、`CameraRigHandle`、`FlightPose`、`Vec3`、`CAM_MIN_Y`、`CAM_LOOKAHEAD`、`CAM_PITCH_FOLLOW`、`CAM_PITCH_UP_MAX`、`CAM_PITCH_DOWN_MAX`、`CAM_BANK_FOLLOW`（均来自 `camera-rig.ts`）。
- Produces:
  - `camera-rig.ts`：`export function liftBoomForGround(px: number, py: number, pz: number, desired: Vec3, groundHeight: (x: number, z: number) => number): void`（原地抬高 `desired.y`）。
  - `FlightPose` 新增可选字段 `hover?: boolean`（v1 忽略）。
  - `camera-rig-v2.ts`：
    - `export const CAMERA_V2 = { POS_OMEGA_H: 5, POS_OMEGA_V: 3.5, DIST_MIN: 38, DIST_MAX: 44, PITCH_LAMBDA: 2.5, HOVER_PUSH: 3, HOVER_PUSH_IN: 0.12, HOVER_PUSH_OUT: 0.6, TURN_LOOK_K: 4.5, TURN_LOOK_MAX: 5, TURN_LOOK_LAMBDA: 3 } as const`（Task 7 的常量也在此定义）
    - `export function springTrack(s: { x: number; v: number }, target: number, targetVel: number, omega: number, dt: number): void`——临界阻尼并带速度前馈：`a = ω²(target − x) + 2ω(targetVel − v)`，按 1/120 s 子步积分。匀速运动时稳态滞后为 0，速度突变时才出现瞬时滞后。
    - `export function initCameraRigV2(camera, tuning?, groundHeight?): CameraRigHandle`

  机位算法（每帧）：
  1. 由本帧与上帧飞机位置差得到飞机速度；`trackX/Y/Z` 分别用 `springTrack` 跟踪飞机位置（水平 ω=`POS_OMEGA_H`，垂直 ω=`POS_OMEGA_V`）。完全不做死区。
  2. 轨迹仰角平滑值 `pathPitch` 以 `PITCH_LAMBDA` 追 `atan2(forward.y, 水平长度)`；镜头环绕俯仰 `pitch = clamp(pathPitch · pitchFollow, -CAM_PITCH_DOWN_MAX, CAM_PITCH_UP_MAX)`；水平朝向直接取 `pose.forward` 的水平分量（转弯的层次由 Task 7 负责）。
  3. 吊臂长度 `boom = lerp(DIST_MIN, DIST_MAX, speed01) · (tuningNow.distance / CAM_DISTANCE) − HOVER_PUSH·push01`（默认 `tuningNow.distance === CAM_DISTANCE` 时比例为 1，同时保留 `?cam=` 调距预设）；`push01` 在 `pose.hover` 上升沿后 `HOVER_PUSH_IN` 秒内用 smoothstep 升到 1，悬停期间保持，结束后 `HOVER_PUSH_OUT` 秒内回到 0。
  4. 机位 = 跟踪点 `(trackX, trackY, trackZ)` + 按 `pitch` 环绕的吊臂偏移（与 v1 `poseKey` 的几何相同，`distance → boom`，`height` 沿用 tuning）；随后依次应用 `liftBoomForGround`、`CAM_MIN_Y` 和相机自身离地 +2 m 的约束（同 v1 的 L264–269）。
  5. 瞄准点 = **跟踪点 `(trackX, trackY + CAM_AIM_HEIGHT, trackZ)`** + 按 `pathPitch` 构成的轨迹前瞻向量 `· lead`（`(fx·cos(pathPitch), sin(pathPitch), fz·cos(pathPitch)) · lead`），`lead = CAM_LOOKAHEAD·(0.35 + 0.65·speed01)`；再按 v1 的 `CAM_AIM_LAMBDA` 平滑。这样起拉瞬间 `pos.y` 先领先于 `trackY`，飞机在画面里明显上抬；稳定爬升后 `trackY` 追平 `pos.y`，`pathPitch` 前瞻接管并留出上方天空。
  6. 滚转与 FOV 同 v1（`bankFollow`、`fovKick` 照常由 director 注入）。
  7. `reset(pose)`：吸附到位，跟踪速度清零，`pathPitch` 直接吸附到目标值，`push01 = 0`。
  - game.ts 中：`rig = feelMode === 'v2' ? initCameraRigV2(...) : initCameraRig(...)`；v2 下组装 pose 时 `flightForward(state.yaw, state.gamma, pose.forward)`、`pose.hover = state.phase === 'hover'`（v1 继续用 `state.pitch`，`gamma` 在 v1 下等于 `pitch`，结果一致）。

- [ ] **Step 1: 写失败测试** `src/camera-rig-v2.test.ts`（用 `new THREE.PerspectiveCamera(60, 9/16, 0.5, 5000)`，`project()` 求屏幕坐标，同会话探针）

```ts
it('springTrack has zero steady-state lag at constant velocity', () => {
  const s = { x: 0, v: 46 }; let target = 0;
  for (let i = 0; i < 240; i++) { target += 46 / 60; springTrack(s, target, 46, 5, 1 / 60); }
  expect(Math.abs(s.x - target)).toBeLessThan(0.05);
});
it('frames the plane at the same place whatever the heading (no world-axis dead zone)', () => {
  for (const yaw of [0, Math.PI / 4, 2.0, -2.6]) {
    const scr = flyStraight(yaw, 3 /* s */);            // 测试内辅助函数：直飞后返回飞机的屏幕坐标
    expect(Math.abs(scr.x)).toBeLessThan(0.005);
  }
});
it('keeps v1 cruise framing: camera-to-plane ~40 m at cruise', () => {
  expect(cruiseDistance()).toBeGreaterThan(38.5); expect(cruiseDistance()).toBeLessThan(41.5);
});
it('pushes in on the apex hover and settles back', () => {
  const { minDuringHover, before, oneSecAfter } = hoverPushProbe();
  expect(before - minDuringHover).toBeGreaterThanOrEqual(2);
  expect(before - minDuringHover).toBeLessThanOrEqual(3.5);
  expect(Math.abs(oneSecAfter - before)).toBeLessThan(0.5);
});
it('keeps the camera above terrain', () => {
  // groundHeight 在飞机后方 15–40 m 返回 50，飞机在 y=40 处直飞
  expect(minCameraClearance()).toBeGreaterThanOrEqual(2);
});
it('survives NaN poses and 0.1 s hitches without NaN', () => {
  expect(hitchProbe().every(Number.isFinite)).toBe(true);
});
```

`flyStraight` / `cruiseDistance` / `hoverPushProbe` / `minCameraClearance` / `hitchProbe` 都是测试文件内的辅助函数，直接驱动 `initCameraRigV2` 与手工构造的 `FlightPose`（`hoverPushProbe` 让 `pose.hover` 在 1.0–1.6 s 为 true，`speed01` 全程固定 0.27，以便单独测出推镜量；巡航时吊臂约 39.6 m，加上高度后实测距离约 40 m）。

- [ ] **Step 2: 运行确认失败。**
- [ ] **Step 3: 实现 `liftBoomForGround` 的抽取（先跑 `npx vitest run src/camera-rig.test.ts` 确认 v1 仍全绿），再实现 `camera-rig-v2.ts` 与 game.ts 的接线。**
- [ ] **Step 4: 运行确认通过** — `npx vitest run src/camera-rig-v2.test.ts src/camera-rig.test.ts`。
- [ ] **Step 5: 提交** — `git add src/camera-rig.ts src/camera-rig-v2.ts src/camera-rig-v2.test.ts src/game.ts && git commit -m "feat(camera-v2): spring-tracked chase, no dead zone, path look-ahead, apex push-in"`

---

### Task 7: 转弯时往弯里看（点⑦）

**Files:**
- Modify: `src/camera-rig-v2.ts`、`src/camera-rig-v2.test.ts`

**Interfaces:**
- Consumes: `CAMERA_V2.TURN_LOOK_K / TURN_LOOK_MAX / TURN_LOOK_LAMBDA`（Task 6）。
- Produces: 无新导出。rig 内部由前后帧 `forward` 的水平夹角除以 dt 估算偏航速率（rad/s，正值为右转），用 `TURN_LOOK_LAMBDA` 平滑；瞄准点沿机身右向量偏移 `clamp(yawRate·TURN_LOOK_K, ±TURN_LOOK_MAX)` 米。dt ≤ 0 或结果非有限时，偏航速率按 0 处理。

- [ ] **Step 1: 写失败测试**（驱动 `stepFlight(..., 'v2')`：满杆右转 2 s 后松杆，与会话探针相同）

```ts
it('looks into a right turn consistently and recentres after it', () => {
  const xs = turnProbe(); // [{t, x}]，60 Hz
  const onset = xs.filter(p => p.t < 1.0);
  const held = xs.filter(p => p.t >= 1.0 && p.t <= 2.0);
  const after = xs.filter(p => p.t >= 3.5);
  expect(Math.max(...onset.map(p => p.x))).toBeLessThanOrEqual(0.03);   // v1 先往右偏 +0.07
  for (const p of held) { expect(p.x).toBeLessThanOrEqual(-0.08); expect(p.x).toBeGreaterThanOrEqual(-0.3); }
  for (const p of after) expect(Math.abs(p.x)).toBeLessThan(0.02);       // v1 残留 +0.08
});
it('yaw-rate estimate is finite on a zero dt and on a heading wrap', () => {
  expect(wrapProbe().every(Number.isFinite)).toBe(true); // 航向跨 ±π
});
```

- [ ] **Step 2: 运行确认失败。**
- [ ] **Step 3: 实现**；夹角用 `atan2(cross, dot)` 计算，天然处理 ±π 跨越。
- [ ] **Step 4: 运行确认通过。** 不达标时只调 `TURN_LOOK_*` 和 `POS_OMEGA_H`。
- [ ] **Step 5: 提交** — `git add src/camera-rig-v2.ts src/camera-rig-v2.test.ts && git commit -m "feat(camera-v2): turn look-ahead toward the inside of the turn"`

---

### Task 8: 震动改用相机局部坐标 + 速度颤动（点⑨）

**Files:**
- Modify: `src/camera-rig-v2.ts`、`src/camera-rig-v2.test.ts`
- Modify: `src/feel.ts`（`initFeel` 加 `mode` 参数）、`src/feel.test.ts`
- Modify: `src/game.ts`（L756 `initFeel(scene, opts.motionRefined)`）

**Interfaces:**
- Consumes: `FeelMode`（不反向依赖 `camera-rig-v2.ts`）。
- Produces:
  - `src/feel.ts`：`export const SPEED_RUMBLE_V2 = 0.035`；`initFeel(scene, refined = false, mode: FeelMode = 'v1')`。v2 下在 `shakeSample(...)` 之后、`shakeScale` 汇总点之前叠加一层**不经平方**的速度颤动：`amp = SPEED_RUMBLE_V2 · speed01²`，`shake.y += amp·sin(clock·TAU·9)`，`shake.x += 0.7·amp·sin(clock·TAU·13 + 1.1)`。v1 路径逐字不变。
  - rig v2 中，`shake` 解释为**相机局部**偏移（x=右，y=上，z=后）：先不带 shake 执行 `lookAt` 和滚转，再按 `camera.quaternion` 把 shake 旋到世界坐标后加到位置上；之后再做 `CAM_MIN_Y` 与离地 +2 m 钳制。

- [ ] **Step 1: 写失败测试**

```ts
// camera-rig-v2.test.ts
it('applies shake in camera-local axes, independent of heading', () => {
  for (const yaw of [0, Math.PI / 2, 2.4]) {
    const d = shakeScreenDelta(yaw, { x: 0.5, y: 0, z: 0 }); // 同一帧有/无 shake 时飞机屏幕坐标之差
    expect(Math.abs(d.x)).toBeGreaterThan(0.005);          // 横向抖动在任何航向下都可见
    expect(Math.abs(d.y)).toBeLessThan(Math.abs(d.x) * 0.2);
  }
});
// feel.test.ts
it('v2 adds a visible speed rumble at full speed; v1 unchanged', () => {
  const v2 = maxShakeOver1s('v2', 1);  const v1 = maxShakeOver1s('v1', 1);
  expect(v2).toBeGreaterThan(0.02); expect(v2).toBeLessThan(0.06);
  expect(v1).toBeLessThan(0.01);                         // 现状 ≈ 0.004
  expect(maxShakeOver1s('v2', 0)).toBeLessThan(1e-6);    // 静止时没有颤动
});
it('v2 speed rumble respects the comfort shake scale', () => {
  expect(maxShakeOver1s('v2', 1, 0.4)).toBeLessThan(maxShakeOver1s('v2', 1) * 0.45);
});
```

- [ ] **Step 2: 运行确认失败。**
- [ ] **Step 3: 实现**；game.ts 改为 `initFeel(scene, opts.motionRefined, feelMode)`。
- [ ] **Step 4: 运行确认通过** — `npx vitest run src/feel.test.ts src/camera-rig-v2.test.ts`。
- [ ] **Step 5: 提交** — `git add src/feel.ts src/feel.test.ts src/camera-rig-v2.ts src/camera-rig-v2.test.ts src/game.ts && git commit -m "feat(feel-v2): camera-local shake and a linear speed rumble"`

---

### Task 9: 整体验收 + 试飞

**Files:**
- Create: `src/feel-v2-accept.test.ts`
- Modify: `README.md`——在文件表补 `src/flight-v2.ts`、`src/camera-rig-v2.ts`，在查询参数说明里补 `?feel=v1`

**Interfaces:**
- Consumes: 前面所有任务。测试内复刻会话探针：直接调用 `stepFlight(..., 'v2')`（不经 `expoCurve`，与前序任务和会话探针口径一致）+ `initCameraRigV2` + `project()`。

- [ ] **Step 1: 写验收测试**（以下五个场景对应会话探针的五组数据，阈值即 v2 的目标）

```ts
it('half pull-up: plane rises in frame first, then the camera catches up', () => {
  const r = scenario('pull');  // 杆量 −0.5 保持 1.5 s 后松杆
  expect(Math.max(...r.scrY.slice(0, 36))).toBeGreaterThanOrEqual(0.08);      // 前 0.6 s；v1 仅 0.04
  const steady = r.scrY.slice(60, 90);                                         // 1.0–1.5 s 稳定爬升
  expect(Math.max(...steady)).toBeLessThanOrEqual(0.02);
  expect(Math.min(...steady)).toBeGreaterThanOrEqual(-0.15);
  expect(Math.max(...r.scrY.map(Math.abs))).toBeLessThanOrEqual(0.35);
});
it('full dive and turn never push the plane out of the portrait frame', () => {
  for (const name of ['dive', 'turn', 'full'] as const) {
    const r = scenario(name);
    expect(Math.max(...r.scrX.map(Math.abs), ...r.scrY.map(Math.abs))).toBeLessThanOrEqual(0.35);
  }
});
it('flies the same pull-up at 30 and 60 fps', () => {
  const a = scenario('pull', 1 / 60), b = scenario('pull', 1 / 30);
  expect(Math.abs(a.final.gamma - b.final.gamma)).toBeLessThan(0.02);
  expect(Math.abs(a.final.y - b.final.y)).toBeLessThan(1.0);
});
it('v2 dive does not hit the water more often than v1', () => {
  // 从 40 m 满杆俯冲 1.5 s 后松杆，统计 waterHit > 0 的帧数
  expect(waterHits('v2')).toBeLessThanOrEqual(waterHits('v1'));
});
```

- [ ] **Step 2: 运行** — `npx vitest run src/feel-v2-accept.test.ts`。不达标时回到对应任务调该任务的常量，不放宽阈值；若确实需要改阈值，先停下来问作者。
- [ ] **Step 3: 全量回归** — `npm test` 全绿；`npx tsc --noEmit` 无报错。
- [ ] **Step 4: 交作者试飞**（需在沙箱外启动 dev server：`npm run dev`），作者按下表在手机竖屏上对比：

| 对比项 | 地址 |
|---|---|
| 新手感 | `http://localhost:5173/` |
| 旧手感 | `http://localhost:5173/?feel=v1` |

  试飞清单：半杆拉起→松杆；满杆拉到失速→悬停推镜→改出；贴海低空俯冲→改平；满杆左右转各 3 秒；云中穿行（震动方向）。作者给出的调参意见只改 `FLIGHT_V2` / `CAMERA_V2` 常量，并同步更新相应测试的阈值说明。
- [ ] **Step 5: 提交** — `git add src/feel-v2-accept.test.ts README.md && git commit -m "test(feel-v2): end-to-end acceptance for flight + camera v2; document ?feel=v1"`
