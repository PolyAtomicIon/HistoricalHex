// Общее ядро оценки вариантов основной фазы: город / поселение / дорога / карта развития / воин / «копить».
//
// Одно и то же ядро считает и разбор по логу (moments.ts — состояние восстановлено по событиям),
// и живого тренера (coach.ts — состояние из PublicState/PrivateView). Различия — только в ScoreEnv:
// откуда берётся поле, рука и что известно о руках соперников.
//
// Без файлов и сети.

import type { Board } from '../engine/board/generate';
import { topologyFor } from '../engine/board/geometry';
import { COSTS, DISCARD_LIMIT, LARGEST_ARMY_MIN, LONGEST_ROAD_MIN, PIECES } from '../engine/constants';
import { legalCityVertices, legalRoadEdges, legalSettlementVertices, satisfiesDistance, tradeRatios, type BoardView } from '../engine/rules/placement';
import { longestRoadLength, publicVictoryPoints } from '../engine/rules/scoring';
import { RESOURCES, TERRAIN_RESOURCE, type HarborType, type Resource, type ResourceMap } from '../engine/types';
import type { BankStep, DecisionOption, HexInfo, PlayerRef, ResCount, SpotInfo, WhyPart } from './types';

export const PIPS: Record<number, number> = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };

/** Цена одной карты в очках оценки (поселение = 4 карты ≈ 10 за очко + доход). */
export const CARD = 3;
/** Одно победное очко в очках оценки. */
export const VP = 10;
/** Разрыв с лучшим вариантом, с которого момент попадает в разбор. */
export const GAP_MISSED = 6;
export const GAP_MISTAKE = 10;

export const r1 = (x: number) => Math.round(x * 10) / 10;
export const compact = (m: Partial<ResourceMap>): ResCount => {
  const out: ResCount = {};
  for (const r of RESOURCES) if (m[r]) out[r] = m[r];
  return out;
};
const missing = (hand: ResourceMap, cost: ResourceMap) => RESOURCES.reduce((a, r) => a + Math.max(0, cost[r] - hand[r]), 0);
export const total = (why: WhyPart[]) => r1(why.reduce((a, w) => a + w.v, 0));

/** Хватает ли на покупку — сразу или через обмены с банком/гаванью. null — не хватает. */
export function affordPlan(hand: ResourceMap, cost: ResourceMap, ratios: Record<Resource, number>): BankStep[] | null {
  const need: Resource[] = [];
  for (const r of RESOURCES) for (let i = hand[r]; i < cost[r]; i++) need.push(r);
  if (!need.length) return [];
  const spare = {} as Record<Resource, number>;
  for (const r of RESOURCES) spare[r] = Math.max(0, hand[r] - cost[r]);
  const steps: BankStep[] = [];
  for (const want of need) {
    // Отдаём то, чего больше всего в пересчёте на курс
    const give = RESOURCES.filter((r) => spare[r] >= ratios[r]).sort((a, b) => ratios[a] - ratios[b] || spare[b] - spare[a])[0];
    if (!give) return null;
    spare[give] -= ratios[give];
    const same = steps.find((s) => s.give === give && s.receive === want);
    if (same) same.giveCount += ratios[give];
    else steps.push({ give, giveCount: ratios[give], receive: want });
  }
  return steps;
}

/** Обмен с игроком 1:1: чего не хватает (до 2 карт) и что отдать из лишнего. null — не выходит. */
export function tradeGive(hand: ResourceMap, cost: ResourceMap): { give: Partial<ResourceMap>; get: Partial<ResourceMap>; n: number } | null {
  const get: Partial<ResourceMap> = {};
  let n = 0;
  for (const r of RESOURCES) {
    const d = Math.max(0, cost[r] - hand[r]);
    if (d) {
      get[r] = d;
      n += d;
    }
  }
  if (!n || n > 2) return null;
  const spare = RESOURCES.map((r) => [r, Math.max(0, hand[r] - cost[r])] as const)
    .filter(([, k]) => k > 0)
    .sort((a, b) => b[1] - a[1]);
  const give: Partial<ResourceMap> = {};
  let left = n;
  for (const [r, k] of spare) {
    const take = Math.min(k, left);
    if (take) give[r] = take;
    left -= take;
    if (!left) break;
  }
  return left ? null : { give, get, n };
}

