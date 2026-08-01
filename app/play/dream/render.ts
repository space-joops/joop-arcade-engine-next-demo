import { CELESTIALS, SUN_POS, starHash, sunTintAlpha, type Vec } from "joop-arcade-engine/core";
import { SHIP_R, type Floater, type World } from "./world";
import {
  NEBULA_LAYERS,
  NEBULA_TILE,
  STAR_LAYERS,
  TONES,
  planetOf,
  type Scene,
} from "./scene";

/**
 * 프레임 렌더러 — 뒤에서 앞으로 층을 쌓는다.
 *
 *   심우주 바탕 → 성운 3겹 → 별 3겹 → 천체(+블룸·렌즈 플레어)
 *   → 쓰레기 → 파티클 → 기체 → 조이스틱 → 비네트
 *
 * 층마다 패럴랙스 계수가 달라서 기체가 움직이면 배경이 서로 다른 속도로 흐른다.
 * 좌표계는 월드 단위이고, 화면 변환은 전부 `project()` 하나를 거친다.
 */

export type Viewport = { w: number; h: number; unit: number };

const TAU = Math.PI * 2;

/**
 * 월드 좌표 → 화면 좌표. parallax 1 이 전경(기체와 같은 평면)이다.
 * 카메라로부터의 **거리**에 parallax 를 곱한다 — 엔진 렌더러와 같은 규약이라
 * 천체가 원점 근처에 머무르면서 카메라를 따라 느리게 흐른다.
 */
function project(vp: Viewport, cam: Vec, x: number, y: number, parallax = 1) {
  return {
    x: vp.w / 2 + (x - cam.x) * parallax * vp.unit,
    y: vp.h / 2 + (y - cam.y) * parallax * vp.unit,
  };
}

/** 물체에서 태양을 향하는 단위 벡터 — 림 라이팅의 광원 방향. */
function lightDir(at: Vec): Vec {
  const dx = SUN_POS.x - at.x;
  const dy = SUN_POS.y - at.y;
  const d = Math.hypot(dx, dy) || 1;
  return { x: dx / d, y: dy / d };
}

/**
 * 실루엣 가장자리에 광원 쪽은 따뜻하게, 반대쪽은 차갑게 얹는 두 겹 림 라이팅.
 * 우주에는 채움광이 없어 이 한 겹으로 물체가 배경에서 확 떨어져 나온다.
 */
function rimLight(g: CanvasRenderingContext2D, path: () => void, r: number, ld: Vec) {
  g.save();
  g.globalCompositeOperation = "lighter";

  const warm = g.createLinearGradient(ld.x * r, ld.y * r, -ld.x * r, -ld.y * r);
  warm.addColorStop(0, "rgba(255,243,216,0.9)");
  warm.addColorStop(0.5, "rgba(255,243,216,0.12)");
  warm.addColorStop(1, "rgba(255,243,216,0)");
  g.strokeStyle = warm;
  g.lineWidth = Math.max(1, r * 0.2);
  path();
  g.stroke();

  const cool = g.createLinearGradient(-ld.x * r, -ld.y * r, ld.x * r, ld.y * r);
  cool.addColorStop(0, "rgba(150,205,255,0.45)");
  cool.addColorStop(0.55, "rgba(150,205,255,0)");
  cool.addColorStop(1, "rgba(150,205,255,0)");
  g.strokeStyle = cool;
  g.lineWidth = Math.max(0.8, r * 0.13);
  path();
  g.stroke();

  g.restore();
}

/** 부드러운 광점 한 방 — 파티클·블룸·눈동자가 전부 이걸 쓴다. */
function glow(
  g: CanvasRenderingContext2D,
  scene: Scene,
  tone: number,
  x: number,
  y: number,
  radius: number,
  alpha: number,
) {
  const img = scene.glow[tone % scene.glow.length];
  g.globalAlpha = alpha;
  g.drawImage(img, x - radius, y - radius, radius * 2, radius * 2);
  g.globalAlpha = 1;
}

