// WebGL-карта Хексленда (React Three Fiber). Тот же контракт, что у SVG-<Board>, плюс режимы камеры,
// полёт камеры к месту события, призраки планов, тряска и режим экономии.

import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { DIM } from './dim';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import type { HarborType, PlayerColor } from '../engine';
import { TERRAIN_RESOURCE } from '../engine';
import type { BoardProps } from '../board/Board';
import { HEIGHT, worldFor, type World } from './world';
import { boardLocator } from '../fx/util';
import { Raid3D, type Raid3DEvent } from './Raid3D';
import { Tanks3D, type Tanks3DEvent } from './Tanks3D';
import { ATTACK3D_MS, Warriors3D, type Attack3DEvent } from './Warriors3D';
import { Atmosphere } from './Atmosphere';
import { DEFAULT_PALETTE, EnvCtx, type Env, type Palette, type Rig } from './rig';
import { inTelegram } from '../app/tg';
import Sea from './Sea';
import { nearestSpot } from '../app/spot';
import type { Spot } from '../app/spot';
import Tiles, { type TileInfo } from './Terrain';
import { EdgeMarker, Flashes, Harbors, HexMarker, Tokens, VertexMarker, useResetCursor } from './Markers';
import { Buildings, Ghosts, RaidZone, Robber, Roads, Slots, edgeY, vertexY, type GhostSpec, type PieceCtx } from './Pieces';

export type BoardMode = '2d' | '25d' | '3d';

export interface Board3DProps extends BoardProps {
  mode: BoardMode;
  /** Нажатие на любое место карты, пока нет подсвеченных целей. */
  onSpot?: (s: Spot | null) => void;
  /** Первые кадры сцены нарисованы (шейдеры собраны) — можно убирать экран загрузки. */
  onReady?: () => void;
  palette?: Palette;
  /** Полёт камеры к цели: смена `key` запускает полёт и возврат (3d/25d); в 2d — мягкий наезд. */
  focus?: { hex?: string; vertex?: string; edge?: string; key: number; hold?: number; zoom?: number; free?: boolean };
  /** «Призраки» запланированных фигур. */
  ghosts?: GhostSpec[];
  /** Тряска экрана: смена значения — ~400 мс тряски. */
  shake?: number;
  lowPower?: boolean;
  /** Без теней (средний уровень качества). */
  noShadow?: boolean;
  /** Эпоха — для разбойника и эффекта захваченного гекса. */
  era?: string;
  /** Налёт разбойника (для ВОВ — звено бомбардировщиков в 3D). */
  raid?: { key: number; kind: string; era: string; target?: string } | null;
  /** ТВ: без сдвига кадра под док. */
  viewStatic?: boolean;
  /** Игрок-зритель: его постройки с ореолом и белым контуром. */
  me?: string;
  /** Рёбра «Самой длинной дороги» — подсветка магистрали. */
  longest?: string[];
  /** Большой экран (ноутбук → ТВ): облака, птицы, облёт камеры, тени в высоком разрешении. */
  hifi?: boolean;
  /** Игрок, чьи постройки сейчас смотрят (тап по игроку): белый контур и ореол его цвета. */
  spot?: string;
  /** Обмен через гавань: кораблик этой гавани уходит в рейс. */
  sail?: { type: HarborType; key: number };
}

// ---------- камера ----------

interface Goal {
  az: number;
  pol: number;
  zoom: number;
  panX: number;
  panZ: number;
  fov: number;
  tiltK: number;
  amp: number;
}

const PRESET: Record<BoardMode, Pick<Goal, 'fov' | 'tiltK' | 'amp'> & { az?: number; pol?: number }> = {
  '2d': { az: 0, pol: 0, fov: 5, tiltK: 0, amp: 0 },
  '25d': { az: 0.5, pol: 0.96, fov: 5, tiltK: 0.7, amp: 0.65 },
  '3d': { fov: 36, tiltK: 1, amp: 1 },
};

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const damp = THREE.MathUtils.damp;