export type Built = { owner: string; kind: 'settlement' | 'city' };

/**
 * Откуда ядро берёт состояние. buildings/roads — «живые» объекты (разбор меняет их по ходу лога),
 * всё остальное — функции, чтобы читать текущее значение в момент оценки.
 */
export interface ScoreEnv {
  board: Board;
  buildings: Record<string, Built>;
  roads: Record<string, string>;
  me: string;
  /** Порядок ходов (все игроки). */
  order: string[];
  /** Цель партии. */
  vpToWin: number;
  longestRoad(): string | undefined;
  largestArmy(): string | undefined;
  /** Сыграно воинов. */
  knights(pid: string): number;
  robber(): string | undefined;
  /** Моя рука: lo — что точно есть по каждому ресурсу, total — число карт. */
  hand(): { lo: ResourceMap; total: number };
  /** Мои очки для «этим ходом выигрываю» и сравнения с лидером. Нет — открытые очки (как в разборе по логу). */
  myVp?(): number;
  /** В колоде ещё есть карты развития. */
  devLeft(): boolean;
  /**
   * Может ли соперник отдать эти карты. Разбор: точно есть по открытой информации лога.
   * Вживую: у него просто хватает числа карт (состав неизвестен) — тогда tradeUnsure = true.
   */
  canGive(pid: string, get: Partial<ResourceMap>): boolean;
  /** Партнёр по обмену выбран по числу карт, а не по известному составу руки — вариант помечается unsure. */
  tradeUnsure?: boolean;
  ref(pid: string, live?: boolean): PlayerRef;
}

export interface MainCtx {
  H: ResourceMap;
  cards: number;
  ratios: Record<Resource, number>;
  spots: string[];
  cityOK: boolean;
  settOK: boolean;
  pc: { sett: number; city: number; road: number };
  st: number;
  myVp: number;
  curLen: number;
  holderLen: number;
  oppMaxLen: number;
}

export type MainCode = 'city' | 'settlement' | 'road' | 'dev' | 'end';
export interface MainChoice {
  code: MainCode;
  target?: string;
}

export type Scorer = ReturnType<typeof makeScorer>;

