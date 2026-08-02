// 오로라 표류 — 전경(z14~z19, z21): 로봇 · 우주 쓰레기 · 수거 파티클 · 조이스틱.
//
// 밝은 파스텔 배경용 셰이딩의 핵심은 어두운 배경과 정반대다.
//   어두운 배경: 물체를 "밝혀서" 띄운다 (additive rim, glow)
//   밝은 배경  : 물체를 "앉혀서" 띄운다 (AO 로 접지 그림자를 깔고, 채도로 대비를 만든다)
// 그래서 모든 오브젝트가 shade() 의 3단(AO → 몸통 → 2중 림)을 통과한다.
//
// 이슈 #2 의 4번 항목대로 "수거! +1" 텍스트와 원은 여기에 존재하지 않는다.
// 엔진의 drawFloaters(render.ts:362-375)와 흰 링 펄스(render.ts:327-335)는 포팅하지 않았다.

import { type Vec } from "joop-arcade-engine/core";

import type { Ripple, Spark, World } from "./world";
import { SHIP_R } from "./world";
import { CORE_WHITE, SHADOW, SKIN, TONE, rgba, type Skin } from "./palette";
import { lightDir, project, type Viewport } from "./draw-space";

const TAU = Math.PI * 2;

export type ActorAssets = {
  /** TONE 인덱스별 발광 스프라이트 — 파티클 하나당 drawImage 1회로 끝난다 */
  motes: (HTMLCanvasElement | null)[];
  /** 로봇 눈 — 화면의 순백 세 곳 중 하나 */
  eye: HTMLCanvasElement | null;
};

// ── 공용 셰이딩 킷 ────────────────────────────────────────────────

/**
 * 밝은 필드용 3단 셰이딩.
 * 2중 림(따뜻한 태양쪽 + 차가운 지구 바운스)은 반드시 source-over 다.
 * lighter 로 하면 페리윙클 배경 위에서 B 채널이 Cs≥0.122 에 즉시 클리핑되어 흰 테두리가 된다.
 */
function shade(
  g: CanvasRenderingContext2D,
  path: () => void,
  r: number,
  ld: Vec,
  skin: Skin,
  aoStrength = 0.42,
) {
  // 1) AO — 광원 반대쪽에 채도 있는 보라 그림자. 밝은 배경에서 물체를 앉히는 유일한 수단이다.
  g.save();
  g.globalCompositeOperation = "multiply";
  const ax = -ld.x * r * 0.55;
  const ay = -ld.y * r * 0.55;
  const ao = g.createRadialGradient(ax, ay, r * 0.2, ax, ay, r * 1.7);
  ao.addColorStop(0, `rgba(${SHADOW},${aoStrength})`);
  ao.addColorStop(1, `rgba(${SHADOW},0)`);
  g.fillStyle = ao;
  path();
  g.fill();
  g.restore();

  // 2) 몸통
  const body = g.createLinearGradient(ld.x * r, ld.y * r, -ld.x * r, -ld.y * r);
  body.addColorStop(0, skin.lit);
  body.addColorStop(0.5, skin.mid);
  body.addColorStop(1, skin.dark);
  g.fillStyle = body;
  path();
  g.fill();

  // 3) 2중 림
  const warm = g.createLinearGradient(ld.x * r, ld.y * r, -ld.x * r * 0.3, -ld.y * r * 0.3);
  warm.addColorStop(0, "rgba(255,238,208,0.92)");
  warm.addColorStop(0.42, "rgba(255,226,190,0.18)");
  warm.addColorStop(1, "rgba(255,226,190,0)");
  g.strokeStyle = warm;
  g.lineWidth = Math.max(1, r * 0.17);
  path();
  g.stroke();

  const cool = g.createLinearGradient(-ld.x * r, -ld.y * r, ld.x * r * 0.3, ld.y * r * 0.3);
  cool.addColorStop(0, "rgba(186,214,255,0.62)");
  cool.addColorStop(0.5, "rgba(186,214,255,0)");
  cool.addColorStop(1, "rgba(186,214,255,0)");
  g.strokeStyle = cool;
  g.lineWidth = Math.max(0.8, r * 0.11);
  path();
  g.stroke();
}

