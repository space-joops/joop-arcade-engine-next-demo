// 오로라 표류 — 오프스크린 베이킹.
//
// 두 가지 무거운 일을 프레임 밖으로 빼낸다.
//
// 1) **발광 스프라이트** — 밝은 배경에서는 "더 밝게"가 불가능하므로 주변을 눌러(헤일레이션 웰)
//    로컬 대비를 만든다. 웰 + 코어를 런타임에 두 번 그리면 별 하나에 그라디언트 2개가 필요한데,
//    한 장의 RGBA 스프라이트로 구워 두면 별 500개여도 drawImage 500회로 끝난다.
//
// 2) **DOF 블러** — ctx.filter="blur(Npx)" 는 프로퍼티 설정 자체는 싸지만 그 상태로 도는 draw 가
//    비싸다(Skia 가 오프스크린 서피스를 잡고 분리형 가우시안 2패스를 돈다). 정적인 배경 레이어에
//    프레임당 수 ms 를 쓰는 건 낭비다. 블러는 평행이동 불변이므로 "타일을 미리 블러해 두고 옮겨
//    그리기"와 "옮긴 뒤 블러하기"의 결과가 같다 → 전부 베이크 타임으로 옮긴다.
//    덕분에 draw-*.ts 에서 ctx.filter 사용은 0회다.

import { rgba, mix, FIELD, WELL, WELL_ALPHA, haze } from "./palette";

export type Surface = { cv: HTMLCanvasElement; g: CanvasRenderingContext2D };

export function surface(w: number, h: number, opaque = false): Surface {
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.round(w));
  cv.height = Math.max(1, Math.round(h));
  const g = cv.getContext("2d", opaque ? { alpha: false } : undefined);
  if (!g) throw new Error("2D 컨텍스트를 만들 수 없습니다");
  return { cv, g };
}

/** ctx.filter 지원 감지 — 미지원 엔진은 대입이 조용히 무시된다. */
export const canFilter = (() => {
  try {
    const { g } = surface(1, 1);
    g.filter = "blur(1px)";
    const ok = g.filter === "blur(1px)";
    g.filter = "none";
    return ok;
  } catch {
    return false;
  }
})();

/** 결정적 난수 — 같은 시드면 같은 성운이 나온다(리사이즈해도 우주가 바뀌지 않게). */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── 발광 스프라이트 ───────────────────────────────────────────────

/**
 * 웰(중반경 딥바이올렛 도넛) + 코어(순백) 2겹을 한 장에 굽는다.
 *
 * 마이켈슨 대비 (Lmax-Lmin)/(Lmax+Lmin) 로 재면
 *   웰 없음 (1.000-0.724)/1.724 = 0.160
 *   웰 있음 (1.000-0.661)/1.661 = 0.204   → +28%, 픽셀당 추가 비용 0
 */
export function bakeEmitter(coreHex: string, wellHex = WELL, wellA = WELL_ALPHA, R = 48): Surface {
  const s = surface(R * 2, R * 2);
  const { g } = s;

  const well = g.createRadialGradient(R, R, R * 0.12, R, R, R);
  well.addColorStop(0, rgba(wellHex, 0));
  well.addColorStop(0.3, rgba(wellHex, wellA));
  well.addColorStop(0.62, rgba(wellHex, wellA * 0.42));
  well.addColorStop(1, rgba(wellHex, 0));
  g.fillStyle = well;
  g.fillRect(0, 0, R * 2, R * 2);

  const core = g.createRadialGradient(R, R, 0, R, R, R * 0.3);
  core.addColorStop(0, "rgba(255,255,255,1)");
  core.addColorStop(0.45, rgba(coreHex, 0.85));
  core.addColorStop(1, rgba(coreHex, 0));
  g.fillStyle = core;
  g.fillRect(0, 0, R * 2, R * 2);

  return s;
}

// ── 랩 보존 블러 ──────────────────────────────────────────────────

function downUpChain(g: CanvasRenderingContext2D, src: HTMLCanvasElement, passes: number) {
  // ctx.filter 미지원 폴백 — 1/4 로 줄였다 늘리기를 반복해 가우시안을 흉내낸다.
  let cur = src;
  for (let i = 0; i < passes; i++) {
    const small = surface(Math.max(1, cur.width >> 2), Math.max(1, cur.height >> 2));
    small.g.imageSmoothingEnabled = true;
    small.g.drawImage(cur, 0, 0, small.cv.width, small.cv.height);
    const up = surface(src.width, src.height);
    up.g.imageSmoothingEnabled = true;
    up.g.drawImage(small.cv, 0, 0, src.width, src.height);
    cur = up.cv;
  }
  g.drawImage(cur, 0, 0);
}

