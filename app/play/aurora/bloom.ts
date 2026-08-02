// 오로라 표류 — 포스트프로세스 블룸과 품질 거버너.
//
// 오브젝트마다 라디얼 그라디언트를 얹는 "가짜 블룸"이 아니라, 완성된 프레임을 다시 읽어
// 밝은 부분만 뽑아 번지게 하는 실제 포스트프로세스다. 밝은 파스텔 필드에서는 이 차이가 결정적이다.
//
// ── bright-pass 를 fillRect 한 번으로 ──────────────────────────────
// W3C Compositing 의 color-burn 은  B = 1 - min(1, (1-Cb)/Cs)   (Cb=1 → 1, Cs=0 → 0)
// 버퍼 전체를 상수 회색 Cs = s 로 color-burn 하면
//   Cb ≤ 1-s 인 픽셀 → 정확히 0
//   그 위     → [1-s, 1] 구간을 [0,1] 로 기울기 1/s 로 펴줌
// 즉 임계값 T = 1-s, 니 기울기 1/s 인 bright-pass 다. getImageData 가 전혀 필요 없다.
//
// s = 0.08 (T ≈ 0.92) 로 이 팔레트를 넣어 보면 (채널별로 동작하므로 컬러 블룸이 공짜로 나온다):
//   페리윙클 #b8b5e0 → (0, 0, 0)              완전 차단
//   복숭아   #f5d5c0 → (0.51, 0, 0)           태양 주변에 따뜻한 오렌지 블룸
//   로봇 눈  #fff6ea → (1, 0.95, 0.79)        웜화이트
//   로봇 셸  #4a4775 → (0, 0, 0)              차단
//
// ── 합성이 screen 인 이유 ─────────────────────────────────────────
// 블룸 버퍼는 불투명 검정 배경이다. 불투명 버퍼에서 "검은 곳은 배경을 그대로 둔다"가 성립하는
// 모드는 screen(Cb+0-0=Cb) 과 lighter(Cb+0) 둘뿐이다. overlay 와 soft-light 는 Cs=0 에서
// 오히려 배경을 어둡게 만든다(자주 하는 실수). 그리고 lighter 는 이 밝은 필드에서 즉시
// 클리핑되므로(palette.ts 주석 참조) → screen 이 유일한 답이다.

import type { Surface } from "./bake";
import { surface } from "./bake";

export type Quality = {
  tier: 1 | 2 | 3;
  /** color-burn 상수 (0~255). s = burn/255 이고 임계값은 1-s */
  burn: number;
  /** 넓은 헤일로 합성 알파 */
  wide: number;
  /** 타이트한 코어 합성 알파. 0 이면 2차 합성을 건너뛴다 */
  tight: number;
  nebulaLayers: number;
  starLayers: number;
  particleScale: number;
  bloom: boolean;
};

export const TIERS: Record<1 | 2 | 3, Quality> = {
  3: { tier: 3, burn: 20, wide: 0.62, tight: 0.34, nebulaLayers: 3, starLayers: 3, particleScale: 1, bloom: true },
  2: { tier: 2, burn: 20, wide: 0.55, tight: 0, nebulaLayers: 2, starLayers: 2, particleScale: 0.7, bloom: true },
  1: { tier: 1, burn: 20, wide: 0, tight: 0, nebulaLayers: 1, starLayers: 1, particleScale: 0.45, bloom: false },
};

export type BloomBuffers = { a: Surface; b: Surface; w: number; h: number };

/** 1/4 와 1/8 두 단계 버퍼. 둘 다 alpha:false 라 시작이 불투명 검정이다(screen 항등 + 더 빠름). */
export function makeBloomBuffers(w: number, h: number): BloomBuffers {
  const aw = Math.max(1, w >> 2);
  const ah = Math.max(1, h >> 2);
  const bw = Math.max(1, w >> 3);
  const bh = Math.max(1, h >> 3);
  return { a: surface(aw, ah, true), b: surface(bw, bh, true), w, h };
}

