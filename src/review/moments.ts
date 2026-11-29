// Разбор по ходам: лента партии, варианты в каждой точке выбора и ключевые моменты (ошибки, упущенное, удачное).
//
// Как устроено. Партия проигрывается заново по логу: доска + расстановка + события дают ТОЧНОЕ открытое
// состояние (постройки, дороги, разбойник, награды, очки, число карт у каждого) — для законности ходов
// берутся те же функции, что в движке (legalSettlementVertices, legalRoadEdges, tradeRatios, longestRoadLength).
// Рука восстанавливается по событиям и точна, пока игрок не сбрасывал при семёрке (в логе только число карт):
// после сброса по каждому ресурсу держим границы [lo, hi], варианты считаем по гарантированному минимуму.
// Строки 'snap' (снимок рук, пишет сервер) снимают и эту неточность. Чужие руки наружу не отдаются.
//
// Без файлов и сети — для сервера и тестов.

import type { Board } from '../engine/board/generate';
import { topologyFor } from '../engine/board/geometry';
import { COSTS, DISCARD_LIMIT, LARGEST_ARMY_MIN, LAYOUTS, LONGEST_ROAD_MIN, PIECES } from '../engine/constants';
import { legalCityVertices, legalRoadEdges, legalSettlementVertices, satisfiesDistance, tradeRatios, type BoardView } from '../engine/rules/placement';
import { longestRoadLength, publicVictoryPoints } from '../engine/rules/scoring';
import { RESOURCES, TERRAIN_RESOURCE, emptyResources, type HarborType, type Resource, type ResourceMap } from '../engine/types';
import type { FinishedLike, LogLine } from './analyze';
import type {
  BankStep,
  Decision,
  DecisionOption,
  GamePlay,
  HexInfo,
  Moment,
  PlayAccuracy,
  PlayerRef,
  ReplayStep,
  ResCount,
  SpotInfo,
  TimelineAct,
  TimelineTurn,
  TurningPoint,
  WhyPart,
} from './types';

const PIPS: Record<number, number> = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };

/** Цена одной карты в очках оценки (поселение = 4 карты ≈ 10 за очко + доход). */
const CARD = 3;
/** Одно победное очко в очках оценки. */
const VP = 10;
/** Разрыв с лучшим вариантом, с которого момент попадает в разбор. */
export const GAP_MISSED = 6;
export const GAP_MISTAKE = 10;

export interface MomentsOptions {
  /** Цель партии (по умолчанию — из лога или 10). */
  vpToWin?: number;
  /** Где стоял разбойник в начале (по умолчанию — пустыня). */
  robber?: string;
}

export interface MomentsResult {
  moments: Moment[];
  turning: TurningPoint[];
  accuracy: PlayAccuracy;
  play: GamePlay;
  /** Моя рука в конце партии (для сверки с итоговым состоянием). */
  finalHand: ResourceMap;
  /** Число карт у каждого в конце (pid → карты) — для сверки. */
  finalCards: Record<string, number>;
}

/** Снимок рук из состояния партии — строка 'snap' серверного лога (и для тестов). Только в файл лога, игрокам не уходит. */
export function snapLine(st: {
  turn: number;
  logSeq: number;
  robberHex: string;
  players: Record<string, { resources: ResourceMap; devCards: { type: string }[]; knightsPlayed: number }>;
}): { type: 'snap'; after: number; turn: number; robber: string; p: Record<string, { r: number[]; d: number[]; k: number }> } {
  const p: Record<string, { r: number[]; d: number[]; k: number }> = {};
  for (const [pid, pl] of Object.entries(st.players)) {
    const count = (t: string) => pl.devCards.filter((c) => c.type === t).length;
    p[pid] = {
      r: RESOURCES.map((r) => pl.resources[r] ?? 0),
      d: [count('knight'), count('victoryPoint'), count('roadBuilding'), count('yearOfPlenty'), count('monopoly')],
      k: pl.knightsPlayed ?? 0,
    };
  }
  return { type: 'snap', after: st.logSeq, turn: st.turn, robber: st.robberHex, p };
}

/** Рука с границами: lo — точно есть, hi — не больше; total известен всегда (число карт открыто). */
class Hand {
  lo = emptyResources();
  hi = emptyResources();
  total = 0;
  get exact(): boolean {
    return RESOURCES.every((r) => this.lo[r] === this.hi[r]);
  }
  add(m: Partial<ResourceMap> | undefined, sign: 1 | -1 = 1): void {
    for (const r of RESOURCES) {
      const d = sign * (m?.[r] ?? 0);
      if (!d) continue;
      this.lo[r] += d;
      this.hi[r] += d;
      this.total += d;
    }
    this.fix();
  }
  /** Ушло k неизвестных карт (сброс при семёрке). */
  loseUnknown(k: number): void {
    this.total -= k;
    for (const r of RESOURCES) this.lo[r] = Math.max(0, this.lo[r] - k);
    this.fix();
  }
  /** Весь ресурс ушёл (чужая монополия); вернуть, сколько это было (точно или оценка снизу). */
  wipe(r: Resource, known?: number): number {
    const n = known ?? this.lo[r];
    this.lo[r] = 0;
    this.hi[r] = 0;
    this.total -= n;
    this.fix();
    return n;
  }
  set(m: Partial<ResourceMap>): void {
    this.total = 0;
    for (const r of RESOURCES) {
      this.lo[r] = this.hi[r] = m[r] ?? 0;
      this.total += this.lo[r];
    }
  }
  private fix(): void {
    for (const r of RESOURCES) {
      this.lo[r] = Math.max(0, this.lo[r]);
      this.hi[r] = Math.max(this.lo[r], this.hi[r]);
    }
    const sumLo = RESOURCES.reduce((a, r) => a + this.lo[r], 0);
    if (this.total < sumLo) this.total = sumLo;
    const slack = this.total - sumLo;
    for (const r of RESOURCES) this.hi[r] = Math.min(this.hi[r], this.lo[r] + slack);
    const sumHi = RESOURCES.reduce((a, r) => a + this.hi[r], 0);
    for (const r of RESOURCES) this.lo[r] = Math.max(this.lo[r], this.total - (sumHi - this.hi[r]));
  }
}

