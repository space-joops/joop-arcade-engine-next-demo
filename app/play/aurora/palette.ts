// 오로라 표류 — 파스텔 라이트필드 팔레트와 색 유틸.
//
// 이 렌더러의 모든 어려움은 한 문장에서 나온다:
// **어두운 배경 렌더러는 빛을 "더해서"(additive) 발광을 만들지만, 밝은 배경에서는 그게 불가능하다.**
//
// 캔버스의 globalCompositeOperation="lighter" 는 Porter-Duff plus 다 — Co = as·Cs + ab·Cb, 채널별 1.0 클램프.
// 이 팔레트의 페리윙클 #b8b5e0 = (0.722, 0.710, 0.878) 위에서 클리핑이 시작되는 소스값은
//   R: 0.278 · G: 0.290 · B: 0.122
// 즉 B 가 R 보다 2.3배 빨리 포화된다. 흰 글로우를 얹으면 파랑이 먼저 죽어 노랗게 떴다가 흰 뭉개짐이 된다.
// 복숭아 #f5d5c0 에서는 R 이 0.039 에서 클리핑 — 사실상 즉시 백색이다.
// 그래서 이 파일과 draw-*.ts 에서 "lighter" 는 금지어다. bake.ts 의 검은 캔버스 위에서만 허용한다.
//
// 대신 쓰는 것:
//   soft-light  성운·가스구름·은하 팔 — 양방향이고 클리핑이 없으며 배경이 밝을수록 자동 감쇠한다
//   screen      스펙큘러·태양 코어·블룸 합성 — Cs=1 일 때만 흰색이라 소스 전 범위에서 계조가 산다
//   multiply    AO·접촉 그림자·리플 링 — 밝은 배경에서 물체를 "앉히는" 유일한 수단
//   source-over 림 라이팅·파티클 — 저채도 파스텔 위에서는 채도가 additive 보다 강하게 읽힌다

import { CELESTIALS, SUN_POS, type Vec } from "joop-arcade-engine/core";

// ── 라이트필드 (배경) ─────────────────────────────────────────────
// 태양 쪽(우상)에서 반대 코너로 흐르는 3색. 필드 최대 밝기를 L≈0.86 으로 묶어 두는 게 계약이다.
// 여기 남는 헤드룸 0.14 가 screen 글로우와 블룸이 쓸 수 있는 전 재산이다.
export const FIELD = {
  peachLit: "#f7dcc6", // L≈0.87 태양 쪽
  peachWarm: "#f2cdb4", // 태양에 더 가까울 때
  transition: "#dcd2e8",
  periwinkle: "#b8b5e0", // L≈0.72 화면 대부분
  deepLavender: "#8f8dbb", // L≈0.58 — 발광체를 놓기 좋은 구역
  teal: "#a8dcd6", // 레퍼런스의 옅은 민트 기운
} as const;

/** 공중 원근(aerial perspective)의 수렴점. 원경일수록 이 색으로 빨려든다. */
export const FIELD_MID = FIELD.periwinkle;

// ── 발광체 ────────────────────────────────────────────────────────
// 헤일레이션 웰: 더 밝게 할 수 없으니 주변을 눌러 로컬 대비를 만든다.
// 마이켈슨 대비 (Lmax-Lmin)/(Lmax+Lmin) 기준 0.160 → 0.204 (+28%), 픽셀당 추가 비용 0.
export const WELL = "#5b4d86"; // 채도 있는 딥바이올렛. 검정으로 하면 때가 낀 것처럼 보인다
export const WELL_ALPHA = 0.16;

/** 파티클 톤 — 저채도 파스텔 필드 위에서 튀도록 일부러 고채도로 잡았다. */
export const TONE = ["#ff9a76", "#ffd166", "#6fd8c8", "#a98bff", "#ff8fb8"] as const;
export type ToneIndex = 0 | 1 | 2 | 3 | 4;

/** 화면에서 순백(L=1.0)에 도달하는 것은 이 셋뿐이고, 블룸을 통과하는 것도 이 셋뿐이다. */
export const CORE_WHITE = "#ffffff";
export const EYE_WARM = "#fff6ea";

// ── 오브젝트 스킨 ─────────────────────────────────────────────────
export type Skin = { lit: string; mid: string; dark: string };

export const SKIN = {
  /**
   * 로봇 셸 — 레퍼런스의 은백색 3D 로봇.
   * 밝은 배경에 밝은 물체를 놓는 건 원래 어렵지만, shade() 의 AO(접지 그림자)가 아래를 눌러 주고
   * 어두운 바이저가 대비를 만들어 준다. 셸까지 어둡게 하면 파스텔 우주에 검은 얼룩이 하나 생긴다.
   */
  ship: { lit: "#ffffff", mid: "#dcd9ef", dark: "#9b97c2" },
  /** 태양광 패널 — 파스텔 필드 대비 깊은 청색이 가장 잘 읽힌다 */
  panel: { lit: "#6d7fc4", mid: "#3c4a86", dark: "#1f2a52" },
  metal: { lit: "#e2e6f2", mid: "#9aa1bd", dark: "#5b6280" },
  slate: { lit: "#7e8aa8", mid: "#495168", dark: "#262c3e" },
  amber: { lit: "#ffd9a0", mid: "#e8a95c", dark: "#a86f2e" },
} as const satisfies Record<string, Skin>;

/** 그림자는 검정이 아니라 채도 있는 보라 — 밝은 필드에서 검정은 구멍처럼 보인다. */
export const SHADOW = "120,104,158";