/** 둥근 사각(스퀘어클) — 로봇 몸통과 패널의 기본 실루엣. */
function squircle(g: CanvasRenderingContext2D, w: number, h: number, k = 0.42) {
  const rx = w * k;
  const ry = h * k;
  g.beginPath();
  g.moveTo(-w + rx, -h);
  g.lineTo(w - rx, -h);
  g.quadraticCurveTo(w, -h, w, -h + ry);
  g.lineTo(w, h - ry);
  g.quadraticCurveTo(w, h, w - rx, h);
  g.lineTo(-w + rx, h);
  g.quadraticCurveTo(-w, h, -w, h - ry);
  g.lineTo(-w, -h + ry);
  g.quadraticCurveTo(-w, -h, -w + rx, -h);
  g.closePath();
}

// ── z16~z18 로봇 ──────────────────────────────────────────────────

/** 링 헤일로는 로봇 앞뒤로 나뉘어 그려져야 "안에 떠 있다"가 된다(레퍼런스 이미지의 특징). */
function ringHalo(
  g: CanvasRenderingContext2D,
  R: number,
  t: number,
  back: boolean,
  glow: number,
  reduceMotion: boolean,
) {
  const rx = R * 2.6;
  const ry = R * 0.78;
  const tilt = -0.34;
  const a0 = back ? Math.PI : 0;
  const a1 = back ? TAU : Math.PI;
  const pulse = reduceMotion ? 0 : Math.sin(t * 0.9) * 0.03;

  g.save();
  g.rotate(tilt);

  const arc = () => {
    g.beginPath();
    g.ellipse(0, 0, rx * (1 + pulse), ry * (1 + pulse), 0, a0, a1);
  };

  // 소프트 외곽 — 두껍고 아주 옅게
  g.strokeStyle = rgba("#a98bff", 0.14 + glow * 0.12);
  g.lineWidth = R * 0.5;
  arc();
  g.stroke();

  // 코어 스트로크 — 태양 쪽은 웜화이트, 반대쪽은 쿨바이올렛
  const grad = g.createLinearGradient(-rx, 0, rx, 0);
  grad.addColorStop(0, rgba("#9a8fd8", 0.5));
  grad.addColorStop(0.5, rgba("#ffffff", 0.62 + glow * 0.25));
  grad.addColorStop(1, rgba("#ffe0c0", 0.55));
  g.strokeStyle = grad;
  g.lineWidth = Math.max(1, R * 0.15);
  arc();
  g.stroke();

  // 궤도 파편감을 주는 작은 점들
  for (let i = 0; i < 14; i++) {
    const f = i / 14;
    const ang = a0 + (a1 - a0) * f;
    const px = Math.cos(ang) * rx;
    const py = Math.sin(ang) * ry;
    g.fillStyle = rgba(CORE_WHITE, 0.1 + ((i * 37) % 10) / 40);
    g.beginPath();
    g.arc(px, py, R * 0.045, 0, TAU);
    g.fill();
  }
  g.restore();
}

export function drawShipRing(
  g: CanvasRenderingContext2D,
  vp: Viewport,
  w: World,
  t: number,
  back: boolean,
) {
  const p = project(vp, w.cam, w.pos.x, w.pos.y);
  const R = SHIP_R * vp.unit;
  g.save();
  g.translate(p.x, p.y);
  ringHalo(g, R, t, back, w.glow, w.reduceMotion);
  g.restore();
}

