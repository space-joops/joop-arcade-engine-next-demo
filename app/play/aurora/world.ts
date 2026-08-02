// 오로라 표류 — 게임 상태와 시뮬레이션. **그리기 코드는 한 줄도 없다.**
//
// 물리·수거 판정·아이템 추첨은 전부 joop-arcade-engine/core 의 순수 함수를 그대로 쓴다.
// 즉 이 페이지는 "그림만 새로 그린 같은 게임"이다 — 엔진의 코어/렌더러 분리가 실제로 되는지에 대한
// 두 번째 증거물이다(첫 번째는 /headless).
//
// 엔진 ArcadeGame.tsx 에서 이식한 것: 스폰 기하(화면 네 변 밖 → 뷰 안쪽을 향해 표류),
// 자력 흡인(반경 안에서 끌어당기고 속도 상한), 연료 소진 후 4초 회생 유예, 디스폰 반경.
// 상수만 '멍 때리기' 쪽으로 조정했다(AURORA_CONFIG 주석 참조).

import {
  DEFAULT_ARCADE_CONFIG,
  applyThrust,
  collides,
  pickArcadeItem,
  type ArcadeConfig,
  type ArcadeItem,
  type Vec,
} from "joop-arcade-engine/core";

import { TONE, type ToneIndex } from "./palette";

/**
 * 밸런스 — 엔진 기본값 대비 전부 "느긋한" 쪽으로 옮겼다.
 * 기본값은 한 판 60~90초에 맞춰져 있어 이슈가 말하는 "멍 때리기"에는 너무 조급하다.
 * maxSpeed 만 0.9 를 유지하는데, 계기판에 찍히는 0.9 가 그대로 최대치라는 감각을 주기 위해서다.
 */
export const AURORA_CONFIG: ArcadeConfig = {
  ...DEFAULT_ARCADE_CONFIG,
  fuel: 150,
  fuelBurn: 8,
  thrust: 1.0,
  maxSpeed: 0.9,
  spawnInterval: 0.95,
  fuelItemRatio: 0.17,
};

export const SHIP_R = 0.065; // 엔진과 동일 — 수거 판정 반경
const MAX_ITEMS = 40; // 엔진 60. 파스텔 화면은 비어 있어야 고요하다

// 자력 — 반경을 넓히고 인력을 낮췄다.
// "낚아챈다"가 아니라 "천천히, 그러나 반드시 온다"로 바꾸는 게 힐링감의 핵심이다.
const MAGNET_R = 0.27; // 엔진 0.22
const MAGNET_PULL = 1.8; // 엔진 2.5
const MAGNET_VMAX = 0.5; // 엔진과 동일

// 수거 나선 — 탄도가 아니라 목표 추적이라야 "빨려든다"가 된다.
const SUCK_A = 1.4; // 반경 가속
const SUCK_W = 0.9; // 접선 스월
const SPARK_DRAG = 1.8;

const SPARK_POOL = 360;
const RIPPLE_POOL = 12;

export type Floating = {
  item: ArcadeItem;
  pos: Vec;
  vel: Vec;
  rot: number;
  rotV: number;
  /** 스펙큘러 스윕·형상 지터용 고정 시드 */
  seed: number;
  /** 자력권에 들어와 별가루를 흘리기 시작한 뒤의 누적 시간 */
  trail: number;
};

/** mode 0 = 수거 흡입, 1 = 분사 플룸. 죽은 입자는 [count, POOL) 구간으로 swap 된다. */
export type Spark = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  tone: ToneIndex;
  size: number;
  spin: number;
  mode: 0 | 1;
};

export type Ripple = { x: number; y: number; life: number; maxLife: number; tone: ToneIndex };

export type WorldMode = "ready" | "play" | "coast" | "paused";

export type World = {
  pos: Vec;
  vel: Vec;
  /** 카메라 — 로봇에 못박지 않고 지수 스무딩 + 속도 리드로 따라간다 */
  cam: Vec;
  /** 마지막으로 분사한 방향(로봇 기울기·플룸 방향) */
  facing: Vec;
  fuel: number;
  collected: number;
  eaten: number;
  elapsed: number;
  /** 눈이 밝아지는 흡수 글로우 0~1 — 수거할 때마다 차오르고 서서히 식는다 */
  glow: number;
  items: Floating[];
  sparks: Spark[];
  sparkCount: number;
  ripples: Ripple[];
  rippleCount: number;
  spawnTimer: number;
  emptySince: number | null;
  reduceMotion: boolean;
};

