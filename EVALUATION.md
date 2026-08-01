# joop-arcade-engine v0.1.1 이식성·모듈화 평가 리포트

Next.js 16 (App Router, Turbopack, React 19) 프로젝트에 엔진을 실제로 이식하면서 검증한 결과입니다. 평가 기준일: 2026-08-01.

## 한 줄 결론

**"에셋 0개 · 의존성 0개 · 코어/렌더러 분리" 설계는 실전에서 그대로 통했습니다.** 설치부터 첫 플레이까지 5분이면 충분하고, 코어만 떼어 다른 렌더러에 붙이는 것도 실제로 됩니다. 다만 배포 인프라(npm 미배포, CI 부재)와 브라우저 엣지 케이스(IME, 포커스 상실, 스토리지 차단)에서 결함 5건을 발견해 이슈로 보고했습니다.

| 평가 항목 | 등급 | 요약 |
|---|---|---|
| 설치 용이성 | ⭐⭐⭐☆☆ | tarball URL 한 줄로 되지만 npm 미배포가 발목 |
| 모듈화 | ⭐⭐⭐⭐⭐ | core/react 단방향 분리, 듀얼 엔트리, 의존성 0 — 교과서적 |
| Next.js 이식성 | ⭐⭐⭐⭐☆ | 클라이언트는 무설정 즉시 동작, 서버(RSC)는 결함으로 불가 |
| API 사용성 | ⭐⭐⭐⭐☆ | 최소 통합 5줄, props 커버리지 넓음. 실시간 상태 구독은 부재 |
| 견고성 | ⭐⭐⭐☆☆ | 코어는 탄탄(테스트 25종), 브라우저 엣지 케이스 처리 미흡 |

## 검증 방법

- 설치: v0.1.1 릴리스 tarball → pnpm (lock 에 integrity 고정 확인)
- 통합 깊이 3단계 페이지 구현: [`/play`](./app/play/game.tsx)(최소) · [`/play/custom`](./app/play/custom/custom-game.tsx)(props 전체) · [`/headless`](./app/headless/simulator.tsx)(코어만)
- `pnpm build` 정적 프리렌더 + 전 라우트 응답 확인
- RSC 서버 호출을 [실제 페이지에서 try/catch 재현](./app/headless/page.tsx)
- 순수 Node.js(v24)에서 core 직접 실행 검증
- dist 산출물·원본 소스 코드 레벨 분석

## 1. 설치 경험

| 경로 | 결과 |
|---|---|
| `npm i joop-arcade-engine` | ❌ 404 — 레지스트리 미배포 |
| 릴리스 tarball URL | ✅ dist 포함 92KB, 빌드 스크립트 불필요, integrity 고정 |
| git 직접 (`space-joops/joop-arcade-engine`) | ✅ `prepare` 자동 빌드, 단 devDeps 설치 필요 |

