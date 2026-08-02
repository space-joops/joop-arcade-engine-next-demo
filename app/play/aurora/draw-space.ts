// 오로라 표류 — 배경 레이어(z00~z13)와 마감 비네트.
//
// 여기서 지켜야 하는 계약 두 가지:
//  · "lighter" 는 단 한 번도 쓰지 않는다. 밝은 필드에서는 즉시 클리핑된다(palette.ts 주석).
//  · 라이트필드의 최대 밝기를 L≈0.86 으로 묶어 둔다. 남는 헤드룸 0.14 가 screen 글로우와
//    블룸이 쓸 수 있는 전 재산이고, 화면의 순백은 태양 코어·스펙큘러·로봇 눈 세 곳뿐이다.

import { CELESTIALS, SUN_POS, starHash, sunTintAlpha, type Vec } from "joop-arcade-engine/core";

import {
  AURORA_CELESTIAL,
  FIELD,
  clamp01,
  haze,
  headroom,
  mix,
  rgba,
} from "./palette";
import { EARTH_PAD, GALAXY_SIZE, MOON_PAD, NEBULA_TILE } from "./bake";

export type Viewport = { w: number; h: number; unit: number };

export type Scene = {
  haze: HTMLCanvasElement | null;
  nebula: (HTMLCanvasElement | null)[];
  galaxies: (HTMLCanvasElement | null)[];
  starCool: HTMLCanvasElement | null;
  starWarm: HTMLCanvasElement | null;
  earth: HTMLCanvasElement | null;
  moon: HTMLCanvasElement | null;
  /** 행성 스프라이트를 다시 구워야 하는 기준 지름(px) — 리사이즈 시에만 갱신 */
  planetKey: string;
};

export const emptyScene = (): Scene => ({
  haze: null,
  nebula: [null, null, null],
  galaxies: [null, null, null],
  starCool: null,
  starWarm: null,
  earth: null,
  moon: null,
  planetKey: "",
});

/** 엔진과 동일한 투영식 — 카메라 대비 거리에 parallax 를 곱한다(원점 고정이 아니다). */
export function project(vp: Viewport, cam: Vec, x: number, y: number, parallax = 1) {
  return {
    x: vp.w / 2 + (x - cam.x) * parallax * vp.unit,
    y: vp.h / 2 + (y - cam.y) * parallax * vp.unit,
  };
}

/** 광원 방향 — 태양은 월드 고정이므로 모든 오브젝트가 같은 쪽에서 빛을 받는다. */
export function lightDir(at: Vec): Vec {
  const dx = SUN_POS.x - at.x;
  const dy = SUN_POS.y - at.y;
  const d = Math.hypot(dx, dy) || 1;
  return { x: dx / d, y: dy / d };
}

// ── z00 라이트필드 ────────────────────────────────────────────────

export function drawLightField(
  g: CanvasRenderingContext2D,
  vp: Viewport,
  cam: Vec,
  sunS: Vec,
  warmth: number,
) {
  const base = g.createLinearGradient(vp.w, 0, 0, vp.h);
  base.addColorStop(0, mix(FIELD.peachLit, FIELD.peachWarm, warmth));
  base.addColorStop(0.34, FIELD.transition);
  base.addColorStop(0.66, FIELD.periwinkle);
  base.addColorStop(1, FIELD.deepLavender);
  g.fillStyle = base;
  g.fillRect(0, 0, vp.w, vp.h);

  // 태양 산란 — 태양이 화면 밖이어도 투영 좌표를 그대로 써서 씬을 계속 비춘다.
  // source-over 다. additive 로 하면 이 시점에 이미 흰 판이 된다.
  const r = Math.max(vp.w, vp.h) * 1.5;
  const sc = g.createRadialGradient(sunS.x, sunS.y, 0, sunS.x, sunS.y, r);
  sc.addColorStop(0, `rgba(255,246,232,${0.5 + warmth * 0.25})`);
  sc.addColorStop(0.35, `rgba(250,214,186,${0.26 + warmth * 0.18})`);
  sc.addColorStop(1, "rgba(238,196,190,0)");
  g.fillStyle = sc;
  g.fillRect(0, 0, vp.w, vp.h);

  // 레퍼런스 이미지의 옅은 민트 기운 — 좌하단에서 우상단으로 흐른다
  const teal = g.createLinearGradient(0, vp.h, vp.w * 0.6, 0);
  teal.addColorStop(0, rgba(FIELD.teal, 0.22));
  teal.addColorStop(1, rgba(FIELD.teal, 0));
  g.fillStyle = teal;
  g.fillRect(0, 0, vp.w, vp.h);
}