export function applyBloom(
  main: CanvasRenderingContext2D,
  mainCv: HTMLCanvasElement,
  bl: BloomBuffers,
  vw: number,
  vh: number,
  q: Quality,
  canFilter: boolean,
) {
  if (!q.bloom || q.wide <= 0) return;
  const { a, b } = bl;

  // 1) 다운샘플 + bright-pass
  a.g.globalCompositeOperation = "source-over";
  a.g.imageSmoothingEnabled = true;
  a.g.imageSmoothingQuality = "low";
  a.g.drawImage(mainCv, 0, 0, a.cv.width, a.cv.height);
  a.g.globalCompositeOperation = "color-burn";
  a.g.fillStyle = `rgb(${q.burn},${q.burn},${q.burn})`;
  a.g.fillRect(0, 0, a.cv.width, a.cv.height);
  a.g.globalCompositeOperation = "source-over";

  // 2) 블러 — 작은 버퍼에서만 돌리므로 filter 를 써도 싸다
  b.g.globalCompositeOperation = "source-over";
  b.g.imageSmoothingEnabled = true;
  if (canFilter) b.g.filter = "blur(2px)";
  b.g.drawImage(a.cv, 0, 0, b.cv.width, b.cv.height);
  b.g.filter = "none"; // 반드시 되돌린다

  // 3) screen 합성 — 넓은 헤일로 + (여유가 있으면) 타이트한 코어
  main.save();
  main.globalCompositeOperation = "screen";
  main.imageSmoothingEnabled = true;
  main.imageSmoothingQuality = "low";
  main.globalAlpha = q.wide;
  main.drawImage(b.cv, 0, 0, vw, vh);
  if (q.tight > 0) {
    main.globalAlpha = q.tight;
    main.drawImage(a.cv, 0, 0, vw, vh);
  }
  main.restore();
}

/**
 * 품질 거버너 — 45프레임 롤링 **중앙값**으로 판정한다.
 * 평균을 쓰면 GC 스파이크 한 번에 화질이 흔들린다. 변경 후 90프레임은 잠가 진동을 막는다.
 */
export class QualityGovernor {
  private samples: number[] = [];
  private lock = 0;
  tier: 1 | 2 | 3 = 3;

  sample(ms: number): boolean {
    this.samples.push(ms);
    if (this.samples.length > 45) this.samples.shift();
    if (this.lock > 0) {
      this.lock--;
      return false;
    }
    if (this.samples.length < 45) return false;

    const sorted = [...this.samples].sort((x, y) => x - y);
    const med = sorted[sorted.length >> 1];

    if (med > 21 && this.tier > 1) {
      this.tier = (this.tier - 1) as 1 | 2;
      this.lock = 90;
      return true;
    }
    if (med < 13 && this.tier < 3) {
      this.tier = (this.tier + 1) as 2 | 3;
      this.lock = 90;
      return true;
    }
    return false;
  }

  get quality(): Quality {
    return TIERS[this.tier];
  }
}

/**
 * DPR 상한 — 모바일 60fps 의 진짜 관건.
 * DPR 3 (예: 1290×2796 = 3.6 Mpx) 에서는 풀스크린 블렌드 한 번만 ~1.8ms 다.
 * 파스텔 소프트 씬은 DPR 2 와 3 의 육안 차이가 거의 없으므로 2 로 자른다.
 */
export function resolveDpr(cssW: number, cssH: number, tier: 1 | 2 | 3): number {
  const cap = Math.min(typeof window === "undefined" ? 1 : window.devicePixelRatio || 1, 2);
  const budget = Math.sqrt(2.6e6 / Math.max(1, cssW * cssH));
  const dpr = Math.max(1, Math.min(cap, budget));
  return tier === 1 ? Math.min(dpr, 1.25) : dpr;
}
