export default function Home() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-8 text-center">
      <h1 className="text-3xl font-bold">joop-arcade-engine × Next.js 데모</h1>
      <p className="max-w-xl text-balance text-neutral-500">
        <a
          className="underline underline-offset-4"
          href="https://github.com/space-joops/joop-arcade-engine"
        >
          joop-arcade-engine
        </a>
        의 모듈화·이식성을 실전 검증하기 위한 데모입니다. 게임 페이지는 곧
        추가됩니다.
      </p>
    </main>
  );
}