const r1 = (x: number) => Math.round(x * 10) / 10;
const compact = (m: Partial<ResourceMap>): ResCount => {
  const out: ResCount = {};
  for (const r of RESOURCES) if (m[r]) out[r] = m[r];
  return out;
};
const missing = (hand: ResourceMap, cost: ResourceMap) => RESOURCES.reduce((a, r) => a + Math.max(0, cost[r] - hand[r]), 0);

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

type Built = { owner: string; kind: 'settlement' | 'city' };

export function analyzeMoments(seg: LogLine[], board: Board, g: FinishedLike, meSet: Set<string>, opts: MomentsOptions = {}): MomentsResult {
  const mePid = g.players.find((p) => meSet.has(p.pid))!.pid;
  const order = ((seg[0]?.order as string[] | undefined) ?? g.players.map((p) => p.pid)).slice();
  const n = Math.max(1, order.length);
  const topo = topologyFor(board.layout);
  const hexById = new Map(board.hexes.map((h) => [h.id, h]));
  const won = seg.find((e) => e.type === 'gameWon');
  const wonPts = Number(won?.points) || 10;
  const T = opts.vpToWin ?? (wonPts < 10 ? wonPts : 10);
  const t0 = seg[0]?.t ?? 0;
  const sec = (t: number) => Math.max(0, Math.round((t - t0) / 1000));
  const round = (t: number) => Math.floor((t + n - 1) / n);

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
  const buildings: Record<string, Built> = {};
  const roads: Record<string, string> = {};
  const view = { board, buildings, roads } as unknown as BoardView;
  let robber: string | undefined = opts.robber ?? (board.hexes.filter((h) => h.terrain === 'desert').length === 1 ? board.hexes.find((h) => h.terrain === 'desert')!.id : undefined);
  const hands: Record<string, Hand> = {};
  for (const p of new Set([...order, ...g.players.map((x) => x.pid)])) hands[p] = new Hand();
  const hand = (p: string) => (hands[p] ??= new Hand());
  const my = hand(mePid);
  const knights: Record<string, number> = {};
  let lr: string | undefined;
  let la: string | undefined;
  let devBought = 0;
  const deckSize = Object.values(LAYOUTS[board.layout].devCards).reduce((a, b) => a + b, 0);
  let away = false;
  let handEverInexact = false;

  const vpOf = (p: string) => publicVictoryPoints({ buildings, longestRoad: lr, largestArmy: la } as never, p);
  const opps = order.filter((p) => p !== mePid);
  const topOpp = (): string => opps.reduce((a, b) => (vpOf(b) > vpOf(a) ? b : a), opps[0]);
  const ref = (pid: string, live = false): PlayerRef => {
    const seat = g.players.findIndex((p) => p.pid === pid);
    const p = g.players[seat];
    return {
      seat,
      name: p?.name ?? '',
      ...(pid === mePid ? { me: true } : {}),
      ...(p?.bot ? { bot: p.bot } : {}),
      ...(live ? { vp: vpOf(pid), cards: hand(pid).total } : {}),
    };
  };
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
  const total = (why: WhyPart[]) => r1(why.reduce((a, w) => a + w.v, 0));

  // ── мои карты развития: нижняя граница «воин точно был на руке» ──
  const myBuys: number[] = [];
  const myKnightPlays: number[] = [];
  {
    let t = 0;
    for (const e of seg) {
      if (e.type === 'turnStarted') t = e.turn as number;
      else if (e.type === 'devCardBought' && e.player === mePid) myBuys.push(t);
      else if (e.type === 'devCardPlayed' && e.player === mePid && e.card === 'knight') myKnightPlays.push(t);
    }
  }
  const knightLower = (turn: number) => Math.max(0, myKnightPlays.filter((t) => t >= turn).length - myBuys.filter((t) => t >= turn).length);
  let snapKnights: number | undefined;

  // ── результат ──
  const timeline: TimelineTurn[] = [];
  const steps: ReplayStep[] = [];
  const robber0 = robber;
  const decisions: Decision[] = [];
  const moments: Moment[] = [];
  const vpSeries: { turn: number; vp: Record<string, number> }[] = [];
  const myActs: { turn: number; code: string }[] = [];

  // ── оценка вариантов основной фазы ──
  interface MainCtx {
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
  const mainCtx = (): MainCtx => {
    const pc = pieces(mePid);
    const spots = legalSettlementVertices(view, mePid);
    const lens = Object.fromEntries(order.map((p) => [p, longestRoadLength(view, p)]));
    return {
      H: { ...my.lo },
      cards: my.total,
      ratios: tradeRatios(view, mePid),
      spots,
      cityOK: pc.city < PIECES.cities && legalCityVertices(view, mePid).length > 0,
      settOK: pc.sett < PIECES.settlements && spots.length > 0,
      pc,
      st: stage(),
      myVp: vpOf(mePid),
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
        .filter((p) => RESOURCES.every((r) => hand(p).lo[r] >= (tg.get[r] ?? 0)))
        .sort((a, b) => vpOf(a) - vpOf(b))[0];
      if (!partner) return null;
      trade = { with: ref(partner, true), give: compact(tg.give), get: compact(tg.get) };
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
    if (la !== mePid) {
      const need = Math.max(LARGEST_ARMY_MIN, (la ? knights[la] ?? 0 : 0) + 1) - (knights[mePid] ?? 0);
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
  const knightTakesArmy = () => la !== mePid && (knights[mePid] ?? 0) + 1 >= Math.max(LARGEST_ARMY_MIN, (la ? knights[la] ?? 0 : 0) + 1);
  const knightOpt = (): DecisionOption => {
    const why: WhyPart[] = [{ k: 'steal', v: CARD }];
    if (knightTakesArmy()) why.push({ k: 'army', v: 2 * VP, n: (knights[mePid] ?? 0) + 1 });
    const blocked = myPipsOn(robber);
    if (blocked) why.push({ k: 'unblock', v: r1(blocked * 1.5), n: blocked });
    return { code: 'knight', free: true, score: total(why), why };
  };

  /** Варианты основной фазы: лучший город, лучшее поселение, лучшая дорога, карта развития, воин, «копить». */
  const mainOptions = (chosen: { code: 'city' | 'settlement' | 'road' | 'dev' | 'end'; target?: string }, knightsAvail: number): { options: DecisionOption[]; chosenIndex: number; bestIndex: number } => {
    const c = mainCtx();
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
    const dev = devBought < deckSize ? devOpt(c, chosen.code === 'dev') : null;
    if (dev) opts2.push(dev);
    if (knightsAvail > 0) opts2.push(knightOpt());
    const rk = risk(c.cards);
    opts2.push({ code: 'end', score: rk ? rk.v : 0, why: rk ? [rk] : [] });
    opts2.sort((a, b) => b.score - a.score);
    const chosenIndex = Math.max(0, opts2.findIndex((o) => o.code === chosen.code && (!chosen.target || o.target === chosen.target)));
    const bestIndex = opts2.findIndex((o) => !o.free);
    return { options: opts2, chosenIndex, bestIndex };
  };

  // ── ход за ходом ──
  let turn = 0;
  let curPid = '';
  let cur = null as TimelineTurn | null;
  let turnT = t0;
  let lastT = t0;
  let devPlayedThisTurn = false;
  let knightsAvail = 0;
  let pendingKnight = false;
  let myTurnDecisions: { idx: number; pos: number }[] = [];
  let myTurnActs: string[] = [];
  let lastEnd = null as { turn: number; cards: number; could?: DecisionOption } | null;
  let roadRun = null as { turns: number[]; hadSpot: boolean; at: number } | null;
  const endFlags: { turn: number; m: Extract<Moment, { kind: 'option' }> }[] = [];
  const knightHold: { turn: number; at: number; reason: 'blocked' | 'army'; hex?: HexInfo; pips?: number }[] = [];
  const mySetup: string[] = [];
  const expected: Record<string, number> = {};
  const got: Record<string, number> = {};
  let blockedCards = 0;
  let robbedMe = 0;
  let stolenFromMe = 0;

  const closeRoadRun = () => {
    if (roadRun && roadRun.turns.length >= 4) {
      const from = roadRun.turns[0];
      moments.push({
        kind: 'roadSpree',
        severity: 'missed',
        turn: from,
        round: round(from),
        at: roadRun.at,
        roads: roadRun.turns.length,
        from,
        to: roadRun.turns[roadRun.turns.length - 1],
        hadSpot: roadRun.hadSpot,
        impact: { cards: roadRun.turns.length * 2 },
      });
    }
    roadRun = null;
  };

  const addDecision = (d: Decision): number => {
    d.step = steps.length;
    decisions.push(d);
    const idx = decisions.length - 1;
    if (cur) (cur.decisions ??= []).push(idx);
    return idx;
  };

  const mainDecision = (t: number, chosen: { code: 'city' | 'settlement' | 'road' | 'dev' | 'end'; target?: string }) => {
    const { options, chosenIndex, bestIndex } = mainOptions(chosen, devPlayedThisTurn ? 0 : knightsAvail);
    const d: Decision = {
      turn,
      round: round(turn),
      at: sec(t),
      phase: 'main',
      hand: compact(my.lo),
      handExact: my.exact,
      options,
      chosenIndex,
      bestIndex,
      gap: r1(Math.max(0, options[bestIndex].score - options[chosenIndex].score)),
    };
    const idx = addDecision(d);
    myTurnDecisions.push({ idx, pos: myTurnActs.length });
    return idx;
  };

  /** Конец моего хода: точка «закончил ход», проверка «лучший вариант сделал позже», моменты. */
  const finishMyTurn = (t: number, gameOver: boolean) => {
    if (away) return;
    if (!gameOver) {
      mainDecision(t, { code: 'end' });
      const d = decisions[decisions.length - 1];
      lastEnd = { turn, cards: my.total, could: d.options[d.bestIndex].code !== 'end' ? d.options[d.bestIndex] : undefined };
    }
    for (const { idx, pos } of myTurnDecisions) {
      const d = decisions[idx];
      const best = d.options[d.bestIndex];
      const chosen = d.options[d.chosenIndex];
      if (d.bestIndex === d.chosenIndex) {
        const top = chosen.why.find((w) => w.k === 'lr' || w.k === 'win');
        if (top && chosen.code !== 'end')
          moments.push({ kind: 'goodOption', severity: 'good', turn: d.turn, round: d.round, at: d.at, decision: idx, hand: d.hand ?? {}, chosen, impact: { vp: top.k === 'lr' ? 2 : 1 } });
        continue;
      }
      // Сделал лучший вариант позже в этот же ход; или дорога была первым шагом связки
      // (вторая дорога взяла «Самую длинную дорогу» / за дорогой сразу поставил поселение) — не ошибка
      const rest = myTurnActs.slice(pos + 1);
      const combo =
        chosen.code === 'road' &&
        (rest.includes('settlement') || myTurnDecisions.some((x) => x.pos > pos && decisions[x.idx].options[decisions[x.idx].chosenIndex].why.some((w) => w.k === 'lr' || w.k === 'win')));
      const later = rest.includes(best.code) || combo;
      if (later) {
        d.doneLater = true;
        continue;
      }
      // Лучший вариант шёл через обмен с игроком, а я в этот ход предлагал обмены — пытался, бот отказал
      if (best.trade && (cur?.offers ?? 0) > 0) {
        d.tried = true;
        continue;
      }
      // Две дороги сравниваем, только если другая сразу давала «Самую длинную дорогу» (оценка «куда вести дорогу» грубая)
      if (chosen.code === best.code && best.code === 'road' && !best.why.some((w) => w.k === 'lr')) continue;
      if (d.gap < GAP_MISSED) continue;
      const vp = best.why.find((w) => w.k === 'vp' || w.k === 'lr');
      const prod = best.why.find((w) => w.k === 'prod');
      const m: Extract<Moment, { kind: 'option' }> = {
        kind: 'option',
        severity: d.gap >= GAP_MISTAKE ? 'mistake' : 'missed',
        turn: d.turn,
        round: d.round,
        at: d.at,
        decision: idx,
        hand: d.hand ?? {},
        handExact: d.handExact,
        chosen,
        best,
        gap: d.gap,
        repeat: 1,
        impact: { ...(vp ? { vp: vp.k === 'lr' ? 2 : 1 } : {}), ...(prod?.n ? { pips: prod.n } : {}) },
      };
      if (chosen.code === 'end') endFlags.push({ turn: d.turn, m });
      else moments.push(m);
    }
    myTurnDecisions = [];
  };

  const closeTurn = (t: number) => {
    if (!cur) return;
    cur.dur = Math.max(0, sec(t) - cur.at);
    const lead = topOpp();
    cur.vp = vpOf(mePid);
    cur.lead = lead ? vpOf(lead) : 0;
    cur.leader = lead ? ref(lead).seat : -1;
    cur.cards = my.total;
    if (cur.me) cur.hand = compact(my.lo);
    if (cur.turn > 0) vpSeries.push({ turn: cur.turn, vp: Object.fromEntries(order.map((p) => [p, vpOf(p)])) });
    cur = null;
  };
  const openTurn = (tn: number, pid: string, t: number) => {
    cur = { turn: tn, round: round(tn), who: ref(pid), me: pid === mePid, at: sec(t), dur: 0, acts: [], cards: 0, vp: 0, lead: 0, leader: -1, ...(pid === mePid && away ? { away: true } : {}) };
    timeline.push(cur);
  };
  const act = (a: TimelineAct) => cur?.acts.push(a);
  const addGain = (m: Partial<ResourceMap> | undefined) => {
    if (!cur || !m) return;
    const gsum: ResCount = { ...(cur.gained ?? {}) };
    for (const r of RESOURCES) if (m[r]) gsum[r] = (gsum[r] ?? 0) + m[r]!;
    if (Object.keys(gsum).length) cur.gained = gsum;
  };

  for (let i = 0; i < seg.length; i++) {
    const e = seg[i];
    const t = e.t;
    lastT = t;
    const p = e.player as string | undefined;
    const mine = p === mePid;
    const myMove = mine && curPid === mePid && !away;
    switch (e.type) {
      case 'snap': {
        const snap = (e.p as Record<string, { r: number[]; d: number[] }>) ?? {};
        for (const [pid, s] of Object.entries(snap)) {
          const m = emptyResources();
          RESOURCES.forEach((r, k) => (m[r] = s.r?.[k] ?? 0));
          hand(pid).set(m);
        }
        if (snap[mePid]) snapKnights = snap[mePid].d?.[0] ?? 0;
        if (typeof e.robber === 'string') robber = e.robber;
        break;
      }
      case 'turnStarted': {
        if (curPid === mePid && turn > 0) finishMyTurn(t, false);
        closeTurn(t);
        turn = e.turn as number;
        curPid = p!;
        turnT = t;
        devPlayedThisTurn = false;
        pendingKnight = false;
        myTurnActs = [];
        myTurnDecisions = [];
        openTurn(turn, curPid, t);
        if (curPid === mePid) {
          knightsAvail = Math.max(knightLower(turn), snapKnights ?? 0);
        }
        break;
      }
      case 'setupResources':
        hand(p!).add(e.gains as Partial<ResourceMap>);
        if (mine) addGain(e.gains as Partial<ResourceMap>);
        break;
      case 'diceRolled':
        if (cur) {
          cur.dice = e.dice as [number, number];
          cur.total = e.total as number;
        }
        // Ожидаемый доход с этого броска (по точкам построек, гекс под разбойником не считается) — для «везения»
        for (const [v, b] of Object.entries(buildings)) {
          let pv = 0;
          for (const h of topo.vertices.get(v)?.hexes ?? []) if (h !== robber) pv += hexInfo(h).pips;
          expected[b.owner] = (expected[b.owner] ?? 0) + (pv * (b.kind === 'city' ? 2 : 1)) / 36;
        }
        if (robber && hexById.get(robber)?.number === e.total) {
          let lost = 0;
          for (const v of topo.hexes.get(robber)?.vertices ?? []) if (buildings[v]?.owner === mePid) lost += buildings[v].kind === 'city' ? 2 : 1;
          blockedCards += lost;
        }
        break;
      case 'produced':
        for (const [pid, gains] of Object.entries((e.gains as Record<string, Partial<ResourceMap>>) ?? {})) {
          hand(pid).add(gains);
          got[pid] = (got[pid] ?? 0) + RESOURCES.reduce((a, r) => a + (gains[r] ?? 0), 0);
          if (pid === mePid) addGain(gains);
        }
        break;
      case 'built': {
        const kind = e.kind as 'road' | 'settlement' | 'city';
        const at = e.at as string;
        const free = !!e.free;
        if (turn === 0 && (!cur || cur.who.seat !== ref(p!).seat || kind === 'settlement')) {
          closeTurn(t);
          openTurn(0, p!, t);
          curPid = p!;
        }
        // Точка выбора — до того, как постройка легла на поле
        if (mine && turn === 0 && kind === 'settlement' && !away) {
          const first = mySetup[0] ? new Set(spotInfo(mySetup[0]).hexes.map((h) => h.res).filter(Boolean)) : null;
          const score = (v: string): DecisionOption => {
            const s = spotInfo(v);
            const res = new Set(s.hexes.map((h) => h.res).filter(Boolean));
            const why: WhyPart[] = [{ k: 'prod', v: s.pips, n: s.pips }, { k: 'diversity', v: res.size, n: res.size }];
            if (first) {
              const fresh = [...res].filter((r) => !first.has(r)).length;
              if (fresh) why.push({ k: 'newRes', v: fresh * 2.5, n: fresh });
            }
            if (s.harbor) why.push({ k: 'harbor', v: 1 });
            return { code: 'spot', target: v, spot: s, score: total(why), why };
          };
          const all = legalSettlementVertices(view, mePid, true).map(score).sort((a, b) => b.score - a.score);
          const options = all.slice(0, 5);
          let chosenIndex = options.findIndex((o) => o.target === at);
          if (chosenIndex < 0) {
            options.push(all.find((o) => o.target === at) ?? score(at));
            chosenIndex = options.length - 1;
          }
          const gap = r1(options[0].score - options[chosenIndex].score);
          const idx = addDecision({ turn: 0, round: 0, at: sec(t), phase: 'setup', handExact: true, options, chosenIndex, bestIndex: 0, gap });
          const nth = (mySetup.length + 1) as 1 | 2;
          if (gap >= 3 || gap < 1)
            moments.push({
              kind: 'setup',
              severity: gap >= 5 ? 'mistake' : gap >= 3 ? 'missed' : 'good',
              turn: 0,
              round: 0,
              at: sec(t),
              decision: idx,
              n: nth,
              ...(nth === 2 ? { lacks: RESOURCES.filter((r) => ![at, ...mySetup].some((v) => spotInfo(v).hexes.some((h) => h.res === r))) } : {}),
              chosen: options[chosenIndex],
              best: options[0],
              gap,
              ...(options[0].spot!.pips > options[chosenIndex].spot!.pips ? { impact: { pips: options[0].spot!.pips - options[chosenIndex].spot!.pips } } : {}),
            });
          mySetup.push(at);
        }
        if (myMove && turn > 0 && !free) {
          if (kind === 'road') {
            if (!roadRun) roadRun = { turns: [], hadSpot: legalSettlementVertices(view, mePid).length > 0 && pieces(mePid).sett < PIECES.settlements, at: sec(t) };
            roadRun.turns.push(turn);
          } else if (kind === 'settlement') closeRoadRun();
          mainDecision(t, { code: kind, target: at });
        }
        if (mine && turn > 0 && curPid === mePid) {
          myTurnActs.push(kind);
          if (!away) myActs.push({ turn, code: kind });
        }
        if (kind === 'road') roads[at] = p!;
        else buildings[at] = { owner: p!, kind };
        steps.push([turn, ref(p!).seat, kind === 'road' ? 'r' : kind === 'city' ? 'c' : 's', at]);
        if (!free) hand(p!).add(COSTS[kind], -1);
        if (mine || kind !== 'road') act({ a: kind, at: sec(t), target: at, ...(free ? { free: true } : {}), ...(kind !== 'road' ? { spot: spotInfo(at) } : {}) });
        else if (cur && turn > 0) cur.roads = (cur.roads ?? 0) + 1;
        break;
      }
      case 'devCardBought':
        if (myMove) mainDecision(t, { code: 'dev' });
        if (mine && curPid === mePid) {
          myTurnActs.push('dev');
          if (!away) myActs.push({ turn, code: 'dev' });
        }
        devBought++;
        hand(p!).add(COSTS.devCard, -1);
        if (mine) act({ a: 'dev', at: sec(t) });
        else if (cur) cur.devs = (cur.devs ?? 0) + 1;
        break;
      case 'devCardPlayed': {
        const card = e.card as 'knight' | 'roadBuilding' | 'yearOfPlenty' | 'monopoly';
        if (card === 'knight') {
          knights[p!] = (knights[p!] ?? 0) + 1;
          pendingKnight = true;
          if (mine) knightsAvail = Math.max(0, knightsAvail - 1);
        }
        if (mine) {
          devPlayedThisTurn = true;
          if (snapKnights !== undefined && card === 'knight') snapKnights = Math.max(0, snapKnights - 1);
        }
        act({ a: 'play', at: sec(t), card });
        break;
      }
      case 'yearOfPlenty': {
        const list = (e.resources as Resource[]) ?? [];
        const m: Partial<ResourceMap> = {};
        for (const r of list) m[r] = (m[r] ?? 0) + 1;
        hand(p!).add(m);
        const last = cur?.acts[cur.acts.length - 1];
        if (last?.a === 'play' && mine) last.resources = list;
        break;
      }
      case 'monopoly': {
        const r = e.resource as Resource;
        const tot = Number(e.total) || 0;
        const victims = order.filter((x) => x !== p);
        const exact = victims.filter((x) => hand(x).lo[r] === hand(x).hi[r]);
        let left = tot;
        for (const x of exact) left -= hand(x).wipe(r);
        const rest = victims.filter((x) => !exact.includes(x));
        rest.forEach((x, k) => {
          const share = k === rest.length - 1 ? Math.max(0, left) : Math.min(left, hand(x).lo[r]);
          left -= hand(x).wipe(r, share);
        });
        hand(p!).add({ [r]: tot });
        const last = cur?.acts[cur.acts.length - 1];
        if (last?.a === 'play') {
          last.resource = r;
          last.total = tot;
        }
        if (myMove && (tot <= 1 || tot >= 4))
          moments.push({ kind: 'monopoly', severity: tot <= 1 ? 'mistake' : 'good', turn, round: round(turn), at: sec(t), resource: r, total: tot, impact: { cards: tot } });
        break;
      }
      case 'bankTrade': {
        const give = e.give as Resource;
        const receive = e.receive as Resource;
        hand(p!).add({ [give]: Number(e.giveCount) }, -1);
        hand(p!).add({ [receive]: Number(e.receiveCount) });
        if (mine) act({ a: 'bank', at: sec(t), give, giveCount: Number(e.giveCount), receive, receiveCount: Number(e.receiveCount) });
        break;
      }
      case 'tradeOffered':
        if (mine && cur) cur.offers = (cur.offers ?? 0) + 1;
        break;
      case 'tradeCompleted': {
        const from = e.from as string;
        const to = e.to as string;
        const give = e.give as ResourceMap;
        const want = e.want as ResourceMap;
        if (from === mePid || to === mePid) {
          const partner = from === mePid ? to : from;
          const gave = compact(from === mePid ? give : want);
          const got = compact(from === mePid ? want : give);
          const pv = vpOf(partner);
          const mv = vpOf(mePid);
          if (!away && pv >= T - 3 && pv > mv)
            moments.push({ kind: 'fedLeader', severity: 'mistake', turn, round: round(turn), at: sec(t), partner: ref(partner, true), gave, got, myVp: mv });
          act({ a: 'trade', at: sec(t), with: ref(partner), gave, got });
        }
        hand(from).add(give, -1);
        hand(from).add(want);
        hand(to).add(want, -1);
        hand(to).add(give);
        break;
      }
      case 'discarded': {
        const count = Number(e.count) || 0;
        if (mine) {
          if (!away && lastEnd && lastEnd.cards > DISCARD_LIMIT)
            moments.push({
              kind: 'discard',
              severity: 'mistake',
              turn: lastEnd.turn,
              round: round(lastEnd.turn),
              at: sec(t),
              cards: lastEnd.cards,
              lost: count,
              sevenTurn: turn,
              ...(lastEnd.could ? { could: lastEnd.could } : {}),
              impact: { cards: count },
            });
          lastEnd = null;
          act({ a: 'discard', at: sec(t), count });
        }
        hand(p!).loseUnknown(count);
        if (mine && !my.exact) handEverInexact = true;
        break;
      }
      case 'robberMoved': {
        const hex = e.hex as string;
        const nx = seg[i + 1];
        const victim = nx?.type === 'stole' && nx.thief === p ? (nx.victim as string) : undefined;
        if (myMove) {
          const leaderPid = topOpp();
          const leader = leaderPid && vpOf(leaderPid) >= T - 3 ? leaderPid : undefined;
          const myVp = vpOf(mePid);
          const all: DecisionOption[] = [];
          for (const h of board.hexes) {
            if (h.id === robber) continue;
            const info = hexInfo(h.id);
            const mult: Record<string, number> = {};
            for (const v of topo.hexes.get(h.id)!.vertices) {
              const b = buildings[v];
              if (b) mult[b.owner] = (mult[b.owner] ?? 0) + (b.kind === 'city' ? 2 : 1);
            }
            const others = Object.keys(mult).filter((x) => x !== mePid);
            const base: WhyPart[] = [];
            const raw = others.reduce((a, x) => a + mult[x] * info.pips, 0);
            if (raw) base.push({ k: 'block', v: r1(raw * 0.8), n: raw });
            let lead = 0;
            for (const x of others) {
              const w = (vpOf(x) >= T - 3 ? 1 : 0) + (x === leaderPid && vpOf(x) > myVp ? 0.5 : 0);
              lead += mult[x] * info.pips * 0.8 * w;
            }
            if (mult[mePid]) base.push({ k: 'self', v: -r1(mult[mePid] * info.pips * 2), n: mult[mePid] * info.pips });
            const cands = others.filter((x) => hand(x).total > 0);
            const owners = others.map((x) => ref(x, true));
            for (const vic of cands.length ? cands : [undefined]) {
              const why = [...base];
              const l = lead + (vic && vic === leaderPid ? 2 : 0);
              if (l) why.push({ k: 'leader', v: r1(l) });
              if (vic) why.push({ k: 'steal', v: CARD });
              all.push({ code: 'hex', target: h.id, hex: info, ...(owners.length ? { owners } : {}), ...(vic ? { victim: ref(vic, true) } : {}), score: total(why), why });
            }
          }
          all.sort((a, b) => b.score - a.score);
          const same = (o: DecisionOption) => o.target === hex && (o.victim?.seat ?? -1) === (victim ? ref(victim).seat : -1);
          const options = all.slice(0, 5);
          let chosenIndex = options.findIndex(same);
          if (chosenIndex < 0) {
            const mineOpt = all.find(same) ?? all.find((o) => o.target === hex);
            if (mineOpt) {
              options.push(mineOpt);
              chosenIndex = options.length - 1;
            }
          }
          if (chosenIndex >= 0) {
            const chosen = options[chosenIndex];
            const best = options[0];
            const gap = r1(best.score - chosen.score);
            const idx = addDecision({ turn, round: round(turn), at: sec(t), phase: 'robber', hand: compact(my.lo), handExact: my.exact, options, chosenIndex, bestIndex: 0, gap });
            const touches = (o: DecisionOption, pid: string | undefined) => !!pid && !!o.owners?.some((x) => x.seat === ref(pid).seat);
            const self = chosen.why.some((w) => w.k === 'self');
            // Соперники в шаге от победы (от цели минус 3 очка): если выбранный гекс задел хоть одного — лидер не «забыт»
            const threats = opps.filter((x) => vpOf(x) >= T - 3);
            const hitsThreat = threats.some((x) => touches(chosen, x));
            const reason = self
              ? 'selfBlock'
              : leader && !hitsThreat && touches(best, leader) && gap >= 4
                ? 'leaderIgnored'
                : gap >= GAP_MISTAKE
                  ? 'weak'
                  : leader && touches(chosen, leader) && gap <= 2
                    ? 'leaderHit'
                    : null;
            if (reason)
              moments.push({
                kind: 'robber',
                severity: reason === 'leaderHit' ? 'good' : reason === 'weak' ? 'missed' : 'mistake',
                turn,
                round: round(turn),
                at: sec(t),
                decision: idx,
                reason,
                by: pendingKnight ? 'knight' : 'seven',
                chosen,
                best,
                gap,
                ...(leader ? { leader: ref(leader, true) } : {}),
              });
          }
        }
        if (!mine && myPipsOn(hex) > 0) robbedMe++;
        robber = hex;
        steps.push([turn, ref(p!).seat, 'x', hex]);
        pendingKnight = false;
        act({ a: 'robber', at: sec(t), hex: hexInfo(hex), ...(victim ? { victim: ref(victim) } : {}) });
        break;
      }
      case 'stole': {
        const thief = e.thief as string;
        const victim = e.victim as string;
        const res = e.resource as Resource | undefined;
        if (res) {
          hand(thief).add({ [res]: 1 });
          hand(victim).add({ [res]: 1 }, -1);
        } else {
          hand(thief).total += 1;
          hand(victim).loseUnknown(1);
        }
        if (victim === mePid) stolenFromMe++;
        const last = cur?.acts[cur.acts.length - 1];
        if (last?.a === 'robber' && res && (thief === mePid || victim === mePid)) last.resource = res;
        break;
      }
      case 'longestRoad': {
        const to = e.player as string | undefined;
        const size = Number(e.length) || 0;
        if (to === mePid && lr !== mePid) {
          moments.push({ kind: 'award', severity: 'good', turn, round: round(turn), at: sec(t), award: 'longestRoad', gained: true, size, impact: { vp: 2 } });
          roadRun = null;
        } else if (lr === mePid && to !== mePid && !away)
          moments.push({ kind: 'award', severity: 'missed', turn, round: round(turn), at: sec(t), award: 'longestRoad', gained: false, ...(to ? { by: ref(to, true) } : {}), size, impact: { vp: -2 } });
        lr = to;
        act({ a: 'award', at: sec(t), award: 'longestRoad', ...(to ? { to: ref(to) } : {}), size });
        break;
      }
      case 'largestArmy': {
        const to = e.player as string;
        const size = Number(e.knights) || 0;
        if (to === mePid) moments.push({ kind: 'award', severity: 'good', turn, round: round(turn), at: sec(t), award: 'largestArmy', gained: true, size, impact: { vp: 2 } });
        else if (la === mePid && !away)
          moments.push({ kind: 'award', severity: 'missed', turn, round: round(turn), at: sec(t), award: 'largestArmy', gained: false, by: ref(to, true), size, impact: { vp: -2 } });
        la = to;
        act({ a: 'award', at: sec(t), award: 'largestArmy', to: ref(to), size });
        break;
      }
      case 'playerLeft':
      case 'playerKicked':
        if (mine) {
          away = true;
          if (cur?.me) cur.away = true;
          act({ a: 'left', at: sec(t) });
        }
        break;
      case 'playerReturned':
        if (mine) {
          away = false;
          act({ a: 'returned', at: sec(t) });
        }
        break;
      case 'gameWon':
        act({ a: 'won', at: sec(t), points: Number(e.points) || 0 });
        if (curPid === mePid) finishMyTurn(t, true);
        break;
    }
    // Воин на руке, а не сыгран: проверяем один раз за мой ход — перед его концом
    const nx = seg[i + 1];
    if (curPid === mePid && turn > 0 && !away && (nx?.type === 'turnStarted' || !nx) && e.type !== 'gameWon' && knightsAvail > 0 && !devPlayedThisTurn) {
      const blocked = myPipsOn(robber);
      if (knightTakesArmy()) knightHold.push({ turn, at: sec(turnT), reason: 'army' });
      else if (blocked >= 2) knightHold.push({ turn, at: sec(turnT), reason: 'blocked', hex: hexInfo(robber!), pips: blocked });
    }
  }
  closeTurn(lastT);
  closeRoadRun();

  // ── серии: «закончил ход, хотя мог строить» несколько ходов подряд — один момент ──
  for (let i = 0; i < endFlags.length; i++) {
    const first = endFlags[i];
    let last = first;
    // Тот же упущенный вариант в следующие мои ходы (пока я его так и не сделал) — одна запись со счётчиком
    let count = 1;
    while (
      i + 1 < endFlags.length &&
      endFlags[i + 1].m.best.code === first.m.best.code &&
      (endFlags[i + 1].m.best.code !== 'road' || endFlags[i + 1].m.best.target === first.m.best.target) &&
      !myActs.some((a) => a.code === first.m.best.code && a.turn > last.turn && a.turn < endFlags[i + 1].turn)
    ) {
      last = endFlags[++i];
      count++;
    }
    first.m.repeat = count;
    const done = myActs.find((a) => a.turn > last.turn && a.code === first.m.best.code);
    if (done) first.m.doneTurn = done.turn;
    first.m.impact = { ...first.m.impact, turns: done ? (done.turn - first.turn) / n : first.m.repeat };
    moments.push(first.m);
  }
  for (let i = 0; i < knightHold.length; i++) {
    const first = knightHold[i];
    let last = first;
    while (i + 1 < knightHold.length && knightHold[i + 1].turn === last.turn + n && knightHold[i + 1].reason === first.reason) last = knightHold[++i];
    const turns = (last.turn - first.turn) / n + 1;
    const played = myKnightPlays.find((t) => t > last.turn);
    moments.push({
      kind: 'knightHeld',
      severity: first.reason === 'army' || turns >= 2 ? 'mistake' : 'missed',
      turn: first.turn,
      round: round(first.turn),
      at: first.at,
      reason: first.reason,
      from: first.turn,
      to: last.turn,
      ...(first.hex ? { hex: first.hex, pips: first.pips } : {}),
      ...(played ? { playedTurn: played } : {}),
      impact: { turns, ...(first.reason === 'army' ? { vp: 2 } : { pips: first.pips }) },
    });
  }
  // Когда упущенное всё же было сделано: для «Самой длинной дороги» — ход, когда я её взял
  for (const m of moments) {
    if (m.kind !== 'option' || m.doneTurn !== undefined || m.chosen.code === 'end') continue;
    const viaLr = m.best.why.some((w) => w.k === 'lr');
    const done = viaLr
      ? moments.find((x) => x.kind === 'award' && x.award === 'longestRoad' && x.gained && x.turn > m.turn)?.turn
      : myActs.find((a) => a.turn > m.turn && a.code === m.best.code)?.turn;
    if (done !== undefined) {
      m.doneTurn = done;
      m.impact = { ...m.impact, turns: Math.round((done - m.turn) / n) };
    }
  }
  moments.sort((a, b) => a.turn - b.turn || a.at - b.at);

  // ── переломные точки ──
  const turning: TurningPoint[] = [];
  const winner = g.players.find((p) => p.winner)?.pid;
  const lastRow = vpSeries[vpSeries.length - 1];
  if (lastRow) {
    if (winner && winner !== mePid) {
      let k = vpSeries.length - 1;
      while (k >= 0 && vpSeries[k].vp[winner] > vpSeries[k].vp[mePid]) k--;
      const row = vpSeries[k + 1];
      if (row) turning.push({ code: 'ahead', turn: row.turn, round: round(row.turn), vp: row.vp[mePid], top: row.vp[winner], by: ref(winner) });
      const back = vpSeries.find((r) => r.turn >= lastRow.turn - 2 * n) ?? vpSeries[0];
      if (lastRow.vp[winner] - back.vp[winner] >= 3)
        turning.push({ code: 'sprint', turn: back.turn, round: round(back.turn), by: ref(winner), fromVp: back.vp[winner], toVp: Math.max(lastRow.vp[winner], wonPts), rounds: 2 });
    }
    const sole = [...vpSeries].reverse().find((r) => opps.every((o) => r.vp[o] < r.vp[mePid]));
    if (sole && winner !== mePid) turning.push({ code: 'lastLead', turn: sole.turn, round: round(sole.turn), vp: sole.vp[mePid], top: Math.max(...opps.map((o) => sole.vp[o])) });
    let bestRun: { from: number; to: number; vp: number } | null = null;
    let from = vpSeries[0];
    for (let k = 1; k <= vpSeries.length; k++) {
      const row = vpSeries[k];
      if (!row || row.vp[mePid] !== from.vp[mePid]) {
        const to = vpSeries[k - 1];
        if (!bestRun || to.turn - from.turn > bestRun.to - bestRun.from) bestRun = { from: from.turn, to: to.turn, vp: from.vp[mePid] };
        if (row) from = row;
      }
    }
    if (bestRun && bestRun.to - bestRun.from >= 5 * n) turning.push({ code: 'stall', from: bestRun.from, to: bestRun.to, rounds: Math.round((bestRun.to - bestRun.from) / n), vp: bestRun.vp });
    const topProd = opps.reduce((a, b) => ((got[b] ?? 0) > (got[a] ?? 0) ? b : a), opps[0]);
    turning.push({
      code: 'income',
      got: got[mePid] ?? 0,
      expected: r1(expected[mePid] ?? 0),
      ...(topProd ? { top: { ...ref(topProd), got: got[topProd] ?? 0, expected: r1(expected[topProd] ?? 0) } } : {}),
    });
    // Самая длинная полоса моих кругов без единой карты с бросков
    let dry: { from: number; to: number } | null = null;
    let dryFrom: number | null = null;
    const rolls = timeline.filter((x) => x.turn > 0);
    for (let k = 0; k <= rolls.length; k++) {
      const x = rolls[k];
      if (x && !x.gained) dryFrom ??= x.turn;
      else if (dryFrom !== null) {
        const to = rolls[k - 1].turn;
        if (!dry || to - dryFrom > dry.to - dry.from) dry = { from: dryFrom, to };
        dryFrom = null;
      }
    }
    if (dry && dry.to - dry.from + 1 >= 4 * n) turning.push({ code: 'drought', from: dry.from, to: dry.to, rounds: Math.floor((dry.to - dry.from + 1) / n), rolls: dry.to - dry.from + 1 });
    if (blockedCards >= 2 || robbedMe >= 3) turning.push({ code: 'robbed', times: robbedMe, stolen: stolenFromMe, blocked: blockedCards });
    let myCity: number | undefined;
    let oppCity: { turn: number; pid: string } | undefined;
    for (const tl of timeline)
      for (const a of tl.acts)
        if (a.a === 'city') {
          if (tl.me) myCity ??= tl.turn;
          else oppCity ??= { turn: tl.turn, pid: g.players[tl.who.seat]?.pid ?? '' };
        }
    if (myCity !== undefined || oppCity)
      turning.push({ code: 'firstCity', ...(myCity !== undefined ? { round: round(myCity) } : {}), ...(oppCity ? { oppRound: round(oppCity.turn), by: ref(oppCity.pid) } : {}) });
  }

  const gaps = decisions.map((d) => (d.doneLater ? 0 : d.gap));
  const accuracy: PlayAccuracy = {
    decisions: decisions.length,
    best: gaps.filter((x) => x < 2).length,
    avgGap: gaps.length ? r1(gaps.reduce((a, b) => a + b, 0) / gaps.length) : 0,
    handExact: !handEverInexact,
  };
  return {
    moments,
    turning,
    accuracy,
    play: {
      timeline,
      decisions,
      board: { layout: board.layout, hexes: board.hexes.map((h) => ({ id: h.id, q: h.q, r: h.r, terrain: h.terrain, ...(h.number ? { number: h.number } : {}) })), harbors: (board.harbors ?? []).map((h) => ({ edge: h.edge, type: h.type })), ...(robber0 ? { robber: robber0 } : {}) },
      steps,
      seats: g.players.map((x) => ref(x.pid)),
    },
    finalHand: { ...my.lo },
    finalCards: Object.fromEntries(Object.entries(hands).map(([p, h]) => [p, h.total])),
  };
}
