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

const CFG: ArcadeConfig = { 
  ...DEFAULT_ARCADE_CONFIG,
  thrust: 0.1,    // Slower acceleration
  friction: 0.96, // More friction (stops faster)
};
const SHIP_R = 0.04;
const RING_RADIUS = 60;

const randomPos = (center: Vec, minRadius = 0.2, maxRadius = 1.5): Vec => {
  const angle = Math.random() * Math.PI * 2;
  const dist = minRadius + Math.random() * (maxRadius - minRadius);
  return {
    x: center.x + Math.cos(angle) * dist,
    y: center.y + Math.sin(angle) * dist,
  };
};

type Particle = {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
};

const JoopsRobot = ({ isThrusting }: { isThrusting: boolean }) => (
  <svg viewBox="0 0 100 100" className="w-full h-full drop-shadow-[0_0_20px_rgba(34,211,238,0.9)]">
    <defs>
      <linearGradient id="bodyGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#f8fafc" />
        <stop offset="100%" stopColor="#94a3b8" />
      </linearGradient>
      <linearGradient id="visorGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#0891b2" />
        <stop offset="100%" stopColor="#020617" />
      </linearGradient>
    </defs>
    {/* Body */}
    <rect x="25" y="15" width="50" height="65" rx="25" fill="url(#bodyGrad)" stroke="#38bdf8" strokeWidth="2" />
    {/* Arms */}
    <path d="M 25 45 Q 10 50 15 65" fill="none" stroke="#64748b" strokeWidth="6" strokeLinecap="round" />
    <path d="M 75 45 Q 90 50 85 65" fill="none" stroke="#64748b" strokeWidth="6" strokeLinecap="round" />
    {/* Visor */}
    <rect x="32" y="30" width="36" height="16" rx="8" fill="url(#visorGrad)" stroke="#22d3ee" strokeWidth="1.5" />
    {/* Eyes */}
    <circle cx="42" cy="38" r="3" fill="#67e8f9" className="animate-pulse" />
    <circle cx="58" cy="38" r="3" fill="#67e8f9" className="animate-pulse" />
    {/* Thruster Fire */}
    {isThrusting && (
      <path d="M 35 80 L 50 105 L 65 80 Z" fill="#22d3ee" className="animate-pulse" opacity="0.9" />
    )}
  </svg>
);

const SatelliteSvg = () => (
  <svg viewBox="0 0 100 100" className="w-full h-full drop-shadow-[0_0_20px_rgba(168,85,247,0.9)]">
    <defs>
      <linearGradient id="satGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#c084fc" />
        <stop offset="100%" stopColor="#4c1d95" />
      </linearGradient>
    </defs>
    {/* Solar Panels */}
    <rect x="10" y="35" width="30" height="30" fill="#475569" stroke="#94a3b8" strokeWidth="1" rx="4" />
    <rect x="60" y="35" width="30" height="30" fill="#475569" stroke="#94a3b8" strokeWidth="1" rx="4" />
    {/* Core */}
    <rect x="40" y="25" width="20" height="50" fill="url(#satGrad)" stroke="#d8b4fe" strokeWidth="2" rx="10" />
    {/* Antenna */}
    <path d="M 50 25 L 50 10" stroke="#94a3b8" strokeWidth="3" />
    <circle cx="50" cy="8" r="3" fill="#f472b6" className="animate-ping" />
  </svg>
);

const FuelSvg = () => (
  <svg viewBox="0 0 100 100" className="w-full h-full drop-shadow-[0_0_20px_rgba(52,211,153,0.9)]">
    <defs>
      <linearGradient id="fuelGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#34d399" />
        <stop offset="100%" stopColor="#065f46" />
      </linearGradient>
    </defs>
    <rect x="30" y="20" width="40" height="60" rx="8" fill="url(#fuelGrad)" stroke="#10b981" strokeWidth="2" />
    <rect x="40" y="10" width="20" height="10" rx="3" fill="#94a3b8" />
    <path d="M 45 40 L 55 40 M 45 50 L 55 50 M 45 60 L 55 60" stroke="#022c22" strokeWidth="3" strokeLinecap="round" />
  </svg>
);