function hexPath(g: CanvasRenderingContext2D, r: number) {
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + Math.PI / 6;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
}

// ─────────────────────────────────────────────────────────── 배경 층

function drawBackdrop(g: CanvasRenderingContext2D, vp: Viewport, cam: Vec) {
  const base = g.createLinearGradient(0, 0, vp.w * 0.35, vp.h);
  base.addColorStop(0, "#070a1c");
  base.addColorStop(0.55, "#05060f");
  base.addColorStop(1, "#03040a");
  g.fillStyle = base;
  g.fillRect(0, 0, vp.w, vp.h);

  // 태양에 가까워질수록 화면 전체에 앰버가 아주 옅게 깔린다 (엔진 코어의 sunTintAlpha)
  const tint = sunTintAlpha(cam.x, cam.y);
  if (tint > 0.001) {
    const sun = project(vp, cam, SUN_POS.x, SUN_POS.y, 0.3);
    const warm = g.createRadialGradient(sun.x, sun.y, 0, sun.x, sun.y, Math.max(vp.w, vp.h) * 1.2);
    warm.addColorStop(0, `rgba(255,178,62,${tint * 3.2})`);
    warm.addColorStop(1, "rgba(255,178,62,0)");
    g.fillStyle = warm;
    g.fillRect(0, 0, vp.w, vp.h);
  }
}

function drawNebula(g: CanvasRenderingContext2D, scene: Scene, vp: Viewport, cam: Vec) {
  g.globalCompositeOperation = "lighter";
  NEBULA_LAYERS.forEach((layer, i) => {
    const tile = scene.nebula[i];
    let ox = -((cam.x * vp.unit * layer.parallax) % NEBULA_TILE);
    let oy = -((cam.y * vp.unit * layer.parallax) % NEBULA_TILE);
    if (ox > 0) ox -= NEBULA_TILE;
    if (oy > 0) oy -= NEBULA_TILE;
    g.globalAlpha = layer.alpha;
    for (let x = ox; x < vp.w; x += NEBULA_TILE) {
      for (let y = oy; y < vp.h; y += NEBULA_TILE) g.drawImage(tile, x, y);
    }
  });
  g.globalAlpha = 1;
  g.globalCompositeOperation = "source-over";
}

/**
 * 별 — 섹터 격자마다 starHash 로 위치를 결정해 뿌린다.
 * 매 프레임 Math.random 을 쓰면 별이 제자리에서 튀므로 반드시 시드 기반이어야 한다
 * (엔진이 starHash 를 공개해 둔 이유이기도 하다).
 */
function drawStars(g: CanvasRenderingContext2D, scene: Scene, vp: Viewport, cam: Vec, t: number) {
  g.globalCompositeOperation = "lighter";
  STAR_LAYERS.forEach((layer, li) => {
    const offX = cam.x * vp.unit * layer.parallax;
    const offY = cam.y * vp.unit * layer.parallax;
    const i0 = Math.floor(offX / layer.cell) - 1;
    const i1 = Math.floor((offX + vp.w) / layer.cell) + 1;
    const j0 = Math.floor(offY / layer.cell) - 1;
    const j1 = Math.floor((offY + vp.h) / layer.cell) + 1;

    for (let ix = i0; ix <= i1; ix++) {
      for (let iy = j0; iy <= j1; iy++) {
        for (let k = 0; k < layer.per; k++) {
          const s = k * 5 + li * 97;
          const x = ix * layer.cell + starHash(ix, iy, s) * layer.cell - offX;
          const y = iy * layer.cell + starHash(ix, iy, s + 1) * layer.cell - offY;
          if (x < -8 || x > vp.w + 8 || y < -8 || y > vp.h + 8) continue;

          const h = starHash(ix, iy, s + 2);
          const size = layer.sMin + h * (layer.sMax - layer.sMin);
          const twinkle = 0.72 + 0.28 * Math.sin(t * (0.7 + h * 1.6) + h * 40);
          const bright = (layer.bMin + starHash(ix, iy, s + 3) * (layer.bMax - layer.bMin)) * twinkle;
          const tone = starHash(ix, iy, s + 4) > 0.72 ? 1 : 0;

          glow(g, scene, tone, x, y, size * 3.4, bright * 0.5);
          g.fillStyle = `rgba(255,255,255,${bright})`;
          g.beginPath();
          g.arc(x, y, size * 0.5, 0, TAU);
          g.fill();
        }
      }
    }
  });
  g.globalCompositeOperation = "source-over";
}

