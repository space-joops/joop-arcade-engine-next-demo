"use client";

import Link from "next/link";
import { useState } from "react";
import { ArcadeGame, type ArcadeSummary } from "joop-arcade-engine";

/**
 * 최소 통합 예제 — 필요한 것은 두 가지뿐이다.
 * 1. 부모에 명시적 높이를 준다 (컴포넌트가 부모를 100% 채우므로)
 * 2. onGameOver 로 결과(ArcadeSummary)를 받아 호스트 쪽에서 활용한다
 */
export function PlayGame() {
  const [runs, setRuns] = useState<ArcadeSummary[]>([]);

  return (
    <div className="flex h-dvh flex-col bg-black">
      <div className="min-h-0 flex-1">
        <ArcadeGame
          onGameOver={(summary) => setRuns((prev) => [summary, ...prev].slice(0, 5))}
        />
      </div>

      <div className="flex items-center gap-4 overflow-x-auto border-t border-neutral-800 px-4 py-2 text-xs text-neutral-400">
        <Link href="/" className="shrink-0 underline underline-offset-4">
          ← 홈
        </Link>
        <span className="shrink-0 font-medium text-neutral-300">
          최근 기록 (onGameOver)
        </span>
        {runs.length === 0 ? (
          <span className="shrink-0">아직 없음 — 한 판 플레이하면 여기에 쌓입니다</span>
        ) : (
          runs.map((r, i) => (
            <span key={i} className="shrink-0 rounded bg-neutral-900 px-2 py-1">
              {r.collected}조각 · {r.eaten}개 · {r.elapsed.toFixed(1)}초
              {r.newBest && " · 🏆 신기록"}
            </span>
          ))
        )}
      </div>
    </div>
  );
}