/**
 * 타일을 블러하되 랩 주기를 정확히 보존한다.
 * 그냥 블러하면 가장자리가 투명과 섞여 타일 경계에 이음매가 생긴다.
 * 3×3 로 복제해 패딩한 뒤 블러하고 가운데 T×T 만 잘라내면 주기가 그대로 남는다.
 */
export function blurTileWrapped(tile: HTMLCanvasElement, sigma: number): HTMLCanvasElement {
  if (sigma <= 0) return tile;
  const T = tile.width;
  const P = Math.ceil(sigma * 3);

  const pad = surface(T + P * 2, T + P * 2);
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) pad.g.drawImage(tile, P + dx * T, P + dy * T);
  }

  const blurred = surface(pad.cv.width, pad.cv.height);
  if (canFilter) {
    blurred.g.filter = `blur(${sigma}px)`;
    blurred.g.drawImage(pad.cv, 0, 0);
    blurred.g.filter = "none"; // 반드시 되돌린다 — 남으면 이후 draw 가 전부 오염된다
  } else {
    downUpChain(blurred.g, pad.cv, 2);
  }

  const out = surface(T, T);
  out.g.drawImage(blurred.cv, P, P, T, T, 0, 0, T, T);
  return out.cv;
}

/** 스프라이트용 단순 블러 — 타일이 아니므로 랩 복제 없이 투명 여백째로 흐린다. */
export function softenSprite(cv: HTMLCanvasElement, sigma: number): HTMLCanvasElement {
  if (sigma <= 0) return cv;
  const out = surface(cv.width, cv.height);
  if (canFilter) {
    out.g.filter = `blur(${sigma}px)`;
    out.g.drawImage(cv, 0, 0);
    out.g.filter = "none";
  } else {
    out.g.drawImage(cv, 0, 0);
  }
  return out.cv;
}

// ── 성운 ──────────────────────────────────────────────────────────

export const NEBULA_TILE = 512;

type NebulaSpec = { seed: number; blobs: number; sigma: number; hazeK: number; tint: string[] };

/**
 * 성운 타일 — 부드러운 덩어리를 겹쳐 쌓고 랩 블러로 마감한다. soft-light 로 깔릴 것을 전제한다.
 *
 * **주의: 여기 색을 haze() 로 배경색에 수렴시키면 안 된다.** soft-light 의 진폭은 소스가 0.5 에서
 * 얼마나 먼지로 정해지는데, 배경(페리윙클 L≈0.72)에 가까운 색을 넣으면 델타가 거의 0 이 되어
 * 성운이 통째로 사라진다. 거리감(공중 원근)은 색이 아니라 **알파**로 준다.
 *
 * 밝은 wisp 만 쓰면 심심하다. 어두운 레인(Cs≈0.25)이 밝은 것(Cs≈0.8)보다 델타가 2배 가까이 커서
 * 가스 구름의 명암이 살아난다 — 실제 성운 사진도 밝은 테두리와 어두운 띠가 섞여 있다.
 */
export function bakeNebula(spec: NebulaSpec): HTMLCanvasElement {
  const T = NEBULA_TILE;
  const base = surface(T, T);
  const { g } = base;
  const r = rng(spec.seed);
  const far = 1 - spec.hazeK * 0.55; // 멀수록 옅게

  // 투명 캔버스 위이므로 lighter 를 써도 라이브 필드에 영향이 없다.
  g.globalCompositeOperation = "lighter";
  for (let i = 0; i < spec.blobs; i++) {
    const cx = r() * T;
    const cy = r() * T;
    const rad = T * (0.1 + r() * 0.3);
    const tint = spec.tint[Math.floor(r() * spec.tint.length)];
    const a = (0.18 + r() * 0.34) * far;

    // 랩되도록 3×3 로 같은 덩어리를 찍는다 (경계를 넘는 덩어리가 반대편에 이어진다)
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const x = cx + ox * T;
        const y = cy + oy * T;
        if (x < -rad || x > T + rad || y < -rad || y > T + rad) continue;
        const grad = g.createRadialGradient(x, y, 0, x, y, rad);
        grad.addColorStop(0, rgba(tint, a));
        grad.addColorStop(0.55, rgba(tint, a * 0.45));
        grad.addColorStop(1, rgba(tint, 0));
        g.fillStyle = grad;
        g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      }
    }
  }
  g.globalCompositeOperation = "source-over";

  return blurTileWrapped(base.cv, spec.sigma);
}

