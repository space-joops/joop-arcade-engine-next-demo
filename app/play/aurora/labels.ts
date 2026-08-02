// 오로라 표류 — UI 문구 전량.
//
// 톤 규칙: 해요체 · 느낌표 0개 · "게임 오버"/"실패"/"경고" 금지 · 표류/빛/쉼의 어휘.
// 이슈 #2 가 요구한 "멍 때리기 좋은" 정서는 그림뿐 아니라 문구에서도 나온다.
// 엔진 기본 라벨(types.ts)의 "출동"·"게임 오버"·"연료 소진!" 같은 각성형 표현을 전부 다시 썼다.

export const L = {
  // 시작
  title: "오로라 표류",
  subtitle: "떠다니는 빛을 천천히 모아보세요.\n서두르지 않아도 괜찮아요.",
  howTo: [
    "화면을 부드럽게 끌면 그 방향으로 나아가요",
    "WASD · 방향키로도 움직일 수 있어요",
    "가까운 빛은 저절로 다가와요",
  ],
  start: "표류 시작",

  // HUD
  railAria: "표류 계기판",
  speedCaption: "속도 km/s",
  scoreAria: "모은 빛",
  fuelLow: "빛이 꺼져가요 · 연료를 찾아보세요",

  // 버튼
  mapBack: "우주 지도",
  mapBackAria: "우주 지도로 돌아가기",
  quit: "종료",
  quitConfirm: "정말 마칠까요?",
  soundOn: "소리 켜기",
  soundOff: "소리 끄기",

  // 휴식 (구 게임오버)
  restTitle: "여기서 잠시 쉬어가요",
  restSubtitle: "충분히 아름다운 표류였어요.",
  resultScore: "모은 빛",
  resultTime: "표류",
  resultBest: "가장 멀리",
  newBest: "오늘 가장 멀리 왔어요",
  retry: "다시 표류",

  /** 스크린리더 요약 — 15초 스로틀. 점수를 60fps 로 읽어주면 도배가 된다. */
  liveSummary: (score: number, fuelPct: number) => `모은 빛 ${score}, 남은 빛 ${fuelPct}퍼센트`,
} as const;
