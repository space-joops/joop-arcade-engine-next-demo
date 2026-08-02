"use client";

// 오로라 표류 — 미니멀 글래스 HUD.
//
// 월드는 캔버스, HUD 크롬은 전부 DOM 이다. 이유 넷:
//  1) backdrop-filter 는 실제로 페인트된 backdrop 을 샘플링하므로 형제 캔버스 위에서 정상 동작한다.
//     캔버스로 유리를 흉내내려면 배경을 다시 그려 블러해야 하는데 밝은 파스텔에서는 품질이 무너진다.
//  2) 8~11px 한글·숫자는 ctx.fillText 로는 서브픽셀 안티에일리어싱을 못 받아 뭉갠다.
//  3) aria-label · 44px 터치 타깃 · 포커스 링은 캔버스로는 원리적으로 불가능하다.
//  4) 엔진도 점수·연료바는 DOM 이다. 그 비율을 100% DOM 쪽으로 민 것뿐이다.
//
// 성능 계약: 게임 루프가 아래 노드를 직접 만진다. React 리렌더는 프레임당 0회이고,
// DOM 쓰기는 평상시 3회다(CSS 변수 2 + strokeDashoffset 1). 텍스트는 표시값이 바뀔 때만 쓴다.
//
// 노드는 ref prop 다발이 아니라 data-hud 속성으로 찾는다. 컴포넌트가 8개의 ref 를 받아
// 넘기는 배선이 사라지고, 루프는 마운트 직후 한 번만 조회해 캐시한다.

import Link from "next/link";

import { L } from "./labels";

/** 도넛 원주 = 2πr, r=16 */
export const GAUGE_C = 2 * Math.PI * 16;

/** 루프가 매 프레임 만지는 노드 묶음 — 마운트 직후 1회 조회해 캐시한다. */
export type HudNodes = {
  root: HTMLElement;
  arc: SVGCircleElement;
  breath: SVGCircleElement;
  speed: HTMLElement;
  telem: HTMLElement;
  score: HTMLElement;
  scoreFx: HTMLElement;
  live: HTMLElement;
};

export function readHudNodes(container: HTMLElement): HudNodes | null {
  const root = container.querySelector<HTMLElement>("[data-aurora-hud]");
  if (!root) return null;
  const q = <T extends Element>(name: string) => root.querySelector<T>(`[data-hud="${name}"]`);
  const arc = q<SVGCircleElement>("arc");
  const breath = q<SVGCircleElement>("breath");
  const speed = q<HTMLElement>("speed");
  const telem = q<HTMLElement>("telem");
  const score = q<HTMLElement>("score");
  const scoreFx = q<HTMLElement>("scoreFx");
  const live = q<HTMLElement>("live");
  if (!arc || !breath || !speed || !telem || !score || !scoreFx || !live) return null;
  return { root, arc, breath, speed, telem, score, scoreFx, live };
}

type Props = {
  muted: boolean;
  quitLabel: string;
  onToggleMute: () => void;
  onQuit: () => void;
};

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3b3768]";
const GLASS =
  "border border-white/45 bg-white/25 backdrop-blur-md transition-colors hover:bg-white/38";