// 각 층은 밝은 색과 어두운 색을 섞어 둔다 — soft-light 아래에서 밝은 건 살짝 띄우고
// 어두운 건 눌러서, 한 겹만으로도 구름의 볼륨이 생긴다.
export const NEBULA_SPECS: NebulaSpec[] = [
  {
    seed: 0x5eed01,
    blobs: 26,
    sigma: 4,
    hazeK: 0.45,
    tint: ["#4b3d7a", "#2f7f78", "#c9a8e0", "#6a4f9c"],
  },
  {
    seed: 0x5eed02,
    blobs: 20,
    sigma: 2.5,
    hazeK: 0.28,
    tint: ["#e6c8f5", "#3f9a92", "#f6c4b0", "#59468c"],
  },
  {
    seed: 0x5eed03,
    blobs: 14,
    sigma: 1.2,
    hazeK: 0.12,
    tint: ["#fbe6ff", "#ffd9c4", "#9fe6de", "#6d5aa8"],
  },
];

/** 가장 먼 헤이즈 밴드 — 아주 옅게 깔려 "공기"로만 읽힌다. */
export const HAZE_SPEC: NebulaSpec = {
  seed: 0x5eed00,
  blobs: 10,
  sigma: 6,
  hazeK: 0.72,
  tint: ["#3d3168", "#cfc4ee"],
};

// ── 원경 나선은하 ─────────────────────────────────────────────────

export const GALAXY_SIZE = 256;

/** 레퍼런스 이미지 배경에 흩어져 있는 작은 나선은하들. 팔은 soft-light, 코어만 살짝 밝다. */
export function bakeGalaxy(variant: number): HTMLCanvasElement {
  const S = GALAXY_SIZE;
  const C = S / 2;
  const s = surface(S, S);
  const { g } = s;
  const r = rng(0x6a1a * (variant + 1));
  const arms = 2 + (variant % 2);
  const tilt = r() * Math.PI;
  // 은하도 성운과 같은 이유로 haze 를 쓰지 않는다 — 배경색에 수렴시키면 soft-light 가 무력해진다.
  const armTint = variant === 1 ? "#ffd9c4" : "#cbb6f5";

  g.save();
  g.translate(C, C);
  g.rotate(tilt);
  g.scale(1, 0.34 + r() * 0.3); // 기울어진 원반

  g.globalCompositeOperation = "lighter";
  for (let a = 0; a < arms; a++) {
    const phase = (a / arms) * Math.PI * 2;
    for (let t = 0.08; t < 1; t += 0.012) {
      const ang = phase + t * 5.2;
      const rad = t * C * 0.86;
      const x = Math.cos(ang) * rad;
      const y = Math.sin(ang) * rad;
      const dot = C * 0.1 * (1 - t * 0.55);
      const grad = g.createRadialGradient(x, y, 0, x, y, dot);
      grad.addColorStop(0, rgba(armTint, 0.3 * (1 - t)));
      grad.addColorStop(1, rgba(armTint, 0));
      g.fillStyle = grad;
      g.fillRect(x - dot, y - dot, dot * 2, dot * 2);
    }
  }

  // 코어 — 은하에서 유일하게 밝은 지점. 블룸 임계에는 닿지 않게 억제한다.
  const core = g.createRadialGradient(0, 0, 0, 0, 0, C * 0.26);
  core.addColorStop(0, "rgba(255,248,236,0.62)");
  core.addColorStop(0.4, rgba("#ffe4c4", 0.3));
  core.addColorStop(1, rgba("#ffd9b0", 0));
  g.fillStyle = core;
  g.fillRect(-C, -C, S, S);
  g.restore();

  return blurTileWrapped(s.cv, 3);
}

// ── 천체 ──────────────────────────────────────────────────────────

/**
 * 달 — 크레이터가 광원 방향(SUN_POS)으로 월드 고정이라 카메라와 무관하다.
 * 그래서 미리 구워도 절대 어색해지지 않는다.
 */
export const MOON_PAD = 1.35;
export const EARTH_PAD = 1.3;

