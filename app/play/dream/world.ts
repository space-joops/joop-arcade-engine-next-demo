import {
  applyThrust,
  collides,
  pickArcadeItem,
  DEFAULT_ARCADE_CONFIG,
  type ArcadeConfig,
  type ArcadeItem,
  type Vec,
} from "joop-arcade-engine/core";

/**
 * 몽환 렌더러의 월드 상태 — 물리는 전부 엔진 코어의 순수 함수에 위임한다.
 *
 * 기본 렌더러와 다른 점은 두 가지뿐이다.
 * 1. 아레나가 1×1 랩(wrap) 평면이 아니라 무한 평면이다 — 카메라가 기체를 따라가며,
 *    그래야 배경 패럴랙스가 "플레이어 움직임에 반응"한다 (이슈 #2 의 1번 요구).
 * 2. 수거 피드백이 텍스트가 아니라 입자다 — 월드가 파티클을 들고 있고 렌더러가 그린다.
 *
 * 좌표는 전부 월드 단위(unit). 화면 픽셀 변환은 렌더러 몫이다.
 */

/** 기체 충돌 반지름(월드 단위) — 엔진 렌더러의 JOOP_RADIUS 와 같은 값. */
export const SHIP_R = 0.065;

/** 가까이 온 쓰레기를 끌어당기는 자력 — 엔진 렌더러와 같은 반경·세기. */
const MAGNET_RADIUS = 0.22;
const MAGNET_PULL = 2.5;
const MAGNET_MAX_SPEED = 0.5;

/**
 * 이 렌더러의 밸런스 — 엔진 기본값을 그대로 쓰면 한 판이 15초 만에 끝난다.
 *
 * 기본값은 랩(wrap)되는 1×1 아레나 기준이라 쓰레기가 늘 코앞에 있지만,
 * 여기는 카메라가 따라가는 무한 평면이라 물체를 "찾아가는" 시간이 더 든다.
 * 이슈 #2 가 말하는 '멍 때리기 좋은' 속도에 맞춰 연료를 넉넉히 주고,
 * 마찰을 넣어 멈춰 설 수 있게 했다(기본값은 마찰 0이라 영원히 미끄러진다).
 */
const DREAM_CONFIG: Partial<ArcadeConfig> = {
  thrust: 1.1,
  maxSpeed: 0.8,
  fuel: 160,
  fuelBurn: 8,
  friction: 0.3,
  spawnInterval: 0.6,
};

/** 화면에 동시에 떠 있는 최대 물체 수 (디스폰이 대부분 정리하므로 넉넉히). */
const MAX_FLOATERS = 14;

/** 연료가 바닥난 뒤 표류할 수 있는 유예 시간(초) — 그동안 ⛽ 를 주우면 회생한다. */
export const EMPTY_GRACE = 6;

/** 이 값 아래로 내려가면 연료 경고음·앰버 게이지. */
const LOW_FUEL = 25;

/** 연속 수거 콤보가 끊기는 시간(초). */
const COMBO_WINDOW = 2.2;

/** 파티클 색조 개수 — 렌더러의 TONES 와 길이가 같아야 한다. */
export const TONE_COUNT = 5;

export type Phase = "ready" | "playing" | "over";

/** 떠다니는 수거 대상 하나. */
export type Floater = {
  item: ArcadeItem;
  pos: Vec;
  vel: Vec;
  /** 현재 회전각(rad) */
  spin: number;
  spinRate: number;
  /** 텍스처 디테일용 고정 시드 */
  seed: number;
  /** 등장 페이드인용 나이(초) */
  age: number;
  /** 자력권에 들어온 뒤 별가루를 흘린 시간 누적 */
  trail: number;
};

/** 수거 입자 / 분사 입자. */
export type Spark = {
  pos: Vec;
  vel: Vec;
  life: number;
  maxLife: number;
  tone: number;
  size: number;
  /** collect 는 기체로 빨려 들어가고, thrust 는 그냥 흩어진다 */
  mode: "collect" | "thrust";
};

/** 수거 지점에서 퍼지는 부드러운 링. */
export type Ripple = { pos: Vec; life: number; maxLife: number; tone: number };

