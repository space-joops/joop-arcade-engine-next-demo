import type { Metadata } from "next";
import { PlayGame } from "./game";

export const metadata: Metadata = {
  title: "기본 통합",
  description: "ArcadeGame 컴포넌트 최소 통합 — 기본 설정 그대로 풀스크린 플레이",
};

export default function PlayPage() {
  return <PlayGame />;
}
