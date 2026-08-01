import type { Metadata } from "next";
import { BeautifulGame } from "./beautiful-game";

export const metadata: Metadata = {
  title: "그래픽 개선",
  description: "Issue #2 기반 그래픽 및 UI 개선 (Depth of Field, 파티클, 미니멀 UI)",
};

export default function BeautifulPage() {
  return <BeautifulGame />;
}