/** 태양 — 블룸과 렌즈 플레어는 화면 위치에 따라 변하므로 매 프레임 그린다. */
function drawSun(g: CanvasRenderingContext2D, vp: Viewport, cam: Vec, size: number, t: number) {
  const p = project(vp, cam, SUN_POS.x, SUN_POS.y, 0.3);
  const r = (size / 2) * vp.unit;

  // 화면 밖으로 나간 거리에 따라 플레어를 서서히 죽인다.
  // (안 그러면 태양이 저 멀리 있어도 스트릭이 화면을 가로지르는 띠로 남는다)
  const offX = Math.max(0, Math.abs(p.x - vp.w / 2) - vp.w / 2);
  const offY = Math.max(0, Math.abs(p.y - vp.h / 2) - vp.h / 2);
  const vis = Math.max(0, 1 - Math.hypot(offX, offY) / (r * 3));
  if (vis <= 0.01 && Math.hypot(offX, offY) > r * 12) return;

  g.save();
  g.globalCompositeOperation = "lighter";

  const breathe = 1 + Math.sin(t * 0.6) * 0.04;

  // 넓게 퍼지는 블룸
  const bloom = g.createRadialGradient(p.x, p.y, r * 0.5, p.x, p.y, r * 7 * breathe);
  bloom.addColorStop(0, "rgba(255,214,140,0.3)");
  bloom.addColorStop(0.28, "rgba(255,170,80,0.12)");
  bloom.addColorStop(0.6, "rgba(255,140,60,0.04)");
  bloom.addColorStop(1, "rgba(255,140,60,0)");
  g.fillStyle = bloom;
  g.beginPath();
  g.arc(p.x, p.y, r * 7 * breathe, 0, TAU);
  g.fill();

  // 광구
  const core = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 1.15);
  core.addColorStop(0, "rgba(255,253,245,1)");
  core.addColorStop(0.5, "rgba(255,225,160,0.95)");
  core.addColorStop(0.85, "rgba(255,178,62,0.5)");
  core.addColorStop(1, "rgba(255,150,50,0)");
  g.fillStyle = core;
  g.beginPath();
  g.arc(p.x, p.y, r * 1.15, 0, TAU);
  g.fill();

  // 아나모픽 스트릭 — 가로로 길게 늘어지는 빛.
  // 사각형이 아니라 납작하게 눌린 방사 그라디언트라 위아래 경계가 생기지 않는다.
  g.save();
  g.translate(p.x, p.y);
  g.scale(7, 0.07);
  const streak = g.createRadialGradient(0, 0, 0, 0, 0, r);
  streak.addColorStop(0, `rgba(255,235,190,${0.55 * vis})`);
  streak.addColorStop(0.35, `rgba(255,215,150,${0.18 * vis})`);
  streak.addColorStop(1, "rgba(255,200,120,0)");
  g.fillStyle = streak;
  g.beginPath();
  g.arc(0, 0, r, 0, TAU);
  g.fill();
  g.restore();

  // 렌즈 고스트 — 태양에서 화면 중심을 지나는 축 위에 늘어선다
  g.globalAlpha = vis;
  const gx = vp.w / 2 - p.x;
  const gy = vp.h / 2 - p.y;
  const ghosts = [
    { t: 0.42, r: 0.35, c: "rgba(120,220,255,0.1)" },
    { t: 0.78, r: 0.6, c: "rgba(180,150,255,0.09)" },
    { t: 1.22, r: 0.28, c: "rgba(255,190,140,0.12)" },
    { t: 1.7, r: 0.85, c: "rgba(120,255,220,0.06)" },
  ];
  for (const gh of ghosts) {
    const x = p.x + gx * gh.t;
    const y = p.y + gy * gh.t;
    const rr = r * gh.r;
    const grad = g.createRadialGradient(x, y, 0, x, y, rr);
    grad.addColorStop(0, gh.c);
    grad.addColorStop(0.7, gh.c.replace(/[\d.]+\)$/, "0.03)"));
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, y, rr, 0, TAU);
    g.fill();
  }

  g.restore();
}