export type StepInput = { dir: Vec | null; strength: number };

/** 수거·연료 이벤트 — 소리와 HUD 펄스를 이 배열로 위임한다(world 는 부수효과를 내지 않는다). */
export type StepEvents = {
  collected: number;
  fuelPicked: boolean;
  /** 연료 마일스톤 교차(0.25 / 0.10). 엔진처럼 1.2초마다 반복하지 않는다 */
  fuelMilestone: number | null;
  ended: boolean;
};

const mkSpark = (): Spark => ({
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  life: 0,
  maxLife: 1,
  tone: 0,
  size: 1,
  spin: 1,
  mode: 0,
});

export function createWorld(reduceMotion: boolean): World {
  return {
    pos: { x: 0, y: 0 },
    vel: { x: 0, y: 0 },
    cam: { x: 0, y: 0 },
    facing: { x: 0, y: -1 },
    fuel: AURORA_CONFIG.fuel,
    collected: 0,
    eaten: 0,
    elapsed: 0,
    glow: 0,
    items: [],
    // 풀은 한 번만 할당한다. 프레임마다 push/splice 하면 minor GC 가 히치를 만든다.
    sparks: Array.from({ length: SPARK_POOL }, mkSpark),
    sparkCount: 0,
    ripples: Array.from({ length: RIPPLE_POOL }, () => ({
      x: 0,
      y: 0,
      life: 0,
      maxLife: 1,
      tone: 0 as ToneIndex,
    })),
    rippleCount: 0,
    spawnTimer: 0.8,
    emptySince: null,
    reduceMotion,
  };
}

/** 판을 리셋한다 — 언마운트 없이 제자리에서. 배경이 끊기지 않는 게 중요하다. */
export function resetWorld(w: World, halfW: number, halfH: number) {
  w.pos = { x: 0, y: 0 };
  w.vel = { x: 0, y: 0 };
  w.cam = { x: 0, y: 0 };
  w.facing = { x: 0, y: -1 };
  w.fuel = AURORA_CONFIG.fuel;
  w.collected = 0;
  w.eaten = 0;
  w.elapsed = 0;
  w.glow = 0;
  w.items.length = 0;
  w.sparkCount = 0;
  w.rippleCount = 0;
  w.spawnTimer = 0.8;
  w.emptySince = null;
  seedInView(w, halfW, halfH);
}

// ── 스폰 ──────────────────────────────────────────────────────────

function pushItem(w: World, item: ArcadeItem, pos: Vec, vel: Vec) {
  if (w.items.length >= MAX_ITEMS) return;
  w.items.push({
    item,
    pos,
    vel,
    rot: Math.random() * Math.PI * 2,
    rotV: w.reduceMotion ? 0 : (Math.random() - 0.5) * 0.85,
    seed: Math.random() * 1000,
    trail: 0,
  });
}

/** 화면 네 변 바깥에서 진입해 뷰 안쪽을 향해 표류 — 반드시 화면을 가로지른다(엔진과 동일 기하). */
function spawn(w: World, halfW: number, halfH: number) {
  const item = pickArcadeItem(AURORA_CONFIG, Math.random(), Math.random());
  const edge = Math.floor(Math.random() * 4);
  const along = Math.random() * 2 - 1;
  const hw = halfW + 0.1;
  const hh = halfH + 0.1;
  const pos: Vec =
    edge === 0
      ? { x: w.pos.x + along * hw, y: w.pos.y - hh }
      : edge === 1
        ? { x: w.pos.x + along * hw, y: w.pos.y + hh }
        : edge === 2
          ? { x: w.pos.x - hw, y: w.pos.y + along * hh }
          : { x: w.pos.x + hw, y: w.pos.y + along * hh };

  const target: Vec = {
    x: w.pos.x + (Math.random() * 2 - 1) * halfW * 0.6,
    y: w.pos.y + (Math.random() * 2 - 1) * halfH * 0.6,
  };
  const d = Math.hypot(target.x - pos.x, target.y - pos.y) || 1;
  const speed = 0.04 + Math.random() * 0.1;
  pushItem(w, item, pos, {
    x: ((target.x - pos.x) / d) * speed,
    y: ((target.y - pos.y) / d) * speed,
  });
}

