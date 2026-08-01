import type { Metadata } from "next";
import { CustomGame } from "./custom-game";

export const metadata: Metadata = {
  title: "커스터마이징",
  description:
    "config·labels·accentColor·storagePrefix·sound — ArcadeGame 공개 props 전체 시연",
};

export default function CustomPlayPage() {
  return <CustomGame />;
}