function drawCelestials(
  g: CanvasRenderingContext2D,
  scene: Scene,
  vp: Viewport,
  cam: Vec,
  t: number,
) {
  // 먼 것부터 — parallax 가 곧 거리다
  const ordered = [...CELESTIALS].sort((a, b) => a.parallax - b.parallax);

  for (const c of ordered) {
    if (c.kind === "sun") {
      drawSun(g, vp, cam, c.size, t);
      continue;
    }
    const p = project(vp, cam, c.x, c.y, c.parallax);
    const d = c.size * vp.unit;
    const half = d * 0.85; // 대기 후광까지 포함한 반경
    if (p.x + half < 0 || p.x - half > vp.w || p.y + half < 0 || p.y - half > vp.h) continue;
    const img = planetOf(scene, c, d);
    g.drawImage(img, p.x - img.width / 2, p.y - img.height / 2);
  }

  // 화면 밖 천체는 가장자리에 아주 작은 색점으로만 남긴다 (미니멀 UI 요구에 맞춰 글리프는 생략)
  g.save();
  g.globalCompositeOperation = "lighter";
  for (const c of ordered) {
    const p = project(vp, cam, c.x, c.y, c.parallax);
    const half = c.size * vp.unit * 0.85;
    const off =
      p.x + half < 0 || p.x - half > vp.w || p.y + half < 0 || p.y - half > vp.h;
    if (!off) continue;
    const m = 14;
    const ex = Math.max(m, Math.min(vp.w - m, p.x));
    const ey = Math.max(m, Math.min(vp.h - m, p.y));
    g.fillStyle = c.hint.color;
    g.globalAlpha = 0.28;
    g.beginPath();
    g.arc(ex, ey, 2, 0, TAU);
    g.fill();
    g.globalAlpha = 1;
  }
  g.restore();
}

// ─────────────────────────────────────────────────────────── 오브젝트

/**
 * 우주 쓰레기 — 이모지 대신 물체마다 다른 절차적 형상을 그리고,
 * 전부 같은 광원(태양)에서 오는 림 라이팅과 스펙큘러를 받는다.
 */