// ── z01~z05 타일 레이어 (헤이즈 · 성운) ───────────────────────────

/**
 * 무한 평면 타일링.
 *
 * `Math.round` 가 필수다. drawImage 를 소수 좌표에 그리면 바이리니어 리샘플이 일어나고
 * 소스 사각형 밖은 스펙상 투명 검정으로 취급되어 타일 경계마다 1px 반투명 선이 생긴다.
 * 원경 레이어의 서브픽셀 패럴랙스 손실은 지각되지 않으므로 반올림이 정답이다.
 */
function drawTiled(
  g: CanvasRenderingContext2D,
  tile: HTMLCanvasElement,
  vp: Viewport,
  cam: Vec,
  parallax: number,
  alpha: number,
) {
  const T = tile.width;
  const wrap = (v: number) => (((v % T) + T) % T) - T;
  const ox = Math.round(wrap(-cam.x * vp.unit * parallax));
  const oy = Math.round(wrap(-cam.y * vp.unit * parallax));

  g.globalCompositeOperation = "soft-light";
  g.globalAlpha = alpha;
  for (let x = ox; x < vp.w; x += T) {
    for (let y = oy; y < vp.h; y += T) g.drawImage(tile, x, y);
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = "source-over";
}

const NEBULA_PARALLAX = [0.09, 0.16, 0.26];
const NEBULA_ALPHA = [0.85, 0.7, 0.52];

export function drawNebula(
  g: CanvasRenderingContext2D,
  scene: Scene,
  vp: Viewport,
  cam: Vec,
  layers: number,
) {
  if (scene.haze) drawTiled(g, scene.haze, vp, cam, 0.03, 0.6);
  for (let i = 0; i < Math.min(layers, scene.nebula.length); i++) {
    const t = scene.nebula[i];
    if (t) drawTiled(g, t, vp, cam, NEBULA_PARALLAX[i], NEBULA_ALPHA[i]);
  }
}

// ── z02 원경 나선은하 ─────────────────────────────────────────────

const GALAXY_CELL = 5.5; // 월드 유닛. 고정 좌표 3개로는 멀리 가면 영영 사라진다
const GALAXY_PARALLAX = 0.07;

export function drawGalaxies(g: CanvasRenderingContext2D, scene: Scene, vp: Viewport, cam: Vec) {
  if (!scene.galaxies[0]) return;
  const span = Math.max(vp.w, vp.h) / (vp.unit * GALAXY_PARALLAX);
  const gx0 = Math.floor((cam.x - span) / GALAXY_CELL);
  const gx1 = Math.ceil((cam.x + span) / GALAXY_CELL);
  const gy0 = Math.floor((cam.y - span) / GALAXY_CELL);
  const gy1 = Math.ceil((cam.y + span) / GALAXY_CELL);

  g.globalCompositeOperation = "soft-light";
  for (let ix = gx0; ix <= gx1; ix++) {
    for (let iy = gy0; iy <= gy1; iy++) {
      if (starHash(ix, iy, 0) >= 0.35) continue; // 셋 중 하나 남짓만 은하가 있다
      const jx = (starHash(ix, iy, 1) - 0.5) * GALAXY_CELL * 0.7;
      const jy = (starHash(ix, iy, 2) - 0.5) * GALAXY_CELL * 0.7;
      const p = project(
        vp,
        cam,
        ix * GALAXY_CELL + jx,
        iy * GALAXY_CELL + jy,
        GALAXY_PARALLAX,
      );
      const size = vp.unit * (0.22 + starHash(ix, iy, 3) * 0.34);
      if (p.x < -size || p.x > vp.w + size || p.y < -size || p.y > vp.h + size) continue;

      const sprite = scene.galaxies[Math.floor(starHash(ix, iy, 4) * 3) % 3];
      if (!sprite) continue;
      g.globalAlpha = 0.75 + starHash(ix, iy, 5) * 0.25;
      g.drawImage(sprite, p.x - size / 2, p.y - size / 2, size, size);
    }
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = "source-over";
}

// ── z06/z07/z12 별 ────────────────────────────────────────────────

const STAR_LAYERS = [
  { parallax: 0.34, cell: 190, size: 3.6, alpha: 0.62, hazeK: 0.35 },
  { parallax: 0.58, cell: 150, size: 2.4, alpha: 0.82, hazeK: 0.18 },
  { parallax: 0.9, cell: 120, size: 1.6, alpha: 1, hazeK: 0 },
];

/**
 * 별 — "어두운 점"은 채택하지 않았다(먼지처럼 읽혀 우주감이 죽는다).
 * 웰이 내장된 emitter 스프라이트를 쓰되, 태양 근처에서는 광량 예산(headroom)이 0 이라
 * 자연히 사라진다. 물리적으로도 맞고, 웰의 보라색이 복숭아 영역에서 튀는 문제도 함께 사라진다.
 */
export function drawStars(
  g: CanvasRenderingContext2D,
  scene: Scene,
  vp: Viewport,
  cam: Vec,
  sunS: Vec,
  t: number,
  layers: number,
  reduceMotion: boolean,
  nearOnly = false,
) {
  const cool = scene.starCool;
  const warm = scene.starWarm;
  if (!cool || !warm) return;

  const from = nearOnly ? 2 : 0;
  const to = nearOnly ? 3 : Math.min(layers, 2);

  for (let li = from; li < to; li++) {
    const L = STAR_LAYERS[li];
    const offX = cam.x * vp.unit * L.parallax;
    const offY = cam.y * vp.unit * L.parallax;
    const c0 = Math.floor(offX / L.cell) - 1;
    const c1 = Math.floor((offX + vp.w) / L.cell) + 1;
    const r0 = Math.floor(offY / L.cell) - 1;
    const r1 = Math.floor((offY + vp.h) / L.cell) + 1;

    for (let ix = c0; ix <= c1; ix++) {
      for (let iy = r0; iy <= r1; iy++) {
        const n = 1 + Math.floor(starHash(ix, iy, li) * 3);
        for (let k = 0; k < n; k++) {
          const sx = ix * L.cell + starHash(ix, iy, k * 7 + 11) * L.cell - offX;
          const sy = iy * L.cell + starHash(ix, iy, k * 7 + 13) * L.cell - offY;
          if (sx < -8 || sx > vp.w + 8 || sy < -8 || sy > vp.h + 8) continue;

          const hr = headroom(sx, sy, sunS.x, sunS.y, vp.unit);
          if (hr < 0.04) continue;

          const seed = starHash(ix, iy, k * 7 + 17);
          const twinkle = reduceMotion ? 1 : 0.72 + 0.28 * Math.sin(t * 1.4 + seed * 40);
          const size = L.size * (0.7 + seed * 0.8) * 4;
          const sprite = hr > 0.55 ? cool : warm;

          g.globalAlpha = clamp01(L.alpha * hr * twinkle * (1 - L.hazeK * 0.5));
          g.drawImage(sprite, sx - size / 2, sy - size / 2, size, size);
        }
      }
    }
  }
  g.globalAlpha = 1;
}

// ── z08~z11 천체 ──────────────────────────────────────────────────

export function celestialScreenSize(kind: "earth" | "moon" | "sun", unit: number): number {
  const c = CELESTIALS.find((x) => x.kind === kind);
  if (!c) return unit * 0.5;
  return c.size * unit * AURORA_CELESTIAL[kind].scale;
}

export function drawCelestials(
  g: CanvasRenderingContext2D,
  scene: Scene,
  vp: Viewport,
  cam: Vec,
  t: number,
  reduceMotion: boolean,
) {
  for (const c of CELESTIALS) {
    const adj = AURORA_CELESTIAL[c.kind];
    const p = project(vp, cam, c.x + adj.dx, c.y + adj.dy, c.parallax);
    const d = c.size * vp.unit * adj.scale;

    if (c.kind === "sun") {
      drawSun(g, p, d, vp, t, reduceMotion);
      continue;
    }

    const sprite = c.kind === "earth" ? scene.earth : scene.moon;
    if (!sprite) continue;
    // 스프라이트는 대기 후광이 잘리지 않게 지름보다 여유를 두고 굽는다(PAD 배).
    // 그 비율을 알고 있으므로 베이크 당시 크기와 무관하게 항상 올바른 지름으로 그려진다.
    const s = d * (c.kind === "earth" ? EARTH_PAD : MOON_PAD);
    const half = s / 2;
    if (p.x + half < 0 || p.x - half > vp.w || p.y + half < 0 || p.y - half > vp.h) continue;
    g.drawImage(sprite, p.x - half, p.y - half, s, s);
  }
}

/**
 * 태양 — 화면에서 유일하게 L=1.0 에 도달하는 광원.
 * 코로나는 source-over 웜 falloff 다(additive 아님). 코어만 screen 으로 순백을 찍어
 * 그 픽셀만 블룸 임계(0.92)를 통과시킨다.
 */
function drawSun(
  g: CanvasRenderingContext2D,
  p: Vec,
  d: number,
  vp: Viewport,
  t: number,
  reduceMotion: boolean,
) {
  const R = d / 2;
  const breathe = reduceMotion ? 1 : 1 + Math.sin(t * 0.55) * 0.035;

  // 화면 밖으로 나가면 플레어가 띠처럼 남지 않도록 감쇠시킨다
  const offX = Math.max(0, Math.abs(p.x - vp.w / 2) - vp.w / 2);
  const offY = Math.max(0, Math.abs(p.y - vp.h / 2) - vp.h / 2);
  const vis = clamp01(1 - Math.hypot(offX, offY) / (vp.unit * 1.6));
  if (vis <= 0.001) return;

  const corona = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, R * 3.6 * breathe);
  corona.addColorStop(0, `rgba(255,252,245,${vis})`);
  corona.addColorStop(0.32, `rgba(255,232,204,${0.88 * vis})`);
  corona.addColorStop(0.66, `rgba(250,206,178,${0.42 * vis})`);
  corona.addColorStop(1, "rgba(240,190,180,0)");
  g.fillStyle = corona;
  g.fillRect(p.x - R * 3.6, p.y - R * 3.6, R * 7.2, R * 7.2);

  // 아나모픽 스트릭 — 가로로 눌린 라디얼
  g.save();
  g.translate(p.x, p.y);
  g.scale(7, 0.07);
  const streak = g.createRadialGradient(0, 0, 0, 0, 0, R * 1.5);
  streak.addColorStop(0, `rgba(255,246,232,${0.5 * vis})`);
  streak.addColorStop(1, "rgba(255,246,232,0)");
  g.fillStyle = streak;
  g.beginPath();
  g.arc(0, 0, R * 1.5, 0, Math.PI * 2);
  g.fill();
  g.restore();

  // 렌즈 고스트 — 태양과 화면 중심을 잇는 축 위. 밝은 필드에서는 고채도·저알파 틴트가 맞다
  const cx = vp.w / 2;
  const cy = vp.h / 2;
  const ghosts = [
    { k: -0.32, r: 0.24, c: "168,214,255", a: 0.1 },
    { k: 0.45, r: 0.14, c: "255,198,164", a: 0.09 },
    { k: 0.78, r: 0.3, c: "196,178,255", a: 0.07 },
    { k: 1.24, r: 0.18, c: "255,226,178", a: 0.05 },
  ];
  for (const gh of ghosts) {
    const gxp = p.x + (cx - p.x) * (1 + gh.k);
    const gyp = p.y + (cy - p.y) * (1 + gh.k);
    const gr = R * gh.r * 2.4;
    const grad = g.createRadialGradient(gxp, gyp, 0, gxp, gyp, gr);
    grad.addColorStop(0, `rgba(${gh.c},${gh.a * vis})`);
    grad.addColorStop(0.7, `rgba(${gh.c},${gh.a * 0.4 * vis})`);
    grad.addColorStop(1, `rgba(${gh.c},0)`);
    g.fillStyle = grad;
    g.beginPath();
    g.arc(gxp, gyp, gr, 0, Math.PI * 2);
    g.fill();
  }

  // 광구 코어 — screen. 순백 세 곳 중 하나
  g.save();
  g.globalCompositeOperation = "screen";
  const core = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, R * 0.62 * breathe);
  core.addColorStop(0, `rgba(255,255,255,${vis})`);
  core.addColorStop(0.55, `rgba(255,250,238,${0.9 * vis})`);
  core.addColorStop(1, "rgba(255,240,214,0)");
  g.fillStyle = core;
  g.beginPath();
  g.arc(p.x, p.y, R * 0.62 * breathe, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

// ── z13 근경 먼지 ─────────────────────────────────────────────────

/** 밝은 필드의 반전 트릭 — 가까운 먼지는 밝히는 게 아니라 multiply 로 살짝 눌러야 보인다. */
export function drawDust(g: CanvasRenderingContext2D, vp: Viewport, cam: Vec) {
  const cell = 260;
  const offX = cam.x * vp.unit;
  const offY = cam.y * vp.unit;
  const c0 = Math.floor(offX / cell) - 1;
  const c1 = Math.floor((offX + vp.w) / cell) + 1;
  const r0 = Math.floor(offY / cell) - 1;
  const r1 = Math.floor((offY + vp.h) / cell) + 1;

  g.globalCompositeOperation = "multiply";
  g.fillStyle = "rgba(126,110,168,0.1)";
  for (let ix = c0; ix <= c1; ix++) {
    for (let iy = r0; iy <= r1; iy++) {
      const sx = ix * cell + starHash(ix, iy, 31) * cell - offX;
      const sy = iy * cell + starHash(ix, iy, 37) * cell - offY;
      const r = 0.6 + starHash(ix, iy, 41) * 1.1;
      g.beginPath();
      g.arc(sx, sy, r, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.globalCompositeOperation = "source-over";
}

// ── z20 비네트 ────────────────────────────────────────────────────

/**
 * 하단 비네트 — 미관상 "우주의 아래쪽 깊이"이자, HUD 의 흰 글래스가 밝은 파스텔 위에서
 * 읽히게 만드는 받침이다. 레퍼런스 이미지에서도 화면 하단은 지구 림으로 눌려 있다.
 * 이게 없으면 흰 반투명 텍스트의 대비가 무너진다.
 */
export function drawVignette(g: CanvasRenderingContext2D, vp: Viewport, sunS: Vec) {
  const band = vp.h * 0.26;
  const v = g.createLinearGradient(0, vp.h - band, 0, vp.h);
  v.addColorStop(0, "rgba(92,84,164,0)");
  v.addColorStop(1, "rgba(74,66,138,0.3)");
  g.fillStyle = v;
  g.fillRect(0, vp.h - band, vp.w, band);

  // 태양 쪽 라이트 리크 — 가장자리를 살짝 덥힌다
  g.save();
  g.globalCompositeOperation = "screen";
  const leak = g.createRadialGradient(sunS.x, sunS.y, 0, sunS.x, sunS.y, vp.unit * 1.1);
  leak.addColorStop(0, "rgba(255,228,196,0.12)");
  leak.addColorStop(1, "rgba(255,228,196,0)");
  g.fillStyle = leak;
  g.fillRect(0, 0, vp.w, vp.h);
  g.restore();

  // 네 모서리를 아주 옅게 눌러 시선을 가운데로 모은다
  const corner = g.createRadialGradient(
    vp.w / 2,
    vp.h / 2,
    Math.min(vp.w, vp.h) * 0.42,
    vp.w / 2,
    vp.h / 2,
    Math.max(vp.w, vp.h) * 0.78,
  );
  corner.addColorStop(0, "rgba(86,78,148,0)");
  corner.addColorStop(1, "rgba(86,78,148,0.16)");
  g.fillStyle = corner;
  g.fillRect(0, 0, vp.w, vp.h);
}

/** 태양 근접 온도 0~1 — 엔진 sunTintAlpha(최대 0.08)를 정규화해 라이트필드에 넘긴다. */
export const warmthAt = (cam: Vec) => clamp01(sunTintAlpha(cam.x, cam.y) / 0.08);

export const nebulaTileSize = NEBULA_TILE;
export const galaxySpriteSize = GALAXY_SIZE;
export { haze };