export function AuroraHud({ muted, quitLabel, onToggleMute, onQuit }: Props) {
  return (
    <div
      data-aurora-hud
      // max-w 로 폰 폭 컬럼에 묶는다 — 레일이 1920px 로 늘어나면 중앙 텔레메트리가 허공에 뜬다.
      className="pointer-events-none absolute inset-0 mx-auto w-full max-w-[520px] font-sans text-white [--sab:env(safe-area-inset-bottom,0px)] [text-shadow:0_1px_2px_rgba(56,54,110,0.42)]"
    >
      {/* 스크린리더 요약 — 라이브 리전은 사후 생성 시 announce 되지 않으므로 처음부터 DOM 에 둔다 */}
      <p data-hud="live" role="status" aria-live="polite" className="sr-only" />

      {/* 우측 중단 — 사운드 */}
      <button
        type="button"
        onClick={onToggleMute}
        aria-pressed={muted}
        aria-label={muted ? L.soundOn : L.soundOff}
        className={`pointer-events-auto absolute right-3 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-2xl ${GLASS} ${FOCUS}`}
      >
        <SpeakerIcon muted={muted} />
      </button>

      {/* 좌하단 — 우주 지도 */}
      <Link
        href="/"
        aria-label={L.mapBackAria}
        className={`pointer-events-auto absolute bottom-[calc(84px+var(--sab))] left-3 inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-[11px] tracking-[0.06em] ${GLASS} ${FOCUS}`}
      >
        <svg
          aria-hidden
          viewBox="0 0 16 16"
          className="h-3.5 w-3.5 stroke-current"
          fill="none"
          strokeWidth="1.6"
        >
          <path d="M10 3 L5 8 L10 13" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {L.mapBack}
      </Link>

      {/* 우하단 — 종료(2단계 확인) */}
      <button
        type="button"
        onClick={onQuit}
        className={`pointer-events-auto absolute bottom-[calc(84px+var(--sab))] right-3 inline-flex h-11 items-center rounded-full px-4 text-[11px] tracking-[0.06em] ${GLASS} ${FOCUS}`}
      >
        {quitLabel}
      </button>

      {/* 하단 텔레메트리 레일 */}
      <div
        role="group"
        aria-label={L.railAria}
        className="pointer-events-auto absolute inset-x-3 bottom-[calc(12px+var(--sab))] grid h-[60px] grid-cols-[auto_1fr_auto] items-center gap-3 overflow-hidden rounded-2xl border border-white/45 bg-white/25 px-3.5 shadow-[0_10px_36px_-14px_rgba(76,72,150,0.45)] backdrop-blur-md backdrop-saturate-150"
      >
        {/*
          연료 헤어라인 — 레일 상단 2px.
          width 대신 scaleX 라 레이아웃도 backdrop-blur 재계산도 일으키지 않는다.
          연료가 넉넉할 땐 거의 안 보이다가 줄어들수록 저절로 떠오른다(주변시로 걸린다).
        */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px] overflow-hidden bg-white/25"
        >
          <div
            className="h-full w-full origin-left"
            style={{
              transform: "scaleX(var(--fuel, 1))",
              background: "var(--gauge, #7ad4c4)",
              opacity: "calc(0.35 + (1 - var(--fuel, 1)) * 0.65)",
            }}
          />
        </div>

        {/* 좌: 속도 도넛 (= 연료 게이지 겸용) */}
        <div className="flex flex-col items-center gap-[3px]">
          <div className="relative grid h-10 w-10 place-items-center">
            <svg viewBox="0 0 40 40" className="absolute inset-0 -rotate-90" aria-hidden>
              <circle
                cx="20"
                cy="20"
                r="16"
                fill="none"
                stroke="rgba(255,255,255,.42)"
                strokeWidth="2.5"
              />
              <circle
                data-hud="arc"
                cx="20"
                cy="20"
                r="16"
                fill="none"
                stroke="var(--gauge, #7ad4c4)"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeDasharray={GAUGE_C}
                strokeDashoffset={0}
              />
              <circle
                data-hud="breath"
                cx="20"
                cy="20"
                r="18.6"
                fill="none"
                stroke="rgba(255,255,255,.30)"
                strokeWidth="1"
                className="[transform-box:fill-box] [transform-origin:center]"
              />
            </svg>
            <span
              data-hud="speed"
              className="font-mono text-[13px] font-medium leading-none tabular-nums text-white"
            >
              0.0
            </span>
          </div>
          <span className="text-[8px] leading-none tracking-[0.14em] text-white/65">
            {L.speedCaption}
          </span>
        </div>

        {/* 중: 경과시간 · 고도. 연료 위기에는 안내 문구로 교체된다(색만으로 경고하지 않기) */}
        <div className="flex min-w-0 flex-col items-center gap-[5px]">
          <span aria-hidden className="h-px w-5 rounded-full bg-white/40" />
          <span
            data-hud="telem"
            className="truncate font-mono text-[10px] tracking-[0.07em] tabular-nums text-white/80"
          >
            T+00:00 · ALT 0 KM
          </span>
        </div>

        {/* 우: 점수 */}
        <div
          data-hud="scoreFx"
          className="flex flex-col items-center gap-[3px] will-change-transform"
        >
          <svg viewBox="0 0 12 12" aria-hidden className="h-2.5 w-2.5 fill-white/85">
            <path d="M6 0 L7.3 4.7 L12 6 L7.3 7.3 L6 12 L4.7 7.3 L0 6 L4.7 4.7 Z" />
          </svg>
          <span className="sr-only">{L.scoreAria}</span>
          <span
            data-hud="score"
            className="font-mono text-[13px] font-semibold leading-none tracking-[0.08em] tabular-nums text-white"
          >
            0000
          </span>
        </div>
      </div>
    </div>
  );
}

function SpeakerIcon({ muted }: { muted: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 20 20"
      className="h-[18px] w-[18px] stroke-current"
      fill="none"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 8 H7 L11 4.5 V15.5 L7 12 H4 Z" fill="currentColor" fillOpacity="0.5" />
      {muted ? (
        <path d="M14 7.5 L18 12.5 M18 7.5 L14 12.5" />
      ) : (
        <>
          <path d="M14 7.6 A3.4 3.4 0 0 1 14 12.4" />
          <path d="M16 5.6 A6.2 6.2 0 0 1 16 14.4" />
        </>
      )}
    </svg>
  );
}

// ── 루프에서 호출하는 WAAPI 이펙트 ────────────────────────────────
// CSS 클래스 저글링(remove → 강제 리플로우 → add)을 피하려고 WAAPI 를 쓴다.
// 중복 호출 시 자동으로 교체되고, 강제 리플로우가 없고, reduce 분기가 자연스럽다.

/** 수거 순간 점수의 미세 펄스 — 숫자 팝업을 없앤 자리를 대신한다. */
export function pulseScore(el: HTMLElement, reduce: boolean) {
  el.animate(
    reduce
      ? [{ opacity: 0.7 }, { opacity: 1 }]
      : [
          { transform: "scale(1)", filter: "drop-shadow(0 0 0 rgba(255,255,255,0))" },
          {
            transform: "scale(1.085)",
            filter: "drop-shadow(0 0 7px rgba(255,255,255,.9))",
            offset: 0.22,
          },
          { transform: "scale(1)", filter: "drop-shadow(0 0 0 rgba(255,255,255,0))" },
        ],
    { duration: reduce ? 260 : 430, easing: "cubic-bezier(.16,1,.3,1)" },
  );
}

/** 도넛 장식 링의 호흡 — 레일 양 끝이 시각적으로 호응한다. */
export function breatheRing(el: SVGCircleElement) {
  el.animate(
    [
      { transform: "scale(1)", opacity: 0.3 },
      { transform: "scale(1.075)", opacity: 0.62, offset: 0.35 },
      { transform: "scale(1)", opacity: 0.3 },
    ],
    { duration: 900, easing: "ease-in-out" },
  );
}