function drawFloater(
  g: CanvasRenderingContext2D,
  scene: Scene,
  f: Floater,
  vp: Viewport,
  cam: Vec,
  t: number,
) {
  const p = project(vp, cam, f.pos.x, f.pos.y);
  const r = (f.item.size / 2) * vp.unit;
  if (p.x < -r * 6 || p.x > vp.w + r * 6 || p.y < -r * 6 || p.y > vp.h + r * 6) return;

  const fade = Math.min(1, f.age / 0.9);
  const tone = f.item.kind === "fuel" ? 3 : f.item.id === "chip" ? 1 : 0;
  const ld = lightDir(f.pos);

  // 물체 주변의 아주 옅은 산란광 — 어두운 배경에서 형태를 잡아 준다
  glow(g, scene, tone, p.x, p.y, r * (f.item.kind === "fuel" ? 4.2 : 2.6),
    (f.item.kind === "fuel" ? 0.42 + Math.sin(t * 2.4 + f.seed) * 0.12 : 0.16) * fade);

  g.save();
  g.globalAlpha = fade;
  g.translate(p.x, p.y);
  g.rotate(f.spin);
  // 광원 방향도 같이 회전시켜야 빛이 물체에 붙어 돌지 않는다
  const cos = Math.cos(-f.spin);
  const sin = Math.sin(-f.spin);
  const ll = { x: ld.x * cos - ld.y * sin, y: ld.x * sin + ld.y * cos };

  switch (f.item.id) {
    case "panel": {
      const w = r * 2.1;
      const h = r * 1.2;
      const path = () => {
        g.beginPath();
        g.roundRect(-w / 2, -h / 2, w, h, r * 0.14);
      };
      const body = g.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
      body.addColorStop(0, "#1b3358");
      body.addColorStop(0.5, "#102341");
      body.addColorStop(1, "#0a1729");
      g.fillStyle = body;
      path();
      g.fill();

      g.save();
      path();
      g.clip();
      g.strokeStyle = "rgba(130,200,255,0.22)";
      g.lineWidth = Math.max(0.5, r * 0.05);
      for (let i = 1; i < 4; i++) {
        const x = -w / 2 + (w * i) / 4;
        g.beginPath();
        g.moveTo(x, -h / 2);
        g.lineTo(x, h / 2);
        g.stroke();
      }
      g.beginPath();
      g.moveTo(-w / 2, 0);
      g.lineTo(w / 2, 0);
      g.stroke();
      // 태양광을 반사하며 지나가는 스펙큘러 밴드
      const sweep = ((t * 0.35 + f.seed * 0.13) % 2) - 0.5;
      const sh = g.createLinearGradient(-w / 2 + sweep * w, -h / 2, -w / 2 + sweep * w + w * 0.5, h / 2);
      sh.addColorStop(0, "rgba(255,255,255,0)");
      sh.addColorStop(0.5, "rgba(220,240,255,0.3)");
      sh.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = sh;
      g.fillRect(-w / 2, -h / 2, w, h);
      g.restore();

      rimLight(g, path, r, ll);
      break;
    }
    case "can": {
      const w = r * 1.05;
      const h = r * 1.7;
      const path = () => {
        g.beginPath();
        g.roundRect(-w / 2, -h / 2, w, h, w * 0.34);
      };
      const metal = g.createLinearGradient(-w / 2, 0, w / 2, 0);
      metal.addColorStop(0, "#39414f");
      metal.addColorStop(0.3, "#c3ccd9");
      metal.addColorStop(0.45, "#eef3f9");
      metal.addColorStop(0.7, "#828c9c");
      metal.addColorStop(1, "#2c333f");
      g.fillStyle = metal;
      path();
      g.fill();
      g.save();
      path();
      g.clip();
      g.fillStyle = "rgba(255,255,255,0.16)";
      g.fillRect(-w / 2, -h / 2 + h * 0.12, w, h * 0.06);
      g.fillRect(-w / 2, h / 2 - h * 0.18, w, h * 0.06);
      g.restore();
      rimLight(g, path, r, ll);
      break;
    }
    case "bolt":
    case "nut": {
      const path = () => hexPath(g, r);
      const metal = g.createRadialGradient(ll.x * r * 0.5, ll.y * r * 0.5, 0, 0, 0, r * 1.6);
      metal.addColorStop(0, "#e8eef6");
      metal.addColorStop(0.45, "#8d97a6");
      metal.addColorStop(1, "#333a46");
      g.fillStyle = metal;
      path();
      g.fill();
      g.fillStyle = "rgba(10,14,22,0.55)";
      g.beginPath();
      g.arc(0, 0, r * (f.item.id === "nut" ? 0.42 : 0.26), 0, TAU);
      g.fill();
      rimLight(g, path, r, ll);
      break;
    }
    case "strut": {
      const w = r * 2.3;
      const h = r * 0.52;
      const path = () => {
        g.beginPath();
        g.roundRect(-w / 2, -h / 2, w, h, h * 0.5);
      };
      const metal = g.createLinearGradient(0, -h / 2, 0, h / 2);
      metal.addColorStop(0, "#dfe6ef");
      metal.addColorStop(0.4, "#98a2b1");
      metal.addColorStop(1, "#3a414d");
      g.fillStyle = metal;
      path();
      g.fill();
      g.save();
      path();
      g.clip();
      g.strokeStyle = "rgba(20,26,36,0.35)";
      g.lineWidth = Math.max(0.5, r * 0.06);
      for (let i = 1; i < 5; i++) {
        const x = -w / 2 + (w * i) / 5;
        g.beginPath();
        g.moveTo(x, -h / 2);
        g.lineTo(x, h / 2);
        g.stroke();
      }
      g.restore();
      rimLight(g, path, r, ll);
      break;
    }
    case "chip": {
      const s = r * 1.5;
      const path = () => {
        g.beginPath();
        g.roundRect(-s / 2, -s / 2, s, s, s * 0.18);
      };
      const body = g.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2);
      body.addColorStop(0, "#2a3550");
      body.addColorStop(1, "#111827");
      g.fillStyle = body;
      path();
      g.fill();
      g.save();
      path();
      g.clip();
      g.strokeStyle = "rgba(160,220,255,0.3)";
      g.lineWidth = Math.max(0.5, r * 0.05);
      g.beginPath();
      g.moveTo(-s / 2, -s * 0.18);
      g.lineTo(s * 0.12, -s * 0.18);
      g.lineTo(s * 0.12, s * 0.3);
      g.lineTo(s / 2, s * 0.3);
      g.stroke();
      g.restore();
      glow(g, scene, 1, 0, 0, r * 0.7, 0.5 + Math.sin(t * 3 + f.seed) * 0.25);
      rimLight(g, path, r, ll);
      break;
    }
    default: {
      // fuel — 은은하게 맥동하는 연료 캡슐
      const w = r * 1.1;
      const h = r * 1.6;
      const path = () => {
        g.beginPath();
        g.roundRect(-w / 2, -h / 2, w, h, w * 0.5);
      };
      const body = g.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
      body.addColorStop(0, "#ffe9b8");
      body.addColorStop(0.5, "#f0a63c");
      body.addColorStop(1, "#7a4310");
      g.fillStyle = body;
      path();
      g.fill();
      g.save();
      g.globalCompositeOperation = "lighter";
      g.fillStyle = `rgba(255,226,160,${0.3 + Math.sin(t * 3.2 + f.seed) * 0.18})`;
      g.beginPath();
      g.roundRect(-w * 0.22, -h * 0.3, w * 0.44, h * 0.6, w * 0.22);
      g.fill();
      g.restore();
      rimLight(g, path, r, ll);
      break;
    }
  }

  g.restore();
  g.globalAlpha = 1;
}

