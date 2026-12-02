// Нажатие прямо на карту: что можно построить в этом месте, чего не хватает и почему нельзя.

import type { EdgeId, HexId, PlayerId, PrivateView, PublicState, ResourceMap, VertexId } from '../engine';
import { COSTS, canBuildRoad, canBuildSettlement, hasResources, satisfiesDistance, topologyFor } from '../engine';
import { L } from '../i18n/l';
import { missingOf, settlementRoutes } from './planner';

export interface Spot {
  vertex?: VertexId;
  edge?: EdgeId;
  hex?: HexId;
}

/** Ближайшее место к точке: угол важнее ребра, дальше — сам гекс. Сторона гекса = side. */
export function nearestSpot(
  topo: ReturnType<typeof topologyFor>,
  pos: (v: VertexId) => { x: number; y: number } | undefined,
  x: number,
  y: number,
  side: number,
): Spot | null {
  let bv: { id: VertexId; d: number } | undefined;
  for (const id of topo.vertices.keys()) {
    const p = pos(id);
    if (!p) continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (!bv || d < bv.d) bv = { id, d };
  }
  if (bv && bv.d < side * 0.32) return { vertex: bv.id };
  let be: { id: EdgeId; d: number } | undefined;
  for (const [id, e] of topo.edges) {
    const a = pos(e.vertices[0]);
    const b = pos(e.vertices[1]);
    if (!a || !b) continue;
    const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
    const k = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / len2));
    const d = Math.hypot(a.x + (b.x - a.x) * k - x, a.y + (b.y - a.y) * k - y);
    if (!be || d < be.d) be = { id, d };
  }
  if (be && be.d < side * 0.34) return { edge: be.id };
  for (const [id, h] of topo.hexes) {
    const ps = h.vertices.map(pos).filter((p) => !!p);
    if (ps.length < 6) continue;
    const cx = ps.reduce((n, p) => n + p!.x, 0) / 6;
    const cy = ps.reduce((n, p) => n + p!.y, 0) / 6;
    if (Math.hypot(cx - x, cy - y) < side * 0.8) return { hex: id };
  }
  return null;
}

export interface SpotOption {
  kind: 'road' | 'settlement' | 'city';
  at: string;
  cost: ResourceMap;
  /** Чего не хватает; пусто — хватает всего. */
  missing: Partial<ResourceMap>;
  affordable: boolean;
  /** Дороги, которые сначала нужно проложить к месту поселения. */
  roads: EdgeId[];
}

/** Что можно сделать в этом месте. note — почему нельзя, если вариантов нет. null — говорить не о чем. */
export function spotOptions(pub: PublicState, priv: PrivateView, me: PlayerId, spot: Spot): { options: SpotOption[]; note?: string } | null {
  const pieces = pub.players[me]?.pieces;
  if (!pieces) return null;
  const option = (kind: SpotOption['kind'], at: string, roads: EdgeId[] = []): SpotOption => ({
    kind,
    at,
    cost: COSTS[kind],
    missing: missingOf(priv.resources, COSTS[kind]),
    affordable: hasResources(priv.resources, COSTS[kind]),
    roads,
  });

  if (spot.edge) {
    if (pub.roads[spot.edge]) return null;
    if (pieces.roads <= 0) return { options: [], note: L('У тебя закончились дороги', 'Жолдарың таусылды', 'You have no roads left') };
    if (canBuildRoad(pub, me, spot.edge)) return { options: [option('road', spot.edge)] };
    return { options: [], note: L('Сюда твои дороги пока не доходят', 'Жолдарың бұған әзірге жетпейді', "Your roads don't reach here yet") };
  }

  const v = spot.vertex;
  if (!v) return null;
  const b = pub.buildings[v];
  if (b) {
    if (b.owner !== me) return null;
    if (b.kind === 'city') return { options: [], note: L('Это уже город — улучшать дальше некуда', 'Бұл қазірдің өзінде қала — одан әрі жақсартуға болмайды', "It's already a city and can't be upgraded") };
    if (pieces.cities <= 0) return { options: [], note: L('У тебя закончились города', 'Қалаларың таусылды', 'You have no cities left') };
    return { options: [option('city', v)] };
  }

  const options: SpotOption[] = [];
  let note: string | undefined;
  const routes = settlementRoutes(pub, me);
  if (!satisfiesDistance(pub, v)) note = L('Дом нельзя: рядом уже стоит другой', 'Үй салуға болмайды: жанында басқасы тұр', "No house here: another one is too close");
  else if (pieces.settlements <= 0) note = L('Поселения закончились — улучши какое-нибудь до города', 'Қоныстар таусылды — біреуін қалаға дейін жақсарт', 'No settlements left: upgrade one to a city');
  else if (canBuildSettlement(pub, me, v)) options.push(option('settlement', v));
  else if (routes.has(v)) options.push(option('settlement', v, routes.get(v)));
  else note = L('Сюда твои дороги пока не доходят', 'Жолдарың бұған әзірге жетпейді', "Your roads don't reach here yet");

  // Дорога в сторону этого места
  if (pieces.roads > 0) {
    const toward = routes.get(v)?.[0];
    const touching = topologyFor(pub.board.layout).vertices.get(v)?.edges ?? [];
    const edge = toward && canBuildRoad(pub, me, toward) ? toward : touching.find((e) => canBuildRoad(pub, me, e));
    if (edge) options.push(option('road', edge));
  }
  return { options, ...(note ? { note } : {}) };
}
