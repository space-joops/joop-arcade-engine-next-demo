"use client";

import { useEffect, useRef, useState } from "react";
import {
  applyThrust,
  collides,
  joystickInput,
  pickArcadeItem,
  DEFAULT_ARCADE_CONFIG,
  type ArcadeConfig,
  type ArcadeItem,
  type Vec,
} from "joop-arcade-engine/core";

/**
 * 엔진의 React/Canvas 렌더러 없이 core 순수 함수 4개만으로 만든 미니 게임.
 * 렌더러는 순수 DOM(div + %) — 코어가 렌더링 기술에 독립적임을 증명한다.
 *
 * - joystickInput : 드래그 px 오프셋 → 방향·5단계 세기
 * - applyThrust   : 프레임마다 속도 갱신 (관성·연료·최대속도)
 * - collides      : 원-원 충돌 판정
 * - pickArcadeItem: 다음 아이템 선택 (난수를 인자로 받는 순수 함수)
 */
const CFG: ArcadeConfig = { ...DEFAULT_ARCADE_CONFIG };
const RING_RADIUS = 56; // 조이스틱 패드 반지름(px)
const SHIP_R = 0.04; // 기체 반지름(월드 단위, 아레나 = 1×1)

const randomPos = (): Vec => ({
  x: 0.15 + Math.random() * 0.7,
  y: 0.15 + Math.random() * 0.7,
});
const wrap = (n: number) => ((n % 1) + 1) % 1;

type Joy = { dir: Vec | null; strength: number; ring: number };