/** 수거 입자 + 퍼지는 링 — "수거! +1" 텍스트를 대신하는 유일한 피드백. */
function drawSparks(g: CanvasRenderingContext2D, scene: Scene, w: World, vp: Viewport) {
  g.save();
  g.globalCompositeOperation = "lighter";

  for (const rp of w.ripples) {
    const k = 1 - rp.life / rp.maxLife;
    const p = project(vp, w.pos, rp.pos.x, rp.pos.y);
    const rad = (0.02 + k * 0.13) * vp.unit;
    g.strokeStyle = TONES[rp.tone % TONES.length];
    g.globalAlpha = (1 - k) * 0.4;
    g.lineWidth = Math.max(0.6, (1 - k) * 2.2);
    g.beginPath();
    g.arc(p.x, p.y, rad, 0, TAU);
    g.stroke();
  }
  g.globalAlpha = 1;

  for (const s of w.sparks) {
    const p = project(vp, w.pos, s.pos.x, s.pos.y);
    if (p.x < -40 || p.x > vp.w + 40 || p.y < -40 || p.y > vp.h + 40) continue;
    const k = s.life / s.maxLife;
    const rad = s.size * vp.unit * (0.5 + k * 2.2);
    // 짧은 모션 트레일 — 빨려 들어가는 방향이 눈에 보인다
    const tp = project(vp, w.pos, s.pos.x - s.vel.x * 0.035, s.pos.y - s.vel.y * 0.035);
    glow(g, scene, s.tone, tp.x, tp.y, rad * 0.7, k * 0.28);
    glow(g, scene, s.tone, p.x, p.y, rad, Math.min(1, k * 1.15));
  }

  g.restore();
}