const BackgroundPlanet = ({ cam }: { cam: Vec }) => (
  <div 
    className="absolute top-1/4 left-1/4 opacity-90 pointer-events-none" 
    style={{ 
      width: '120vmax', 
      height: '120vmax',
      transform: `translate(${-cam.x * 100 - 50}%, ${-cam.y * 100 - 50}%)`
    }}
  >
    <svg viewBox="0 0 1000 1000" className="w-full h-full">
      <defs>
        <radialGradient id="planetGrad" cx="30%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="40%" stopColor="#1e3a8a" />
          <stop offset="80%" stopColor="#0f172a" />
          <stop offset="100%" stopColor="#020617" />
        </radialGradient>
        <radialGradient id="atmosphere" cx="50%" cy="50%" r="50%">
          <stop offset="85%" stopColor="transparent" />
          <stop offset="98%" stopColor="rgba(56, 189, 248, 0.5)" />
          <stop offset="100%" stopColor="transparent" />
        </radialGradient>
        <filter id="noise">
          <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="3" result="noise" />
          <feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 0.25 0" in="noise" result="coloredNoise" />
          <feComposite operator="in" in="coloredNoise" in2="SourceGraphic" result="texture" />
          <feBlend mode="multiply" in="texture" in2="SourceGraphic" />
        </filter>
      </defs>
      
      {/* Atmosphere Glow */}
      <circle cx="500" cy="500" r="430" fill="url(#atmosphere)" filter="blur(10px)" />
      
      {/* Planet Body with Crater Texture */}
      <circle cx="500" cy="500" r="400" fill="url(#planetGrad)" filter="url(#noise)" />
      
      {/* Shadow (Eclipse effect) */}
      <path d="M 100 500 A 400 400 0 0 0 900 500 A 400 250 0 0 1 100 500 Z" fill="rgba(0,0,0,0.7)" filter="blur(25px)" />
    </svg>
  </div>
);


