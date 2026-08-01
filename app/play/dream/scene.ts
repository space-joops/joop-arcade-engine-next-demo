import { SUN_POS, starHash, type Celestial } from "joop-arcade-engine/core";

/**
 * 한 번만 만들어 두고 계속 재사용하는 그림 캐시.
 *
 * 이슈 #2 는 성운·블룸·림 라이팅처럼 "칠할 게 많은" 그래픽을 요구하는데,
 * 그걸 매 프레임 그라디언트로 칠하면 모바일에서 프레임이 무너진다.
 * 그래서 변하지 않는 것(성운 타일·행성·글로우)은 오프스크린 캔버스에 미리 굽고,
 * 프레임 루프에서는 drawImage 로 옮기기만 한다.
 *
 * 엔진과 같은 원칙을 지킨다 — 외부 에셋 파일 0개, 전부 절차적 생성.
 */

/** 파티클·림 라이팅에 쓰는 색조. world.ts 의 TONE_COUNT 와 길이가 같아야 한다. */
export const TONES = ["#7fe9ff", "#b39cff", "#9cffdc", "#ffd39a", "#ff9ecb"];

/** 성운 타일 한 변(px). 화면보다 크게 잡아 반복 티가 덜 나게 한다. */
export const NEBULA_TILE = 820;

/** 뒤에서 앞으로 3겹 — parallax 가 작을수록 멀고 느리게 흐른다. */
export const NEBULA_LAYERS = [
  { parallax: 0.05, alpha: 0.55, blobs: 9, rMin: 210, rMax: 470, hues: ["#2a1a5e", "#123a63", "#3b1450"] },
  { parallax: 0.11, alpha: 0.4, blobs: 8, rMin: 150, rMax: 350, hues: ["#1f4d7a", "#59247a", "#1b6b6b"] },
  { parallax: 0.2, alpha: 0.26, blobs: 7, rMin: 90, rMax: 230, hues: ["#7a4ea8", "#2f7fa8", "#a8628c"] },
];

/** 별 3겹 — 앞 레이어일수록 크고 밝고 빠르다(근거리 성간 먼지 역할). */
export const STAR_LAYERS = [
  { parallax: 0.3, cell: 168, per: 2, sMin: 0.5, sMax: 1.2, bMin: 0.2, bMax: 0.55 },
  { parallax: 0.55, cell: 132, per: 2, sMin: 0.7, sMax: 1.7, bMin: 0.3, bMax: 0.8 },
  { parallax: 0.92, cell: 108, per: 1, sMin: 1.0, sMax: 2.4, bMin: 0.45, bMax: 1.0 },
];

export type Scene = {
  nebula: HTMLCanvasElement[];
  /** TONES 색조별 부드러운 광점 */
  glow: HTMLCanvasElement[];
  /** `${kind}:${지름px}` → 조명까지 구워진 행성 */
  planets: Map<string, HTMLCanvasElement>;
};

const TAU = Math.PI * 2;

function surface(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** #rrggbb + 알파 → rgba(). 그라디언트 스톱마다 알파를 달리 주려고 쓴다. */
function rgba(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/**
 * 성운 타일 한 장. 큰 파스텔 덩어리를 lighter 로 겹쳐 가스 구름을 만든다.
 * 타일이 이어 붙어도 경계가 보이지 않도록 각 덩어리를 9방향으로 랩해서 그린다.
 */
function bakeNebula(layer: (typeof NEBULA_LAYERS)[number], seed: number) {
  const c = surface(NEBULA_TILE, NEBULA_TILE);
  const g = c.getContext("2d")!;
  g.globalCompositeOperation = "lighter";

  for (let i = 0; i < layer.blobs; i++) {
    const x = starHash(seed, i, 0) * NEBULA_TILE;
    const y = starHash(seed, i, 1) * NEBULA_TILE;
    const r = layer.rMin + starHash(seed, i, 2) * (layer.rMax - layer.rMin);
    const hue = layer.hues[Math.floor(starHash(seed, i, 3) * layer.hues.length)];
    const squash = 0.6 + starHash(seed, i, 4) * 0.8; // 살짝 눌러 유기적인 모양으로
    const tilt = starHash(seed, i, 5) * TAU;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const px = x + dx * NEBULA_TILE;
        const py = y + dy * NEBULA_TILE;
        if (px < -r || px > NEBULA_TILE + r || py < -r || py > NEBULA_TILE + r) continue;
        g.save();
        g.translate(px, py);
        g.rotate(tilt);
        g.scale(1, squash);
        const grad = g.createRadialGradient(0, 0, 0, 0, 0, r);
        grad.addColorStop(0, rgba(hue, 0.42));
        grad.addColorStop(0.4, rgba(hue, 0.17));
        grad.addColorStop(0.75, rgba(hue, 0.05));
        grad.addColorStop(1, rgba(hue, 0));
        g.fillStyle = grad;
        g.beginPath();
        g.arc(0, 0, r, 0, TAU);
        g.fill();
        g.restore();
      }
    }
  }
  return c;
}