export function makeScorer(env: ScoreEnv) {
  const { board, buildings, roads, me: mePid, order } = env;
  const T = env.vpToWin;
  const n = Math.max(1, order.length);
  const topo = topologyFor(board.layout);
  const hexById = new Map(board.hexes.map((h) => [h.id, h]));
  const view = { board, buildings, roads } as unknown as BoardView;

  // ── доска ──
  const hexInfo = (id: string): HexInfo => {
    const h = hexById.get(id);
    const res = h && h.terrain !== 'desert' ? TERRAIN_RESOURCE[h.terrain] : undefined;
    return { id, ...(res ? { res } : {}), ...(h?.number ? { number: h.number } : {}), pips: PIPS[h?.number ?? 0] ?? 0 };
  };
  const harborAt = new Map<string, HarborType>();
  for (const h of board.harbors ?? []) for (const v of topo.edges.get(h.edge)?.vertices ?? []) harborAt.set(v, h.type);
  const spotCache = new Map<string, SpotInfo>();
  const spotInfo = (v: string): SpotInfo => {
    let s = spotCache.get(v);
    if (!s) {
      const hexes = (topo.vertices.get(v)?.hexes ?? []).map(hexInfo);
      const harbor = harborAt.get(v);
      s = { id: v, pips: hexes.reduce((a, h) => a + h.pips, 0), hexes, ...(harbor ? { harbor } : {}) };
      spotCache.set(v, s);
    }
    return s;
  };

  // ── состояние ──
  const vpOf = (p: string) => publicVictoryPoints({ buildings, longestRoad: env.longestRoad(), largestArmy: env.largestArmy() } as never, p);
  const opps = order.filter((p) => p !== mePid);
  const topOpp = (): string => opps.reduce((a, b) => (vpOf(b) > vpOf(a) ? b : a), opps[0]);
  const stage = () => {
    const top = Math.max(...order.map(vpOf));
    return Math.min(1, Math.max(0.25, (T - top) / Math.max(1, T - 2)));
  };
  const pieces = (p: string) => {
    let sett = 0;
    let city = 0;
    for (const b of Object.values(buildings)) if (b.owner === p) b.kind === 'city' ? city++ : sett++;
    return { sett, city, road: Object.values(roads).filter((o) => o === p).length };
  };
  const myHarbors = () => {
    const set = new Set<HarborType>();
    for (const [v, b] of Object.entries(buildings)) if (b.owner === mePid && harborAt.has(v)) set.add(harborAt.get(v)!);
    return set;
  };
  const risk = (cards: number): WhyPart | null => {
    if (cards <= DISCARD_LIMIT) return null;
    const p7 = 1 - Math.pow(5 / 6, n);
    return { k: 'risk', v: -r1(p7 * Math.floor(cards / 2) * CARD), n: cards };
  };

  // ── оценка вариантов основной фазы ──
  const mainCtx = (): MainCtx => {
    const pc = pieces(mePid);
    const spots = legalSettlementVertices(view, mePid);
    const lens = Object.fromEntries(order.map((p) => [p, longestRoadLength(view, p)]));
    const my = env.hand();
    const lr = env.longestRoad();
    return {
      H: { ...my.lo },
      cards: my.total,
      ratios: tradeRatios(view, mePid),
      spots,
      cityOK: pc.city < PIECES.cities && legalCityVertices(view, mePid).length > 0,
      settOK: pc.sett < PIECES.settlements && spots.length > 0,
      pc,
      st: stage(),
      myVp: env.myVp ? env.myVp() : vpOf(mePid),
      curLen: lens[mePid],
      holderLen: lr ? lens[lr] : 0,
      oppMaxLen: Math.max(0, ...opps.map((p) => lens[p])),
    };
  };
  /** Вариант с ценой: проверка «хватает ли», штрафы за обмен, откат от ближайшей стройки и риск сброса. force — вариант выбран мной (значит, хватало). */
  const priced = (c: MainCtx, code: DecisionOption['code'], cost: ResourceMap, why: WhyPart[], extra: Partial<DecisionOption>, vpGain: number, force = false): DecisionOption | null => {
    let plan = affordPlan(c.H, cost, c.ratios);
    // Банк не помогает — можно ли выменять недостающее у соперника, у которого это точно есть
    let trade: DecisionOption['trade'] | undefined;
    let tradeN = 0;
    if (!plan && !force) {
      // Обмен с игроком предлагаем только ради города или поселения: ради дороги/карты совет слишком шаткий
      if (code !== 'city' && code !== 'settlement') return null;
      const tg = tradeGive(c.H, cost);
      if (!tg) return null;
      const myVp = c.myVp;
      const partner = opps
        .filter((p) => {
          const v = vpOf(p);
          return v < T - 2 && !(p === topOpp() && v > myVp);
        })
        .filter((p) => env.canGive(p, tg.get))
        .sort((a, b) => vpOf(a) - vpOf(b))[0];
      if (!partner) return null;
      trade = { with: env.ref(partner, true), give: compact(tg.give), get: compact(tg.get), ...(env.tradeUnsure ? { unsure: true } : {}) };
      tradeN = tg.n;
      plan = [];
    }
    const after = { ...c.H };
    let cards = c.cards;
    if (trade)
      for (const r of RESOURCES) {
        after[r] += (trade.get[r] ?? 0) - (trade.give[r] ?? 0);
      }
    for (const s of plan ?? []) {
      after[s.give] -= s.giveCount;
      after[s.receive] += 1;
      cards -= s.giveCount - 1;
    }
    for (const r of RESOURCES) {
      after[r] = Math.max(0, after[r] - cost[r]);
      cards -= cost[r];
    }
    const out = [...why];
    if (c.myVp + vpGain >= T) out.push({ k: 'win', v: 100 });
    if (tradeN) out.push({ k: 'trade', v: -(2 + 2 * tradeN), n: tradeN });
    const given = (plan ?? []).reduce((a, s) => a + s.giveCount, 0);
    if (given) out.push({ k: 'bank', v: -r1(given * 0.5), n: given });
    let back = 0;
    const goals: [boolean, ResourceMap, string][] = [
      [c.cityOK, COSTS.city, 'city'],
      [c.settOK, COSTS.settlement, 'settlement'],
    ];
    for (const [ok, gc, gcode] of goals) {
      if (!ok || gcode === code) continue;
      const before = missing(c.H, gc);
      if (before <= 2) back = Math.max(back, missing(after, gc) - before);
    }
    if (back > 0) out.push({ k: 'progress', v: -back * CARD, n: back });
    const rk = risk(Math.max(0, cards));
    if (rk) out.push(rk);
    return { code, cost: compact(cost), ...(plan?.length ? { bank: plan } : {}), ...(trade ? { trade } : {}), ...extra, score: total(out), why: out };
  };
  const cityOpt = (c: MainCtx, v: string, force = false) => {
    const s = spotInfo(v);
    return priced(c, 'city', COSTS.city, [{ k: 'vp', v: VP, n: 1 }, { k: 'prod', v: r1(s.pips * c.st), n: s.pips }], { target: v, spot: s }, 1, force);
  };
  const settOpt = (c: MainCtx, v: string, force = false) => {
    const s = spotInfo(v);
    const why: WhyPart[] = [{ k: 'vp', v: VP, n: 1 }, { k: 'prod', v: r1(s.pips * c.st), n: s.pips }];
    if (s.harbor && !myHarbors().has(s.harbor)) why.push({ k: 'harbor', v: 2 });
    return priced(c, 'settlement', COSTS.settlement, why, { target: v, spot: s }, 1, force);
  };
  const roadOpt = (c: MainCtx, e: string, force = false) => {
    const why: WhyPart[] = [];
    let vpGain = 0;
    const lr = env.longestRoad();
    const next = { board, buildings, roads: { ...roads, [e]: mePid } } as unknown as BoardView;
    const len = longestRoadLength(next, mePid);
    if (lr !== mePid) {
      const bar = Math.max(LONGEST_ROAD_MIN, (lr ? c.holderLen : 0) + 1);
      if (len >= bar) {
        why.push({ k: 'lr', v: 2 * VP, n: len });
        vpGain = 2;
      } else if (len > c.curLen && bar - len <= 2) why.push({ k: 'lrStep', v: r1((3 - (bar - len)) * 1.5), n: bar - len });
    } else if (len > c.curLen && c.oppMaxLen >= c.curLen - 1) why.push({ k: 'lrDefend', v: 4, n: len });
    // Открывает ли дорога новое место под поселение (сразу или следующим отрезком)
    const legal = new Set(c.spots);
    const have = c.spots.length > 0;
    const pieceF = c.pc.sett < PIECES.settlements ? 1 : 0.5;
    const free = (v: string) => !buildings[v] && !legal.has(v) && satisfiesDistance(view, v);
    let best: { v: number; n: number } | null = null;
    const consider = (v: string, f: number) => {
      const s = spotInfo(v);
      const val = r1((VP + s.pips * c.st) * f * pieceF);
      if (!best || val > best.v) best = { v: val, n: s.pips };
    };
    const [a, b] = topo.edges.get(e)!.vertices;
    for (const v of [a, b]) {
      if (free(v)) consider(v, have ? 0.15 : 0.4);
      if (buildings[v] && buildings[v].owner !== mePid) continue;
      for (const e2 of topo.vertices.get(v)!.edges) {
        if (e2 === e || roads[e2]) continue;
        const [x, y] = topo.edges.get(e2)!.vertices;
        const u = x === v ? y : x;
        if (u !== a && u !== b && free(u)) consider(u, have ? 0.05 : 0.2);
      }
    }
    const bb = best as { v: number; n: number } | null;
    if (bb) why.push({ k: 'spot', v: bb.v, n: bb.n });
    return priced(c, 'road', COSTS.road, why, { target: e }, vpGain, force);
  };
  const devOpt = (c: MainCtx, force = false) => {
    const why: WhyPart[] = [{ k: 'dev', v: 7 }];
    const la = env.largestArmy();
    if (la !== mePid) {
      const need = Math.max(LARGEST_ARMY_MIN, (la ? env.knights(la) : 0) + 1) - env.knights(mePid);
      if (need <= 2) why.push({ k: 'army', v: 4, n: need });
    }
    if (c.myVp >= T - 2) why.push({ k: 'vp', v: 3 });
    return priced(c, 'dev', COSTS.devCard, why, {}, 0, force);
  };
  const myPipsOn = (hex: string | undefined) => {
    if (!hex) return 0;
    let m = 0;
    for (const v of topo.hexes.get(hex)?.vertices ?? []) if (buildings[v]?.owner === mePid) m += buildings[v].kind === 'city' ? 2 : 1;
    return m * hexInfo(hex).pips;
  };
  const knightTakesArmy = () => {
    const la = env.largestArmy();
    return la !== mePid && env.knights(mePid) + 1 >= Math.max(LARGEST_ARMY_MIN, (la ? env.knights(la) : 0) + 1);
  };
  const knightOpt = (): DecisionOption => {
    const why: WhyPart[] = [{ k: 'steal', v: CARD }];
    if (knightTakesArmy()) why.push({ k: 'army', v: 2 * VP, n: env.knights(mePid) + 1 });
    const blocked = myPipsOn(env.robber());
    if (blocked) why.push({ k: 'unblock', v: r1(blocked * 1.5), n: blocked });
    return { code: 'knight', free: true, score: total(why), why };
  };

  /** Один вариант по коду и цели (для плана и «выбранного»). force — посчитать, даже если не хватает ресурсов. */
  const option = (c: MainCtx, code: Exclude<MainCode, 'end'>, target: string | undefined, force = false): DecisionOption | null =>
    code === 'dev' ? devOpt(c, force) : !target ? null : code === 'city' ? cityOpt(c, target, force) : code === 'settlement' ? settOpt(c, target, force) : roadOpt(c, target, force);

  /**
   * Варианты основной фазы: лучший город, лучшее поселение, лучшая дорога, карта развития, воин, «копить».
   * chosen — что я на самом деле сделал (разбор); вживую — { code: 'end' }.
   */
  const mainOptions = (chosen: MainChoice, knightsAvail: number, ctx?: MainCtx): { options: DecisionOption[]; chosenIndex: number; bestIndex: number } => {
    const c = ctx ?? mainCtx();
    const opts2: DecisionOption[] = [];
    const bestOf = (list: (DecisionOption | null)[]) => (list.filter(Boolean) as DecisionOption[]).sort((a, b) => b.score - a.score)[0];
    const pushBest = (code: 'city' | 'settlement' | 'road', list: (DecisionOption | null)[], mk: (v: string, force: boolean) => DecisionOption | null) => {
      const best = bestOf(list);
      if (best) opts2.push(best);
      if (chosen.code === code && chosen.target && best?.target !== chosen.target) {
        const mine = mk(chosen.target, true);
        if (mine) opts2.push(mine);
      }
    };
    pushBest('city', c.cityOK ? legalCityVertices(view, mePid).map((v) => cityOpt(c, v)) : [], (v, f) => cityOpt(c, v, f));
    pushBest('settlement', c.settOK ? c.spots.map((v) => settOpt(c, v)) : [], (v, f) => settOpt(c, v, f));
    pushBest('road', c.pc.road < PIECES.roads ? legalRoadEdges(view, mePid).map((e) => roadOpt(c, e)) : [], (e, f) => roadOpt(c, e, f));
    const dev = env.devLeft() ? devOpt(c, chosen.code === 'dev') : null;
    if (dev) opts2.push(dev);
    if (knightsAvail > 0) opts2.push(knightOpt());
    const rk = risk(c.cards);
    opts2.push({ code: 'end', score: rk ? rk.v : 0, why: rk ? [rk] : [] });
    opts2.sort((a, b) => b.score - a.score);
    const chosenIndex = Math.max(0, opts2.findIndex((o) => o.code === chosen.code && (!chosen.target || o.target === chosen.target)));
    const bestIndex = opts2.findIndex((o) => !o.free);
    return { options: opts2, chosenIndex, bestIndex };
  };

  return { topo, hexById, view, hexInfo, spotInfo, vpOf, opps, topOpp, pieces, myPipsOn, knightTakesArmy, mainCtx, option, mainOptions };
}