export function drawShip(
  g: CanvasRenderingContext2D,
  assets: ActorAssets,
  vp: Viewport,
  w: World,
  t: number,
  thrusting: boolean,
  strength: number,
) {
  const p = project(vp, w.cam, w.pos.x, w.pos.y);
  const R = SHIP_R * vp.unit;
  const ld = lightDir(w.pos);
  const speed = Math.hypot(w.vel.x, w.vel.y);

  // 아이들 호흡 — 물리 위치가 아니라 그리는 위치만 흔든다. 쉬고 있는 캐릭터의 숨.
  const idle = !w.reduceMotion && !thrusting && speed < 0.05 ? Math.sin(t * 1.5) * R * 0.07 : 0;
  const tilt = w.reduceMotion ? 0 : Math.atan2(w.vel.x, -w.vel.y) * 0.16;

  g.save();
  g.translate(p.x, p.y + idle);

  // 분사 플룸 — 밝은 필드에서 additive 플룸은 보이지 않는다. 고채도 코랄→피치로 승부한다.
  if (thrusting && strength > 0) {
    const d = w.facing;
    const len = R * (1.5 + strength * 1.5);
    g.save();
    g.rotate(Math.atan2(d.y, d.x));
    const plume = g.createLinearGradient(-R * 0.6, 0, -len, 0);
    plume.addColorStop(0, rgba("#ff9a76", 0.7));
    plume.addColorStop(0.45, rgba("#ffc48f", 0.34));
    plume.addColorStop(1, rgba("#ffd9b0", 0));
    g.fillStyle = plume;
    g.beginPath();
    g.moveTo(-R * 0.5, -R * 0.42);
    g.quadraticCurveTo(-len * 0.7, -R * 0.16, -len, 0);
    g.quadraticCurveTo(-len * 0.7, R * 0.16, -R * 0.5, R * 0.42);
    g.closePath();
    g.fill();

    g.globalCompositeOperation = "screen";
    const hot = g.createLinearGradient(-R * 0.5, 0, -len * 0.45, 0);
    hot.addColorStop(0, `rgba(255,252,242,${0.5 * strength})`);
    hot.addColorStop(1, "rgba(255,240,214,0)");
    g.fillStyle = hot;
    g.beginPath();
    g.moveTo(-R * 0.45, -R * 0.2);
    g.quadraticCurveTo(-len * 0.4, 0, -R * 0.45, R * 0.2);
    g.closePath();
    g.fill();
    g.restore();
  }

  g.rotate(tilt);

  // 실루엣은 레퍼런스의 "둥근 사각 머리 + 작은 귀 + 아래로 좁아지는 몸통".
  // 하나의 타원으로 뭉뚱그리면 콩처럼 보여서 귀여움이 사라진다 — 부위를 나눠야 캐릭터가 된다.
  const hw = R * 0.62; // 머리 반폭
  const hh = R * 0.56; // 머리 반높이

  // 몸통(머리 뒤 아래) — 먼저 그려 머리에 가려지게 한다
  g.save();
  g.translate(0, hh * 0.92);
  shade(
    g,
    () => {
      g.beginPath();
      g.moveTo(-hw * 0.62, -hh * 0.2);
      g.quadraticCurveTo(-hw * 0.7, hh * 0.7, -hw * 0.4, hh * 0.86);
      g.quadraticCurveTo(0, hh * 1.02, hw * 0.4, hh * 0.86);
      g.quadraticCurveTo(hw * 0.7, hh * 0.7, hw * 0.62, -hh * 0.2);
      g.closePath();
    },
    R * 0.55,
    ld,
    SKIN.ship,
    0.4,
  );
  g.restore();

  // 귀 — 양옆의 작은 캡슐
  for (const sx of [-1, 1]) {
    g.save();
    g.translate(sx * hw * 1.02, -hh * 0.05);
    shade(g, () => squircle(g, R * 0.1, R * 0.19, 0.5), R * 0.2, ld, SKIN.metal, 0.34);
    g.restore();
  }

  // 머리
  shade(g, () => squircle(g, hw, hh, 0.42), R * 0.7, ld, SKIN.ship, 0.46);

  // 바이저 — 둥근 사각. 밝은 셸 위의 이 어두운 면이 화면에서 로봇을 찾게 해 준다.
  const vw = hw * 0.76;
  const vh = hh * 0.56;
  g.fillStyle = "#2a2748";
  squircle(g, vw, vh, 0.44);
  g.fill();

  g.save();
  squircle(g, vw, vh, 0.44);
  g.clip();
  g.globalCompositeOperation = "screen";
  const gloss = g.createLinearGradient(0, -vh, 0, vh * 0.2);
  gloss.addColorStop(0, "rgba(190,214,255,0.4)");
  gloss.addColorStop(1, "rgba(190,214,255,0)");
  g.fillStyle = gloss;
  g.fillRect(-vw, -vh, vw * 2, vh * 2);
  g.restore();

  // 눈 — 6초 주기 깜빡임 + 수거 시 밝아짐. 화면의 순백 세 곳 중 하나라 블룸을 통과한다.
  const blinkPhase = w.reduceMotion ? 1 : (t % 6) / 6;
  const blink = blinkPhase > 0.975 ? 0.18 : 1;
  const eyeR = R * 0.115 * (1 + w.glow * 0.2);
  const eye = assets.eye;
  for (const sx of [-1, 1]) {
    const ex = sx * vw * 0.42;
    if (eye) {
      const s = eyeR * 6;
      g.globalAlpha = 0.8 + w.glow * 0.2;
      g.drawImage(eye, ex - s / 2, -s / 2, s, s);
      g.globalAlpha = 1;
    }
    g.fillStyle = "#fff6ea";
    g.beginPath();
    g.ellipse(ex, 0, eyeR, eyeR * blink, 0, 0, TAU);
    g.fill();
  }

  // 안테나 + 웜 비드
  g.strokeStyle = rgba(SKIN.ship.dark, 0.85);
  g.lineWidth = Math.max(1, R * 0.05);
  g.beginPath();
  g.moveTo(hw * 0.34, -hh * 0.96);
  g.quadraticCurveTo(hw * 0.62, -hh * 1.42, hw * 0.46, -hh * 1.72);
  g.stroke();
  g.fillStyle = "#ffd9a0";
  g.beginPath();
  g.arc(hw * 0.46, -hh * 1.78, R * 0.065, 0, TAU);
  g.fill();

  g.restore();
}

