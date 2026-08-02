import Link from "next/link";

const demos = [
  {
    href: "/play",
    emoji: "🚀",
    title: "기본 통합",
    desc: "<ArcadeGame /> 한 줄로 끝나는 최소 통합. onGameOver 콜백으로 결과를 받아 기록을 쌓습니다.",
    tag: "5줄 사용법",
  },
  {
    href: "/play/custom",
    emoji: "🎨",
    title: "커스터마이징",
    desc: "config(물리 밸런스)·accentColor·labels(i18n)·storagePrefix·sound — 공개 props 전부를 프리셋으로 시연합니다.",
    tag: "props 전체",
  },
  {
    href: "/headless",
    emoji: "🧠",
    title: "헤드리스 코어",
    desc: "joop-arcade-engine/core의 순수 함수만으로 DOM 렌더러를 새로 만든 미니 시뮬레이터. 렌더러 교체 가능성을 증명합니다.",
    tag: "core API",
  },
  {
    href: "/play/aurora",
    emoji: "🌌",
    title: "몽환 힐링",
    desc: "core 위에 밝은 파스텔 캔버스 렌더러를 통째로 새로 얹은 버전. 포스트프로세스 블룸·베이크 DOF·빨려드는 빛 입자로 같은 게임을 전혀 다른 아트 디렉션으로 보여줍니다.",
    tag: "Issue #2",
  },
];

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-12 px-6 py-16">
      <header className="flex flex-col gap-4">
        <p className="text-sm font-medium tracking-widest text-cyan-600 dark:text-cyan-400">
          SPACE JOOPS
        </p>
        <h1 className="text-4xl font-bold tracking-tight">
          joop-arcade-engine × Next.js 데모
        </h1>
        <p className="max-w-2xl text-lg leading-8 text-neutral-600 dark:text-neutral-400">
          우주 쓰레기 수거 아케이드 게임 엔진{" "}
          <a
            className="font-medium text-neutral-900 underline underline-offset-4 dark:text-neutral-100"
            href="https://github.com/space-joops/joop-arcade-engine"
          >
            joop-arcade-engine
          </a>
          을 Next.js App Router 프로젝트에 실제로 이식해 보면서 모듈화 수준과
          이식성을 검증하는 데모입니다. 아래 세 페이지가 각각 다른 통합 깊이를
          보여줍니다.
        </p>
      </header>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {demos.map((d) => (
          <Link
            key={d.href}
            href={d.href}
            className="group flex flex-col gap-3 rounded-xl border border-neutral-200 p-5 transition-colors hover:border-cyan-500 dark:border-neutral-800 dark:hover:border-cyan-400"
          >
            <span className="text-3xl">{d.emoji}</span>
            <span className="flex items-center gap-2">
              <span className="font-semibold">{d.title}</span>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-500 dark:bg-neutral-900 dark:text-neutral-400">
                {d.tag}
              </span>
            </span>
            <span className="text-sm leading-6 text-neutral-600 dark:text-neutral-400">
              {d.desc}
            </span>
          </Link>
        ))}
      </section>

      <section className="flex flex-col gap-3 rounded-xl bg-neutral-50 p-6 text-sm leading-7 text-neutral-600 dark:bg-neutral-900/50 dark:text-neutral-400">
        <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
          이 데모가 검증한 것
        </h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            릴리스 tarball URL 한 줄로 설치 — 런타임 의존성 0개, 에셋 파일
            0개, 별도 번들러 설정 불필요
          </li>
          <li>
            빌드 산출물에 <code>&quot;use client&quot;</code>가 내장되어 App
            Router에서 <code>dynamic(..., {"{ ssr: false }"})</code> 없이 바로
            import 가능
          </li>
          <li>
            코어(물리·조이스틱)와 렌더러(React+Canvas)가 분리되어 있어 코어만
            떼어 다른 렌더러에 이식 가능
          </li>
          <li>
            작업 중 발견한 결함·개선점은 엔진 저장소에{" "}
            <a
              className="underline underline-offset-4"
              href="https://github.com/space-joops/joop-arcade-engine/issues"
            >
              이슈로 환류
            </a>
            했고, 전체 평가는 저장소의 EVALUATION.md에 정리했습니다
          </li>
        </ul>
      </section>

      <footer className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-neutral-200 pt-6 text-sm text-neutral-500 dark:border-neutral-800">
        <a
          className="underline underline-offset-4"
          href="https://github.com/space-joops/joop-arcade-engine-next-demo"
        >
          데모 소스
        </a>
        <a
          className="underline underline-offset-4"
          href="https://github.com/space-joops/joop-arcade-engine"
        >
          엔진 저장소
        </a>
        <span>엔진 라이선스: AGPL-3.0-only · 데모 소스도 공개되어 있습니다</span>
      </footer>
    </main>
  );
}
