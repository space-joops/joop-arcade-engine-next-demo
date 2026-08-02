"use client";

// 오로라 표류 — React 셸. 캔버스 마운트 · 입력 · RAF 루프 · HUD 배선.
//
// 엔진 ArcadeGame.tsx 와 의도적으로 다르게 만든 곳이 셋 있다.
//
// 1) **루프는 마운트 시 한 번만 돈다.** 엔진은 useEffect(..., [phase]) 라 게임오버 순간
//    루프가 teardown 되어 배경이 얼어붙는다(ArcadeGame.tsx:522). 힐링 게임에서는 최악이다.
//    여기서는 modeRef 로 ready/play/coast/paused 를 전환하므로 휴식 화면 뒤에서도 우주가 흐른다.
// 2) **키 매핑이 e.code 다.** 엔진은 e.key 를 쓰는데(ArcadeGame.tsx:262-270) 한글 IME 가 켜져
//    있으면 e.key 가 "ㅈ" 이라 WASD 가 통째로 죽는다(엔진 이슈 #6).
// 3) **blur/visibilitychange 에서 입력을 비운다.** 엔진은 이 핸들러가 없어 키를 누른 채
//    포커스를 잃으면 keyup 이 유실되고 분사가 멈추지 않는다(엔진 이슈 #5).

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { joystickInput, sound, type Vec } from "joop-arcade-engine/core";

import {
  BakeQueue,
  HAZE_SPEC,
  NEBULA_SPECS,
  bakeEarth,
  bakeEmitter,
  bakeGalaxy,
  bakeMoon,
  bakeNebula,
} from "./bake";
import { QualityGovernor, makeBloomBuffers, resolveDpr, type BloomBuffers } from "./bloom";
import type { ActorAssets, Bloom } from "./draw-actors";
import {
  celestialScreenSize,
  emptyScene,
  lightDir,
  type Scene,
  type Viewport,
} from "./draw-space";
import { AuroraHud, GAUGE_C, breatheRing, pulseScore, readHudNodes, type HudNodes } from "./hud";
import { L } from "./labels";
import { DriftStart, RestScreen, type RestSummary } from "./overlays";
import { EYE_WARM, TONE, altKm, fuelColor, mmss } from "./palette";
import { drawFrame } from "./render";
import { AURORA_CONFIG, createWorld, resetWorld, seedInView, step, type WorldMode } from "./world";

const BEST_KEY = "joop-aurora:best";
const STICK_RATIO = 0.17; // 엔진 0.24 는 474px 폰에서 ~114px 라 엄지가 닿지 않는다
const COLLECT_GATE_MS = 90; // 자력으로 여러 개가 동시에 붙어도 소리가 기관총이 되지 않게