export function bakeMoon(d: number, ld: { x: number; y: number }): HTMLCanvasElement {
  const S = Math.ceil(d * MOON_PAD);
  const C = S / 2;
  const R = d / 2;
  const s = surface(S, S);
  const { g } = s;
  const r = rng(0x30017);

  const disc = () => {
    g.beginPath();
    g.arc(C, C, R, 0, Math.PI * 2);
  };

  // 본체 — 광원 쪽이 밝고 반대쪽이 채도 있는 남색으로 떨어진다(검정 아님)
  const body = g.createRadialGradient(
    C + ld.x * R * 0.45,
    C + ld.y * R * 0.45,
    R * 0.08,
    C,
    C,
    R * 1.05,
  );
  body.addColorStop(0, haze("#f2ece0", 0.16));
  body.addColorStop(0.55, haze("#c9c0b4", 0.16));
  body.addColorStop(1, haze("#6f6a86", 0.16));
  g.fillStyle = body;
  disc();
  g.fill();

  g.save();
  disc();
  g.clip();
  for (let i = 0; i < 13; i++) {
    const a = r() * Math.PI * 2;
    const rad = Math.sqrt(r()) * R * 0.86;
    const cx = C + Math.cos(a) * rad;
    const cy = C + Math.sin(a) * rad;
    const cr = R * (0.05 + r() * 0.13);

    g.globalCompositeOperation = "multiply";
    const sh = g.createRadialGradient(cx, cy, 0, cx, cy, cr);
    sh.addColorStop(0, "rgba(150,140,168,0.55)");
    sh.addColorStop(1, "rgba(150,140,168,0)");
    g.fillStyle = sh;
    g.beginPath();
    g.arc(cx, cy, cr, 0, Math.PI * 2);
    g.fill();

    // 광원 쪽 테두리에 초승달 하이라이트 — 크레이터가 "패였다"를 만든다
    g.globalCompositeOperation = "screen";
    g.strokeStyle = "rgba(255,250,240,0.4)";
    g.lineWidth = Math.max(0.6, cr * 0.16);
    g.beginPath();
    g.arc(cx, cy, cr * 0.92, Math.atan2(ld.y, ld.x) - 1.1, Math.atan2(ld.y, ld.x) + 1.1);
    g.stroke();
  }
  g.restore();

  // 림 다크닝 — 구체감의 핵심
  g.globalCompositeOperation = "multiply";
  const limb = g.createRadialGradient(C, C, R * 0.7, C, C, R);
  limb.addColorStop(0, "rgba(255,255,255,0)");
  limb.addColorStop(1, "rgba(126,118,152,0.5)");
  g.fillStyle = limb;
  disc();
  g.fill();
  g.globalCompositeOperation = "source-over";

  return blurTileWrapped(s.cv, 0.8); // 살짝의 DOF — 달은 지구보다 멀다
}