/** Видимая высота (в метрах на плоскости цели), чтобы остров целиком влез при данных углах. */
function fitHeight(world: World, az: number, pol: number, aspect: number, persp: number) {
  const cA = Math.cos(az);
  const sA = Math.sin(az);
  const cP = Math.cos(pol);
  const sP = Math.sin(pol);
  let mr = 0;
  let mu = 0;
  let gr = 0;
  let gf = 0;
  for (const [x, z] of world.pts) {
    const r = x * cA - z * sA;
    const f = -(x * sA + z * cA);
    gr = Math.max(gr, Math.abs(r));
    gf = Math.max(gf, Math.abs(f));
    mr = Math.max(mr, Math.abs(r));
    mu = Math.max(mu, Math.abs(f * cP), Math.abs(f * cP + sP * 0.7), Math.abs(f * cP - 0.0));
  }
  const m = 0.7; // запас на гавани
  const H = 2 * Math.max((mu + m) * (1 + persp * 0.08), (mr + m) / aspect);
  return { H, extR: gr + m, extF: gf + m };
}

function CameraRig({
  mode,
  world,
  focus,
  shake,
  rig,
  reduced,
  drift,
}: {
  mode: BoardMode;
  world: World;
  focus: Board3DProps['focus'];
  shake: number | undefined;
  rig: Rig;
  reduced: boolean;
  /** Большой экран: камера медленно облетает остров, когда нет событий. */
  drift?: boolean;
}) {
  const { camera, gl, size, scene } = useThree();
  const goal = useRef<Goal>({ az: 0.3, pol: 0.88, zoom: 1, panX: 0, panZ: 0, ...PRESET[mode], ...(drift ? { zoom: 0.8 } : {}) });
  const cur = useRef<Goal | null>(null);
  const orbit = useRef({ az: 0.3, pol: 0.88 });
  const modeRef = useRef(mode);
  const shakeT0 = useRef(-1);
  const flight = useRef<{ base: { zoom: number; panX: number; panZ: number }; timer: number } | null>(null);
  const sizeRef = useRef(size);
  sizeRef.current = size;

  if (cur.current === null) {
    const g = goal.current;
    if (mode === '3d') {
      g.az = orbit.current.az;
      g.pol = orbit.current.pol;
    }
    cur.current = { ...g };
  }

  const persp = (fov: number) => (fov > 20 ? 1 : 0);

  const clampPan = (g: Goal, zoom: number) => {
    const s = sizeRef.current;
    const aspect = s.width / Math.max(1, s.height);
    const { H, extR, extF } = fitHeight(world, g.az, g.pol, aspect, persp(g.fov));
    const Hv = H / zoom;
    const visR = (Hv * aspect) / 2;
    const visF = Hv / 2 / Math.max(0.3, Math.cos(g.pol));
    // Приближено — край острова можно поставить в центр экрана (дальше — вода), а не прижать к краю.
    const reach = zoom > 1.05 ? 0.92 : 0;
    const maxR = Math.max(0, extR - visR, extR * reach);
    const maxF = Math.max(0, extF - visF, extF * reach);
    const cA = Math.cos(g.az);
    const sA = Math.sin(g.az);
    let r = g.panX * cA - g.panZ * sA;
    let f = -(g.panX * sA + g.panZ * cA);
    r = clamp(r, -maxR, maxR);
    f = clamp(f, -maxF, maxF);
    g.panX = r * cA - f * sA;
    g.panZ = -r * sA - f * cA;
  };

  // смена режима: плавный пролёт камеры
  useEffect(() => {
    if (modeRef.current === mode && cur.current && goal.current.fov === PRESET[mode].fov) return;
    modeRef.current = mode;
    const g = goal.current;
    const p = PRESET[mode];
    g.fov = p.fov;
    g.tiltK = p.tiltK;
    g.amp = p.amp;
    g.az = p.az ?? orbit.current.az;
    g.pol = p.pol ?? orbit.current.pol;
    g.zoom = drift ? 0.8 : 1;
    g.panX = 0;
    g.panZ = 0;
  }, [mode]);

  // полёт к месту события
  const prevFocus = useRef(focus?.key);
  useEffect(() => {
    if (!focus || focus.key === prevFocus.current) return;
    prevFocus.current = focus.key;
    let pt: [number, number] | undefined;
    if (focus.hex) pt = world.hex.get(focus.hex);
    else if (focus.vertex) pt = world.vert.get(focus.vertex);
    else if (focus.edge) {
      const e = world.topo.edges.get(focus.edge);
      const a = e && world.vert.get(e.vertices[0]);
      const b = e && world.vert.get(e.vertices[1]);
      if (a && b) pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    }
    if (!pt) return;
    const g = goal.current;
    if (!flight.current) flight.current = { base: { zoom: g.zoom, panX: g.panX, panZ: g.panZ }, timer: 0 };
    window.clearTimeout(flight.current.timer);
    if (modeRef.current === '2d') {
      g.zoom = 1.6;
      g.panX = pt[0] * 0.7;
      g.panZ = pt[1] * 0.7;
    } else {
      g.zoom = focus.zoom ?? 2.5;
      g.panX = pt[0];
      g.panZ = pt[1];
    }
    if (!focus.free) clampPan(g, g.zoom);
    const f = flight.current;
    f.timer = window.setTimeout(() => {
      g.zoom = f.base.zoom;
      g.panX = f.base.panX;
      g.panZ = f.base.panZ;
      flight.current = null;
    }, focus.hold ?? 1900);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.key]);
  useEffect(
    () => () => {
      if (flight.current) window.clearTimeout(flight.current.timer);
    },
    [],
  );

  // тряска
  const prevShake = useRef(shake);
  useEffect(() => {
    if (shake === prevShake.current) return;
    prevShake.current = shake;
    if (!reduced) shakeT0.current = performance.now();
  }, [shake, reduced]);

  // жесты
  useEffect(() => {
    const el = gl.domElement;
    el.style.touchAction = 'none';
    const ptrs = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    const zoomBy = (k: number) => {
      const g = goal.current;
      const lo = modeRef.current === '3d' ? 0.75 : 1;
      g.zoom = clamp(g.zoom * k, lo, 3.5);
      if (modeRef.current !== '3d') clampPan(g, g.zoom);
    };
    const mid = () => {
      const a = [...ptrs.values()];
      return { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2, d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) };
    };
    const panBy = (dx: number, dy: number) => {
      const g = goal.current;
      const c = cur.current!;
      const s = sizeRef.current;
      const aspect = s.width / Math.max(1, s.height);
      const H = fitHeight(world, c.az, c.pol, aspect, persp(c.fov)).H / c.zoom;
      const upp = H / Math.max(1, s.height);
      const cA = Math.cos(g.az);
      const sA = Math.sin(g.az);
      const cP = Math.max(0.3, Math.cos(g.pol));
      const r = -dx * upp;
      const f = (dy * upp) / cP;
      g.panX += r * cA - f * sA;
      g.panZ += -r * sA - f * cA;
      clampPan(g, g.zoom);
    };
    const down = (e: PointerEvent) => {
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      if (ptrs.size === 2) pinch = mid().d;
    };
    const move = (e: PointerEvent) => {
      const p = ptrs.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      if (ptrs.size === 1) {
        // Один палец: без зума — вращаем карту (влево-вправо — поворот, вверх-вниз — наклон);
        // приближено — двигаем карту. Мышь с Shift — всегда вращение.
        const g = goal.current;
        const rotate = modeRef.current === '3d' && (g.zoom < 1.25 || (e.pointerType === 'mouse' && e.shiftKey));
        if (rotate) {
          g.az -= dx * 0.007;
          g.pol = clamp(g.pol - dy * 0.004, 0.4, 1.25);
          orbit.current = { az: g.az, pol: g.pol };
        } else panBy(dx, dy);
      } else if (ptrs.size === 2) {
        const ang = () => {
          const [a, b] = [...ptrs.values()];
          return Math.atan2(b.y - a.y, b.x - a.x);
        };
        const before = mid();
        const a0 = ang();
        ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const after = mid();
        if (pinch > 0 && after.d > 0) zoomBy(after.d / pinch);
        pinch = after.d;
        panBy(after.x - before.x, after.y - before.y);
        // Два пальца — поворот карты
        if (modeRef.current === '3d') {
          let da = ang() - a0;
          if (da > Math.PI) da -= 2 * Math.PI;
          if (da < -Math.PI) da += 2 * Math.PI;
          const g = goal.current;
          g.az -= da;
          orbit.current = { az: g.az, pol: g.pol };
        }
        return;
      }
      p.x = e.clientX;
      p.y = e.clientY;
    };
    const up = (e: PointerEvent) => {
      ptrs.delete(e.pointerId);
      pinch = ptrs.size === 2 ? mid().d : 0;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomBy(Math.exp(-e.deltaY * 0.0015));
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, world]);

  const basis = useMemo(
    () => ({ m: new THREE.Matrix4(), r: new THREE.Vector3(), u: new THREE.Vector3(), d: new THREE.Vector3() }),
    [],
  );

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    const g = goal.current;
    const c = cur.current!;
    if (drift && !reduced && !flight.current) g.az += dt * 0.035;
    const L = reduced ? 20 : 5.5;
    c.az = damp(c.az, g.az, L, dt);
    c.pol = damp(c.pol, g.pol, L, dt);
    c.zoom = damp(c.zoom, g.zoom, L, dt);
    c.panX = damp(c.panX, g.panX, L, dt);
    c.panZ = damp(c.panZ, g.panZ, L, dt);
    c.fov = damp(c.fov, g.fov, L, dt);
    c.tiltK = damp(c.tiltK, g.tiltK, L, dt);
    c.amp = damp(c.amp, g.amp, L, dt);

    const aspect = size.width / Math.max(1, size.height);
    const H = fitHeight(world, c.az, c.pol, aspect, persp(c.fov)).H / c.zoom;
    const fov = c.fov;
    const dist = H / 2 / Math.tan(THREE.MathUtils.degToRad(fov) / 2);
    const sP = Math.sin(c.pol);
    const cP = Math.cos(c.pol);
    const sA = Math.sin(c.az);
    const cA = Math.cos(c.az);
    basis.r.set(cA, 0, -sA);
    basis.u.set(-cP * sA, sP, -cP * cA);
    basis.d.set(sP * sA, cP, sP * cA);

    let sx = 0;
    let sy = 0;
    if (shakeT0.current >= 0) {
      const t = (performance.now() - shakeT0.current) / 400;
      if (t >= 1) shakeT0.current = -1;
      else {
        const a = (1 - t) ** 2 * H * 0.014;
        sx = Math.sin(t * 90) * a;
        sy = Math.cos(t * 73) * a;
      }
    }
    camera.position.set(c.panX + basis.d.x * dist, basis.d.y * dist, c.panZ + basis.d.z * dist);
    camera.position.addScaledVector(basis.r, sx).addScaledVector(basis.u, sy);
    basis.m.makeBasis(basis.r, basis.u, basis.d);
    camera.quaternion.setFromRotationMatrix(basis.m);
    const pc = camera as THREE.PerspectiveCamera;
    pc.fov = fov;
    pc.aspect = aspect;
    pc.near = Math.max(0.5, dist - 45);
    pc.far = dist + 70;
    pc.updateProjectionMatrix();

    // Дымка глубины: дальний край острова чуть уходит в цвет моря (дёшево, без постобработки)
    const fog = scene.fog as THREE.Fog | null;
    if (fog) {
      fog.near = dist - world.radius * 0.4;
      fog.far = dist + world.radius * 5.5;
    }

    rig.az = c.az;
    rig.pol = c.pol;
    rig.tilt = c.pol * c.tiltK;
    rig.amp = c.amp;
  });

  return null;
}

