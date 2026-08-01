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

// Restore original physics for fluid, satisfying gliding
const CFG: ArcadeConfig = { 
  ...DEFAULT_ARCADE_CONFIG,
};
const SHIP_R = 0.04;
const RING_RADIUS = 60;

const randomPos = (center: Vec, minRadius = 0.4, maxRadius = 1.5): Vec => {
  const angle = Math.random() * Math.PI * 2;
  const dist = minRadius + Math.random() * (maxRadius - minRadius);
  return {
    x: center.x + Math.cos(angle) * dist,
    y: center.y + Math.sin(angle) * dist,
  };
};

const lerp = (start: number, end: number, t: number) => start + (end - start) * t;

type Particle = {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  type: 'trail' | 'sparkle';
};

type Ripple = {
  id: number;
  x: number;
  y: number;
  life: number;
  maxLife: number;
  color: string;
};

// CUTE, HEALING SVGs
const JoopsPod = ({ isThrusting }: { isThrusting: boolean }) => (
  <svg viewBox="0 0 100 100" className="w-full h-full drop-shadow-[0_0_20px_rgba(255,255,255,0.7)]">
    {/* Soft glowing aura */}
    <circle cx="50" cy="50" r="48" fill="url(#auraGrad)" />
    {/* Main body: cute round capsule */}
    <rect x="20" y="25" width="60" height="50" rx="25" fill="#ffffff" />
    <rect x="25" y="30" width="50" height="40" rx="20" fill="#f1f5f9" />
    {/* Visor */}
    <rect x="35" y="35" width="45" height="24" rx="12" fill="#0f172a" />
    {/* Cute Eye */}
    <circle cx="50" cy="47" r="7" fill="#38bdf8" className="animate-pulse" />
    <circle cx="53" cy="44" r="2.5" fill="#ffffff" />
    <defs>
      <radialGradient id="auraGrad">
        <stop offset="0%" stopColor="rgba(255,255,255,0.4)" />
        <stop offset="100%" stopColor="transparent" />
      </radialGradient>
    </defs>
  </svg>
);

const StarCrystal = () => (
  <svg viewBox="0 0 100 100" className="w-full h-full drop-shadow-[0_0_15px_rgba(250,204,21,0.8)] animate-[pulse_2s_ease-in-out_infinite]">
    <path d="M50 5 L60 40 L95 50 L60 60 L50 95 L40 60 L5 50 L40 40 Z" fill="#fde047" />
    <path d="M50 20 L55 45 L80 50 L55 55 L50 80 L45 55 L20 50 L45 45 Z" fill="#fef08a" />
    <circle cx="50" cy="50" r="8" fill="#ffffff" />
  </svg>
);

const EnergyDrop = () => (
  <svg viewBox="0 0 100 100" className="w-full h-full drop-shadow-[0_0_20px_rgba(52,211,153,0.9)] animate-[bounce_3s_ease-in-out_infinite]">
    <path d="M50 15 C75 50, 85 75, 50 95 C15 75, 25 50, 50 15 Z" fill="#34d399" />
    <path d="M50 30 C65 55, 70 70, 50 85 C30 70, 35 55, 50 30 Z" fill="#6ee7b7" />
    <circle cx="45" cy="65" r="6" fill="#ffffff" opacity="0.8" />
  </svg>
);