/**
 * 로봇 — 미니멀한 곡선 실루엣 + 부드러운 금속 질감 + 발광 페이스.
 * 얼굴은 항상 위를 향하고 몸통만 진행 방향으로 기울어 표정이 늘 읽힌다.
 */
function drawShip(
  g: CanvasRenderingContext2D,
  scene: Scene,
  w: World,
  vp: Viewport,
  t: number,
  input: { dir: Vec | null; strength: number },
) {
  const p = { x: vp.w / 2, y: vp.h / 2 };
  const R = SHIP_R * vp.unit;
  const ld = lightDir(w.pos);
  const thrusting = !!input.dir && input.strength > 0 && w.fuel > 0;

  // 분사 플룸 — 몸통 회전과 무관하게 실제 분사 반대 방향으로
  if (thrusting && input.dir) {
    g.save();
    g.translate(p.x, p.y);
    g.rotate(Math.atan2(-input.dir.y, -input.dir.x));
    g.globalCompositeOperation = "lighter";
    const L = R * (1.5 + input.strength * 2.4);
    const W = R * (0.5 + input.strength * 0.55);
    const plume = g.createLinearGradient(R * 0.4, 0, R * 0.4 + L, 0);
    plume.addColorStop(0, "rgba(210,248,255,0.6)");
    plume.addColorStop(0.35, "rgba(125,215,255,0.28)");
    plume.addColorStop(1, "rgba(90,170,255,0)");
    g.fillStyle = plume;
    g.beginPath();
    g.moveTo(R * 0.4, -W);
    g.quadraticCurveTo(R * 0.4 + L * 0.6, -W * 0.55, R * 0.4 + L, 0);
    g.quadraticCurveTo(R * 0.4 + L * 0.6, W * 0.55, R * 0.4, W);
    g.closePath();
    g.fill();
    g.restore();
  }

  // 기체 주변 산란광 — 수거 순간(glow)에 살짝 부풀어 오른다
  g.save();
  g.globalCompositeOperation = "lighter";
  glow(g, scene, 0, p.x, p.y, R * (2.6 + w.glow * 1.4), 0.3 + w.glow * 0.35);
  g.restore();

  g.save();
  g.translate(p.x, p.y + Math.sin(t * 1.5) * R * 0.07); // 숨쉬듯 위아래로
  g.rotate(Math.sin(w.facing) * 0.2); // 진행 방향으로 살짝 기울기

  const bw = R * 2.25;
  const bh = R * 1.95;
  const bodyPath = () => {
    g.beginPath();
    g.roundRect(-bw / 2, -bh / 2, bw, bh, R * 0.82);
  };

  const shell = g.createLinearGradient(-bw / 2, -bh / 2, bw / 2, bh / 2);
  shell.addColorStop(0, "#f3f8ff");
  shell.addColorStop(0.35, "#cbd8ea");
  shell.addColorStop(0.7, "#7f8ea6");
  shell.addColorStop(1, "#39445c");
  g.fillStyle = shell;
  bodyPath();
  g.fill();

  // 아래쪽 그림자 — 매끈한 곡면감
  g.save();
  bodyPath();
  g.clip();
  const shade = g.createLinearGradient(0, bh * 0.05, 0, bh / 2);
  shade.addColorStop(0, "rgba(12,18,32,0)");
  shade.addColorStop(1, "rgba(12,18,32,0.45)");
  g.fillStyle = shade;
  g.fillRect(-bw / 2, -bh / 2, bw, bh);
  g.restore();

  // 페이스 스크린
  const sw = bw * 0.68;
  const sh = bh * 0.5;
  const sy = -bh * 0.04;
  g.fillStyle = "#0a1020";
  g.beginPath();
  g.roundRect(-sw / 2, sy - sh / 2, sw, sh, sh * 0.42);
  g.fill();

  g.save();
  g.beginPath();
  g.roundRect(-sw / 2, sy - sh / 2, sw, sh, sh * 0.42);
  g.clip();
  g.globalCompositeOperation = "lighter";
  // 6초에 한 번 정도 눈을 깜빡인다
  const blink = Math.max(0, 1 - Math.abs(((t % 6) - 5.6) * 9));
  const ey = 1 - blink;
  const eyeR = sh * 0.19;
  for (const ex of [-sw * 0.19, sw * 0.19]) {
    glow(g, scene, 0, ex, sy, eyeR * 3.4, 0.5 + w.glow * 0.4);
    g.fillStyle = "rgba(190,246,255,0.95)";
    g.beginPath();
    g.ellipse(ex, sy - sh * 0.04, eyeR, eyeR * ey, 0, 0, TAU);
    g.fill();
  }
  g.strokeStyle = `rgba(150,235,255,${0.55 + w.glow * 0.4})`;
  g.lineWidth = Math.max(0.8, sh * 0.07);
  g.beginPath();
  g.arc(0, sy + sh * 0.02, sw * 0.15, 0.25 * Math.PI, 0.75 * Math.PI);
  g.stroke();
  g.restore();

  rimLight(g, bodyPath, R, ld);
  g.restore();
}

