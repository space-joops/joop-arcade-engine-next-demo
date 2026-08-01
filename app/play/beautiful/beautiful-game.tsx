"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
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

const CFG: ArcadeConfig = { ...DEFAULT_ARCADE_CONFIG };
const SHIP_R = 0.04;
const RING_RADIUS = 60;

const randomPos = (): Vec => ({
  x: 0.15 + Math.random() * 0.7,
  y: 0.15 + Math.random() * 0.7,
});
const wrap = (n: number) => ((n % 1) + 1) % 1;

type Particle = {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
};

export function BeautifulGame() {
  const posRef = useRef<Vec>({ x: 0.5, y: 0.5 });
  const velRef = useRef<Vec>({ x: 0, y: 0 });
  const fuelRef = useRef(CFG.fuel);
  const keysRef = useRef(new Set<string>());
  
  const itemRef = useRef<{ item: ArcadeItem; pos: Vec }>({
    item: pickArcadeItem(CFG, 1, 0),
    pos: { x: 0.25, y: 0.3 },
  });
  
  const particlesRef = useRef<Particle[]>([]);
  const particleIdRef = useRef(0);
  
  // 누적 카메라 변위 (패럴랙스 용)
  const camRef = useRef<Vec>({ x: 0, y: 0 });

  const [view, setView] = useState({
    pos: { x: 0.5, y: 0.5 },
    cam: { x: 0, y: 0 },
    fuel: CFG.fuel,
    score: 0,
    itemKind: "satellite",
    itemPos: { x: 0.25, y: 0.3 },
    particles: [] as Particle[],
    isThrusting: false,
    knob: { x: 0, y: 0 },
    ring: 0,
  });
  const scoreRef = useRef(0);
  const joyRef = useRef({ dir: null as Vec | null, strength: 0, ring: 0 });
  const padRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => keysRef.current.add(e.code);
    const onKeyUp = (e: KeyboardEvent) => keysRef.current.delete(e.code);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    
    let raf = 0;
    let last = performance.now();

    const tick = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;

      let dx = 0;
      let dy = 0;
      if (keysRef.current.has("ArrowUp") || keysRef.current.has("KeyW")) dy -= 1;
      if (keysRef.current.has("ArrowDown") || keysRef.current.has("KeyS")) dy += 1;
      if (keysRef.current.has("ArrowLeft") || keysRef.current.has("KeyA")) dx -= 1;
      if (keysRef.current.has("ArrowRight") || keysRef.current.has("KeyD")) dx += 1;

      let strength = 0;
      let dir: Vec | null = null;
      if (dx !== 0 || dy !== 0) {
        const len = Math.hypot(dx, dy);
        dir = { x: dx / len, y: dy / len };
        strength = 1;
      } else if (joyRef.current.strength > 0) {
        dir = joyRef.current.dir;
        strength = joyRef.current.strength;
      }

      velRef.current = applyThrust(velRef.current, dir, strength, dt, CFG, fuelRef.current);
      const isThrusting = strength > 0 && fuelRef.current > 0;
      if (isThrusting) {
        fuelRef.current = Math.max(0, fuelRef.current - CFG.fuelBurn * strength * dt);
      }

      const moveX = velRef.current.x * dt;
      const moveY = velRef.current.y * dt;

      posRef.current = {
        x: wrap(posRef.current.x + moveX),
        y: wrap(posRef.current.y + moveY),
      };
      
      camRef.current = {
        x: camRef.current.x + moveX,
        y: camRef.current.y + moveY,
      };

      const { item, pos: itemPos } = itemRef.current;
      if (collides(posRef.current, SHIP_R, itemPos, item.size / 2)) {
        if (item.kind === "fuel") {
          fuelRef.current = Math.min(CFG.fuel, fuelRef.current + item.value);
        } else {
          scoreRef.current += item.value;
        }
        
        // 파티클 생성 (수거 이펙트)
        for (let i = 0; i < 20; i++) {
          const angle = Math.random() * Math.PI * 2;
          const speed = Math.random() * 0.3 + 0.1;
          particlesRef.current.push({
            id: ++particleIdRef.current,
            x: itemPos.x,
            y: itemPos.y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            life: 0,
            maxLife: 0.4 + Math.random() * 0.4,
          });
        }

        itemRef.current = {
          item: pickArcadeItem(CFG, Math.random(), Math.random()),
          pos: randomPos(),
        };
      }

      // 파티클 업데이트 (기체 쪽으로 빨려들어감)
      particlesRef.current = particlesRef.current
        .map(p => {
          let pdx = posRef.current.x - p.x;
          let pdy = posRef.current.y - p.y;
          
          // 화면 경계를 넘어가는 경우 최단 거리 계산
          if (pdx > 0.5) pdx -= 1;
          if (pdx < -0.5) pdx += 1;
          if (pdy > 0.5) pdy -= 1;
          if (pdy < -0.5) pdy += 1;

          const dist = Math.hypot(pdx, pdy) || 1;
          
          p.vx += (pdx / dist) * 2.0 * dt; // 강한 인력
          p.vy += (pdy / dist) * 2.0 * dt;
          
          p.x = wrap(p.x + p.vx * dt);
          p.y = wrap(p.y + p.vy * dt);
          p.life += dt;
          return p;
        })
        .filter(p => p.life < p.maxLife && Math.hypot(posRef.current.x - p.x, posRef.current.y - p.y) > 0.03);

      setView(prev => ({
        ...prev,
        pos: posRef.current,
        cam: camRef.current,
        fuel: fuelRef.current,
        score: scoreRef.current,
        itemKind: itemRef.current.item.kind,
        itemPos: itemRef.current.pos,
        particles: [...particlesRef.current],
        isThrusting,
      }));
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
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
    setView(prev => ({ ...prev, knob: { x: dx * clamp, y: dy * clamp }, ring: joyRef.current.ring }));
  };

  const releaseJoy = () => {
    dragging.current = false;
    joyRef.current = { dir: null, strength: 0, ring: 0 };
    setView(prev => ({ ...prev, knob: { x: 0, y: 0 }, ring: 0 }));
  };

  // 패럴랙스 레이어 변위 (background-position용)
  const bgShift1 = { x: -view.cam.x * 200, y: -view.cam.y * 200 };
  const bgShift2 = { x: -view.cam.x * 500, y: -view.cam.y * 500 };
  
  return (
    <div className="relative w-screen h-screen flex items-center justify-center overflow-hidden bg-[#030612] font-sans text-neutral-100">
      {/* Layer 1: Stars Parallax */}
      <div 
        className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0MDAiIGhlaWdodD0iNDAwIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSJub25lIi8+PGNpcmNsZSBjeD0iNTAiIGN5PSI1MCIgcj0iMSIgZmlsbD0iI2ZmZiIgb3BhY2l0eT0iMC44Ii8+PGNpcmNsZSBjeD0iMTgwIiBjeT0iMTIwIiByPSIxIiBmaWxsPSIjZmZmIiBvcGFjaXR5PSIwLjUiLz48Y2lyY2xlIGN4PSIyNTAiIGN5PSIzMTAiIHI9IjAuNSIgZmlsbD0iI2ZmZiIgb3BhY2l0eT0iMC42Ii8+PGNpcmNsZSBjeD0iMzYwIiBjeT0iMjAwIiByPSIxLjUiIGZpbGw9IiNmZmYiIG9wYWNpdHk9IjAuNCIvPjwvc3ZnPg==')] opacity-70"
        style={{ backgroundPosition: `${bgShift1.x}px ${bgShift1.y}px` }}
      />
      {/* Layer 2: Nebula & Gas Clouds Parallax */}
      <div 
        className="absolute inset-0 opacity-50 mix-blend-screen pointer-events-none"
        style={{ 
          backgroundImage: 'radial-gradient(ellipse at 40% 30%, rgba(139, 92, 246, 0.4) 0%, transparent 40%), radial-gradient(ellipse at 70% 60%, rgba(14, 165, 233, 0.3) 0%, transparent 50%), radial-gradient(circle at 10% 80%, rgba(236, 72, 153, 0.2) 0%, transparent 40%)',
          backgroundSize: '800px 800px',
          backgroundPosition: `${bgShift2.x}px ${bgShift2.y}px`
        }}
      />

      {/* World Arena (Square to prevent physics visual distortion) */}
      <div 
        className="relative overflow-hidden border border-white/5 rounded-2xl shadow-[0_0_60px_rgba(0,0,0,0.5)] backdrop-blur-[2px]"
        style={{ width: 'min(100vw, 100vh)', height: 'min(100vw, 100vh)' }}
      >
        {/* Item */}
        <div
          className="absolute w-12 h-12 -ml-6 -mt-6 transition-transform duration-500 ease-out flex items-center justify-center"
          style={{
            left: `${view.itemPos.x * 100}%`,
            top: `${view.itemPos.y * 100}%`,
          }}
        >
          {view.itemKind === 'fuel' ? (
             <div className="w-6 h-6 rounded-md bg-gradient-to-tr from-emerald-400 to-teal-600 shadow-[inset_0_0_10px_rgba(255,255,255,0.7),_0_0_25px_rgba(52,211,153,0.7)] animate-pulse rotate-45" />
          ) : (
             <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 shadow-[inset_0_0_12px_rgba(255,255,255,0.8),_0_0_30px_rgba(168,85,247,0.8)] flex items-center justify-center">
                <div className="w-4 h-4 rounded-full bg-white/20 blur-[1px]" />
             </div>
          )}
        </div>

        {/* Player Ship */}
        <div
          className="absolute w-10 h-10 -ml-5 -mt-5 flex items-center justify-center"
          style={{
            left: `${view.pos.x * 100}%`,
            top: `${view.pos.y * 100}%`,
          }}
        >
          {/* Engine glow when thrusting */}
          {view.isThrusting && (
            <div className="absolute inset-[-10px] rounded-full bg-cyan-400/30 blur-md animate-pulse" />
          )}
          {/* Main ship body */}
          <div 
            className="w-full h-full rounded-full border border-white/50 backdrop-blur-md"
            style={{
              background: 'radial-gradient(circle at 35% 35%, rgba(255,255,255,0.9) 0%, rgba(6,182,212,0.8) 50%, rgba(8,145,178,0.9) 100%)',
              boxShadow: 'inset -4px -4px 10px rgba(0,0,0,0.5), 0 0 35px 8px rgba(34,211,238,0.7)'
            }}
          />
        </div>

        {/* Particle Effects */}
        {view.particles.map(p => (
          <div
            key={p.id}
            className="absolute w-2 h-2 -ml-1 -mt-1 rounded-full bg-fuchsia-300 shadow-[0_0_12px_3px_rgba(232,121,249,0.9)]"
            style={{
              left: `${p.x * 100}%`,
              top: `${p.y * 100}%`,
              opacity: 1 - (p.life / p.maxLife),
              transform: `scale(${1.5 - (p.life / p.maxLife)})`
            }}
          />
        ))}
      </div>

      {/* Game Over / Refill Overlay */}
      {view.fuel <= 0 && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm pointer-events-auto transition-all">
          <h2 className="text-4xl font-light tracking-widest text-white mb-6 drop-shadow-[0_0_15px_rgba(255,255,255,0.5)]">
            OUT OF FUEL
          </h2>
          <button
            onClick={() => {
              fuelRef.current = CFG.fuel;
              scoreRef.current = 0;
              posRef.current = { x: 0.5, y: 0.5 };
              velRef.current = { x: 0, y: 0 };
              camRef.current = { x: 0, y: 0 };
              itemRef.current = {
                item: pickArcadeItem(CFG, 1, 0),
                pos: { x: 0.25, y: 0.3 },
              };
              particlesRef.current = [];
              setView(prev => ({ 
                ...prev, 
                fuel: CFG.fuel,
                score: 0,
                pos: posRef.current,
                cam: camRef.current,
                itemKind: itemRef.current.item.kind,
                itemPos: itemRef.current.pos,
                particles: []
              }));
            }}
            className="px-8 py-3 rounded-full border border-cyan-400/50 bg-cyan-900/30 text-cyan-100 hover:bg-cyan-800/50 hover:border-cyan-300 hover:shadow-[0_0_20px_rgba(34,211,238,0.4)] transition-all tracking-wider text-sm"
          >
            REFILL & RESTART
          </button>
        </div>
      )}

      {/* UI Overlay */}
      <div className="absolute inset-0 pointer-events-none">
        
        {/* Minimal Score & Fuel */}
        <div className="absolute bottom-10 right-10 flex flex-col items-end gap-1 text-right pointer-events-auto">
          <div className="text-[10px] font-bold tracking-[0.3em] text-white/40 uppercase">
            Score
          </div>
          <div className="text-6xl font-extralight tabular-nums text-white/90 drop-shadow-[0_0_20px_rgba(255,255,255,0.3)]">
            {view.score.toString().padStart(4, '0')}
          </div>
          
          <div className="mt-6 flex items-center gap-4">
            <span className="text-[10px] font-bold tracking-[0.2em] text-white/40 uppercase">Fuel</span>
            <div className="h-1 w-40 overflow-hidden rounded-full bg-white/10 backdrop-blur-md">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 to-blue-500 shadow-[0_0_10px_rgba(34,211,238,0.8)] transition-[width] duration-75"
                style={{ width: `${(view.fuel / CFG.fuel) * 100}%` }}
              />
            </div>
          </div>
        </div>

        {/* Minimal Navigation */}
        <Link 
          href="/"
          className="absolute top-8 left-8 flex items-center gap-3 rounded-full bg-white/5 border border-white/10 px-5 py-2.5 text-xs tracking-wider text-white/70 backdrop-blur-xl transition-all hover:bg-white/10 hover:text-white pointer-events-auto"
        >
          <svg className="w-4 h-4 opacity-70" fill="none" stroke="currentColor" viewBox="0 0 24 24">
             <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          우주 지도
        </Link>

        {/* Virtual Joystick */}
        <div className="absolute bottom-10 left-10 pointer-events-auto touch-none">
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
            className="relative h-32 w-32 shrink-0 select-none rounded-full border border-white/10 bg-white/5 backdrop-blur-md shadow-[inset_0_0_20px_rgba(255,255,255,0.05)]"
          >
            {[1, 2, 3, 4, 5].map((r) => (
              <span
                key={r}
                className={`pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border transition-colors duration-200 ${
                  view.ring >= r ? "border-cyan-400/60 shadow-[0_0_10px_rgba(34,211,238,0.3)]" : "border-white/5"
                }`}
                style={{ width: (RING_RADIUS * 2 * r) / 5, height: (RING_RADIUS * 2 * r) / 5 }}
              />
            ))}
            <span
              className="pointer-events-none absolute left-1/2 top-1/2 h-10 w-10 rounded-full bg-gradient-to-br from-cyan-300 to-blue-500 shadow-[0_0_15px_rgba(34,211,238,0.6)]"
              style={{ transform: `translate(calc(-50% + ${view.knob.x}px), calc(-50% + ${view.knob.y}px))` }}
            >
               <span className="absolute inset-1 rounded-full border border-white/40" />
            </span>
          </div>
          <div className="mt-4 text-center text-[10px] tracking-widest text-white/30 uppercase">
            WASD / Touch to move
          </div>
        </div>
      </div>
    </div>
  );
}