/** 색조별 부드러운 광점 — 파티클·블룸·별 반짝임이 전부 이걸 쓴다. */
function bakeGlow(hex: string) {
  const R = 64;
  const c = surface(R * 2, R * 2);
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(R, R, 0, R, R, R);
  grad.addColorStop(0, rgba("#ffffff", 0.95));
  grad.addColorStop(0.22, rgba(hex, 0.75));
  grad.addColorStop(0.55, rgba(hex, 0.22));
  grad.addColorStop(1, rgba(hex, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, R * 2, R * 2);
  return c;
}

/** 행성 표면 팔레트 — 밝은 쪽 / 중간 / 그늘. */
const PLANET_SKIN = {
  earth: { lit: "#8fe3ff", mid: "#2b7fc4", dark: "#0d2c4c", air: "#5ac8ff", rim: "#cfefff" },
  moon: { lit: "#e6dcc6", mid: "#8f8677", dark: "#1e1c1a", air: "#a8a08c", rim: "#fff0d2" },
  sun: { lit: "#fff6dd", mid: "#ffcc66", dark: "#e07a20", air: "#ffb23e", rim: "#fff8e6" },
};

/**
 * 행성 한 장을 조명까지 포함해 굽는다.
 *
 * 태양·행성의 월드 좌표가 전부 상수라 **조명 방향이 카메라와 무관하게 고정**이다.
 * 덕분에 터미네이터(명암 경계)와 림 라이팅을 미리 구워도 어색해지지 않는다.
 */
export function bakePlanet(c: Celestial, diameter: number) {
  const D = Math.ceil(diameter * 1.7);
  const cv = surface(D, D);
  const g = cv.getContext("2d")!;
  const C = D / 2;
  const r = diameter / 2;
  const skin = PLANET_SKIN[c.kind];
  const seed = c.kind === "earth" ? 11 : 29;

  // 태양을 향한 단위 벡터 — 월드 좌표에서 한 번만 계산하면 끝
  let lx = SUN_POS.x - c.x;
  let ly = SUN_POS.y - c.y;
  const l = Math.hypot(lx, ly) || 1;
  lx /= l;
  ly /= l;

  // 1) 대기 산란 — 본체 바깥으로 번지는 부드러운 후광
  const air = g.createRadialGradient(C, C, r * 0.94, C, C, r * (c.kind === "earth" ? 1.34 : 1.14));
  air.addColorStop(0, rgba(skin.air, c.kind === "earth" ? 0.4 : 0.16));
  air.addColorStop(0.45, rgba(skin.air, c.kind === "earth" ? 0.13 : 0.05));
  air.addColorStop(1, rgba(skin.air, 0));
  g.fillStyle = air;
  g.fillRect(0, 0, D, D);

  g.save();
  g.beginPath();
  g.arc(C, C, r, 0, TAU);
  g.clip();

  // 2) 본체 — 빛이 닿는 지점을 중심으로 한 방사 그라디언트
  const body = g.createRadialGradient(
    C + lx * r * 0.45,
    C + ly * r * 0.45,
    r * 0.05,
    C + lx * r * 0.45,
    C + ly * r * 0.45,
    r * 1.85,
  );
  body.addColorStop(0, skin.lit);
  body.addColorStop(0.42, skin.mid);
  body.addColorStop(1, skin.dark);
  g.fillStyle = body;
  g.fillRect(0, 0, D, D);

  // 3) 표면 디테일 — 지구는 대륙+구름, 달은 크레이터
  if (c.kind === "earth") {
    for (let i = 0; i < 8; i++) {
      const a = starHash(seed, i, 0) * TAU;
      const d = starHash(seed, i, 1) * r * 0.82;
      const x = C + Math.cos(a) * d;
      const y = C + Math.sin(a) * d;
      const rr = r * (0.14 + starHash(seed, i, 2) * 0.26);
      const land = g.createRadialGradient(x, y, 0, x, y, rr);
      land.addColorStop(0, "rgba(58,150,116,0.55)");
      land.addColorStop(0.6, "rgba(46,120,98,0.28)");
      land.addColorStop(1, "rgba(46,120,98,0)");
      g.fillStyle = land;
      g.beginPath();
      g.arc(x, y, rr, 0, TAU);
      g.fill();
    }
    for (let i = 0; i < 10; i++) {
      const a = starHash(seed, i, 3) * TAU;
      const d = starHash(seed, i, 4) * r * 0.88;
      const x = C + Math.cos(a) * d;
      const y = C + Math.sin(a) * d;
      const rr = r * (0.1 + starHash(seed, i, 5) * 0.22);
      g.save();
      g.translate(x, y);
      g.rotate(starHash(seed, i, 6) * TAU);
      g.scale(1.9, 0.75); // 위도 방향으로 늘어난 구름 띠
      const cloud = g.createRadialGradient(0, 0, 0, 0, 0, rr);
      cloud.addColorStop(0, "rgba(255,255,255,0.3)");
      cloud.addColorStop(0.55, "rgba(255,255,255,0.12)");
      cloud.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = cloud;
      g.beginPath();
      g.arc(0, 0, rr, 0, TAU);
      g.fill();
      g.restore();
    }
  } else if (c.kind === "moon") {
    for (let i = 0; i < 13; i++) {
      const a = starHash(seed, i, 0) * TAU;
      const d = Math.sqrt(starHash(seed, i, 1)) * r * 0.85;
      const x = C + Math.cos(a) * d;
      const y = C + Math.sin(a) * d;
      const rr = r * (0.04 + starHash(seed, i, 2) * 0.11);
      g.fillStyle = "rgba(20,17,14,0.18)";
      g.beginPath();
      g.arc(x, y, rr, 0, TAU);
      g.fill();
      // 크레이터 테두리도 같은 광원을 받는다 — 빛 쪽만 밝게
      g.strokeStyle = "rgba(255,246,224,0.16)";
      g.lineWidth = Math.max(0.6, rr * 0.22);
      g.beginPath();
      g.arc(x, y, rr * 0.94, Math.atan2(-ly, -lx) - 1.1, Math.atan2(-ly, -lx) + 1.1);
      g.stroke();
    }
  }

  // 4) 터미네이터 — 광원 반대쪽을 부드럽게 밤으로 덮는다
  const nx = C - lx * r * 0.72;
  const ny = C - ly * r * 0.72;
  const night = g.createRadialGradient(nx, ny, r * 0.12, nx, ny, r * 1.75);
  night.addColorStop(0, "rgba(3,5,14,0.92)");
  night.addColorStop(0.45, "rgba(3,5,14,0.55)");
  night.addColorStop(1, "rgba(3,5,14,0)");
  g.fillStyle = night;
  g.fillRect(0, 0, D, D);

  // 5) 림 라이팅 — 빛을 받는 가장자리에만 얇게 얹는 하이라이트
  g.globalCompositeOperation = "lighter";
  const rim = g.createLinearGradient(C + lx * r, C + ly * r, C - lx * r * 0.4, C - ly * r * 0.4);
  rim.addColorStop(0, rgba(skin.rim, 0.85));
  rim.addColorStop(0.5, rgba(skin.rim, 0.14));
  rim.addColorStop(1, rgba(skin.rim, 0));
  g.strokeStyle = rim;
  g.lineWidth = Math.max(1.2, r * 0.07);
  g.beginPath();
  g.arc(C, C, r * 0.975, 0, TAU);
  g.stroke();
  g.restore();

  return cv;
}

export function createScene(): Scene {
  return {
    nebula: NEBULA_LAYERS.map((l, i) => bakeNebula(l, 101 + i * 37)),
    glow: TONES.map(bakeGlow),
    planets: new Map(),
  };
}

/** 행성 캐시 조회 — 뷰포트가 바뀌어 지름이 달라지면 그때 다시 굽는다. */
export function planetOf(scene: Scene, c: Celestial, diameter: number) {
  const key = `${c.kind}:${Math.round(diameter)}`;
  let cv = scene.planets.get(key);
  if (!cv) {
    cv = bakePlanet(c, diameter);
    if (scene.planets.size > 12) scene.planets.clear(); // 리사이즈 폭주 방어
    scene.planets.set(key, cv);
  }
  return cv;
}
