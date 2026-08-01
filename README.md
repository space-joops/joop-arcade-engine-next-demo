# joop-arcade-engine × Next.js 데모

[joop-arcade-engine](https://github.com/space-joops/joop-arcade-engine)(우주 쓰레기 수거 아케이드 게임 엔진)을 Next.js App Router 프로젝트에 실제로 이식한 데모입니다. 세 가지 목적을 가집니다:

1. **엔진 실전 검증** — 얼마나 잘 모듈화되어 있고, 얼마나 쉽게 이식되는지
2. **사용 가이드** — 다른 사용자를 위한 "이렇게 쓰면 좋아요" 살아있는 예제
3. **피드백 환류** — 발견한 결함·개선점을 [엔진 이슈](https://github.com/space-joops/joop-arcade-engine/issues)로 보고

**배포**: https://joop-arcade-engine-next-demo.vercel.app
**평가 리포트**: [EVALUATION.md](./EVALUATION.md)

## 페이지 구성 — 통합 깊이 3단계

| 경로 | 내용 | 코드 |
|---|---|---|
| [`/play`](https://joop-arcade-engine-next-demo.vercel.app/play) | `<ArcadeGame>` 최소 통합 + `onGameOver` 로 기록 수집 | [`app/play/game.tsx`](./app/play/game.tsx) |
| [`/play/custom`](https://joop-arcade-engine-next-demo.vercel.app/play/custom) | 공개 props 전체를 프리셋 3종으로 시연 (물리 밸런스 · 영어 i18n · 무음 모드) | [`app/play/custom/custom-game.tsx`](./app/play/custom/custom-game.tsx) |
| [`/headless`](https://joop-arcade-engine-next-demo.vercel.app/headless) | `/core` 순수 함수만으로 만든 **DOM 렌더러** 시뮬레이터 + RSC 호환성 라이브 검증 | [`app/headless/simulator.tsx`](./app/headless/simulator.tsx) |
| [`/play/dream`](https://joop-arcade-engine-next-demo.vercel.app/play/dream) | `/core` 위에 새로 쓴 **캔버스 렌더러** — 성운 패럴랙스·블룸·림 라이팅·입자 수거 연출·미니멀 UI | [`app/play/dream/`](./app/play/dream) |

### `/play/dream` — 그래픽만 갈아끼우기

엔진의 캔버스 드로잉(`render.ts`)과 테마는 비공개라 `<ArcadeGame>` 바깥에서 그림을 바꿀 수는 없습니다. 대신 공개된 `joop-arcade-engine/core` 위에 렌더러를 통째로 새로 썼습니다 ([이슈 #2](https://github.com/space-joops/joop-arcade-engine-next-demo/issues/2) 대응):

- **물리·게임성은 전부 엔진 것** — `applyThrust` · `joystickInput` · `collides` · `pickArcadeItem` · `CELESTIALS` · `SUN_POS` · `sunTintAlpha` · `starHash` · `sound`. 자력 반경·기체 반지름·스폰 모델도 엔진 렌더러와 같은 값으로 맞췄습니다.
- **그림만 이 데모 것** — 다층 성운 패럴랙스, 태양 블룸·아나모픽 스트릭·렌즈 고스트, 대기 산란과 터미네이터가 들어간 행성, 모든 오브젝트의 이중 림 라이팅, 이모지 대신 절차적 쓰레기 형상, "+1" 텍스트 대신 기체로 빨려 들어가는 입자, 반투명 미니멀 HUD.
- **에셋 파일 0개** — 엔진과 같은 원칙. 성운·행성·광점은 오프스크린 캔버스에 미리 굽고 프레임 루프에서는 `drawImage` 만 합니다.
- 덤으로 엔진 이슈 [#5](https://github.com/space-joops/joop-arcade-engine/issues/5)(포커스 이탈 시 분사 지속)·[#6](https://github.com/space-joops/joop-arcade-engine/issues/6)(IME 에서 WASD 불능)의 회피 방법도 함께 보여 줍니다 — `e.code` 기반 키맵 + `blur`/`visibilitychange` 해제.

## 엔진 설치 (Next.js 프로젝트 기준)

npm 레지스트리에 아직 배포되지 않아 릴리스 tarball URL 로 설치합니다 ([배포 제안 이슈 #7](https://github.com/space-joops/joop-arcade-engine/issues/7)):

```bash
pnpm add https://github.com/space-joops/joop-arcade-engine/releases/download/v0.1.1/joop-arcade-engine-0.1.1.tgz
```

## 최소 통합 — 이게 전부입니다

```tsx
"use client";
import { ArcadeGame } from "joop-arcade-engine";

export function Game() {
  return (
    <div style={{ height: "100dvh" }}>          {/* 부모에 높이 필수! */}
      <ArcadeGame onGameOver={(s) => console.log(`${s.collected}조각 수거`)} />
    </div>
  );
}
```

알아두면 좋은 것:

- 빌드 산출물에 `"use client"` 가 내장되어 있어 `dynamic(..., { ssr: false })` 가 **필요 없습니다**
- 컴포넌트는 부모를 100% 채우므로 부모에 명시적 높이가 없으면 0px 로 접힙니다
- `config` 는 판 시작 시점에 캡처됩니다 — 런타임에 바꾸려면 `key` 로 리마운트하세요 ([예제](./app/play/custom/custom-game.tsx))
- Server Component 에서 `joop-arcade-engine/core` 를 호출하는 것은 현재 불가능합니다 ([이슈 #2](https://github.com/space-joops/joop-arcade-engine/issues/2))

## 개발

```bash
pnpm install
pnpm dev
```

## 라이선스

이 데모의 코드는 공개되어 있습니다. 포함된 joop-arcade-engine 은 **AGPL-3.0-only** 입니다 — 엔진을 포함한 서비스를 제공하려면 소스 공개 의무를 확인하세요.