export function BeautifulGame() {
  const posRef = useRef<Vec>({ x: 0, y: 0 });
  const velRef = useRef<Vec>({ x: 0, y: 0 });
  const fuelRef = useRef(CFG.fuel);
  const keysRef = useRef(new Set<string>());
  
  const itemsRef = useRef<{ id: number, item: ArcadeItem; pos: Vec }[]>([]);
  const itemIdRef = useRef(0);
  
  if (itemsRef.current.length === 0) {
    for (let i = 0; i < 30; i++) {
      itemsRef.current.push({
        id: ++itemIdRef.current,
        item: pickArcadeItem(CFG, Math.random(), Math.random()),
        pos: randomPos({ x: 0, y: 0 }, 0.3, 2.0),
      });
    }
  }
  
  const particlesRef = useRef<Particle[]>([]);
  const ripplesRef = useRef<Ripple[]>([]);
  const fxIdRef = useRef(0);
  
  const camRef = useRef<Vec>({ x: 0, y: 0 });
  const rotRef = useRef(0);

  const [view, setView] = useState({
    pos: { x: 0, y: 0 },
    cam: { x: 0, y: 0 },
    fuel: CFG.fuel,
    score: 0,
    items: [] as { id: number, item: ArcadeItem; pos: Vec }[],
    particles: [] as Particle[],
    ripples: [] as Ripple[],
    isThrusting: false,
    knob: { x: 0, y: 0 },
    ring: 0,
    rot: 0,
  });
  
  const scoreRef = useRef(0);
  const joyRef = useRef({ dir: null as Vec | null, strength: 0, ring: 0 });
  const padRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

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

      // SOFT FOLLOW CAMERA
      camRef.current = {
        x: lerp(camRef.current.x, posRef.current.x, dt * 2.5),
        y: lerp(camRef.current.y, posRef.current.y, dt * 2.5),
      };

      // Trail particles
      if (isThrusting) {
        // Spawn trailing stardust
        particlesRef.current.push({
          id: ++fxIdRef.current,
          x: posRef.current.x - Math.cos((rotRef.current - 90) * Math.PI / 180) * 0.05,
          y: posRef.current.y - Math.sin((rotRef.current - 90) * Math.PI / 180) * 0.05,
          vx: -velRef.current.x * 0.1 + (Math.random() - 0.5) * 0.2,
          vy: -velRef.current.y * 0.1 + (Math.random() - 0.5) * 0.2,
          life: 0,
          maxLife: 1.0 + Math.random() * 0.5,
          type: 'trail'
        });
      }

      itemsRef.current = itemsRef.current.filter(i => {
        if (collides(posRef.current, SHIP_R, i.pos, i.item.size / 2)) {
          let color = "#fde047";
          if (i.item.kind === "fuel") {
            fuelRef.current = Math.min(CFG.fuel, fuelRef.current + i.item.value);
            color = "#34d399";
          } else {
            scoreRef.current += i.item.value;
          }
          
          // Collection Ripple
          ripplesRef.current.push({
            id: ++fxIdRef.current,
            x: i.pos.x,
            y: i.pos.y,
            life: 0,
            maxLife: 0.6,
            color
          });

          // Collection Sparkles
          for (let p = 0; p < 8; p++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = Math.random() * 0.3 + 0.1;
            particlesRef.current.push({
              id: ++fxIdRef.current,
              x: i.pos.x,
              y: i.pos.y,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed,
              life: 0,
              maxLife: 0.5 + Math.random() * 0.5,
              type: 'sparkle'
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
          pos: randomPos(posRef.current, 1.5, 3.0),
        });
      }

      particlesRef.current = particlesRef.current
        .map(p => {
          p.x = p.x + p.vx * dt;
          p.y = p.y + p.vy * dt;
          p.life += dt;
          return p;
        })
        .filter(p => p.life < p.maxLife);

      ripplesRef.current = ripplesRef.current
        .map(r => {
          r.life += dt;
          return r;
        })
        .filter(r => r.life < r.maxLife);

      setView(prev => ({
        ...prev,
        pos: posRef.current,
        cam: camRef.current,
        fuel: fuelRef.current,
        score: scoreRef.current,
        items: [...itemsRef.current],
        particles: [...particlesRef.current],
        ripples: [...ripplesRef.current],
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
  
  return (
    <div className="relative w-screen h-screen overflow-hidden font-sans text-neutral-100 selection:bg-indigo-500/30">
      {/* Healing Deep Space Background */}
      <div className="absolute inset-0 bg-gradient-to-br from-[#0b0c10] via-[#1f2833] to-[#020617]" />
      
      {/* Soft Aurora / Nebula Clouds */}
      <div 
        className="absolute inset-[-50%] opacity-40 mix-blend-screen pointer-events-none animate-[spin_120s_linear_infinite]"
        style={{ 
          backgroundImage: 'radial-gradient(circle at 40% 30%, rgba(139, 92, 246, 0.4) 0%, transparent 50%), radial-gradient(circle at 70% 60%, rgba(56, 189, 248, 0.3) 0%, transparent 60%)',
          transformOrigin: 'center center'
        }}
      />
      <div 
        className="absolute inset-[-50%] opacity-30 mix-blend-screen pointer-events-none animate-[spin_90s_linear_infinite_reverse]"
        style={{ 
          backgroundImage: 'radial-gradient(circle at 20% 80%, rgba(236, 72, 153, 0.3) 0%, transparent 50%), radial-gradient(circle at 80% 20%, rgba(16, 185, 129, 0.2) 0%, transparent 60%)',
          transformOrigin: 'center center'
        }}
      />

      {/* Infinite Universe mapped to Soft Camera */}
      <div className="absolute inset-0 pointer-events-none">
        
        {/* Soft Background Grid (Optional, subtle movement reference) */}
        <div 
          className="absolute inset-[-100%] opacity-10"
          style={{
            backgroundImage: 'radial-gradient(rgba(255,255,255,0.3) 1px, transparent 1px)',
            backgroundSize: '100px 100px',
            transform: `translate(${-view.cam.x * screen.size}px, ${-view.cam.y * screen.size}px)`
          }}
        />

        {/* Collection Ripples */}
        {view.ripples.map(r => (
          <div
            key={r.id}
            className="absolute -ml-10 -mt-10 rounded-full border-2"
            style={{
              width: '80px',
              height: '80px',
              left: `${screen.offsetX + (0.5 + r.x - view.cam.x) * screen.size}px`,
              top: `${screen.offsetY + (0.5 + r.y - view.cam.y) * screen.size}px`,
              borderColor: r.color,
              opacity: 1 - (r.life / r.maxLife),
              transform: `scale(${0.5 + (r.life / r.maxLife) * 1.5})`
            }}
          />
        ))}

        {/* Items (Space Debris) */}
        {view.items.map(i => (
          <div
            key={i.id}
            className="absolute w-12 h-12 -ml-6 -mt-6"
            style={{
              left: `${screen.offsetX + (0.5 + i.pos.x - view.cam.x) * screen.size}px`,
              top: `${screen.offsetY + (0.5 + i.pos.y - view.cam.y) * screen.size}px`,
            }}
          >
            {i.item.kind === 'fuel' ? <EnergyDrop /> : <StarCrystal />}
          </div>
        ))}

        {/* Player Ship (Joops Robot) */}
        <div
          className="absolute w-14 h-14 -ml-7 -mt-7 flex items-center justify-center transition-transform duration-75"
          style={{
            left: `${screen.offsetX + (0.5 + view.pos.x - view.cam.x) * screen.size}px`,
            top: `${screen.offsetY + (0.5 + view.pos.y - view.cam.y) * screen.size}px`,
            transform: `rotate(${view.rot}deg)`,
          }}
        >
          <JoopsPod isThrusting={view.isThrusting} />
        </div>

        {/* Beautiful Particle Trail */}
        {view.particles.map(p => (
          <div
            key={p.id}
            className="absolute rounded-full"
            style={{
              width: p.type === 'trail' ? '8px' : '6px',
              height: p.type === 'trail' ? '8px' : '6px',
              marginLeft: p.type === 'trail' ? '-4px' : '-3px',
              marginTop: p.type === 'trail' ? '-4px' : '-3px',
              background: p.type === 'trail' ? 'radial-gradient(circle, rgba(255,255,255,1) 0%, rgba(167,139,250,0) 100%)' : '#fbcfe8',
              boxShadow: p.type === 'sparkle' ? '0 0 10px 2px rgba(251,207,232,0.8)' : 'none',
              left: `${screen.offsetX + (0.5 + p.x - view.cam.x) * screen.size}px`,
              top: `${screen.offsetY + (0.5 + p.y - view.cam.y) * screen.size}px`,
              opacity: (1 - (p.life / p.maxLife)) * 0.8,
              transform: `scale(${1 - (p.life / p.maxLife) * 0.5})`
            }}
          />
        ))}
      </div>

      {/* Soft Game Over Overlay */}
      {view.fuel <= 0 && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#0b0c10]/60 backdrop-blur-lg pointer-events-auto transition-opacity duration-1000">
          <h2 className="text-4xl font-extralight tracking-[0.3em] text-indigo-100 mb-6 drop-shadow-[0_0_20px_rgba(199,210,254,0.6)]">
            RESTING MODE
          </h2>
          <p className="text-indigo-300/60 tracking-widest mb-12 text-sm font-light">ENERGY DEPLETED</p>
          <button
            onClick={() => {
              fuelRef.current = CFG.fuel;
              scoreRef.current = 0;
              posRef.current = { x: 0, y: 0 };
              velRef.current = { x: 0, y: 0 };
              camRef.current = { x: 0, y: 0 };
              rotRef.current = 0;
              
              itemsRef.current = [];
              itemIdRef.current = 0;
              for (let i = 0; i < 30; i++) {
                itemsRef.current.push({
                  id: ++itemIdRef.current,
                  item: pickArcadeItem(CFG, Math.random(), Math.random()),
                  pos: randomPos({ x: 0, y: 0 }, 0.3, 2.0),
                });
              }

              particlesRef.current = [];
              ripplesRef.current = [];
              setView(prev => ({ 
                ...prev, 
                fuel: CFG.fuel,
                score: 0,
                pos: posRef.current,
                cam: camRef.current,
                items: [...itemsRef.current],
                particles: [],
                ripples: [],
                rot: 0
              }));
            }}
            className="px-10 py-4 rounded-full border border-indigo-400/30 bg-white/5 text-indigo-50 hover:bg-white/10 hover:border-indigo-300 hover:shadow-[0_0_30px_rgba(165,180,252,0.4)] transition-all tracking-[0.2em] text-sm font-light"
          >
            AWAKEN
          </button>
        </div>
      )}

      {/* Elegant UI Overlay */}
      <div className="absolute inset-0 pointer-events-none">
        
        {/* Soft Score & Fuel */}
        <div className="absolute top-10 right-10 flex flex-col items-end gap-2 text-right pointer-events-auto">
          <div className="text-[10px] font-medium tracking-[0.3em] text-white/50 uppercase">
            Memories Collected
          </div>
          <div className="text-5xl font-extralight tabular-nums text-white drop-shadow-[0_0_15px_rgba(255,255,255,0.3)]">
            {view.score.toString().padStart(4, '0')}
          </div>
          
          <div className="mt-4 flex items-center gap-4 bg-white/5 p-2 pr-4 pl-5 rounded-full backdrop-blur-md border border-white/10 shadow-[0_4px_30px_rgba(0,0,0,0.1)]">
            <span className="text-[9px] font-medium tracking-[0.2em] text-emerald-300 uppercase">Energy</span>
            <div className="h-1 w-32 overflow-hidden rounded-full bg-black/20">
              <div
                className="h-full bg-gradient-to-r from-emerald-400 to-teal-200 shadow-[0_0_10px_rgba(52,211,153,0.8)] transition-[width] duration-300 ease-out"
                style={{ width: `${(view.fuel / CFG.fuel) * 100}%` }}
              />
            </div>
          </div>
        </div>

        {/* Soft Back Link */}
        <Link 
          href="/"
          className="absolute top-10 left-10 flex items-center gap-3 rounded-full bg-white/5 border border-white/10 px-6 py-3 text-xs tracking-widest text-white/70 backdrop-blur-md transition-all hover:bg-white/10 hover:text-white pointer-events-auto shadow-[0_4px_30px_rgba(0,0,0,0.1)]"
        >
          <svg className="w-4 h-4 opacity-60" fill="none" stroke="currentColor" viewBox="0 0 24 24">
             <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          RETURN
        </Link>

        {/* Minimal Joystick */}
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
            className="relative h-32 w-32 shrink-0 select-none rounded-full border border-white/10 bg-white/5 backdrop-blur-md shadow-[inset_0_0_20px_rgba(255,255,255,0.02)]"
          >
            <span
              className="pointer-events-none absolute left-1/2 top-1/2 h-10 w-10 rounded-full bg-white/20 shadow-[0_0_20px_rgba(255,255,255,0.3)] flex items-center justify-center transition-transform duration-100"
              style={{ transform: `translate(calc(-50% + ${view.knob.x}px), calc(-50% + ${view.knob.y}px))` }}
            >
               <span className="w-4 h-4 rounded-full bg-white/80 blur-[1px]" />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
