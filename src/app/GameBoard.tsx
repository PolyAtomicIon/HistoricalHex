// Карта партии: 2D (нарисованные тайлы, SVG — работает везде) или 3D (WebGL). Без WebGL и в лёгком режиме — 2D.

import { Component, useMemo, useState } from 'react';
import { Board3DWithLoader } from './Loading3D';
import type { ReactNode } from 'react';
import type { PlayerColor, PlayerId, PublicState } from '../engine';
import { longestRoadPath, topologyFor } from '../engine';
import { Board2D } from '../board2d/Board2D';
import type { GameFx } from './useGameFx';
import { useLite } from './lite';
import type { Spot } from './spot';


const MODE_KEY = 'hh.boardMode';
export type BoardMode = '2d' | '3d';
export const MODE_LABEL: Record<BoardMode, string> = { '2d': '2D', '3d': '3D' };

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

/** Игрок сам выбрал 3D в настройках (а не досталось по умолчанию). */
export function chose3d(): boolean {
  try {
    return localStorage.getItem(MODE_KEY) === '3d';
  } catch {
    return false;
  }
}

export function useBoardMode(fallback: BoardMode = '2d'): [BoardMode, (m: BoardMode) => void] {
  const [mode, setMode] = useState<BoardMode>(() => {
    try {
      const v = localStorage.getItem(MODE_KEY) as BoardMode | null;
      return v === '2d' || v === '3d' ? v : fallback;
    } catch {
      return fallback;
    }
  });
  return [
    mode,
    (m) => {
      setMode(m);
      try {
        localStorage.setItem(MODE_KEY, m);
      } catch {
        /* ok */
      }
    },
  ];
}

class Fallback extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(e: Error) {
    void import('../client/conn').then(({ conn }) => conn.send({ t: 'clientError', msg: `3d → 2d: ${e.message}`, ua: navigator.userAgent }));
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

const lowPower = (() => {
  if (typeof navigator === 'undefined') return false;
  const mem = (navigator as { deviceMemory?: number }).deviceMemory;
  return (mem !== undefined && mem <= 3) || (navigator.hardwareConcurrency ?? 8) <= 4;
})();

export function GameBoard({
  pub,
  era,
  colors,
  mode,
  palette,
  boardStatic,
  spotlight,
  highlight,
  onVertex,
  onEdge,
  onHex,
  onSpot,
  chain,
  rolled,
  selected,
  fx,
  ghosts,
  me,
  pin,
  hifi,
}: {
  /** Большой экран (ноутбук → ТВ): максимум детализации и эффектов. */
  hifi?: boolean;
  /** Показать место на карте (шаг плана): камера летит туда, место подсвечивается. */
  pin?: { at: string; key: number } | null;
  pub: PublicState;
  /** Кто смотрит: его постройки помечаются («это твоё»). */
  me?: string;
  era: string;
  /** Без жестов (ТВ). */
  boardStatic?: boolean;
  colors: Record<PlayerId, PlayerColor>;
  mode: BoardMode;
  palette: { sea: string; seaDeep: string; accent: string; light: string };
  highlight?: { vertices?: string[]; edges?: string[]; hexes?: string[] };
  onVertex?: (v: string) => void;
  onEdge?: (e: string) => void;
  onHex?: (h: string) => void;
  /** Нажатие на любое место карты (когда нечего выбирать): угол, ребро или пусто. */
  onSpot?: (s: Spot | null) => void;
  /** Нажатая цепочка дорог — подсвечивается вместо «Самой длинной». */
  chain?: string[];
  /** Число, выпавшее в этот ход, — его жетоны светятся. */
  rolled?: number;
  selected?: string;
  fx: GameFx;
  /** Показать постройки игрока (тап по игроку). */
  spotlight?: { id: string; key: number; vertices?: string[] } | null;
  ghosts?: { vertex?: string; edge?: string; kind: 'road' | 'settlement' | 'city'; color: PlayerColor; broken?: boolean }[];
}) {
  const [gl] = useState(hasWebGL);
  const pinFocus = useMemo(() => {
    if (!pin) return undefined;
    const t = topologyFor(pub.board.layout);
    return t.vertices.has(pin.at) ? { vertex: pin.at, key: pin.key } : { edge: pin.at, key: pin.key };
  }, [pin, pub.board.layout]);
  const hl = useMemo(() => {
    if (!pin) return highlight;
    const t = topologyFor(pub.board.layout);
    const isV = t.vertices.has(pin.at);
    return { ...highlight, vertices: [...(highlight?.vertices ?? []), ...(isV ? [pin.at] : [])], edges: [...(highlight?.edges ?? []), ...(isV ? [] : [pin.at])] };
  }, [pin, highlight, pub.board.layout]);
  // «Самая длинная дорога»: её цепочка подсвечивается на карте
  const longest = useMemo(() => chain ?? (pub.longestRoad ? longestRoadPath(pub, pub.longestRoad) : []), [pub, chain]);
  // Для 3D: постройка игрока ближе всего к центру его построек — туда летит камера
  const spotFocus = (() => {
    if (!spotlight) return undefined;
    const own = (spotlight.vertices ?? []).filter((v) => pub.buildings[v]?.owner === spotlight.id);
    const mine = own.length ? own : Object.entries(pub.buildings).filter(([, b]) => b.owner === spotlight.id).map(([v]) => v);
    if (!mine.length) return undefined;
    return { vertex: mine[Math.floor(mine.length / 2)], key: spotlight.key };
  })();
  const { lite } = useLite();
  const svg = (
    <Board2D
      attack={fx?.raid ? { hex: fx.raid.target, key: fx.raid.key } : undefined}
      view={pub}
      era={era}
      colors={colors}
      highlight={hl}
      onVertex={onVertex}
      onEdge={onEdge}
      onHex={onHex}
      onSpot={onSpot}
      rolled={rolled}
      selected={selected}
      recent={fx.recent}
      flash={fx.flash}
      focus={pinFocus ?? fx.focus}
      ghosts={ghosts}
      shake={fx.shake}
      static={boardStatic}
      spotlight={spotlight?.id}
      spotKey={spotlight?.key}
      spotVertices={spotlight?.vertices}
      sail={fx.sail}
      me={me}
      longest={longest}
    />
  );
  // лёгкий режим — 2D по умолчанию, но если игрок сам выбрал 3D, показываем 3D
  if (!gl || mode === '2d' || (lite && !chose3d())) return svg;
  return (
    <Fallback fallback={svg}>
      <Board3DWithLoader
          view={pub}
          colors={colors}
          highlight={hl}
          onVertex={onVertex}
          onEdge={onEdge}
          onHex={onHex}
          onSpot={onSpot}
          selected={selected}
          recent={fx.recent}
          flash={fx.flash}
          mode="3d"
          palette={palette}
          focus={pinFocus ?? spotFocus ?? fx.focus}
          ghosts={ghosts}
          shake={fx.shake}
          lowPower={hifi ? false : lowPower}
          hifi={hifi}
          era={era}
          sail={fx.sail}
          viewStatic={boardStatic}
          raid={fx.raid}
          me={me}
          longest={longest}
          spot={spotlight?.id}
        />
    </Fallback>
  );
}