export function Simulator() {
  const posRef = useRef<Vec>({ x: 0.5, y: 0.5 });
  const velRef = useRef<Vec>({ x: 0, y: 0 });
  const fuelRef = useRef(CFG.fuel);
  const joyRef = useRef<Joy>({ dir: null, strength: 0, ring: 0 });
  const itemRef = useRef<{ item: ArcadeItem; pos: Vec }>({
    item: pickArcadeItem(CFG, 1, 0), // 첫 아이템은 고정(🥫) — 이후는 난수
    pos: { x: 0.25, y: 0.3 },
  });
  const padRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [view, setView] = useState({
    pos: { x: 0.5, y: 0.5 },
    speed: 0,
    fuel: CFG.fuel,
    score: 0,
    strength: 0,
    ring: 0,
    itemEmoji: "🥫",
    itemPos: { x: 0.25, y: 0.3 },
  });
  const scoreRef = useRef(0);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    const tick = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;

      const joy = joyRef.current;
      // 1) 물리: 분사 → 새 속도 (연료 없으면 관성만)
      velRef.current = applyThrust(velRef.current, joy.dir, joy.strength, dt, CFG, fuelRef.current);
      if (joy.dir && joy.strength > 0 && fuelRef.current > 0) {
        fuelRef.current = Math.max(0, fuelRef.current - CFG.fuelBurn * joy.strength * dt);
      }
      // 2) 이동 (화면 끝은 반대편으로 랩)
      posRef.current = {
        x: wrap(posRef.current.x + velRef.current.x * dt),
        y: wrap(posRef.current.y + velRef.current.y * dt),
      };
      // 3) 수거 판정
      const { item, pos: itemPos } = itemRef.current;
      if (collides(posRef.current, SHIP_R, itemPos, item.size / 2)) {
        if (item.kind === "fuel") {
          fuelRef.current = Math.min(CFG.fuel, fuelRef.current + item.value);
        } else {
          scoreRef.current += item.value;
        }
        itemRef.current = {
          item: pickArcadeItem(CFG, Math.random(), Math.random()),
          pos: randomPos(),
        };
      }

      setView({
        pos: posRef.current,
        speed: Math.hypot(velRef.current.x, velRef.current.y),
        fuel: fuelRef.current,
        score: scoreRef.current,
        strength: joy.strength,
        ring: joy.ring,
        itemEmoji: itemRef.current.item.emoji,
        itemPos: itemRef.current.pos,
      });
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const updateJoy = (e: React.PointerEvent) => {
    const pad = padRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    joyRef.current = joystickInput(dx, dy, RING_RADIUS);
    const len = Math.hypot(dx, dy) || 1;
    const clamp = Math.min(1, RING_RADIUS / len);
    setKnob({ x: dx * clamp, y: dy * clamp });
  };

  const releaseJoy = () => {
    dragging.current = false;
    joyRef.current = { dir: null, strength: 0, ring: 0 };
    setKnob({ x: 0, y: 0 });
  };

  return (
    <section className="grid gap-6 rounded-xl border border-neutral-200 bg-neutral-950 p-6 text-neutral-100 sm:grid-cols-[1fr_auto] dark:border-neutral-800">
      {/* 아레나 — 순수 DOM 렌더러 */}
      <div className="relative aspect-square w-full touch-none select-none overflow-hidden rounded-lg bg-[radial-gradient(circle_at_30%_20%,#101736,#05060f_70%)]">
        <span
          className="absolute text-2xl"
          style={{
            left: `${view.itemPos.x * 100}%`,
            top: `${view.itemPos.y * 100}%`,
            transform: "translate(-50%, -50%)",
          }}
        >
          {view.itemEmoji}
        </span>
        <span
          className="absolute h-[8%] w-[8%] rounded-full bg-cyan-400 shadow-[0_0_18px_4px_rgba(45,226,230,0.6)]"
          style={{
            left: `${view.pos.x * 100}%`,
            top: `${view.pos.y * 100}%`,
            transform: "translate(-50%, -50%)",
          }}
        />
        <span className="absolute left-3 top-2 font-mono text-xs text-neutral-400">
          수거 {view.score} · 속도 {view.speed.toFixed(2)} u/s
        </span>
      </div>

      {/* 조이스틱 + 계기판 */}
      <div className="flex flex-col items-center gap-4 sm:w-52">
        <div
          ref={padRef}
          onPointerDown={(e) => {
            dragging.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            updateJoy(e);
          }}
          onPointerMove={(e) => dragging.current && updateJoy(e)}
          onPointerUp={releaseJoy}
          onPointerCancel={releaseJoy}
          className="relative h-32 w-32 shrink-0 touch-none select-none rounded-full border border-neutral-700 bg-neutral-900"
        >
          {[1, 2, 3, 4, 5].map((r) => (
            <span
              key={r}
              className={`pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border ${
                view.ring >= r ? "border-cyan-400/70" : "border-neutral-800"
              }`}
              style={{ width: (RING_RADIUS * 2 * r) / 5, height: (RING_RADIUS * 2 * r) / 5 }}
            />
          ))}
          <span
            className="pointer-events-none absolute left-1/2 top-1/2 h-9 w-9 rounded-full bg-cyan-400"
            style={{ transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))` }}
          />
        </div>

        <div className="w-full font-mono text-xs leading-6 text-neutral-400">
          <p className="text-neutral-500">joystickInput(dx, dy, {RING_RADIUS}) →</p>
          <p>
            {"{"} strength: {view.strength.toFixed(1)}, ring: {view.ring} {"}"}
          </p>
          <p className="mt-2 text-neutral-500">연료 (fuelBurn {CFG.fuelBurn}/s)</p>
          <span className="block h-2 w-full overflow-hidden rounded bg-neutral-800">
            <span
              className="block h-full bg-cyan-400 transition-[width]"
              style={{ width: `${(view.fuel / CFG.fuel) * 100}%` }}
            />
          </span>
        </div>

        <button
          onClick={() => (fuelRef.current = CFG.fuel)}
          className="w-full rounded border border-neutral-700 px-3 py-1.5 text-xs text-neutral-300 hover:border-neutral-400"
        >
          ⛽ 연료 리필
        </button>
      </div>
    </section>
  );
}