// ── z14 우주 쓰레기 ───────────────────────────────────────────────

/**
 * 태양광 패널 — 히어로 오브젝트. 지나가는 스펙큘러 밴드가 블룸 임계를 통과해
 * "빛이 반사됐다"가 화면에서 실제로 팝한다.
 */
function drawPanel(g: CanvasRenderingContext2D, r: number, ld: Vec, seed: number, t: number) {
  const w = r * 1.1;
  const h = r * 0.5;

  shade(g, () => squircle(g, w, h, 0.12), r, ld, SKIN.panel, 0.38);

  g.save();
  squircle(g, w, h, 0.12);
  g.clip();

  // 셀 그리드
  g.globalCompositeOperation = "multiply";
  g.strokeStyle = "rgba(16,26,56,0.5)";
  g.lineWidth = Math.max(0.5, r * 0.03);
  for (let i = 1; i < 5; i++) {
    const x = -w + (w * 2 * i) / 5;
    g.beginPath();
    g.moveTo(x, -h);
    g.lineTo(x, h);
    g.stroke();
  }
  for (let i = 1; i < 3; i++) {
    const y = -h + (h * 2 * i) / 3;
    g.beginPath();
    g.moveTo(-w, y);
    g.lineTo(w, y);
    g.stroke();
  }

  // 스펙큘러 밴드 — 대각으로 지나간다
  g.globalCompositeOperation = "screen";
  const sweep = (((t * 0.35 + seed * 0.13) % 2) - 0.5) * w * 2.4;
  const spec = g.createLinearGradient(sweep - w * 0.4, -h, sweep + w * 0.4, h);
  spec.addColorStop(0, "rgba(255,255,255,0)");
  spec.addColorStop(0.5, "rgba(255,255,255,0.85)");
  spec.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = spec;
  g.fillRect(-w, -h, w * 2, h * 2);
  g.restore();

  // 메탈 프레임
  const frame = g.createLinearGradient(-w, -h, w, h);
  frame.addColorStop(0, SKIN.metal.lit);
  frame.addColorStop(1, SKIN.metal.mid);
  g.strokeStyle = frame;
  g.lineWidth = Math.max(0.8, r * 0.09);
  squircle(g, w, h, 0.12);
  g.stroke();

  // 꺾인 스트럿 — "파편"임을 알린다
  g.strokeStyle = rgba(SKIN.metal.dark, 0.8);
  g.lineWidth = Math.max(0.8, r * 0.07);
  g.beginPath();
  g.moveTo(w, -h * 0.4);
  g.lineTo(w * 1.35, -h * 0.9);
  g.lineTo(w * 1.2, -h * 1.5);
  g.stroke();
}