/** 손가락이 닿은 자리에 피어나는 반투명 조이스틱. 놓으면 사라진다. */
function drawStick(
  g: CanvasRenderingContext2D,
  stick: { active: boolean; cx: number; cy: number; kx: number; ky: number; ring: number },
  ringRadius: number,
) {
  if (!stick.active) return;
  g.save();
  g.globalAlpha = 0.5;
  g.strokeStyle = "rgba(190,225,255,0.35)";
  g.lineWidth = 1;
  g.beginPath();
  g.arc(stick.cx, stick.cy, ringRadius, 0, TAU);
  g.stroke();

  g.strokeStyle = "rgba(140,235,255,0.55)";
  g.lineWidth = 1.5;
  g.beginPath();
  g.arc(stick.cx, stick.cy, (ringRadius * Math.max(1, stick.ring)) / 5, 0, TAU);
  g.stroke();

  g.fillStyle = "rgba(190,246,255,0.5)";
  g.beginPath();
  g.arc(stick.cx + stick.kx, stick.cy + stick.ky, ringRadius * 0.2, 0, TAU);
  g.fill();
  g.restore();
}

/** 가장자리를 살짝 눌러 시선을 화면 중앙으로 모은다. */
function drawVignette(g: CanvasRenderingContext2D, vp: Viewport) {
  const r = Math.hypot(vp.w, vp.h) / 2;
  const v = g.createRadialGradient(vp.w / 2, vp.h / 2, r * 0.45, vp.w / 2, vp.h / 2, r);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, "rgba(0,0,0,0.5)");
  g.fillStyle = v;
  g.fillRect(0, 0, vp.w, vp.h);
}

// ─────────────────────────────────────────────────────────── 프레임

export function drawFrame(
  g: CanvasRenderingContext2D,
  scene: Scene,
  world: World,
  vp: Viewport,
  t: number,
  input: { dir: Vec | null; strength: number },
  stick: { active: boolean; cx: number; cy: number; kx: number; ky: number; ring: number },
  ringRadius: number,
) {
  const cam = world.pos;
  drawBackdrop(g, vp, cam);
  drawNebula(g, scene, vp, cam);
  drawStars(g, scene, vp, cam, t);
  drawCelestials(g, scene, vp, cam, t);
  for (const f of world.floaters) drawFloater(g, scene, f, vp, cam, t);
  drawSparks(g, scene, world, vp);
  drawShip(g, scene, world, vp, t, input);
  drawStick(g, stick, ringRadius);
  drawVignette(g, vp);
}