/** 시작 프리시드 — 첫 프레임부터 쓰레기밭이 보이게 뷰 안쪽에 미리 흩뿌린다. */
export function seedInView(w: World, halfW: number, halfH: number) {
  for (let i = 0; i < 7; i++) {
    const item = pickArcadeItem(AURORA_CONFIG, 1, Math.random()); // kindRoll 1 → 연료 제외
    const pos: Vec = {
      x: w.pos.x + (Math.random() * 2 - 1) * halfW * 0.85,
      y: w.pos.y + (Math.random() * 2 - 1) * halfH * 0.85,
    };
    if (Math.hypot(pos.x - w.pos.x, pos.y - w.pos.y) < SHIP_R * 3.5) continue;
    const ang = Math.random() * Math.PI * 2;
    const speed = 0.025 + Math.random() * 0.06;
    pushItem(w, item, pos, { x: Math.cos(ang) * speed, y: Math.sin(ang) * speed });
  }
}

// ── 파티클 풀 ─────────────────────────────────────────────────────

function takeSpark(w: World): Spark | null {
  if (w.sparkCount >= w.sparks.length) return null;
  return w.sparks[w.sparkCount++];
}

/** swap-remove — 배열 순서는 의미가 없으므로 마지막 살아있는 원소와 바꾸고 개수만 줄인다. */
function killSpark(w: World, i: number) {
  const last = --w.sparkCount;
  if (i !== last) {
    const t = w.sparks[i];
    w.sparks[i] = w.sparks[last];
    w.sparks[last] = t;
  }
}

function emitBurst(w: World, at: Vec, tone: ToneIndex, n: number) {
  const count = w.reduceMotion ? Math.max(3, Math.round(n * 0.4)) : n;
  for (let i = 0; i < count; i++) {
    const s = takeSpark(w);
    if (!s) return;
    const a = Math.random() * Math.PI * 2;
    const v = 0.06 + Math.random() * 0.16;
    s.x = at.x + Math.cos(a) * 0.012;
    s.y = at.y + Math.sin(a) * 0.012;
    s.vx = Math.cos(a) * v;
    s.vy = Math.sin(a) * v;
    s.maxLife = (0.6 + Math.random() * 0.5) * (w.reduceMotion ? 0.6 : 1);
    s.life = s.maxLife;
    s.tone = tone;
    s.size = 0.6 + Math.random() * 0.8;
    s.spin = Math.random() < 0.5 ? -1 : 1;
    s.mode = 0;
  }
}

/** 자력권에 들어온 파편이 흘리는 별가루 — 수거되기 전부터 "곧 온다"를 알린다. */
function emitTrail(w: World, at: Vec, tone: ToneIndex) {
  const s = takeSpark(w);
  if (!s) return;
  s.x = at.x + (Math.random() - 0.5) * 0.03;
  s.y = at.y + (Math.random() - 0.5) * 0.03;
  s.vx = (Math.random() - 0.5) * 0.04;
  s.vy = (Math.random() - 0.5) * 0.04;
  s.maxLife = 0.45;
  s.life = s.maxLife;
  s.tone = tone;
  s.size = 0.4 + Math.random() * 0.4;
  s.spin = Math.random() < 0.5 ? -1 : 1;
  s.mode = 0;
}

function emitPlume(w: World, dir: Vec, strength: number) {
  const s = takeSpark(w);
  if (!s) return;
  const jx = (Math.random() - 0.5) * 0.03;
  const jy = (Math.random() - 0.5) * 0.03;
  s.x = w.pos.x - dir.x * 0.075 + jx;
  s.y = w.pos.y - dir.y * 0.075 + jy;
  s.vx = w.vel.x * 0.3 - dir.x * (0.16 + 0.22 * strength) + jx * 2;
  s.vy = w.vel.y * 0.3 - dir.y * (0.16 + 0.22 * strength) + jy * 2;
  s.maxLife = 0.55;
  s.life = s.maxLife;
  s.tone = Math.random() < 0.55 ? 0 : 1;
  s.size = 0.7 + Math.random() * 0.6;
  s.spin = 1;
  s.mode = 1;
}

