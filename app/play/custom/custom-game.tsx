"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArcadeGame,
  type ArcadeConfig,
  type ArcadeGameProps,
} from "joop-arcade-engine";

/**
 * 공개 props 전체를 프리셋 3종으로 시연한다.
 * - config:        물리·밸런스 오버라이드 (부분 지정 가능)
 * - labels:        UI 문자열 부분 교체 — Turbo 프리셋은 영어 i18n 예제
 * - accentColor:   캐릭터·UI 강조색
 * - sound:         효과음 전체 비활성화 (Zen 프리셋)
 * - storagePrefix: 최고 기록 저장 키 분리 / null 이면 저장 안 함 (Zen)
 *
 * config 는 "판 시작 시점"에 캡처되므로(문서화된 동작) 프리셋을 바꾸면
 * key 로 컴포넌트를 리마운트해 즉시 반영한다.
 */
type Preset = {
  name: string;
  desc: string;
  accent: string;
  sound: boolean;
  storagePrefix: string | null;
  config: Partial<ArcadeConfig>;
  labels: ArcadeGameProps["labels"];
};

const PRESETS: Record<string, Preset> = {
  turbo: {
    name: "🔥 Turbo (영어 i18n)",
    desc: "추력 2배·빠른 스폰 — labels 로 전체 영어 UI",
    accent: "#ff2e97",
    sound: true,
    storagePrefix: "joop-demo-turbo",
    config: { thrust: 2.4, maxSpeed: 1.5, fuelBurn: 16, spawnInterval: 0.45 },
    labels: {
      title: "Space Sweeper TURBO",
      subtitle: "Twice the thrust, half the mercy.",
      howTo: ["Drag the joystick or use WASD / arrow keys", "Collect debris, refuel with ⛽"],
      start: "LAUNCH!",
      score: "Collected",
      gameOver: "GAME OVER",
      resultCollected: "You swept",
      pieces: "pieces",
      eatenUnit: "items",
      best: "Best",
      newBest: "NEW RECORD!",
      retry: "Retry",
      home: "Home",
      quit: "Quit",
      fuelOut: "OUT OF FUEL",
    },
  },
  zen: {
    name: "🧘 젠 모드 (무음·기록 없음)",
    desc: "마찰 있는 느긋한 물리 — sound=false, storagePrefix=null",
    accent: "#8b5cf6",
    sound: false,
    storagePrefix: null,
    config: { thrust: 1.0, fuel: 200, fuelBurn: 6, friction: 0.5, spawnInterval: 1.1 },
    labels: {
      title: "젠 스위퍼",
      subtitle: "서두르지 마세요. 우주는 어디 안 갑니다.",
      start: "천천히 시작",
    },
  },
  hardcore: {
    name: "💀 하드코어",
    desc: "연료 60·연료 아이템 5%·빠른 최고 속도",
    accent: "#f59e0b",
    sound: true,
    storagePrefix: "joop-demo-hardcore",
    config: { fuel: 60, fuelBurn: 18, maxSpeed: 1.2, spawnInterval: 0.9, fuelItemRatio: 0.05 },
    labels: {
      title: "하드코어 수거반",
      subtitle: "연료는 사치입니다.",
      start: "각오하고 시작",
    },
  },
};

export function CustomGame() {
  const [presetKey, setPresetKey] = useState<keyof typeof PRESETS>("turbo");
  const preset = PRESETS[presetKey];

  return (
    <div className="flex h-dvh flex-col bg-black">
      <div className="flex flex-wrap items-center gap-2 border-b border-neutral-800 px-4 py-2 text-xs">
        <Link href="/" className="mr-2 shrink-0 text-neutral-400 underline underline-offset-4">
          ← 홈
        </Link>
        {(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((key) => (
          <button
            key={key}
            onClick={() => setPresetKey(key)}
            className={`rounded-full border px-3 py-1 transition-colors ${
              key === presetKey
                ? "border-white bg-white text-black"
                : "border-neutral-700 text-neutral-300 hover:border-neutral-400"
            }`}
          >
            {PRESETS[key].name}
          </button>
        ))}
        <span className="ml-auto hidden text-neutral-500 sm:block">{preset.desc}</span>
      </div>

      <div className="min-h-0 flex-1">
        {/* config 는 판 시작 시 캡처되므로 프리셋 변경 시 key 로 리마운트 */}
        <ArcadeGame
          key={presetKey}
          config={preset.config}
          labels={preset.labels}
          accentColor={preset.accent}
          sound={preset.sound}
          storagePrefix={preset.storagePrefix}
          onGameOver={(s) =>
            console.log(`[${presetKey}] ${s.collected}조각 / ${s.elapsed.toFixed(1)}초`)
          }
        />
      </div>
    </div>
  );
}
