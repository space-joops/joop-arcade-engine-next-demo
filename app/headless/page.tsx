import type { Metadata } from "next";
import Link from "next/link";
import { applyThrust, DEFAULT_ARCADE_CONFIG } from "joop-arcade-engine/core";
import { Simulator } from "./simulator";

export const metadata: Metadata = {
  title: "헤드리스 코어",
  description:
    "joop-arcade-engine/core 순수 함수만으로 만든 DOM 렌더러 시뮬레이터 + RSC 호환성 검증",
};

/**
 * README 는 /core 를 "서버 검증·봇 시뮬레이션"에도 쓸 수 있다고 안내하지만,
 * 빌드 산출물 전체에 "use client" 배너가 주입되어 있어 Server Component 에서
 * core 함수를 호출하면 client reference 오류가 난다. 아래에서 실제로 호출해
 * 결과를 페이지에 그대로 노출한다 (엔진 저장소에 이슈로 보고됨).
 */
function tryCoreOnServer(): { ok: boolean; detail: string } {
  try {
    const vel = applyThrust(
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      1,
      1 / 60,
      DEFAULT_ARCADE_CONFIG,
      100,
    );
    return { ok: true, detail: `applyThrust 호출 성공 — vel.x = ${vel.x.toFixed(4)}` };
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message : String(e) };
  }
}

export default function HeadlessPage() {
  const serverResult = tryCoreOnServer();

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-10 px-6 py-12">
      <header className="flex flex-col gap-3">
        <Link href="/" className="text-sm text-neutral-500 underline underline-offset-4">
          ← 홈
        </Link>
        <h1 className="text-3xl font-bold tracking-tight">헤드리스 코어 데모</h1>
        <p className="leading-7 text-neutral-600 dark:text-neutral-400">
          아래 시뮬레이터는 엔진의 React 컴포넌트를 전혀 쓰지 않습니다.{" "}
          <code className="rounded bg-neutral-100 px-1.5 py-0.5 text-sm dark:bg-neutral-900">
            joop-arcade-engine/core
          </code>
          의 순수 함수 <code>joystickInput</code>·<code>applyThrust</code>·
          <code>collides</code>만 가져와 DOM(div) 렌더러를 새로 만들었습니다.
          코어가 렌더링 기술에 묶여 있지 않다는 것 — 즉 캔버스가 아닌 어떤
          렌더러로도 이식 가능하다는 것을 보여줍니다.
        </p>
      </header>

      <Simulator />

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">RSC 호환성 검증 (라이브)</h2>
        <p className="text-sm leading-7 text-neutral-600 dark:text-neutral-400">
          이 페이지의 Server Component 가 렌더링 시점에{" "}
          <code>applyThrust</code>를 서버에서 직접 호출한 결과입니다:
        </p>
        <div
          className={`rounded-lg border p-4 font-mono text-sm ${
            serverResult.ok
              ? "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
              : "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
          }`}
        >
          {serverResult.ok ? "✅ 서버 호출 성공" : "⚠️ 서버 호출 실패"} —{" "}
          {serverResult.detail}
        </div>
        <p className="text-sm leading-7 text-neutral-600 dark:text-neutral-400">
          빌드 산출물의 <code>dist/core.js</code> 첫 줄에{" "}
          <code>&quot;use client&quot;</code> 배너가 주입되어 있어, Next.js App
          Router 의 Server Component·Route Handler 에서는 core 를 쓸 수
          없습니다. README 가 안내하는 &ldquo;서버 검증&rdquo; 용도가 현재는
          성립하지 않는 결함으로,{" "}
          <a
            className="underline underline-offset-4"
            href="https://github.com/space-joops/joop-arcade-engine/issues/2"
          >
            엔진 저장소에 이슈 #2로 보고
          </a>
          했습니다. (일반 Node.js 스크립트에서는 배너 문자열이 무해하므로 정상
          동작합니다.)
        </p>
      </section>
    </main>
  );
}
