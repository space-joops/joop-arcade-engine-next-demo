"use client";

// 오로라 표류 — 시작 화면과 휴식 화면.
//
// 엔진의 오버레이는 카드형이고 게임오버는 "게임 오버 / 다시 하기"다. 힐링 톤에서는
// 판이 끝나는 순간이 가혹하면 안 되므로, 카드 없이 게임 화면 위에 글자만 얹고
// 문구도 "여기서 잠시 쉬어가요"로 다시 썼다. 뒤에서는 우주가 계속 흐른다(world mode = coast).

import Link from "next/link";
import { useEffect, useRef } from "react";

import { L } from "./labels";
import { mmss } from "./palette";

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3b3768]";

/** 오버레이가 뜨면 첫 버튼으로 포커스를 옮긴다(키보드 사용자가 길을 잃지 않게). */
function useAutoFocus() {
  const ref = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return ref;
}

export function DriftStart({ onStart }: { onStart: () => void }) {
  const btn = useAutoFocus();
  return (
    <div className="absolute inset-0 z-20 flex animate-aurora-fade flex-col items-center justify-center gap-7 bg-white/22 px-8 text-center backdrop-blur-[3px] motion-reduce:animate-none">
      <div className="flex flex-col gap-3">
        <h1 className="text-[26px] font-light tracking-[0.22em] text-white [text-shadow:0_2px_10px_rgba(70,66,140,.45)]">
          {L.title}
        </h1>
        <p className="whitespace-pre-line text-[13px] leading-6 text-white/80 [text-shadow:0_1px_2px_rgba(56,54,110,0.42)]">
          {L.subtitle}
        </p>
      </div>

      <ul className="flex flex-col gap-1.5 text-[11px] leading-5 text-white/70 [text-shadow:0_1px_2px_rgba(56,54,110,0.42)]">
        {L.howTo.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>

      {/*
        시작을 "화면 아무 곳 탭"으로 만들면 그 pointerdown 이 그대로 조이스틱이 되어
        시작하자마자 기체가 튄다. 버튼으로만 시작한다(Enter/Space 도 자동 지원).
      */}
      <button
        ref={btn}
        type="button"
        onClick={onStart}
        className={`inline-flex h-12 items-center rounded-full border border-white/55 bg-white/35 px-9 text-[13px] tracking-[0.16em] text-white backdrop-blur-md transition-[background-color,transform] hover:bg-white/48 active:scale-[.98] ${FOCUS}`}
      >
        {L.start}
      </button>
    </div>
  );
}

export type RestSummary = {
  collected: number;
  elapsed: number;
  best: number;
  newBest: boolean;
};

export function RestScreen({
  summary,
  onRetry,
}: {
  summary: RestSummary;
  onRetry: () => void;
}) {
  const btn = useAutoFocus();
  return (
    <div className="absolute inset-0 z-20 flex animate-aurora-fade flex-col items-center justify-center gap-7 bg-white/38 px-8 text-center backdrop-blur-md motion-reduce:animate-none">
      <div className="flex flex-col gap-2.5">
        <h2 className="text-[21px] font-light tracking-[0.16em] text-white [text-shadow:0_2px_10px_rgba(70,66,140,.45)]">
          {L.restTitle}
        </h2>
        <p className="text-[12px] text-white/75 [text-shadow:0_1px_2px_rgba(56,54,110,0.42)]">
          {L.restSubtitle}
        </p>
      </div>

      <p className="font-mono text-[10px] tracking-[0.08em] tabular-nums text-white/75 [text-shadow:0_1px_2px_rgba(56,54,110,0.42)]">
        {L.resultScore} {String(summary.collected).padStart(4, "0")} · {L.resultTime}{" "}
        {mmss(summary.elapsed)} · {L.resultBest} {String(summary.best).padStart(4, "0")}
      </p>

      {/* 신기록도 트로피·굵은 앰버 없이 아주 작은 한 줄로만 알린다 */}
      {summary.newBest && (
        <p className="flex items-center gap-1.5 text-[11px] text-white/85">
          <svg viewBox="0 0 12 12" aria-hidden className="h-2.5 w-2.5 fill-white/85">
            <path d="M6 0 L7.3 4.7 L12 6 L7.3 7.3 L6 12 L4.7 7.3 L0 6 L4.7 4.7 Z" />
          </svg>
          {L.newBest}
        </p>
      )}

      <div className="flex items-center gap-3">
        <button
          ref={btn}
          type="button"
          onClick={onRetry}
          className={`inline-flex h-12 items-center rounded-full border border-white/55 bg-white/35 px-7 text-[13px] tracking-[0.14em] text-white backdrop-blur-md transition-[background-color,transform] hover:bg-white/48 active:scale-[.98] ${FOCUS}`}
        >
          {L.retry}
        </button>
        <Link
          href="/"
          className={`inline-flex h-12 items-center rounded-full border border-white/45 bg-white/22 px-7 text-[13px] tracking-[0.14em] text-white backdrop-blur-md transition-colors hover:bg-white/34 ${FOCUS}`}
        >
          {L.mapBack}
        </Link>
      </div>
    </div>
  );
}