// ── 연료 게이지 ───────────────────────────────────────────────────
// 빨강(#ff5c77)은 쓰지 않는다. 코럴이 파스텔에 녹으면서 "따뜻함이 식어간다"는 은유가 된다.
const FUEL_OK = "#7ad4c4";
const FUEL_GOLD = "#f2c879";
const FUEL_LOW = "#f0a08a";

// ── 색 유틸 ───────────────────────────────────────────────────────
// 엔진 theme.ts 의 mixHex 는 공개 API 가 아니라(/core 는 arcade + sound 만 re-export) 여기 다시 쓴다.

const hex = (h: string) => {
  const v = parseInt(h.slice(1), 16);
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
};

/** hex 두 색을 t(0~1)로 채널 보간. */
export function mix(a: string, b: string, t: number): string {
  const k = clamp01(t);
  const A = hex(a);
  const B = hex(b);
  const r = Math.round(A.r + (B.r - A.r) * k);
  const g = Math.round(A.g + (B.g - A.g) * k);
  const bl = Math.round(A.b + (B.b - A.b) * k);
  return `#${((r << 16) | (g << 8) | bl).toString(16).padStart(6, "0")}`;
}

/** hex + 알파 → rgba() 문자열. */
export function rgba(h: string, a: number): string {
  const { r, g, b } = hex(h);
  return `rgba(${r},${g},${b},${a})`;
}

/**
 * 공중 원근 — 원경일수록 배경색으로 수렴시킨다.
 * 밝은 필드에서는 대비를 눌러주는 이쪽이 블러보다 "멀다"를 강하게 전달한다.
 */
export const haze = (h: string, k: number) => mix(h, FIELD_MID, k);

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function fuelColor(ratio: number): string {
  if (ratio > 0.45) return FUEL_OK;
  if (ratio > 0.2) return mix(FUEL_GOLD, FUEL_OK, (ratio - 0.2) / 0.25);
  return mix(FUEL_LOW, FUEL_GOLD, ratio / 0.2);
}

// ── 광량 예산 ─────────────────────────────────────────────────────
// 밝은 필드에서 발광체를 어디에 놓을 수 있는지는 배경 밝기가 정한다.
// 태양 근처는 이미 밝아서 글로우를 얹을 여유가 없다 — 별이 자연히 사라져야 물리적으로도 맞다.

const L_BASE = 0.72; // 페리윙클 구역의 밝기
const L_SUN = 0.97; // 태양 투영점 부근

/**
 * 화면 좌표 (px,py) 에서 발광에 쓸 수 있는 여유. 1 = 충분, 0 = 태양 옆이라 없음.
 * 픽셀당 계산이 아니라 태양 투영 위치 기준 해석적 근사라서 값이 싸다.
 */
export function headroom(px: number, py: number, sunX: number, sunY: number, unit: number): number {
  const d = Math.hypot(px - sunX, py - sunY);
  const sigma = unit * 1.35;
  const L = L_BASE + (L_SUN - L_BASE) * Math.exp(-(d * d) / (2 * sigma * sigma));
  return clamp01((0.94 - L) / 0.22);
}

// ── 천체 (그림 전용 보정) ─────────────────────────────────────────
// 엔진의 CELESTIALS 좌표·parallax·투영식은 그대로 쓴다. 여기 배율/오프셋은 **그림 전용**이고
// 게임성(물리·수거·스폰)에는 전혀 관여하지 않는다. 지구를 레퍼런스처럼 좌하단의 거대한 림으로
// 보이게 하려면 원본 size 1.5 로는 부족해서 이 상수 하나로 격리해 조정한다.
//
// 값의 근거(세로 474×1024 기준, unit=474):
//   지구  parallax 0.35 → 1 유닛당 166px. 지름 1.5×1.27 = 1.9유닛 = 900px,
//         중심이 화면 (-120, 880) 에 오도록 dx/dy 를 잡아 좌하단 "림"으로만 보이게 한다.
//         레퍼런스처럼 배경의 주인공은 파스텔 성운이고 지구는 가장자리에 걸쳐야 한다.
//   달    parallax 0.26 → 1 유닛당 123px. 원래 위치(3.2,-1.3)는 세로 화면 밖이라
//         시작하자마자 보이도록 왼쪽 위로 당겼다.
export const AURORA_CELESTIAL = {
  earth: { scale: 1.27, dx: -2.15, dy: 0.02 },
  moon: { scale: 0.82, dx: -1.9, dy: -0.42 },
  sun: { scale: 1.1, dx: 0, dy: 0 },
} as const;

// ── HUD 유도값 ────────────────────────────────────────────────────
// 레퍼런스 이미지의 "ALT 1249 KM" 을 진짜 의미 있는 숫자로 만든다.
// 엔진의 지구는 { x:0, y:2.2, size:1.5 } 이므로 시작점 (0,0) 에서 표면까지 2.2 - 0.75 = 1.45 units.
// 1.45 × 860 = 1247 KM — 레퍼런스와 사실상 일치하고, 지구로 표류하면 숫자가 진짜로 내려간다.
const EARTH = CELESTIALS.find((c) => c.kind === "earth") ?? {
  x: 0,
  y: 2.2,
  size: 1.5,
};
export const ALT_KM_PER_UNIT = 860;

export function altKm(p: Vec): number {
  const d = Math.hypot(p.x - EARTH.x, p.y - EARTH.y) - EARTH.size / 2;
  return Math.max(0, Math.round(d * ALT_KM_PER_UNIT));
}

export const mmss = (t: number): string =>
  `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

/** 태양 근접도 0~1 — 엔진의 sunTintAlpha(최대 0.08)를 정규화해 라이트필드 온도로 쓴다. */
export const SUN = SUN_POS;