export function BeautifulGame() {
  const posRef = useRef<Vec>({ x: 0, y: 0 });
  const velRef = useRef<Vec>({ x: 0, y: 0 });
  const fuelRef = useRef(CFG.fuel);
  const keysRef = useRef(new Set<string>());
  
  // Multiple items for space debris
  const itemsRef = useRef<{ id: number, item: ArcadeItem; pos: Vec }[]>([]);
  const itemIdRef = useRef(0);
  
  if (itemsRef.current.length === 0) {
    for (let i = 0; i < 40; i++) {
      itemsRef.current.push({
        id: ++itemIdRef.current,
        item: pickArcadeItem(CFG, Math.random(), Math.random()),
        pos: randomPos({ x: 0, y: 0 }, 0.2, 2.5),
      });
    }
  }
  
  const particlesRef = useRef<Particle[]>([]);
  const particleIdRef = useRef(0);
  
  const rotRef = useRef(0);

  const [view, setView] = useState({
    pos: { x: 0, y: 0 },
    fuel: CFG.fuel,
    score: 0,
    items: [] as { id: number, item: ArcadeItem; pos: Vec }[],
    particles: [] as Particle[],
    isThrusting: false,
    knob: { x: 0, y: 0 },
    ring: 0,
    rot: 0,
  });
  
  const scoreRef = useRef(0);
  const joyRef = useRef({ dir: null as Vec | null, strength: 0, ring: 0 });
  const padRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  // Screen mapping logic to keep an invisible square playing field
  const [screen, setScreen] = useState({ size: 800, offsetX: 0, offsetY: 0 });

  useEffect(() => {
    const handleResize = () => {
      const s = Math.min(window.innerWidth, window.innerHeight);
      setScreen({
        size: s,
        offsetX: (window.innerWidth - s) / 2,
        offsetY: (window.innerHeight - s) / 2,
      });
    };
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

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
      velRef.current = applyThrust(velRef.current, dir, strength, dt, { ...CFG, thrust: 0.1, friction: 0.95 }, fuelRef.current);
      const isThrusting = strength > 0 && fuelRef.current > 0;
      if (isThrusting) {
        fuelRef.current = Math.max(0, fuelRef.current - CFG.fuelBurn * strength * dt);
      }

      if (Math.hypot(velRef.current.x, velRef.current.y) > 0.005) {
        rotRef.current = Math.atan2(velRef.current.y, velRef.current.x) * (180 / Math.PI) + 90;
      }

      posRef.current = {
        x: posRef.current.x + velRef.current.x * dt,
        y: posRef.current.y + velRef.current.y * dt,
      };

      itemsRef.current = itemsRef.current.filter(i => {
        if (collides(posRef.current, SHIP_R, i.pos, i.item.size / 2)) {
          if (i.item.kind === "fuel") {
            fuelRef.current = Math.min(CFG.fuel, fuelRef.current + i.item.value);
          } else {
            scoreRef.current += i.item.value;
          }
          
          for (let p = 0; p < 15; p++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = Math.random() * 0.4 + 0.1;
            particlesRef.current.push({
              id: ++particleIdRef.current,
              x: i.pos.x,
              y: i.pos.y,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed,
              life: 0,
              maxLife: 0.3 + Math.random() * 0.3,
            });
          }
          return false;
        }
        if (Math.hypot(posRef.current.x - i.pos.x, posRef.current.y - i.pos.y) > 4) {
          return false;
        }
        return true;
      });

      while (itemsRef.current.length < 30) {
        itemsRef.current.push({
          id: ++itemIdRef.current,
          item: pickArcadeItem(CFG, Math.random(), Math.random()),
          pos: randomPos(posRef.current, 1.5, 2.5),
        });
      }

      particlesRef.current = particlesRef.current
        .map(p => {
          let pdx = posRef.current.x - p.x;
          let pdy = posRef.current.y - p.y;
          const dist = Math.hypot(pdx, pdy) || 1;
          p.vx += (pdx / dist) * 3.0 * dt; 
          p.vy += (pdy / dist) * 3.0 * dt;
          
          p.x = p.x + p.vx * dt;
          p.y = p.y + p.vy * dt;
          p.life += dt;
          return p;
        })
        .filter(p => {
          let pdx = posRef.current.x - p.x;
          let pdy = posRef.current.y - p.y;
          return p.life < p.maxLife && Math.hypot(pdx, pdy) > 0.05;
        });

      setView(prev => ({
        ...prev,
        pos: posRef.current,
        fuel: fuelRef.current,
        score: scoreRef.current,
        items: [...itemsRef.current],
        particles: [...particlesRef.current],
        isThrusting,
        rot: rotRef.current,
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

  const bgShift1 = { x: -view.pos.x * 200, y: -view.pos.y * 200 };
  
  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#030612] font-sans text-neutral-100 selection:bg-cyan-500/30">
      {/* Background Layer 1: Stars */}
      <div 
        className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0MDAiIGhlaWdodD0iNDAwIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSJub25lIi8+PGNpcmNsZSBjeD0iNTAiIGN5PSI1MCIgcj0iMSIgZmlsbD0iI2ZmZiIgb3BhY2l0eT0iMC44Ii8+PGNpcmNsZSBjeD0iMTgwIiBjeT0iMTIwIiByPSIxIiBmaWxsPSIjZmZmIiBvcGFjaXR5PSIwLjUiLz48Y2lyY2xlIGN4PSIyNTAiIGN5PSIzMTAiIHI9IjAuNSIgZmlsbD0iI2ZmZiIgb3BhY2l0eT0iMC42Ii8+PGNpcmNsZSBjeD0iMzYwIiBjeT0iMjAwIiByPSIxLjUiIGZpbGw9IiNmZmYiIG9wYWNpdHk9IjAuNCIvPjwvc3ZnPg==')] opacity-60"
        style={{ backgroundPosition: `${bgShift1.x}px ${bgShift1.y}px` }}
      />
      
      {/* Background Layer 2: 3D Detailed Planet */}
      <BackgroundPlanet cam={view.pos} />

      {/* Infinite Universe mapped to Screen Center */}
      <div className="absolute inset-0 pointer-events-none">
        
        {/* Items (Space Debris) */}
        {view.items.map(i => (
          <div
            key={i.id}
            className="absolute w-12 h-12 -ml-6 -mt-6"
            style={{
              left: `${screen.offsetX + (0.5 + i.pos.x - view.pos.x) * screen.size}px`,
              top: `${screen.offsetY + (0.5 + i.pos.y - view.pos.y) * screen.size}px`,
            }}
          >
            {i.item.kind === 'fuel' ? <FuelSvg /> : <SatelliteSvg />}
          </div>
        ))}

        {/* Player Ship (Joops Robot) - ALWAYS IN CENTER */}
        <div
          className="absolute w-14 h-14 -ml-7 -mt-7 flex items-center justify-center transition-transform duration-75"
          style={{
            left: `${screen.offsetX + 0.5 * screen.size}px`,
            top: `${screen.offsetY + 0.5 * screen.size}px`,
            transform: `rotate(${view.rot}deg)`,
          }}
        >
          <JoopsRobot isThrusting={view.isThrusting} />
        </div>

        {/* Particle Effects */}
        {view.particles.map(p => (
          <div
            key={p.id}
            className="absolute w-3 h-3 -ml-1.5 -mt-1.5 rounded-full bg-fuchsia-300 shadow-[0_0_15px_4px_rgba(232,121,249,0.9)]"
            style={{
              left: `${screen.offsetX + (0.5 + p.x - view.pos.x) * screen.size}px`,
              top: `${screen.offsetY + (0.5 + p.y - view.pos.y) * screen.size}px`,
              opacity: 1 - (p.life / p.maxLife),
              transform: `scale(${1.5 - (p.life / p.maxLife)})`
            }}
          />
        ))}
      </div>

      {/* Game Over / Refill Overlay */}
      {view.fuel <= 0 && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#02040a]/80 backdrop-blur-md pointer-events-auto transition-all">
          <h2 className="text-5xl font-light tracking-widest text-cyan-50 mb-8 drop-shadow-[0_0_20px_rgba(34,211,238,0.6)]">
            SYSTEM FAILURE
          </h2>
          <p className="text-cyan-300/60 tracking-[0.2em] mb-12 text-sm">NO FUEL REMAINING</p>
          <button
            onClick={() => {
              fuelRef.current = CFG.fuel;
              scoreRef.current = 0;
              posRef.current = { x: 0, y: 0 };
              velRef.current = { x: 0, y: 0 };
              rotRef.current = 0;
              
              itemsRef.current = [];
              itemIdRef.current = 0;
              for (let i = 0; i < 40; i++) {
                itemsRef.current.push({
                  id: ++itemIdRef.current,
                  item: pickArcadeItem(CFG, Math.random(), Math.random()),
                  pos: randomPos({ x: 0, y: 0 }, 0.2, 2.5),
                });
              }

              particlesRef.current = [];
              setView(prev => ({ 
                ...prev, 
                fuel: CFG.fuel,
                score: 0,
                pos: posRef.current,
                items: [...itemsRef.current],
                particles: [],
                rot: 0
              }));
            }}
            className="px-10 py-4 rounded-full border border-cyan-400/50 bg-cyan-900/40 text-cyan-50 hover:bg-cyan-800/60 hover:border-cyan-300 hover:shadow-[0_0_30px_rgba(34,211,238,0.5)] transition-all tracking-[0.3em] text-sm"
          >
            REBOOT SYSTEM
          </button>
        </div>
      )}

      {/* UI Overlay */}
      <div className="absolute inset-0 pointer-events-none">
        
        {/* Score & Fuel */}
        <div className="absolute top-8 right-8 flex flex-col items-end gap-1 text-right pointer-events-auto">
          <div className="text-[10px] font-bold tracking-[0.4em] text-white/50 uppercase">
            Score
          </div>
          <div className="text-6xl font-light tabular-nums text-white drop-shadow-[0_0_15px_rgba(255,255,255,0.4)]">
            {view.score.toString().padStart(4, '0')}
          </div>
          
          <div className="mt-4 flex items-center gap-4 bg-black/20 p-2 pr-4 pl-5 rounded-full backdrop-blur-md border border-white/10">
            <span className="text-[9px] font-bold tracking-[0.2em] text-cyan-300 uppercase">Fuel</span>
            <div className="h-1.5 w-32 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 to-blue-500 shadow-[0_0_15px_rgba(34,211,238,1)] transition-[width] duration-75"
                style={{ width: `${(view.fuel / CFG.fuel) * 100}%` }}
              />
            </div>
          </div>
        </div>

        {/* Back Link */}
        <Link 
          href="/"
          className="absolute top-8 left-8 flex items-center gap-3 rounded-full bg-white/5 border border-white/10 px-5 py-2.5 text-xs tracking-[0.1em] text-white/70 backdrop-blur-xl transition-all hover:bg-white/10 hover:text-white pointer-events-auto"
        >
          <svg className="w-4 h-4 opacity-70" fill="none" stroke="currentColor" viewBox="0 0 24 24">
             <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          MAP
        </Link>

        {/* Virtual Joystick */}
        <div className="absolute bottom-12 left-12 pointer-events-auto touch-none">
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
            className="relative h-36 w-36 shrink-0 select-none rounded-full border border-white/10 bg-black/20 backdrop-blur-lg shadow-[inset_0_0_30px_rgba(255,255,255,0.05)]"
          >
            {[1, 2, 3, 4, 5].map((r) => (
              <span
                key={r}
                className={`pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border transition-all duration-300 ${
                  view.ring >= r ? "border-cyan-400/80 shadow-[0_0_15px_rgba(34,211,238,0.4)] scale-105" : "border-white/5"
                }`}
                style={{ width: (RING_RADIUS * 2 * r) / 5, height: (RING_RADIUS * 2 * r) / 5 }}
              />
            ))}
            <span
              className="pointer-events-none absolute left-1/2 top-1/2 h-12 w-12 rounded-full bg-gradient-to-br from-cyan-300 to-blue-600 shadow-[0_0_20px_rgba(34,211,238,0.7)] flex items-center justify-center transition-transform duration-75"
              style={{ transform: `translate(calc(-50% + ${view.knob.x}px), calc(-50% + ${view.knob.y}px))` }}
            >
               <span className="w-8 h-8 rounded-full border border-white/50" />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