function emitRipple(w: World, at: Vec, tone: ToneIndex) {
  const i = w.rippleCount < w.ripples.length ? w.rippleCount++ : 0;
  const r = w.ripples[i];
  r.x = at.x;
  r.y = at.y;
  r.maxLife = 0.55;
  r.life = r.maxLife;
  r.tone = tone;
}

const toneOf = (item: ArcadeItem): ToneIndex =>
  item.kind === "fuel" ? 1 : ((item.value % TONE.length) as ToneIndex);

// ── 시뮬레이션 ────────────────────────────────────────────────────

export function step(
  w: World,
  dt: number,
  input: StepInput,
  halfW: number,
  halfH: number,
  mode: WorldMode,
): StepEvents {
  const ev: StepEvents = { collected: 0, fuelPicked: false, fuelMilestone: null, ended: false };
  const playing = mode === "play";
  const cfg = AURORA_CONFIG;

  if (playing) w.elapsed += dt;
  w.glow = Math.max(0, w.glow - dt * 1.6);

  const dir = playing ? input.dir : null;
  const strength = playing ? input.strength : 0;

  const before = w.fuel / cfg.fuel;
  w.vel = applyThrust(w.vel, dir, strength, dt, cfg, w.fuel);
  w.pos.x += w.vel.x * dt;
  w.pos.y += w.vel.y * dt;

  if (dir && strength > 0 && w.fuel > 0) {
    w.fuel = Math.max(0, w.fuel - cfg.fuelBurn * strength * dt);
    w.facing = dir;
    if (!w.reduceMotion) emitPlume(w, dir, strength);
  }

  // 연료 경고는 마일스톤 교차 시 1회씩만. 엔진은 25% 미만에서 1.2초마다 반복하는데,
  // square 파 이중 펄스가 1.2초마다 울리는 건 이 게임의 정서와 정면으로 충돌한다.
  const after = w.fuel / cfg.fuel;
  if (playing) {
    for (const m of [0.25, 0.1]) {
      if (before > m && after <= m) ev.fuelMilestone = m;
    }
  }

  // 연료 소진 — 관성으로 표류하는 동안 연료를 주우면 회생(엔진과 동일한 4초 유예).
  if (playing) {
    if (w.fuel <= 0) {
      if (w.emptySince === null) w.emptySince = w.elapsed;
      const coasting = Math.hypot(w.vel.x, w.vel.y);
      if (w.elapsed - w.emptySince > 4 || coasting < 0.02) ev.ended = true;
    } else {
      w.emptySince = null;
    }
  }

  // 생성 — coast/ready 에서는 새로 만들지 않고 이미 있는 것만 흐르게 둔다.
  if (playing) {
    w.spawnTimer -= dt;
    if (w.spawnTimer <= 0) {
      spawn(w, halfW, halfH);
      w.spawnTimer = cfg.spawnInterval;
    }
  }

  // 이동 · 자력 · 수거
  const despawnR = Math.max(halfW, halfH) * 2.4;
  for (let i = w.items.length - 1; i >= 0; i--) {
    const f = w.items[i];
    const ddx = w.pos.x - f.pos.x;
    const ddy = w.pos.y - f.pos.y;
    const dd = Math.hypot(ddx, ddy);

    if (playing && dd < MAGNET_R && dd > 1e-6) {
      const pull = MAGNET_PULL * (1 - dd / MAGNET_R) * dt;
      f.vel.x += (ddx / dd) * pull;
      f.vel.y += (ddy / dd) * pull;
      const vm = Math.hypot(f.vel.x, f.vel.y);
      if (vm > MAGNET_VMAX) {
        f.vel.x = (f.vel.x / vm) * MAGNET_VMAX;
        f.vel.y = (f.vel.y / vm) * MAGNET_VMAX;
      }
      f.trail += dt;
      if (f.trail > 0.08 && !w.reduceMotion) {
        f.trail = 0;
        emitTrail(w, f.pos, toneOf(f.item));
      }
    }

    f.pos.x += f.vel.x * dt;
    f.pos.y += f.vel.y * dt;
    f.rot += f.rotV * dt;

    if (playing && collides(w.pos, SHIP_R, f.pos, f.item.size / 2)) {
      const tone = toneOf(f.item);
      // 이슈 4번: "수거! +1" 텍스트와 원을 제거하고 빨려드는 입자로 대체한다.
      // 숫자를 한 번도 보여주지 않지만 value 를 입자 개수로 실어 "큰 걸 먹었다"가 전해진다.
      emitBurst(w, f.pos, tone, 12 + f.item.value * 3);
      emitRipple(w, f.pos, tone);
      w.glow = Math.min(1, w.glow + 0.5);

      if (f.item.kind === "fuel") {
        w.fuel = Math.min(cfg.fuel, w.fuel + f.item.value);
        ev.fuelPicked = true;
      } else {
        w.collected += f.item.value;
        w.eaten += 1;
        ev.collected += 1;
      }
      w.items.splice(i, 1);
      continue;
    }

    if (Math.hypot(f.pos.x - w.pos.x, f.pos.y - w.pos.y) > despawnR) w.items.splice(i, 1);
  }

  stepSparks(w, dt);
  stepRipples(w, dt);
  stepCamera(w, dt);
  return ev;
}

