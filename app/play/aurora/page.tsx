import type { Metadata, Viewport } from "next";
import { AuroraGame } from "./aurora-game";

export const metadata: Metadata = {
  title: "몽환 힐링 렌더러",
  description:
    "joop-arcade-engine/core 위에 밝은 파스텔 렌더러를 새로 얹은 버전 — 포스트프로세스 블룸 · 베이크 DOF · 빨려드는 빛 입자",
};

// viewportFit:"cover" 가 없으면 env(safe-area-inset-bottom) 이 항상 0 이라
// 홈 인디케이터가 있는 기기에서 하단 레일이 가려진다.
// maximumScale 은 일부러 설정하지 않는다 — 확대를 막는 건 접근성 위반이다.
export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: "#f4f1ff",
};

export default function AuroraPage() {
  return <AuroraGame />;
}