/** 지구 — 레퍼런스의 좌하단 거대한 림. 대기 산란 → 바다 → 대륙 → 구름 → 터미네이터 순. */
export function bakeEarth(d: number, ld: { x: number; y: number }): HTMLCanvasElement {
  const S = Math.ceil(d * EARTH_PAD);
  const C = S / 2;
  const R = d / 2;
  const s = surface(S, S);
  const { g } = s;
  const r = rng(0xea27);

  const disc = (k = 1) => {
    g.beginPath();
    g.arc(C, C, R * k, 0, Math.PI * 2);
  };

  // 대기 산란 — 디스크 바깥으로 퍼지는 이중 후광
  const halo = g.createRadialGradient(C, C, R * 0.94, C, C, R * 1.28);
  halo.addColorStop(0, "rgba(150,224,246,0.5)");
  halo.addColorStop(0.42, "rgba(186,214,255,0.24)");
  halo.addColorStop(1, "rgba(240,206,196,0)");
  g.fillStyle = halo;
  g.fillRect(0, 0, S, S);

  // 바다 — 광원 쪽에서 반대쪽으로 떨어지는 limb darkening
  const sea = g.createRadialGradient(
    C + ld.x * R * 0.5,
    C + ld.y * R * 0.5,
    R * 0.05,
    C,
    C,
    R * 1.02,
  );
  // 레퍼런스의 지구는 쨍한 코발트가 아니라 대기에 씻긴 옅은 청록이다.
  // 채도를 낮춰 두어야 파스텔 필드 안에서 지구만 튀지 않는다.
  sea.addColorStop(0, haze("#cdeef7", 0.12));
  sea.addColorStop(0.45, haze("#68aed6", 0.12));
  sea.addColorStop(1, haze("#3a6e9e", 0.12));
  g.fillStyle = sea;
  disc();
  g.fill();

  g.save();
  disc();
  g.clip();

  // 대륙 — soft-light 라야 파스텔 톤을 깨지 않고 얹힌다.
  // 지구가 화면에서 크게 잡히므로 덩어리를 작고 많게 흩어야 "지형"으로 읽힌다.
  // 크고 적게 두면 하드한 타원 몇 개로 보여서 오히려 지구처럼 보이지 않는다.
  g.globalCompositeOperation = "soft-light";
  for (let i = 0; i < 22; i++) {
    const a = r() * Math.PI * 2;
    const rad = Math.sqrt(r()) * R * 0.86;
    const cx = C + Math.cos(a) * rad;
    const cy = C + Math.sin(a) * rad;
    const w = R * (0.07 + r() * 0.13);
    const h = w * (0.5 + r() * 0.7);
    g.fillStyle = rgba("#8fbf7a", 0.5);
    g.beginPath();
    g.ellipse(cx, cy, w, h, r() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }

  // 구름 띠 — 위도 방향으로 눌린 타원. 흰색이라 알파를 낮게 잡지 않으면 날아간다
  for (let i = 0; i < 16; i++) {
    const cy = C + (r() * 2 - 1) * R * 0.88;
    const cx = C + (r() * 2 - 1) * R * 0.72;
    const w = R * (0.1 + r() * 0.2);
    g.fillStyle = "rgba(255,255,255,0.22)";
    g.beginPath();
    g.ellipse(cx, cy, w, w * 0.34, (r() - 0.5) * 0.5, 0, Math.PI * 2);
    g.fill();
  }

  // 터미네이터 — 검정이 아니라 채도 있는 남색
  g.globalCompositeOperation = "source-over";
  const term = g.createLinearGradient(C + ld.x * R, C + ld.y * R, C - ld.x * R, C - ld.y * R);
  term.addColorStop(0, "rgba(26,32,80,0)");
  term.addColorStop(0.55, "rgba(26,32,80,0.12)");
  term.addColorStop(1, "rgba(26,32,80,0.62)");
  g.fillStyle = term;
  g.fillRect(0, 0, S, S);
  g.restore();

  // 광원 쪽 림 하이라이트 — 대기가 빛을 받아 반짝이는 가장자리
  g.globalCompositeOperation = "screen";
  const rim = g.createLinearGradient(C + ld.x * R, C + ld.y * R, C - ld.x * R * 0.2, C - ld.y * R * 0.2);
  rim.addColorStop(0, "rgba(210,242,255,0.7)");
  rim.addColorStop(0.3, "rgba(180,220,255,0.12)");
  rim.addColorStop(1, "rgba(180,220,255,0)");
  g.strokeStyle = rim;
  g.lineWidth = Math.max(1.5, R * 0.035);
  disc(0.985);
  g.stroke();
  g.globalCompositeOperation = "source-over";

  // 아주 살짝 흐려서 절차적 덩어리의 가장자리를 지운다 — 몽환 톤의 핵심.
  return softenSprite(s.cv, Math.max(1, R * 0.012));
}

// ── 베이크 큐 ─────────────────────────────────────────────────────

/**
 * 성운 타일 3장을 한 프레임에 구우면 30~80ms 스톨이 난다.
 * RAF 루프에서 프레임당 하나씩 굽고, 아직 없는 레이어는 그냥 건너뛴다 —
 * 시작 화면이 떠 있는 동안 자연스럽게 끝난다.
 */
export class BakeQueue {
  private jobs: (() => void)[] = [];

  push(job: () => void) {
    this.jobs.push(job);
  }

  /** 한 프레임에 하나씩. 남은 작업 수를 돌려준다. */
  tick(): number {
    const job = this.jobs.shift();
    if (job) job();
    return this.jobs.length;
  }

  get pending() {
    return this.jobs.length;
  }
}

/** 성운·헤이즈 타일에 쓸 색을 팔레트에서 미리 섞어 둔다(런타임 mix 호출 제거). */
export const TILE_TINT = {
  hazeBand: mix(FIELD.deepLavender, FIELD.periwinkle, 0.5),
} as const;
