import type { Metadata } from "next";
import { DreamGame } from "./dream-game";

export const metadata: Metadata = {
  title: "몽환 렌더러",
  description:
    "코어 순수 함수 위에 새로 쓴 캔버스 렌더러 — 다층 성운 패럴랙스·블룸·림 라이팅·입자 수거 연출·미니멀 UI",
};

export default function DreamPlayPage() {
  return <DreamGame />;
}