/** 위성 — 원통 본체 + 양날개 패널 + 접시 안테나. */
function drawSatellite(g: CanvasRenderingContext2D, r: number, ld: Vec, seed: number, t: number) {
  // 날개 2장
  for (const sx of [-1, 1]) {
    g.save();
    g.translate(sx * r * 1.05, 0);
    g.scale(0.62, 0.62);
    drawPanel(g, r, ld, seed + sx, t);
    g.restore();
  }
  // 본체
  shade(g, () => squircle(g, r * 0.4, r * 0.44, 0.3), r * 0.5, ld, SKIN.amber, 0.4);
  // 접시
  g.save();
  g.translate(0, -r * 0.62);
  shade(
    g,
    () => {
      g.beginPath();
      g.ellipse(0, 0, r * 0.3, r * 0.16, 0, 0, TAU);
    },
    r * 0.3,
    ld,
    SKIN.metal,
    0.3,
  );
  g.restore();
}

function drawCapsule(g: CanvasRenderingContext2D, r: number, ld: Vec, skin: Skin) {
  shade(g, () => squircle(g, r * 0.38, r * 0.62, 0.46), r * 0.6, ld, skin, 0.42);
  g.strokeStyle = rgba(skin.dark, 0.55);
  g.lineWidth = Math.max(0.5, r * 0.04);
  for (const y of [-0.3, 0.3]) {
    g.beginPath();
    g.moveTo(-r * 0.36, r * y);
    g.lineTo(r * 0.36, r * y);
    g.stroke();
  }
}

function drawHexNut(g: CanvasRenderingContext2D, r: number, ld: Vec, hole: boolean) {
  const R = r * 0.5;
  const hexPath = () => {
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      const x = Math.cos(a) * R;
      const y = Math.sin(a) * R;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
  };
  shade(g, hexPath, R, ld, SKIN.metal, 0.4);
  if (hole) {
    g.fillStyle = rgba(SKIN.slate.dark, 0.8);
    g.beginPath();
    g.arc(0, 0, R * 0.36, 0, TAU);
    g.fill();
  }
}