/** e.code 는 물리 키 위치라 한글 IME · Dvorak 상태와 무관하다. */
const KEYMAP: Record<string, Vec> = {
  KeyW: { x: 0, y: -1 },
  ArrowUp: { x: 0, y: -1 },
  KeyS: { x: 0, y: 1 },
  ArrowDown: { x: 0, y: 1 },
  KeyA: { x: -1, y: 0 },
  ArrowLeft: { x: -1, y: 0 },
  KeyD: { x: 1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

type Phase = "ready" | "playing" | "rest";

// 음소거 상태는 엔진 모듈(localStorage 백업)이 소유한 외부 상태다.
// useEffect 안에서 setState 로 끌어오면 마운트마다 연쇄 렌더가 생기므로
// useSyncExternalStore 로 구독한다. 서버 스냅샷은 false — 엔진도 SSR 에서 false 다.
const muteListeners = new Set<() => void>();
const subscribeMute = (cb: () => void) => {
  muteListeners.add(cb);
  return () => {
    muteListeners.delete(cb);
  };
};

export function AuroraGame() {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [phase, setPhase] = useState<Phase>("ready");
  const [summary, setSummary] = useState<RestSummary | null>(null);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const muted = useSyncExternalStore(
    subscribeMute,
    () => sound.isMuted(),
    () => false,
  );

  // 루프가 읽는 명령 큐 — setState 로 루프를 재시작하지 않기 위한 다리.
  const modeRef = useRef<WorldMode>("ready");
  const commandRef = useRef<"none" | "start" | "quit">("none");
  const quitTimer = useRef<number | null>(null);

  const onStart = useCallback(() => {
    commandRef.current = "start";
    setSummary(null);
    setPhase("playing");
  }, []);

  const onToggleMute = useCallback(() => {
    sound.setMuted(!sound.isMuted());
    muteListeners.forEach((cb) => cb());
  }, []);

  const onQuit = useCallback(() => {
    if (!confirmQuit) {
      // 모달 없이 오조작을 막는다 — 첫 탭은 라벨만 바꾸고 2.5초 뒤 되돌린다
      setConfirmQuit(true);
      if (quitTimer.current !== null) window.clearTimeout(quitTimer.current);
      quitTimer.current = window.setTimeout(() => setConfirmQuit(false), 2500);
      return;
    }
    setConfirmQuit(false);
    commandRef.current = "quit";
  }, [confirmQuit]);

  useEffect(() => {
    return () => {
      if (quitTimer.current !== null) window.clearTimeout(quitTimer.current);
    };
  }, []);

  // ── 메인 이펙트: 마운트 1회. deps 가 비어 있는 게 이 설계의 핵심이다.
  useEffect(() => {
    const box = boxRef.current;
    const canvas = canvasRef.current;
    if (!box || !canvas) return;
    const g = canvas.getContext("2d");
    if (!g) return;
    // HUD 노드는 여기서 한 번만 조회해 캐시한다(프레임마다 querySelector 하지 않는다).
    const hud: HudNodes | null = readHudNodes(box);

    // 모션 감수성은 마운트 시 1회가 아니라 구독한다 — OS 설정을 바꾸면 즉시 반영된다.
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const w = createWorld(mq.matches);
    const onMq = (e: MediaQueryListEvent) => {
      w.reduceMotion = e.matches;
    };
    mq.addEventListener("change", onMq);

    const gov = new QualityGovernor();
    const scene: Scene = emptyScene();
    const assets: ActorAssets = { motes: [null, null, null, null, null], eye: null };
    const queue = new BakeQueue();

    let cssW = 0;
    let cssH = 0;
    let dpr = 1;
    let bloomBuf: BloomBuffers | null = null;
    const vp: Viewport = { w: 1, h: 1, unit: 1 };

    const resize = () => {
      const rect = box.getBoundingClientRect();
      cssW = Math.max(1, Math.round(rect.width));
      cssH = Math.max(1, Math.round(rect.height));
      dpr = resolveDpr(cssW, cssH, gov.tier);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      vp.w = cssW;
      vp.h = cssH;
      vp.unit = Math.min(cssW, cssH);
      bloomBuf = makeBloomBuffers(canvas.width, canvas.height);
      queuePlanets();
    };

    // ── 베이킹. 성운 타일 3장을 한 프레임에 구우면 30~80ms 스톨이 나므로 프레임당 하나씩.
    for (let i = 0; i < TONE.length; i++) {
      assets.motes[i] = bakeEmitter(TONE[i], undefined, undefined, 32).cv;
    }
    assets.eye = bakeEmitter(EYE_WARM, "#c98f5e", 0.2, 32).cv;
    scene.starCool = bakeEmitter("#eef2ff", undefined, undefined, 24).cv;
    scene.starWarm = bakeEmitter("#fff0dc", "#8a6a5e", 0.12, 24).cv;

    queue.push(() => {
      scene.haze = bakeNebula(HAZE_SPEC);
    });
    NEBULA_SPECS.forEach((spec, i) => {
      queue.push(() => {
        scene.nebula[i] = bakeNebula(spec);
      });
    });
    for (let v = 0; v < 3; v++) {
      queue.push(() => {
        scene.galaxies[v] = bakeGalaxy(v);
      });
    }

    function queuePlanets() {
      const key = `${Math.round(vp.unit)}`;
      if (scene.planetKey === key) return;
      scene.planetKey = key;
      queue.push(() => {
        const d = celestialScreenSize("earth", vp.unit);
        scene.earth = bakeEarth(d, lightDir({ x: 0, y: 2.2 }));
      });
      queue.push(() => {
        const d = celestialScreenSize("moon", vp.unit);
        scene.moon = bakeMoon(d, lightDir({ x: 3.2, y: -1.3 }));
      });
    }

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(box);
    seedInView(w, vp.w / 2 / vp.unit, vp.h / 2 / vp.unit);

    // ── 입력
    const keys = new Set<string>();
    let stick: Bloom | null = null;
    let stickPointer = -1;

    const clearInput = () => {
      keys.clear();
      if (stick) stick.out = Math.max(stick.out, 0.001); // 뚝 끊지 않고 사라지는 페이즈로
      stickPointer = -1;
      sound.thrustStop();
    };

    const localXY = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const onDown = (e: PointerEvent) => {
      if (modeRef.current !== "play") return;
      const p = localXY(e);
      stick = { x: p.x, y: p.y, t: 0, out: 0, dx: 0, dy: 0 };
      stickPointer = e.pointerId;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // 캡처 불가(합성 이벤트 등)여도 조이스틱은 동작한다
      }
      e.preventDefault();
    };
    const onMove = (e: PointerEvent) => {
      if (!stick || e.pointerId !== stickPointer || stick.out > 0) return;
      const p = localXY(e);
      stick.dx = p.x - stick.x;
      stick.dy = p.y - stick.y;
    };
    const onUp = (e: PointerEvent) => {
      if (!stick || e.pointerId !== stickPointer) return;
      stick.out = 0.001;
      stickPointer = -1;
      sound.thrustStop();
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        // 이미 해제됐으면 무시
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return; // 브라우저 단축키 보존
      if (!KEYMAP[e.code]) return;
      keys.add(e.code);
      // 방향키만 스크롤을 막는다. WASD 까지 막으면 포커스된 버튼의 Space/Enter 가 죽는다.
      if (e.code.startsWith("Arrow")) e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.code);
    };

    let wasPlaying = false;
    const onVisibility = () => {
      if (document.hidden) {
        clearInput();
        wasPlaying = modeRef.current === "play";
        modeRef.current = "paused";
      } else if (modeRef.current === "paused") {
        last = performance.now(); // 복귀 시 dt 점프 방지
        modeRef.current = wasPlaying ? "play" : "ready";
      }
    };

    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", clearInput);
    document.addEventListener("visibilitychange", onVisibility);

    // ── HUD 캐시. 표시값이 바뀔 때만 DOM 에 쓴다(엔진은 매 프레임 무조건 쓴다).
    const prev = { spd: "", sc: "", tel: "", gauge: "" };
    let liveAt = 0;
    let lastCollectSound = 0;

    const endRun = () => {
      modeRef.current = "coast";
      clearInput();
      let best = w.collected;
      let newBest = false;
      // 엔진 이슈 #3 을 우리 쪽에서는 반복하지 않는다 — 스토리지 접근은 전부 try/catch.
      try {
        const prevBest = Number(localStorage.getItem(BEST_KEY) ?? 0);
        if (w.collected > prevBest) {
          newBest = w.collected > 0;
          localStorage.setItem(BEST_KEY, String(w.collected));
        } else {
          best = prevBest;
        }
      } catch {
        // 스토리지 차단 환경이면 기록 없이 진행한다
      }
      // sound.gameOver() 는 하강 스윕이라 이 게임의 정서와 맞지 않는다. 정적이 가장 힐링하다.
      setSummary({ collected: w.collected, elapsed: w.elapsed, best, newBest });
      setPhase("rest");
    };

    let running = true;
    let raf = 0;
    let last = performance.now();

    const frame = (now: number) => {
      if (!running) return;
      const frameStart = now;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      const t = now / 1000;

      // 시작 화면이 떠 있는 동안 무거운 타일이 자연스럽게 구워진다
      if (queue.pending > 0) queue.tick();

      // 명령 처리
      const cmd = commandRef.current;
      if (cmd === "start") {
        commandRef.current = "none";
        resetWorld(w, vp.w / 2 / vp.unit, vp.h / 2 / vp.unit);
        prev.spd = prev.sc = prev.tel = prev.gauge = "";
        modeRef.current = "play";
      } else if (cmd === "quit") {
        commandRef.current = "none";
        if (modeRef.current === "play") endRun();
      }

      const mode = modeRef.current;

      // ── 입력 → 분사
      let dir: Vec | null = null;
      let strength = 0;
      let rawRatio = 0;
      const ringR = vp.unit * STICK_RATIO;

      if (stick) {
        stick.t = Math.min(1, stick.t + dt / 0.18);
        if (stick.out > 0) {
          stick.out = Math.min(1, stick.out + dt / 0.32);
          if (stick.out >= 1) stick = null;
        }
      }
      if (stick && stick.out === 0 && mode === "play") {
        const js = joystickInput(stick.dx, stick.dy, ringR);
        dir = js.dir;
        strength = js.strength;
        // 물리는 엔진 계약(5단계 양자화)을 따르고, 링 시각화만 raw 비율을 쓴다.
        // 그래야 노브가 손가락을 정확히 따라가면서도 게임은 같은 게임으로 남는다.
        rawRatio = Math.min(1, Math.hypot(stick.dx, stick.dy) / ringR);
      } else if (keys.size > 0 && mode === "play") {
        let kx = 0;
        let ky = 0;
        for (const k of keys) {
          kx += KEYMAP[k].x;
          ky += KEYMAP[k].y;
        }
        const m = Math.hypot(kx, ky);
        if (m > 0) {
          dir = { x: kx / m, y: ky / m };
          strength = 1;
          rawRatio = 1;
        }
      }

      const thrusting = !!dir && strength > 0 && w.fuel > 0;
      if (thrusting) sound.thrust(strength);
      else sound.thrustStop();

      // ── 시뮬레이션
      const ev = step(w, dt, { dir, strength }, vp.w / 2 / vp.unit, vp.h / 2 / vp.unit, mode);

      if (ev.collected > 0) {
        if (now - lastCollectSound > COLLECT_GATE_MS) {
          lastCollectSound = now;
          sound.collect(w.eaten);
        }
        if (hud) {
          pulseScore(hud.scoreFx, w.reduceMotion);
          if (!w.reduceMotion) breatheRing(hud.breath);
        }
      }
      if (ev.fuelPicked) sound.fuelPickup();
      // 엔진은 25% 미만에서 1.2초마다 경고음을 반복한다. 여기서는 마일스톤 교차 시 1회씩만.
      if (ev.fuelMilestone !== null) sound.fuelWarn();
      if (ev.ended) endRun();

      // ── 그리기
      drawFrame(
        g,
        canvas,
        vp,
        scene,
        assets,
        w,
        { t, thrusting, strength: rawRatio, stick, stickRadius: ringR, dpr },
        gov.quality,
        bloomBuf,
      );

      // ── HUD 갱신. CSS 변수 2 + dashoffset 1 = 프레임당 DOM 쓰기 3회.
      const ratio = Math.max(0, Math.min(1, w.fuel / AURORA_CONFIG.fuel));
      if (hud) {
        const gauge = fuelColor(ratio);
        hud.root.style.setProperty("--fuel", ratio.toFixed(3));
        if (gauge !== prev.gauge) {
          hud.root.style.setProperty("--gauge", gauge);
          prev.gauge = gauge;
        }
        hud.arc.style.strokeDashoffset = String(GAUGE_C * (1 - ratio));

        const spd = Math.hypot(w.vel.x, w.vel.y).toFixed(1);
        if (spd !== prev.spd) {
          hud.speed.textContent = spd;
          prev.spd = spd;
        }
        const sc = String(w.collected).padStart(4, "0");
        if (sc !== prev.sc) {
          hud.score.textContent = sc;
          prev.sc = sc;
        }
        // 색만으로 경고하지 않는다(WCAG 1.4.1) — 위기 구간에서는 중앙 셀이 문구로 바뀐다.
        const tel =
          ratio < 0.2 && mode === "play"
            ? L.fuelLow
            : `T+${mmss(w.elapsed)} · ALT ${altKm(w.pos)} KM`;
        if (tel !== prev.tel) {
          hud.telem.textContent = tel;
          prev.tel = tel;
        }

        // 스크린리더 요약은 15초에 한 번만. 점수를 60fps 로 읽어주면 도배가 된다.
        if (now - liveAt > 15000 && mode === "play") {
          liveAt = now;
          hud.live.textContent = L.liveSummary(w.collected, Math.round(ratio * 100));
        }
      }

      // ── 품질 거버너
      if (gov.sample(performance.now() - frameStart)) resize();

      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      mq.removeEventListener("change", onMq);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", clearInput);
      document.removeEventListener("visibilitychange", onVisibility);
      sound.thrustStop();
    };
    // 의도적으로 마운트 1회만 — deps 가 바뀌어 루프가 재생성되면 배경이 끊긴다.
    // (외부에서 오는 값은 전부 ref 로 다리를 놓았기 때문에 실제로 의존성이 없다.)
  }, []);

  return (
    <main
      ref={boxRef}
      className="relative h-dvh w-full select-none overflow-hidden overscroll-none bg-[linear-gradient(180deg,#f6f1ff_0%,#eaf0ff_45%,#dceafc_100%)]"
    >
      <canvas
        ref={canvasRef}
        aria-hidden
        className="absolute inset-0 block h-full w-full touch-none"
      />

      <AuroraHud
        muted={muted}
        quitLabel={confirmQuit ? L.quitConfirm : L.quit}
        onToggleMute={onToggleMute}
        onQuit={onQuit}
      />

      {phase === "ready" && <DriftStart onStart={onStart} />}
      {phase === "rest" && summary && <RestScreen summary={summary} onRetry={onStart} />}
    </main>
  );
}
