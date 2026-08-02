// 오로라 표류 — 프레임 오케스트레이션.
//
// z-order 는 곧 호출 순서다. 블룸이 어디에 들어가는지가 이 파일의 핵심 정보다:
// 조이스틱과 HUD 는 블룸 **뒤**에 있어 번짐에 오염되지 않는다.

import type { World } from "./world";
import type { ActorAssets, Bloom } from "./draw-actors";
import type { Quality } from "./bloom";
import type { Scene, Viewport } from "./draw-space";
import { applyBloom, type BloomBuffers } from "./bloom";
import { canFilter } from "./bake";
import {
  drawCelestials,
  drawDust,
  drawGalaxies,
  drawLightField,
  drawNebula,
  drawStars,
  drawVignette,
  project,
  warmthAt,
} from "./draw-space";
import {
  drawItems,
  drawRipples,
  drawShip,
  drawShipRing,
  drawSparks,
  drawStick,
} from "./draw-actors";
import { SUN } from "./palette";

export type FrameInput = {
  t: number;
  thrusting: boolean;
  strength: number;
  stick: Bloom | null;
  stickRadius: number;
  /** 캔버스 백버퍼 배율. 드로잉은 전부 CSS 픽셀 좌표로 한다 */
  dpr: number;
};

export function drawFrame(
  g: CanvasRenderingContext2D,
  mainCv: HTMLCanvasElement,
  vp: Viewport,
  scene: Scene,
  assets: ActorAssets,
  w: World,
  input: FrameInput,
  q: Quality,
  bloomBuf: BloomBuffers | null,
) {
  const { t } = input;
  const warmth = warmthAt(w.cam);
  const sunS = project(vp, w.cam, SUN.x, SUN.y, 0.3);

  g.setTransform(input.dpr, 0, 0, input.dpr, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = "source-over";

  // ── 배경
  drawLightField(g, vp, w.cam, sunS, warmth);
  drawNebula(g, scene, vp, w.cam, q.nebulaLayers);
  drawGalaxies(g, scene, vp, w.cam);
  drawStars(g, scene, vp, w.cam, sunS, t, q.starLayers, w.reduceMotion);
  drawCelestials(g, scene, vp, w.cam, t, w.reduceMotion);
  if (q.starLayers >= 3) drawStars(g, scene, vp, w.cam, sunS, t, 3, w.reduceMotion, true);
  if (q.tier === 3) drawDust(g, vp, w.cam);

  // ── 전경
  drawItems(g, vp, w, t);
  drawShipRing(g, vp, w, t, true);
  drawShip(g, assets, vp, w, t, input.thrusting, input.strength);
  drawShipRing(g, vp, w, t, false);
  drawSparks(g, assets, vp, w, q.particleScale);
  drawRipples(g, vp, w);

  // ── 포스트프로세스
  if (bloomBuf) applyBloom(g, mainCv, bloomBuf, vp.w, vp.h, q, canFilter);

  // ── 마감 (블룸 뒤 — 번짐에 오염되지 않아야 하는 것들)
  drawVignette(g, vp, sunS);
  if (input.stick) drawStick(g, input.stick, input.stickRadius, input.strength);
}