export type World = {
  cfg: ArcadeConfig;
  phase: Phase;
  pos: Vec;
  vel: Vec;
  /** 기체가 바라보는 방향(rad) — 분사 방향으로 부드럽게 따라간다 */
  facing: number;
  fuel: number;
  collected: number;
  eaten: number;
  elapsed: number;
  combo: number;
  comboTimer: number;
  /** 연료 0 이 된 뒤 흐른 시간 */
  emptyFor: number;
  warnTimer: number;
  spawnTimer: number;
  floaters: Floater[];
  sparks: Spark[];
  ripples: Ripple[];
  /** 수거 순간 기체 얼굴이 밝아지는 양(0~1) — 렌더러가 소비하며 감쇠한다 */
  glow: number;
  /** 화면 절반 크기(월드 단위) — 스폰 가장자리 계산에 쓰며, 루프가 매 프레임 갱신한다 */
  viewHalf: Vec;
};

/** 한 프레임 동안 일어난 일 — 호출측이 효과음으로 옮긴다. */
export type Events = {
  /** 조각을 주웠으면 콤보 번호(1부터), 아니면 0 */
  collectCombo: number;
  fueled: boolean;
  warn: boolean;
  over: boolean;
};

const TAU = Math.PI * 2;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const len = (v: Vec) => Math.hypot(v.x, v.y);

/** 아이템마다 고정된 색조 — 같은 쓰레기는 언제나 같은 빛을 낸다. */
export function toneOf(item: ArcadeItem): number {
  switch (item.id) {
    case "fuel":
      return 3;
    case "panel":
      return 0;
    case "chip":
      return 1;
    case "can":
      return 4;
    default:
      return 2;
  }
}

export function createWorld(cfg?: Partial<ArcadeConfig>): World {
  const merged = { ...DEFAULT_ARCADE_CONFIG, ...DREAM_CONFIG, ...cfg };
  return {
    cfg: merged,
    phase: "ready",
    pos: { x: 0, y: 0 },
    vel: { x: 0, y: 0 },
    facing: -Math.PI / 2,
    fuel: merged.fuel,
    collected: 0,
    eaten: 0,
    elapsed: 0,
    combo: 0,
    comboTimer: 0,
    emptyFor: 0,
    warnTimer: 0,
    spawnTimer: 0,
    floaters: [],
    sparks: [],
    ripples: [],
    glow: 0,
    viewHalf: { x: 0.6, y: 1.2 },
  };
}

/**
 * 새 물체를 하나 띄운다 — 화면 네 변 바깥에서 안쪽 한 점을 향해 흘려보낸다.
 * 엔진 렌더러의 스폰 모델을 그대로 따랐다(가장자리 + 0.1 마진, 속도 0.05~0.13).
 * 화면 한복판에서 갑자기 나타나지 않고 늘 가장자리에서 흘러들어온다.
 */
function spawnFloater(w: World) {
  const halfW = w.viewHalf.x + 0.1;
  const halfH = w.viewHalf.y + 0.1;
  const along = Math.random() * 2 - 1;
  const edge = Math.floor(Math.random() * 4);
  const pos =
    edge === 0
      ? { x: w.pos.x + along * halfW, y: w.pos.y - halfH }
      : edge === 1
        ? { x: w.pos.x + along * halfW, y: w.pos.y + halfH }
        : edge === 2
          ? { x: w.pos.x - halfW, y: w.pos.y + along * halfH }
          : { x: w.pos.x + halfW, y: w.pos.y + along * halfH };

  const target = {
    x: w.pos.x + (Math.random() * 2 - 1) * halfW * 0.6,
    y: w.pos.y + (Math.random() * 2 - 1) * halfH * 0.6,
  };
  const d = Math.hypot(target.x - pos.x, target.y - pos.y) || 1;
  const speed = rand(0.05, 0.18);

  w.floaters.push({
    item: pickArcadeItem(w.cfg, Math.random(), Math.random()),
    pos,
    vel: { x: ((target.x - pos.x) / d) * speed, y: ((target.y - pos.y) / d) * speed },
    spin: Math.random() * TAU,
    spinRate: rand(-0.5, 0.5),
    seed: Math.floor(Math.random() * 4096),
    age: 0,
    trail: 0,
  });
}