peer 는 `react >=18` 뿐이라 React 19 + Next.js 16 에서 충돌 없이 설치됩니다. **개선 요청: [#7 npm 배포 + CI](https://github.com/space-joops/joop-arcade-engine/issues/7)**

## 2. 모듈화 — 이 엔진의 가장 강한 부분

- **코어/렌더러 단방향 분리가 실증됩니다.** [`/headless` 시뮬레이터](./app/headless/simulator.tsx)는 엔진의 React 컴포넌트·캔버스 코드를 한 줄도 쓰지 않고 `joystickInput`·`applyThrust`·`collides`·`pickArcadeItem` 4개 함수만으로 DOM(div) 렌더러를 새로 만든 것입니다. "물리는 엔진, 그림은 내 마음대로"가 말이 아니라 코드로 됩니다.
- 런타임 의존성 0개 + 에셋 파일 0개 → Next.js 에셋 파이프라인·번들러 설정을 전혀 건드리지 않았습니다.
- ESM+CJS 듀얼, `.d.ts` 제공, `sideEffects: false`. 타입은 strict TS 에서 캐스팅 없이 그대로 맞았습니다.
- `pickArcadeItem(cfg, kindRoll, pickRoll)` 처럼 난수를 인자로 받는 순수 함수 설계 덕에 테스트·리플레이가 쉽습니다.
- **렌더러 전면 교체도 실증했습니다.** [`/play/dream`](./app/play/dream) 은 같은 코어 위에 캔버스 렌더러를 새로 쓴 것으로, 물리·조이스틱·충돌·스폰·천체 배치(`CELESTIALS`·`SUN_POS`·`sunTintAlpha`·`starHash`)·효과음(`sound`)까지 전부 엔진 것을 쓰면서 그림만 완전히 다릅니다. 코어가 렌더링 기술뿐 아니라 **아트 디렉션에도 중립적**이라는 뜻입니다.
- 아쉬움: 캔버스 드로잉(`render.ts`)과 테마가 비공개라 "별밭만 재사용" 같은 부분 활용은 불가능합니다 — 그림을 바꾸려면 위처럼 렌더러를 통째로 새로 써야 합니다. 다만 `starHash`·`CELESTIALS` 처럼 **배경을 재현하는 데 필요한 데이터·해시가 공개**되어 있어 새 렌더러가 같은 우주를 그릴 수 있다는 점은 잘 설계된 부분입니다.

## 3. Next.js 이식성

**잘된 것** — 빌드 산출물에 `"use client"` 배너가 내장되어 있어 클라이언트 통합은 문자 그대로 무설정입니다. `dynamic import` 도, transpilePackages 도, SSR 가드도 필요 없었습니다. `window`/`document` 접근이 전부 `useEffect` 안에 있어 하이드레이션 미스매치도 없습니다.

**결함** — 같은 배너가 `/core` 엔트리에도 붙어 Server Component 에서 core 호출이 차단됩니다:

```
Attempted to call applyThrust() from the server but applyThrust is on the client.
```

README 가 안내하는 "서버 검증" 용도가 RSC 호스트에서 성립하지 않습니다. [tsup 설정의 "RSC 외 환경에서는 무해한 문자열" 주석](https://github.com/space-joops/joop-arcade-engine/blob/main/tsup.config.ts)이 뒤집히는 지점입니다 — 서버 검증이 가장 필요한 호스트가 바로 RSC 환경이기 때문입니다. → **[#2](https://github.com/space-joops/joop-arcade-engine/issues/2)**

주의점 (문서화되어 있으나 처음이면 밟기 쉬움): 컴포넌트가 부모를 100% 채우므로 부모에 명시적 높이가 필수입니다.

## 4. API 사용성

- 최소 통합은 실측 5줄. `onGameOver(summary)` 로 수거량·생존 시간·신기록 여부가 와서 서버 랭킹 연동 지점이 명확합니다.
- props 커버리지가 넓습니다: 물리 밸런스(`config` 부분 오버라이드), 완전한 i18n(`labels` 19키 부분 교체), 강조색, 무음, 저장 키 분리. [`/play/custom`](./app/play/custom/custom-game.tsx) 프리셋 3종이 전부를 시연합니다.
- `config` 가 판 시작 시점에 캡처되는 동작은 문서화되어 있고 합리적이지만, 리마운트(`key`) 패턴을 알아야 합니다.
- 부재: 일시정지·실시간 점수/연료 구독 API 가 없어 진행 중 게임과 호스트 UI 를 동기화할 수 없습니다 (`onGameOver` 가 유일한 출구).

## 5. 견고성 — 발견 결함과 이슈 매핑

| # | 결함 | 검증 방법 | 이슈 |
|---|---|---|---|
| 1 | `/core` 에 `"use client"` 배너 → RSC 서버 사용 불가 | 데모 페이지 라이브 재현 | [#2](https://github.com/space-joops/joop-arcade-engine/issues/2) |
| 2 | `sound.ts` 최상위 localStorage 접근 try/catch 부재 → 스토리지 차단 환경에서 import 실패 | 소스·dist 분석 | [#3](https://github.com/space-joops/joop-arcade-engine/issues/3) |
| 3 | 뮤트 키 하드코딩 — `storagePrefix` 무시 | dist 분석 (`MUTE_KEY = "joop-arcade:muted"`) | [#4](https://github.com/space-joops/joop-arcade-engine/issues/4) |
| 4 | 키 누른 채 포커스 이탈 시 분사 지속 (blur 미처리) | 소스 분석 (핸들러 부재) | [#5](https://github.com/space-joops/joop-arcade-engine/issues/5) |
| 5 | `e.key` 기반 키맵 → 한글 IME 에서 WASD 불능 | 소스 분석 | [#6](https://github.com/space-joops/joop-arcade-engine/issues/6) |
| 6 | npm 미배포 + CI 부재 | 설치 실측 | [#7](https://github.com/space-joops/joop-arcade-engine/issues/7) |
| 7 | 플레이 가능한 데모 링크 부재 | — (본 데모로 해소 제안) | [#8](https://github.com/space-joops/joop-arcade-engine/issues/8) |

## 6. 종합 — 다른 사용자에게

**추천 사용법**: 클라이언트 컴포넌트에 `<ArcadeGame>` 을 넣고 부모 높이만 주면 끝입니다. 밸런스·문구·색은 props 로, 판마다 바꾸려면 `key` 리마운트로. 자체 렌더러를 만들고 싶다면 `/core` 를 클라이언트에서 쓰세요 (서버는 [#2](https://github.com/space-joops/joop-arcade-engine/issues/2) 해결 전까지 불가).

**도입 전 확인할 것**: ① **AGPL-3.0-only** — 엔진을 포함한 서비스는 소스 공개 의무가 생깁니다(상용은 라이선스 협의 필요). ② npm 미배포라 버전 관리가 수동입니다. ③ 키보드 중심 게임이라면 IME·포커스 이슈([#5](https://github.com/space-joops/joop-arcade-engine/issues/5)·[#6](https://github.com/space-joops/joop-arcade-engine/issues/6))가 해결됐는지 확인하세요.

전체적으로, 작은 게임 엔진이 갖춰야 할 구조적 미덕(순수 코어, 좁은 공개 API, 제로 의존성)을 갖춘 드문 사례이며, 발견된 결함은 전부 국소적이고 수정 비용이 낮습니다.