function drawChip(g: CanvasRenderingContext2D, r: number, ld: Vec, seed: number, t: number) {
  shade(g, () => squircle(g, r * 0.5, r * 0.4, 0.16), r * 0.5, ld, SKIN.slate, 0.4);
  g.save();
  squircle(g, r * 0.5, r * 0.4, 0.16);
  g.clip();
  g.strokeStyle = rgba("#6fd8c8", 0.55);
  g.lineWidth = Math.max(0.5, r * 0.035);
  for (let i = 0; i < 3; i++) {
    const y = -r * 0.22 + i * r * 0.22;
    g.beginPath();
    g.moveTo(-r * 0.5, y);
    g.lineTo(r * 0.1, y);
    g.lineTo(r * 0.28, y + r * 0.12);
    g.stroke();
  }
  g.restore();
  // 맥동 LED
  const pulse = 0.4 + 0.6 * Math.abs(Math.sin(t * 2 + seed));
  g.fillStyle = rgba("#6fd8c8", pulse);
  g.beginPath();
  g.arc(r * 0.3, -r * 0.22, r * 0.06, 0, TAU);
  g.fill();
}

function drawFuelPod(g: CanvasRenderingContext2D, r: number, ld: Vec, t: number) {
  shade(g, () => squircle(g, r * 0.36, r * 0.52, 0.44), r * 0.5, ld, SKIN.amber, 0.4);
  g.save();
  g.globalCompositeOperation = "screen";
  const pulse = 0.35 + 0.35 * Math.abs(Math.sin(t * 1.8));
  const core = g.createRadialGradient(0, 0, 0, 0, 0, r * 0.4);
  core.addColorStop(0, `rgba(255,238,196,${pulse})`);
  core.addColorStop(1, "rgba(255,214,140,0)");
  g.fillStyle = core;
  g.beginPath();
  g.arc(0, 0, r * 0.4, 0, TAU);
  g.fill();
  g.restore();
}

export function drawItems(
  g: CanvasRenderingContext2D,
  vp: Viewport,
  w: World,
  t: number,
) {
  for (const f of w.items) {
    const p = project(vp, w.cam, f.pos.x, f.pos.y);
    const r = (f.item.size / 2) * vp.unit;
    const pad = r * 2.6;
    if (p.x + pad < 0 || p.x - pad > vp.w || p.y + pad < 0 || p.y - pad > vp.h) continue;

    const ld = lightDir(f.pos);
    g.save();
    g.translate(p.x, p.y);
    g.rotate(f.rot);

    switch (f.item.id) {
      case "panel":
        drawSatellite(g, r, ld, f.seed, t);
        break;
      case "strut":
        drawPanel(g, r, ld, f.seed, t);
        break;
      case "chip":
        drawChip(g, r, ld, f.seed, t);
        break;
      case "can":
        drawCapsule(g, r, ld, SKIN.metal);
        break;
      case "bolt":
        drawHexNut(g, r, ld, false);
        break;
      case "nut":
        drawHexNut(g, r, ld, true);
        break;
      case "fuel":
        drawFuelPod(g, r, ld, t);
        break;
      default:
        drawCapsule(g, r, ld, SKIN.slate);
    }
    g.restore();
  }
}

// ── z15/z19 파티클 · 리플 ─────────────────────────────────────────

export function drawSparks(
  g: CanvasRenderingContext2D,
  assets: ActorAssets,
  vp: Viewport,
  w: World,
  scale: number,
) {
  const limit = Math.ceil(w.sparkCount * scale);
  for (let i = 0; i < limit; i++) {
    const s: Spark = w.sparks[i];
    const p = project(vp, w.cam, s.x, s.y);
    const k = 1 - s.life / s.maxLife;
    const sprite = assets.motes[s.tone];
    if (!sprite) continue;

    const fade = s.mode === 0 ? 1 - k * k : 1 - k;
    const size = vp.unit * 0.032 * s.size * (s.mode === 0 ? 1.15 - k * 0.55 : 1 + k * 0.6);
    g.globalAlpha = Math.max(0, fade * 0.85);
    g.drawImage(sprite, p.x - size / 2, p.y - size / 2, size, size);

    // 빠른 입자만 코어에 순백 점을 하나 더 찍어 블룸 임계를 통과시킨다(전체의 일부만)
    if (s.mode === 0 && k > 0.55) {
      g.save();
      g.globalCompositeOperation = "screen";
      g.globalAlpha = (k - 0.55) * 1.6;
      g.fillStyle = CORE_WHITE;
      g.beginPath();
      g.arc(p.x, p.y, Math.max(0.6, size * 0.09), 0, TAU);
      g.fill();
      g.restore();
    }
  }
  g.globalAlpha = 1;
}