function stepSparks(w: World, dt: number) {
  for (let i = w.sparkCount - 1; i >= 0; i--) {
    const s = w.sparks[i];
    s.life -= dt;
    if (s.life <= 0) {
      killSpark(w, i);
      continue;
    }

    if (s.mode === 0) {
      // 로그 나선 흡입 — 매 프레임 "현재 로봇 위치"를 향하므로 로봇이 움직여도 따라온다.
      const dx = w.pos.x - s.x;
      const dy = w.pos.y - s.y;
      const d = Math.hypot(dx, dy) || 1e-6;
      const nx = dx / d;
      const ny = dy / d;
      const k = 1 - s.life / s.maxLife;

      // 반경 가속은 후반으로 갈수록 급해지고(k²), 스월은 가까울수록 빨리 감기다 마지막에 풀린다.
      const radial = SUCK_A * (0.35 + k * k * 3.2);
      const swirl = w.reduceMotion ? 0 : (SUCK_W * (1 - k)) / (0.25 + d * 6);

      s.vx += (nx * radial + -ny * swirl * s.spin) * dt;
      s.vy += (ny * radial + nx * swirl * s.spin) * dt;
      s.vx *= 1 - SPARK_DRAG * dt;
      s.vy *= 1 - SPARK_DRAG * dt;

      if (d < SHIP_R * 0.5) {
        w.glow = Math.min(1, w.glow + 0.12);
        killSpark(w, i);
        continue;
      }
    }

    s.x += s.vx * dt;
    s.y += s.vy * dt;
  }
}

function stepRipples(w: World, dt: number) {
  for (let i = w.rippleCount - 1; i >= 0; i--) {
    const r = w.ripples[i];
    r.life -= dt;
    if (r.life <= 0) {
      const last = --w.rippleCount;
      if (i !== last) {
        const t = w.ripples[i];
        w.ripples[i] = w.ripples[last];
        w.ripples[last] = t;
      }
    }
  }
}

/**
 * 카메라 — 진행 방향으로 살짝 앞서 보고, 지수 스무딩으로 따라간다.
 * k = 1 - exp(-rate·dt) 라야 프레임레이트에 독립적이다. lerp(a, b, dt*rate) 형태는
 * 30fps 와 120fps 에서 다른 속도가 나오는 흔한 버그다.
 */
function stepCamera(w: World, dt: number) {
  const tx = w.pos.x + w.vel.x * 0.12;
  const ty = w.pos.y + w.vel.y * 0.12;
  const k = 1 - Math.exp(-3.2 * dt);
  w.cam.x += (tx - w.cam.x) * k;
  w.cam.y += (ty - w.cam.y) * k;
}