/** 수거 순간의 입자 폭발 — 곧바로 기체로 빨려 들어간다. */
function burst(w: World, at: Vec, tone: number, count: number) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * TAU;
    const sp = rand(0.05, 0.28);
    w.sparks.push({
      pos: { x: at.x, y: at.y },
      vel: { x: Math.cos(a) * sp, y: Math.sin(a) * sp },
      life: rand(0.55, 1.0),
      maxLife: 1.0,
      tone,
      size: rand(0.006, 0.016),
      mode: "collect",
    });
  }
  w.ripples.push({ pos: { x: at.x, y: at.y }, life: 0.9, maxLife: 0.9, tone });
}

/**
 * 한 프레임 전진. 물리(applyThrust)·충돌(collides)·스폰(pickArcadeItem)은
 * 전부 엔진 코어 함수이고, 이 파일은 그 위에 카메라·파티클·연출만 얹는다.
 */
export function stepWorld(
  w: World,
  dt: number,
  input: { dir: Vec | null; strength: number },
): Events {
  const ev: Events = { collectCombo: 0, fueled: false, warn: false, over: false };
  if (w.phase !== "playing") return ev;

  w.elapsed += dt;
  const thrusting = !!input.dir && input.strength > 0 && w.fuel > 0;

  // 1) 물리 — 엔진 코어. 연료가 없으면 가속 없이 관성만 남는다.
  w.vel = applyThrust(w.vel, input.dir, input.strength, dt, w.cfg, w.fuel);
  if (thrusting) {
    w.fuel = Math.max(0, w.fuel - w.cfg.fuelBurn * input.strength * dt);
  }
  w.pos = { x: w.pos.x + w.vel.x * dt, y: w.pos.y + w.vel.y * dt };

  // 기체 방향: 분사 중이면 분사 방향, 아니면 진행 방향을 천천히 따라간다
  const aim = input.dir ?? (len(w.vel) > 0.02 ? w.vel : null);
  if (aim) {
    const target = Math.atan2(aim.y, aim.x);
    const d = ((target - w.facing + Math.PI) % TAU + TAU) % TAU - Math.PI;
    w.facing += d * Math.min(1, dt * 6);
  }

  // 2) 연료 경고 / 소진 유예
  if (w.fuel <= 0) {
    w.emptyFor += dt;
    if (w.emptyFor >= EMPTY_GRACE) {
      w.phase = "over";
      ev.over = true;
    }
  } else {
    w.emptyFor = 0;
    if (w.fuel < LOW_FUEL) {
      w.warnTimer -= dt;
      if (w.warnTimer <= 0) {
        w.warnTimer = 1.2;
        ev.warn = true;
      }
    } else {
      w.warnTimer = 0;
    }
  }

  // 3) 스폰 / 표류 / 디스폰
  w.spawnTimer -= dt;
  if (w.spawnTimer <= 0) {
    w.spawnTimer = w.cfg.spawnInterval;
    if (w.floaters.length < MAX_FLOATERS) spawnFloater(w);
  }
  const cull = Math.max(w.viewHalf.x, w.viewHalf.y) * 2.2;
  w.floaters = w.floaters.filter((f) => {
    // 자력권 안이면 기체 쪽으로 끌려온다 — 여기서도 엔진 렌더러와 같은 공식
    const dx = w.pos.x - f.pos.x;
    const dy = w.pos.y - f.pos.y;
    const d = Math.hypot(dx, dy);
    if (d < MAGNET_RADIUS && d > 1e-6) {
      const pull = MAGNET_PULL * (1 - d / MAGNET_RADIUS) * dt;
      f.vel.x += (dx / d) * pull;
      f.vel.y += (dy / d) * pull;
      const v = Math.hypot(f.vel.x, f.vel.y);
      if (v > MAGNET_MAX_SPEED) {
        f.vel.x = (f.vel.x / v) * MAGNET_MAX_SPEED;
        f.vel.y = (f.vel.y / v) * MAGNET_MAX_SPEED;
      }
      // 끌려오는 동안 별가루를 흘린다 — 수거되기 전부터 "빨려 들어가는" 신호
      f.trail += dt;
      if (f.trail > 0.1) {
        f.trail = 0;
        w.sparks.push({
          pos: { x: f.pos.x, y: f.pos.y },
          vel: { x: rand(-0.05, 0.05), y: rand(-0.05, 0.05) },
          life: 0.5,
          maxLife: 1.4,
          tone: toneOf(f.item),
          size: 0.005,
          mode: "collect",
        });
      }
    }
    f.pos = { x: f.pos.x + f.vel.x * dt, y: f.pos.y + f.vel.y * dt };
    f.spin += f.spinRate * dt;
    f.age += dt;
    return Math.hypot(f.pos.x - w.pos.x, f.pos.y - w.pos.y) < cull;
  });

  // 4) 수거 판정 — 엔진의 원-원 충돌 그대로
  w.comboTimer = Math.max(0, w.comboTimer - dt);
  if (w.comboTimer === 0) w.combo = 0;

  for (let i = w.floaters.length - 1; i >= 0; i--) {
    const f = w.floaters[i];
    if (!collides(w.pos, SHIP_R, f.pos, f.item.size / 2)) continue;
    const tone = toneOf(f.item);
    if (f.item.kind === "fuel") {
      w.fuel = Math.min(w.cfg.fuel, w.fuel + f.item.value);
      w.emptyFor = 0;
      ev.fueled = true;
      burst(w, f.pos, tone, 22);
    } else {
      w.collected += f.item.value;
      w.eaten += 1;
      w.combo += 1;
      w.comboTimer = COMBO_WINDOW;
      ev.collectCombo = w.combo;
      burst(w, f.pos, tone, 12 + f.item.value * 3);
    }
    w.glow = 1;
    w.floaters.splice(i, 1);
  }

  // 5) 분사 입자 — 기체 뒤로 부드럽게 흩어진다
  if (thrusting && input.dir) {
    const back = { x: -input.dir.x, y: -input.dir.y };
    for (let i = 0; i < 2; i++) {
      const spread = rand(-0.5, 0.5);
      const a = Math.atan2(back.y, back.x) + spread;
      const sp = rand(0.12, 0.3) * input.strength;
      w.sparks.push({
        pos: {
          x: w.pos.x + back.x * SHIP_R * 1.1,
          y: w.pos.y + back.y * SHIP_R * 1.1,
        },
        vel: { x: Math.cos(a) * sp + w.vel.x, y: Math.sin(a) * sp + w.vel.y },
        life: rand(0.25, 0.5),
        maxLife: 0.5,
        tone: 0,
        size: rand(0.006, 0.014) * (0.6 + input.strength * 0.6),
        mode: "thrust",
      });
    }
  }

  // 6) 파티클 적분 — collect 입자는 기체로 끌려간다(빨려 들어가는 수거 연출)
  const alive: Spark[] = [];
  for (const s of w.sparks) {
    s.life -= dt;
    if (s.life <= 0) continue;
    if (s.mode === "collect") {
      const dx = w.pos.x - s.pos.x;
      const dy = w.pos.y - s.pos.y;
      const d = Math.hypot(dx, dy) || 1e-6;
      // 나이를 먹을수록 인력이 세진다 — 튀어나갔다가 되감기는 궤적
      const pull = (1 - s.life / s.maxLife) * 4.5 + 0.6;
      s.vel.x += (dx / d) * pull * dt;
      s.vel.y += (dy / d) * pull * dt;
      s.vel.x *= 1 - 1.6 * dt;
      s.vel.y *= 1 - 1.6 * dt;
      if (d < SHIP_R * 0.55) continue; // 흡수 완료
    } else {
      s.vel.x *= 1 - 2.4 * dt;
      s.vel.y *= 1 - 2.4 * dt;
    }
    s.pos = { x: s.pos.x + s.vel.x * dt, y: s.pos.y + s.vel.y * dt };
    alive.push(s);
  }
  w.sparks = alive;

  w.ripples = w.ripples.filter((r) => (r.life -= dt) > 0);
  w.glow = Math.max(0, w.glow - dt * 1.8);

  return ev;
}

/** 결과 화면용 요약 — 엔진의 ArcadeSummary 와 같은 모양으로 맞춘다. */
export function summarize(w: World, best: number) {
  return {
    collected: w.collected,
    eaten: w.eaten,
    elapsed: w.elapsed,
    best: Math.max(best, w.collected),
    newBest: w.collected > best,
  };
}