/**
 * 리플 — 제거한 "보라색 원"과 명확히 구분되어야 한다.
 * 웜 링(source-over) + 살짝 큰 쿨 링(multiply) 페어라 굴절파처럼 읽히고,
 * 굵기는 시간이 갈수록 얇아진다(퍼지며 사라지는 물결).
 */
export function drawRipples(g: CanvasRenderingContext2D, vp: Viewport, w: World) {
  for (let i = 0; i < w.rippleCount; i++) {
    const r: Ripple = w.ripples[i];
    const p = project(vp, w.cam, r.x, r.y);
    const k = 1 - r.life / r.maxLife;
    const rad = (0.02 + k * 0.13) * vp.unit;

    g.strokeStyle = rgba(TONE[r.tone], (1 - k) * 0.55);
    g.lineWidth = Math.max(0.6, (1 - k) * 2.4);
    g.beginPath();
    g.arc(p.x, p.y, rad, 0, TAU);
    g.stroke();

    g.save();
    g.globalCompositeOperation = "multiply";
    g.strokeStyle = `rgba(126,110,168,${(1 - k) * 0.16})`;
    g.lineWidth = Math.max(0.8, (1 - k) * 3.2);
    g.beginPath();
    g.arc(p.x, p.y, rad * 1.06, 0, TAU);
    g.stroke();
    g.restore();
  }
}

// ── z21 조이스틱 ──────────────────────────────────────────────────

export type Bloom = { x: number; y: number; t: number; out: number; dx: number; dy: number };

/**
 * 고정 조이스틱이 아니라 손가락이 닿은 자리에 피어난다(레퍼런스 화면에 조이스틱이 없는 이유).
 * 진행 원호가 HUD 의 속도 도넛과 같은 시각 언어라 화면 전체가 하나의 디자인으로 묶인다.
 * 잉크는 엔진의 5링 사다리 대비 1/3 이다.
 */
export function drawStick(
  g: CanvasRenderingContext2D,
  b: Bloom,
  ringR: number,
  strength: number,
) {
  const ease = (v: number) => 1 - Math.pow(1 - v, 3);
  const grow = ease(Math.min(1, b.t));
  const fade = 1 - ease(Math.min(1, b.out));
  const a = grow * fade;
  if (a <= 0.01) return;

  const R = ringR * (0.68 + 0.32 * grow);

  g.save();
  g.translate(b.x, b.y);

  g.strokeStyle = `rgba(255,255,255,${0.34 * a})`;
  g.lineWidth = 1.25;
  g.beginPath();
  g.arc(0, 0, R, 0, TAU);
  g.stroke();

  if (strength > 0) {
    g.strokeStyle = `rgba(255,255,255,${0.55 * a})`;
    g.lineWidth = 2.5;
    g.lineCap = "round";
    g.beginPath();
    g.arc(0, 0, R, -Math.PI / 2, -Math.PI / 2 + TAU * strength);
    g.stroke();
    g.lineCap = "butt";
  }

  // 노브 — 링까지 클램프된 손가락 위치
  const d = Math.hypot(b.dx, b.dy);
  const cl = d > R ? R / d : 1;
  g.fillStyle = `rgba(255,255,255,${0.5 * a})`;
  g.beginPath();
  g.arc(b.dx * cl, b.dy * cl, 13, 0, TAU);
  g.fill();

  g.fillStyle = `rgba(255,255,255,${0.22 * a})`;
  g.beginPath();
  g.arc(0, 0, 2.5, 0, TAU);
  g.fill();

  g.restore();
}