// ---------- сцена ----------

function useReducedMotion(): boolean {
  const [r, setR] = useState(() => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const q = matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setR(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return r;
}

/** Сдвиг кадра вверх: снизу экрана док, сверху игроки — центр острова должен быть в свободной области. */
/** Для кино-атаки: экранная позиция гекса (проекция камеры). */
function Locator({ world, tileMap }: { world: World; tileMap: Map<string, TileInfo> }) {
  const { camera, gl } = useThree();
  useEffect(() => {
    const v = new THREE.Vector3();
    const fn = (hex: string) => {
      const p = world.hex.get(hex);
      if (!p) return null;
      v.set(p[0], HEIGHT[tileMap.get(hex)?.terrain ?? 'desert'] + 0.2, p[1]).project(camera);
      const r = gl.domElement.getBoundingClientRect();
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
    };
    boardLocator.fn = fn;
    return () => {
      if (boardLocator.fn === fn) boardLocator.fn = null;
    };
  }, [camera, gl, world, tileMap]);
  return null;
}

function ViewShift({ on }: { on: boolean }) {
  const { camera, size } = useThree();
  useEffect(() => {
    if (!on) return;
    const css = getComputedStyle(document.documentElement);
    const dock = parseFloat(css.getPropertyValue('--dock-h')) || 180;
    const shift = Math.max(0, (dock + 24 - 120) / 2);
    const cam = camera as THREE.PerspectiveCamera;
    cam.setViewOffset(size.width, size.height, 0, shift, size.width, size.height);
    cam.updateProjectionMatrix();
    return () => {
      cam.clearViewOffset();
      cam.updateProjectionMatrix();
    };
  }, [camera, size, on]);
  return null;
}

function Scene(props: Board3DProps & { rig: Rig }) {
  const { view, colors, highlight, onVertex, onEdge, onHex, recent = [], selected, flash, ghosts = [], mode, shake, focus, rig, era, sail, raid } = props;
  const palette = props.palette ?? DEFAULT_PALETTE;
  const lowPower = !!props.lowPower;
  const noShadow = lowPower || !!props.noShadow;
  const reduced = useReducedMotion();
  useResetCursor();

  const world = useMemo(() => worldFor(view.board.layout), [view.board.layout]);

  const sig = view.board.hexes.map((h) => `${h.id}:${h.terrain}:${h.number ?? ''}`).join('|');
  const { tiles, tileMap, numbers, hexH } = useMemo(() => {
    const tiles: TileInfo[] = [];
    const tileMap = new Map<string, TileInfo>();
    const numbers = new Map<string, number>();
    const hexH = new Map<string, number>();
    for (const h of view.board.hexes) {
      const p = world.hex.get(h.id);
      if (!p) continue;
      const t: TileInfo = { id: h.id, terrain: h.terrain, x: p[0], z: p[1] };
      tiles.push(t);
      tileMap.set(h.id, t);
      hexH.set(h.id, HEIGHT[h.terrain]);
      if (h.number !== undefined) numbers.set(h.id, h.number);
    }
    return { tiles, tileMap, numbers, hexH };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, world]);

  const recentKey = recent.join('|');
  const ctx = useMemo<PieceCtx>(
    () => ({ world, hexH, recent: new Set(recent) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [world, hexH, recentKey],
  );

  const env = useMemo<Env>(() => ({ palette, reduced, lowPower, rig }), [palette, reduced, lowPower, rig]);

  const centers = useMemo(() => [...world.hex.values()], [world]);
  const sunDir = useMemo(() => new THREE.Vector3(-0.5, 0.66, 0.52).normalize(), []);
  const fogColor = useMemo(() => new THREE.Color(palette.seaDeep).lerp(new THREE.Color(palette.sea), 0.45), [palette.sea, palette.seaDeep]);
  const R = world.radius + 1.4;

  const hl = {
    vertices: new Set(highlight?.vertices ?? []),
    edges: new Set(highlight?.edges ?? []),
    hexes: new Set(highlight?.hexes ?? []),
  };
  if (selected) {
    if (world.topo.vertices.has(selected)) hl.vertices.add(selected);
    else if (world.topo.edges.has(selected)) hl.edges.add(selected);
    else if (world.topo.hexes.has(selected)) hl.hexes.add(selected);
  }

  // Участки под постройками — с них убирается декор местности
  const buildSpots = useMemo(
    () => Object.keys(view.buildings).flatMap((v) => {
      const p = world.vert.get(v);
      return p ? [[p[0], p[1]] as [number, number]] : [];
    }),
    [world, view.buildings],
  );
  const robberPos = useMemo<[number, number] | null>(() => {
    const p = world.hex.get(view.robberHex);
    return p ? [p[0], p[1]] : null;
  }, [world, view.robberHex]);
  const robberH = HEIGHT[tileMap.get(view.robberHex)?.terrain ?? 'desert'];
  // На старте захватчики стоят на пустыне (дохода там нет) — лагерь и красную зону не рисуем, пока не было удара
  const idleRobber = (tileMap.get(view.robberHex)?.terrain ?? 'desert') === 'desert';
  // ВОВ: налёт — звено бомбардировщиков над картой; рыцарь — танковая колонна бьёт по лагерю
  const [raid3d, setRaid3d] = useState<Raid3DEvent | null>(null);
  const [tanks3d, setTanks3d] = useState<Tanks3DEvent | null>(null);
  // Чингисхан и Япония: низкополигональные отряды (конница, ниндзя, самураи)
  const [war3d, setWar3d] = useState<Attack3DEvent | null>(null);
  useEffect(() => {
    if (!raid || !raid.target) return;
    const p = world.hex.get(raid.target);
    if (!p) return;
    const ev = { key: raid.key, at: [p[0], HEIGHT[tileMap.get(raid.target)?.terrain ?? 'desert'], p[1]] as [number, number, number] };
    if (raid.era !== 'ww2') {
      const kind = raid.kind === 'knight' ? 'knight' : 'robber';
      setWar3d({ ...ev, era: raid.era, kind });
      const t = setTimeout(() => setWar3d(null), (ATTACK3D_MS[`${raid.era}:${kind}`] ?? 6500) + 400);
      return () => clearTimeout(t);
    }
    if (raid.kind === 'robber') setRaid3d(ev);
    else setTanks3d(ev);
    const t = setTimeout(() => (raid.kind === 'robber' ? setRaid3d(null) : setTanks3d(null)), 8000);
    return () => clearTimeout(t);
  }, [raid?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  // Атака: остальные гексы уходят в серое, пока идёт сцена
  const dimUntil = useRef(0);
  useEffect(() => {
    if (!raid?.target) return;
    const p = world.hex.get(raid.target);
    if (!p) return;
    DIM.uFocus.value.set(p[0], p[1]);
    const len = raid.era === 'ww2' ? (raid.kind === 'robber' ? 7500 : 6800) : (ATTACK3D_MS[`${raid.era}:${raid.kind === 'knight' ? 'knight' : 'robber'}`] ?? 6500);
    dimUntil.current = performance.now() + len;
  }, [raid?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  useFrame((_, dt) => {
    const want = performance.now() < dimUntil.current ? 1 : 0;
    const a = DIM.uAmt.value;
    if (a === want) return;
    // плавно: в серое за ~0.5 с, обратно за ~0.8 с
    DIM.uAmt.value = want > a ? Math.min(1, a + dt * 2) : Math.max(0, a - dt * 1.25);
  });

  return (
    <EnvCtx.Provider value={env}>
      <CameraRig mode={mode} world={world} focus={focus} shake={shake} rig={rig} reduced={reduced} drift={props.hifi} />
      {props.hifi && <Atmosphere radius={world.radius} />}

      <fog attach="fog" args={[fogColor, 10, 400]} />
      {/* небо/земля + тёплый ключ пониже (длинные тени = объём) + холодный контровой с обратной стороны */}
      <hemisphereLight args={['#d6e9ff', '#7a5c3c', 0.85]} />
      <directionalLight position={[-sunDir.x * 20, 9, -sunDir.z * 20]} intensity={0.75} color="#9cc2ff" />
      <directionalLight
        position={[sunDir.x * 22, sunDir.y * 22, sunDir.z * 22]}
        intensity={2.75}
        color={palette.light}
        castShadow={!noShadow}
        shadow-mapSize={props.hifi ? [4096, 4096] : TOUCH ? [1024, 1024] : [2048, 2048]}
        shadow-camera-left={-R}
        shadow-camera-right={R}
        shadow-camera-top={R}
        shadow-camera-bottom={-R}
        shadow-camera-near={2}
        shadow-camera-far={50}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
        shadow-radius={3}
      />

      <Sea centers={centers} radius={world.radius} sunDir={sunDir} />
      <Tiles tiles={tiles} clear={buildSpots} rich={props.hifi} />
      <Tokens tiles={tiles} numbers={numbers} hide={view.robberHex} />
      <Harbors world={world} harbors={view.board.harbors} era={era} sail={sail} />
      {/* в режиме выбора места свои маркеры уже рисуют доступные места — сетку прячем, чтобы не было двойных кругов */}
      {hl.vertices.size === 0 && hl.edges.size === 0 && <Slots ctx={ctx} buildings={view.buildings} roads={view.roads} />}
      <Roads roads={view.roads} colors={colors} ctx={ctx} me={props.me} longest={props.longest} spot={props.spot} />
      <Buildings buildings={view.buildings} colors={colors} ctx={ctx} me={props.me} spot={props.spot} />
      <Ghosts ghosts={ghosts} ctx={ctx} />
      {/* Нажатие на любое место карты: невидимая плоскость на высоте поля. Сдвиг камеры нажатием не считается. */}
      {props.onSpot && hl.vertices.size + hl.edges.size + hl.hexes.size === 0 && (
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0.2, 0]}
          onClick={(e) => {
            if (e.delta > 10) return;
            // Ищем в пикселях экрана: у дома есть высота, и его крыша на экране выше места, где он стоит
            const box = (e.nativeEvent.target as HTMLElement).getBoundingClientRect();
            const px = new Map<string, { x: number; y: number }>();
            for (const [v, p] of world.vert) {
              const q = new THREE.Vector3(p[0], vertexY(ctx, v) + (view.buildings[v] ? 0.16 : 0), p[1]).project(e.camera);
              px.set(v, { x: ((q.x + 1) / 2) * box.width, y: ((1 - q.y) / 2) * box.height });
            }
            const sides = [...world.topo.edges.values()].map((d) => {
              const a = px.get(d.vertices[0])!;
              const b = px.get(d.vertices[1])!;
              return Math.hypot(a.x - b.x, a.y - b.y);
            });
            const side = sides.reduce((a, b) => a + b, 0) / Math.max(1, sides.length);
            props.onSpot!(nearestSpot(world.topo, (v) => px.get(v), e.nativeEvent.clientX - box.left, e.nativeEvent.clientY - box.top, side));
          }}
        >
          <planeGeometry args={[world.radius * 6, world.radius * 6]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
      <ViewShift on={!props.viewStatic} />
      {raid3d && <Raid3D key={raid3d.key} ev={raid3d} />}
      {tanks3d && <Tanks3D key={tanks3d.key} ev={tanks3d} />}
      {war3d && <Warriors3D key={war3d.key} ev={war3d} />}
      <PrewarmAttacks era={era} />
      <Locator world={world} tileMap={tileMap} />
      <RaidZone
        target={idleRobber ? null : robberPos}
        hexH={robberH}
        era={era}
        num={view.board.hexes.find((h) => h.id === view.robberHex)?.number}
        res={(() => {
          const t = tileMap.get(view.robberHex)?.terrain;
          return t && t !== 'desert' ? TERRAIN_RESOURCE[t] : undefined;
        })()}
      />
      <Robber target={idleRobber ? null : robberPos} hexH={robberH} era={era} />
      {flash && <Flashes tiles={tileMap} ids={flash.hexes} k={flash.key} />}

      {[...hl.hexes].map((id) => {
        const t = tileMap.get(id);
        return t ? <HexMarker key={`h${id}`} tile={t} selected={id === selected} onClick={onHex ? () => onHex(id) : undefined} /> : null;
      })}
      {[...hl.edges].map((id) => {
        const e = world.topo.edges.get(id);
        const a = e && world.vert.get(e.vertices[0]);
        const b = e && world.vert.get(e.vertices[1]);
        return a && b ? (
          <EdgeMarker key={`e${id}`} a={a} b={b} y={edgeY(ctx, id) + 0.04} selected={id === selected} onClick={onEdge ? () => onEdge(id) : undefined} />
        ) : null;
      })}
      {[...hl.vertices].map((id) => {
        const p = world.vert.get(id);
        return p ? (
          <VertexMarker key={`v${id}`} pos={p} y={vertexY(ctx, id) + 0.03} selected={id === selected} onClick={onVertex ? () => onVertex(id) : undefined} />
        ) : null;
      })}
    </EnvCtx.Provider>
  );
}

// ─── Качество под устройство ───
// Телефон в режиме экономии заряда (iOS режет до 30 к/с), встроенный браузер Telegram, слабый Android:
// замеряем реальную частоту кадров и по шагам снижаем качество, пока игра не станет плавной.
//   0 — полное; 1 — разрешение ×1.5, без теней; 2 — разрешение ×1, лёгкая вода и деревья, интерфейс без размытия.
// Пониженный уровень запоминается на сутки, чтобы следующая партия сразу шла плавно.
const TOUCH = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
const PERF_KEY = 'hh.perf3d';
const DAY = 24 * 3600 * 1000;
function storedTier(): number {
  try {
    const v = JSON.parse(localStorage.getItem(PERF_KEY) ?? 'null') as { tier: number; at: number } | null;
    if (v && Date.now() - v.at < DAY) return Math.min(2, Math.max(0, v.tier | 0));
  } catch {
    /* ok */
  }
  return 0;
}
function saveTier(tier: number): void {
  try {
    localStorage.setItem(PERF_KEY, JSON.stringify({ tier, at: Date.now() }));
  } catch {
    /* ok */
  }
}
/** Интерфейс без размытия стекла: backdrop-filter поверх WebGL — самое дорогое на iPhone. */
function setCalm(on: boolean): void {
  document.documentElement.classList.toggle('calm', on);
}

/** Средняя частота кадров по окнам в 2 с; два медленных окна подряд — сигнал снизить качество. */
function FpsWatch({ onSlow }: { onSlow: () => void }) {
  const st = useRef({ warm: 0, t: 0, n: 0, bad: 0 });
  useFrame((_, dt) => {
    const s = st.current;
    if (typeof document !== 'undefined' && document.hidden) return;
    s.warm += dt;
    if (s.warm < 4) return; // первые секунды — загрузка текстур и шейдеров, не показатель
    s.t += Math.min(dt, 0.5);
    s.n++;
    if (s.t < 2) return;
    const fps = s.n / s.t;
    s.t = 0;
    s.n = 0;
    if (fps < 42) {
      if (++s.bad >= 2) {
        s.bad = 0;
        s.warm = 0;
        onSlow();
      }
    } else s.bad = 0;
  });
  return null;
}

/** Сообщает, что сцена отрисовала несколько кадров: самый долгий первый кадр (сборка шейдеров) позади. */
function ReadySignal({ onReady }: { onReady: () => void }) {
  const n = useRef(0);
  const cb = useRef(onReady);
  cb.current = onReady;
  useFrame(() => {
    n.current++;
    if (n.current === 3) cb.current();
  });
  return null;
}

export default function Board3D(props: Board3DProps) {
  const rig = useMemo<Rig>(() => ({ az: 0, pol: 0, tilt: 0, amp: 0 }), []);
  const [tier, setTier] = useState(() => (props.lowPower ? 2 : props.hifi ? 0 : Math.max(storedTier(), inTelegram() ? 1 : 0)));
  // Потеря WebGL-контекста (iOS отбирает видеопамять у фоновой/тяжёлой вкладки): пересоздаём холст,
  // а не оставляем чёрный экран до перезагрузки. После трёх потерь подряд — 2D-карта (через границу ошибок).
  const [gen, setGen] = useState(0);
  const losses = useRef(0);
  if (losses.current > 3) throw new Error('WebGL: контекст теряется снова и снова');
  useEffect(() => {
    if (!gen) return;
    const t = window.setTimeout(() => (losses.current = 0), 60_000); // минуту без потерь — счётчик с нуля
    return () => window.clearTimeout(t);
  }, [gen]);
  useEffect(() => {
    setCalm(tier >= 2);
    return () => setCalm(false);
  }, [tier]);
  const slower = () =>
    setTier((t) => {
      const n = Math.min(2, t + 1);
      if (n !== t) saveTier(n);
      return n;
    });
  const lowPower = tier >= 2;
  const dpr: [number, number] = tier >= 2 ? [1, 1] : tier === 1 ? [1, 1.5] : TOUCH ? [1, 2] : [1, 3];
  return (
    <div className={props.className} style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', touchAction: 'none' }}>
      <Canvas
        key={gen}
        dpr={dpr}
        shadows={lowPower ? false : 'percentage'}
        flat
        frameloop="always"
        gl={{ alpha: true, antialias: tier === 0, powerPreference: lowPower ? 'low-power' : 'high-performance' }}
        camera={{ fov: 5, near: 1, far: 400, position: [0, 100, 0] }}
        style={{ position: 'absolute', inset: 0, touchAction: 'none' }}
        onCreated={({ gl }) => {
          const c = gl.domElement;
          let timer = 0;
          const rebuild = () => {
            window.clearTimeout(timer);
            losses.current++;
            setTier((t) => Math.max(t, 1));
            setGen((g) => g + 1);
          };
          c.addEventListener('webglcontextlost', (e) => {
            e.preventDefault(); // разрешаем браузеру вернуть контекст
            timer = window.setTimeout(rebuild, 1500);
          });
          c.addEventListener('webglcontextrestored', rebuild);
        }}
      >
        {!props.hifi && tier < 2 && <FpsWatch onSlow={slower} />}
        {props.onReady && <ReadySignal onReady={props.onReady} />}
        <Scene {...props} lowPower={lowPower} noShadow={tier >= 1} rig={rig} />
      </Canvas>
    </div>
  );
}

export type { PlayerColor };


/**
 * Прогрев сцены налёта: при загрузке карты на 3 кадра монтируем атаку этой эпохи глубоко под водой.
 * Шейдеры самолётов/танков/огня и текстуры дыма готовятся во время экрана загрузки,
 * а не в первую секунду настоящего налёта (иначе — рывок ~200 мс).
 */
function PrewarmAttacks({ era }: { era?: string }) {
  const [frames, setFrames] = useState(0);
  useFrame(() => {
    if (frames < 4) setFrames((f) => f + 1);
  });
  if (frames >= 4) return null;
  const at: [number, number, number] = [0, -40, 0];
  return (
    <group>
      {era === 'ww2' ? (
        <>
          <Raid3D ev={{ key: -1, at }} />
          <Tanks3D ev={{ key: -2, at }} />
        </>
      ) : era ? (
        <>
          <Warriors3D ev={{ key: -1, at, era, kind: 'robber' }} />
          <Warriors3D ev={{ key: -2, at, era, kind: 'knight' }} />
        </>
      ) : null}
    </group>
  );
}
