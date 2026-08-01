"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { joystickInput, sound, type Vec } from "joop-arcade-engine/core";
import { createScene, type Scene } from "./scene";
import { drawFrame, type Viewport } from "./render";
import { EMPTY_GRACE, createWorld, stepWorld, summarize, type Phase, type World } from "./world";

/**
 * 몽환 렌더러 — 이슈 #2("그래픽 개선 제안")를 엔진 코어 위에 구현한 대체 렌더러.
 *
 * 엔진의 캔버스 드로잉(render.ts)과 테마는 비공개라 `<ArcadeGame>` 바깥에서는
 * 손댈 수 없다. 대신 공개된 `joop-arcade-engine/core` 의 순수 함수만 가져다
 * 렌더러를 통째로 새로 썼다 — 물리·조이스틱·충돌·스폰·천체 배치·효과음은
 * 전부 엔진 것이고, 그림만 이 데모 것이다.
 *
 * 조작은 화면 아무 데나 드래그(터치 지점에 조이스틱이 생긴다) 또는 WASD / 방향키.
 * 키 입력은 `e.code` 로 읽어 한글 IME 상태에서도 동작하고(엔진 이슈 #6),
 * 포커스를 잃으면 분사를 멈춘다(엔진 이슈 #5).
 */

const RING_RADIUS = 64; // 조이스틱 최대 반경(px)
const BEST_KEY = "joop-dream:best";
const THRUST_KEYS: Record<string, Vec> = {
  KeyW: { x: 0, y: -1 },
  ArrowUp: { x: 0, y: -1 },
  KeyS: { x: 0, y: 1 },
  ArrowDown: { x: 0, y: 1 },
  KeyA: { x: -1, y: 0 },
  ArrowLeft: { x: -1, y: 0 },
  KeyD: { x: 1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

/**
 * 최고 기록과 음소거는 React 밖(localStorage / 엔진 sound 모듈)에 산다.
 * useSyncExternalStore 로 구독하면 서버 스냅샷을 따로 줄 수 있어
 * "서버는 0, 클라이언트는 저장값" 으로 갈리는 하이드레이션 불일치가 생기지 않는다.
 */
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

const readBest = () => {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
};
const writeBest = (v: number) => {
  try {
    localStorage.setItem(BEST_KEY, String(v));
  } catch {
    /* 스토리지가 막힌 환경 — 기록만 포기하고 계속 논다 */
  }
  notify();
};
const readMuted = () => sound.isMuted();

type Stick = { active: boolean; cx: number; cy: number; dx: number; dy: number };

export function DreamGame() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const worldRef = useRef<World>(createWorld());
  const sceneRef = useRef<Scene | null>(null);
  const stickRef = useRef<Stick>({ active: false, cx: 0, cy: 0, dx: 0, dy: 0 });
  const keysRef = useRef<Set<string>>(new Set());
  const thrustingRef = useRef(false);
  /** 결과를 한 번만 보고하기 위한 래치 — 루프가 매 프레임 도는 동안 중복 호출을 막는다 */
  const reportedRef = useRef(false);

  const [phase, setPhase] = useState<Phase>("ready");
  const [hud, setHud] = useState({ collected: 0, fuelRatio: 1, emptyFor: 0 });
  const [result, setResult] = useState<ReturnType<typeof summarize> | null>(null);
  const best = useSyncExternalStore(subscribe, readBest, () => 0);
  const muted = useSyncExternalStore(subscribe, readMuted, () => false);

  const start = useCallback(() => {
    const w = createWorld();
    w.phase = "playing";
    worldRef.current = w;
    reportedRef.current = false;
    setResult(null);
    setHud({ collected: 0, fuelRatio: 1, emptyFor: 0 });
    setPhase("playing");
  }, []);

  const quit = useCallback(() => {
    const w = worldRef.current;
    if (w.phase !== "playing") return;
    w.phase = "over";
  }, []);

  const toggleMute = useCallback(() => {
    sound.setMuted(!sound.isMuted());
    notify();
  }, []);

  // ── 메인 루프: 리사이즈 · 입력 · 물리 · 그리기
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const g = canvas.getContext("2d");
    if (!g) return;
    if (!sceneRef.current) sceneRef.current = createScene();

    let vp: Viewport = { w: 1, h: 1, unit: 1 };
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      vp = { w: rect.width, h: rect.height, unit: Math.max(1, Math.min(rect.width, rect.height)) };
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    /** 조이스틱이 우선, 없으면 키보드 — 둘 다 엔진의 joystickInput 을 통과한다. */
    const readInput = () => {
      const st = stickRef.current;
      if (st.active) return joystickInput(st.dx, st.dy, RING_RADIUS);
      let dx = 0;
      let dy = 0;
      for (const code of keysRef.current) {
        const v = THRUST_KEYS[code];
        if (v) {
          dx += v.x;
          dy += v.y;
        }
      }
      const l = Math.hypot(dx, dy);
      if (l === 0) return { dir: null, strength: 0, ring: 0 };
      return joystickInput((dx / l) * RING_RADIUS, (dy / l) * RING_RADIUS, RING_RADIUS);
    };

    let raf = 0;
    let last = performance.now();
    let hudAt = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = now / 1000;
      const world = worldRef.current;
      // 플레이 중이 아닐 때의 키 입력은 무시한다 (오버레이 뒤에서 분사 이펙트가 뜨지 않도록)
      const input =
        world.phase === "playing" ? readInput() : { dir: null, strength: 0, ring: 0 };

      world.viewHalf = { x: vp.w / 2 / vp.unit, y: vp.h / 2 / vp.unit };
      const ev = stepWorld(world, dt, input);

      // ── 효과음 — 엔진 코어의 sound 모듈 그대로. 음소거는 모듈이 내부에서 처리한다
      const thrusting =
        !!input.dir && input.strength > 0 && world.fuel > 0 && world.phase === "playing";
      if (thrusting) {
        sound.thrust(input.strength);
        thrustingRef.current = true;
      } else if (thrustingRef.current) {
        sound.thrustStop();
        thrustingRef.current = false;
      }
      if (ev.collectCombo) sound.collect(ev.collectCombo);
      if (ev.fueled) sound.fuelPickup();
      if (ev.warn) sound.fuelWarn();
      if (ev.over) sound.gameOver();

      // ── 게임 종료 처리 (연료 소진 유예 만료 또는 조기 종료)
      if (world.phase === "over" && !reportedRef.current) {
        reportedRef.current = true;
        sound.thrustStop();
        thrustingRef.current = false;
        const prevBest = readBest();
        const summary = summarize(world, prevBest);
        if (summary.newBest) writeBest(summary.collected);
        setResult(summary);
        setPhase("over");
        // 호스트 연동 지점 — 엔진의 onGameOver 와 같은 모양의 요약을 만든다
        console.log("[dream] onGameOver", summary);
      }

      // HUD 는 프레임마다 리렌더할 필요가 없다 — 10fps 로 충분
      if (now - hudAt > 100) {
        hudAt = now;
        setHud({
          collected: world.collected,
          fuelRatio: world.fuel / world.cfg.fuel,
          emptyFor: world.emptyFor,
        });
      }

      const st = stickRef.current;
      const clamp = Math.min(1, RING_RADIUS / (Math.hypot(st.dx, st.dy) || 1));
      drawFrame(
        g,
        sceneRef.current!,
        world,
        vp,
        t,
        input,
        {
          active: st.active,
          cx: st.cx,
          cy: st.cy,
          kx: st.dx * clamp,
          ky: st.dy * clamp,
          ring: input.ring,
        },
        RING_RADIUS,
      );

      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      sound.thrustStop();
    };
  }, []);

  // ── 키보드: e.code 기반이라 한글 IME 에서도 동작한다
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code in THRUST_KEYS) {
        keysRef.current.add(e.code);
        e.preventDefault();
      } else if ((e.code === "Space" || e.code === "Enter") && worldRef.current.phase !== "playing") {
        e.preventDefault();
        start();
      }
    };
    const up = (e: KeyboardEvent) => keysRef.current.delete(e.code);
    // 키를 누른 채 포커스를 잃어도 분사가 남지 않게 전부 비운다
    const release = () => {
      keysRef.current.clear();
      stickRef.current.active = false;
      sound.thrustStop();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", release);
    document.addEventListener("visibilitychange", release);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", release);
      document.removeEventListener("visibilitychange", release);
    };
  }, [start]);

  // ── 포인터: 누른 자리가 곧 조이스틱 중심
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (worldRef.current.phase !== "playing") return;
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    stickRef.current = {
      active: true,
      cx: e.clientX - rect.left,
      cy: e.clientY - rect.top,
      dx: 0,
      dy: 0,
    };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const st = stickRef.current;
    if (!st.active) return;
    const rect = e.currentTarget.getBoundingClientRect();
    st.dx = e.clientX - rect.left - st.cx;
    st.dy = e.clientY - rect.top - st.cy;
  };
  const onPointerUp = () => {
    stickRef.current = { active: false, cx: 0, cy: 0, dx: 0, dy: 0 };
  };

  const lowFuel = hud.fuelRatio < 0.25;
  const empty = hud.fuelRatio <= 0;

  return (
    <div className="relative h-dvh w-full touch-none select-none overflow-hidden bg-black">
      <canvas
        ref={canvasRef}
        className="block h-full w-full"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      />

      {/* ── 미니멀 HUD — 전부 반투명, 화면에 녹아들도록 */}
      <div className="pointer-events-none absolute inset-0 font-mono text-white">
        <Link
          href="/"
          className="pointer-events-auto absolute left-4 top-4 text-sm text-white/25 transition-colors hover:text-white/70"
          aria-label="홈으로"
        >
          ←
        </Link>

        <div className="pointer-events-auto absolute right-4 top-4 flex items-center gap-3">
          <button
            onClick={toggleMute}
            className="text-xs text-white/25 transition-colors hover:text-white/70"
            aria-label={muted ? "소리 켜기" : "소리 끄기"}
          >
            {muted ? "◌" : "◍"}
          </button>
          {phase === "playing" && (
            <button
              onClick={quit}
              className="text-xs text-white/25 transition-colors hover:text-white/70"
              aria-label="종료"
            >
              ✕
            </button>
          )}
        </div>

        {phase === "playing" && (
          <>
            <div className="absolute bottom-5 left-5 flex items-baseline gap-2 tabular-nums">
              <span className="text-[9px] tracking-[0.3em] text-white/25">수거</span>
              <span className="text-[13px] tracking-[0.2em] text-white/60">
                {String(hud.collected).padStart(4, "0")}
              </span>
            </div>

            <div className="absolute bottom-6 right-5 flex items-center gap-2">
              <span className="text-[9px] tracking-[0.3em] text-white/20">FUEL</span>
              <span className="block h-px w-16 overflow-hidden bg-white/15">
                <span
                  className={`block h-full transition-[width] duration-200 ${
                    lowFuel ? "animate-pulse bg-amber-300/80" : "bg-cyan-200/60"
                  }`}
                  style={{ width: `${Math.max(0, hud.fuelRatio) * 100}%` }}
                />
              </span>
            </div>

            {empty && (
              <div className="absolute bottom-16 left-1/2 -translate-x-1/2 text-center">
                <p className="text-[10px] tracking-[0.4em] text-amber-200/50">연료 소진 · 표류 중</p>
                <span className="mx-auto mt-2 block h-px w-24 overflow-hidden bg-white/10">
                  <span
                    className="block h-full bg-amber-200/50"
                    style={{ width: `${Math.max(0, 1 - hud.emptyFor / EMPTY_GRACE) * 100}%` }}
                  />
                </span>
              </div>
            )}
          </>
        )}
      </div>

      {/* ── 시작 화면 */}
      {phase === "ready" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-8 bg-black/40 px-8 text-center backdrop-blur-[2px]">
          <div className="flex flex-col gap-3">
            <h1 className="font-mono text-[11px] tracking-[0.5em] text-cyan-200/60">DRIFT</h1>
            <p className="text-2xl font-light tracking-wide text-white/90">고요한 수거</p>
            <p className="max-w-xs text-sm leading-7 text-white/40">
              아무 데나 끌면 그 자리에 조이스틱이 생깁니다.
              <br />
              서두를 이유는 없습니다.
            </p>
          </div>
          <button
            onClick={start}
            className="pointer-events-auto rounded-full border border-white/20 px-8 py-2.5 font-mono text-xs tracking-[0.3em] text-white/70 transition-colors hover:border-cyan-200/60 hover:text-cyan-100"
          >
            시작
          </button>
          {best > 0 && (
            <p className="font-mono text-[10px] tracking-[0.3em] text-white/25">
              BEST {String(best).padStart(4, "0")}
            </p>
          )}
        </div>
      )}

      {/* ── 결과 화면 */}
      {phase === "over" && result && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-8 bg-black/50 px-8 text-center backdrop-blur-[2px]">
          <div className="flex flex-col items-center gap-2">
            <p className="font-mono text-[10px] tracking-[0.5em] text-white/30">수거 완료</p>
            <p className="font-mono text-5xl font-light tabular-nums tracking-widest text-white/90">
              {String(result.collected).padStart(4, "0")}
            </p>
            <p className="font-mono text-[11px] tracking-[0.25em] text-white/35">
              {result.eaten}개 · {result.elapsed.toFixed(1)}초 · BEST{" "}
              {String(result.best).padStart(4, "0")}
            </p>
            {result.newBest && (
              <p className="mt-1 font-mono text-[10px] tracking-[0.4em] text-cyan-200/70">
                NEW BEST
              </p>
            )}
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={start}
              className="rounded-full border border-white/20 px-7 py-2 font-mono text-xs tracking-[0.3em] text-white/70 transition-colors hover:border-cyan-200/60 hover:text-cyan-100"
            >
              다시
            </button>
            <Link
              href="/"
              className="rounded-full px-5 py-2 font-mono text-xs tracking-[0.3em] text-white/30 transition-colors hover:text-white/70"
            >
              홈
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
