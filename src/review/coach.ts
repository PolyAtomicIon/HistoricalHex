// Живой тренер: те же оценки, что в разборе по ходам, но на ТЕКУЩЕМ состоянии партии (PublicState + моя PrivateView),
// и сравнение плана из планировщика хода с лучшим вариантом.
//
// Ядро оценки — score.ts (общее с moments.ts). Здесь только: откуда взять состояние вживую, проверка плана
// (те же правила, что checkPlan / planUnits в src/app/planner.ts, но кодами вместо текста) и вердикт по плану.
// Чистые функции: без файлов, сети и текстов — коды и числа, слова собирает клиент.
//
// Что вживую неточно (и честно помечено в результате):
//  • руки соперников скрыты — партнёр для обмена 1:1 выбирается по числу карт (≥ нужного) и «не лидер у победы»;
//    такой вариант несёт trade.unsure = true, а в uncertain есть 'partnerHand';
//  • вне моей основной фазы поле и моя рука ещё изменятся — uncertain: 'notMyTurn' / 'beforeMain'.

import type { PlanStep } from '../app/planner';
import { COSTS } from '../engine/constants';
import { canBuildCity, canBuildRoad, canBuildSettlement, tradeRatios, type BoardView } from '../engine/rules/placement';
import { RESOURCES, type Resource, type ResourceMap } from '../engine/types';
import type { PrivateView, PublicState } from '../engine/views';
import { GAP_MISSED, GAP_MISTAKE, compact, makeScorer, r1, type Scorer } from './score';
import type { CoachResult, CoachUncertainty, DecisionOption, PlanAdvice, PlanReason, PlanStatus, PlanUnitCode, PlanUnitInfo, PlannedUnit, PlayerRef } from './types';

// ───────────────────────── проверка плана (коды) ─────────────────────────

/** Состояние, на котором проверяется план. pieces — сколько фигур ОСТАЛОСЬ. */
export interface PlanWorld {
  view: BoardView;
  hand: ResourceMap;
  ratios: Record<Resource, number>;
  pieces: { roads: number; settlements: number; cities: number };
  devLeft: boolean;
  me: string;
}

export interface CheckedPlanStep {
  step: PlanStep;
  status: PlanStatus;
  missing?: Partial<ResourceMap>;
  reason?: PlanReason;
}

const stepCost = (s: PlanStep): ResourceMap | null =>
  s.kind === 'road' ? COSTS.road : s.kind === 'settlement' ? COSTS.settlement : s.kind === 'city' ? COSTS.city : s.kind === 'devCard' ? COSTS.devCard : null;

/**
 * Проверить план по шагам, как будто предыдущие уже выполнены — то же, что checkPlan планировщика
 * (тест сверяет статусы один в один), только причина — код.
 */
export function checkSteps(plan: PlanStep[], w: PlanWorld): CheckedPlanStep[] {
  const hand = { ...w.hand };
  const view = { board: w.view.board, buildings: { ...w.view.buildings }, roads: { ...w.view.roads } };
  const pieces = { ...w.pieces };
  const me = w.me;
  const out: CheckedPlanStep[] = [];
  for (const step of plan) {
    let reason: PlanReason | undefined;
    if (step.kind === 'road') {
      if (view.roads[step.at]) reason = 'roadTaken';
      else if (!canBuildRoad(view, me, step.at)) reason = 'roadNoLink';
      else if (pieces.roads <= 0) reason = 'noRoads';
    } else if (step.kind === 'settlement') {
      const b = view.buildings[step.at];
      if (b && b.owner !== me) reason = 'spotTaken';
      else if (!canBuildSettlement(view, me, step.at)) reason = 'spotIllegal';
      else if (pieces.settlements <= 0) reason = 'noSettlements';
    } else if (step.kind === 'city') {
      if (!canBuildCity(view, me, step.at)) reason = 'noCityBase';
      else if (pieces.cities <= 0) reason = 'noCities';
    } else if (step.kind === 'devCard') {
      if (!w.devLeft) reason = 'deckEmpty';
    }
    if (reason) {
      out.push({ step, status: 'broken', reason });
      continue;
    }
    let need: Partial<ResourceMap> | null = stepCost(step);
    if (step.kind === 'bank') need = { [step.give]: w.ratios[step.give] };
    if (step.kind === 'offer') need = step.give;
    const miss: Partial<ResourceMap> = {};
    for (const r of RESOURCES) if ((need?.[r] ?? 0) > hand[r]) miss[r] = (need?.[r] ?? 0) - hand[r];
    if (Object.keys(miss).length) out.push({ step, status: 'short', missing: miss });
    else out.push({ step, status: 'ready' });
    // Применяем шаг (даже если не хватает — дальше считаем «как будто добыл»)
    for (const r of RESOURCES) hand[r] = Math.max(0, hand[r] - (need?.[r] ?? 0));
    if (step.kind === 'bank') hand[step.receive] += 1;
    if (step.kind === 'road') (view.roads[step.at] = me), pieces.roads--;
    if (step.kind === 'settlement') (view.buildings[step.at] = { owner: me, kind: 'settlement' }), pieces.settlements--;
    if (step.kind === 'city') (view.buildings[step.at] = { owner: me, kind: 'city' }), pieces.cities--, pieces.settlements++;
  }
  return out;
}

interface Unit {
  main: CheckedPlanStep;
  roads: CheckedPlanStep[];
  status: PlanStatus;
  missing: Partial<ResourceMap>;
  reason?: PlanReason;
}

const RANK: Record<PlanStatus, number> = { ready: 0, short: 1, broken: 2 };

/** Пункты плана: дорога с for прячется под своё поселение (как planUnits планировщика). */
function unitsOf(checked: CheckedPlanStep[]): Unit[] {
  const ids = new Set(checked.map((c) => c.step.id));
  const grouped = (c: CheckedPlanStep) => c.step.kind === 'road' && !!c.step.for && ids.has(c.step.for);
  const under = new Map<string, CheckedPlanStep[]>();
  for (const c of checked)
    if (c.step.kind === 'road' && c.step.for && ids.has(c.step.for)) under.set(c.step.for, [...(under.get(c.step.for) ?? []), c]);
  const out: Unit[] = [];
  for (const c of checked) {
    if (grouped(c)) continue;
    const roads = under.get(c.step.id) ?? [];
    const all = [...roads, c];
    const worst = all.reduce((w, x) => (RANK[x.status] > RANK[w.status] ? x : w), c);
    const missing: Partial<ResourceMap> = {};
    for (const x of all) for (const r of RESOURCES) if (x.missing?.[r]) missing[r] = (missing[r] ?? 0) + x.missing[r]!;
    out.push({ main: c, roads, status: worst.status, missing, reason: worst.reason });
  }
  return out;
}

const unitCode = (s: PlanStep): PlanUnitCode => (s.kind === 'devCard' ? 'dev' : s.kind);
const unitInfo = (u: Unit): PlanUnitInfo => {
  const s = u.main.step;
  const miss = compact(u.missing);
  return {
    code: unitCode(s),
    ...('at' in s ? { target: s.at } : {}),
    n: u.roads.length + 1,
    status: u.status,
    ...(u.status === 'short' && Object.keys(miss).length ? { missing: miss } : {}),
    ...(u.reason ? { reason: u.reason } : {}),
  };
};

/** План по пунктам (для ленты разбора и подсказок): статус каждого на этом состоянии. */
export function planUnitsInfo(plan: PlanStep[], w: PlanWorld): PlanUnitInfo[] {
  return unitsOf(checkSteps(plan, w)).map(unitInfo);
}

// ───────────────────────── вердикт по плану ─────────────────────────

/**
 * Первый «строительный» пункт плана против лучшего варианта тренера. Общее для живой партии и разбора по логу.
 * null — в плане нет стройки/покупки (пусто или одни обмены).
 *
 *  planBlocked — пункт невозможен (место занято, нет связи, кончились фигуры/колода); gap = лучший − «копить».
 *  betterNow   — на пункт сейчас не хватает (даже через банк/обмен), а лучший вариант доступен и сильнее «копить» на ≥ GAP_MISSED.
 *  planWeak    — пункт выполним, но лучший вариант сильнее на ≥ GAP_MISSED (≥ GAP_MISTAKE — severity 'mistake').
 *  planOk      — всё остальное. Как и в разборе: дорога против дороги сравнивается, только если лучшая сразу берёт
 *                «Самую длинную дорогу»; связка «дороги + поселение», которая вся по карману, — не ошибка.
 */
export function advisePlan(sc: Scorer, plan: PlanStep[], w: PlanWorld, knightsAvail: number): PlanAdvice | null {
  const checked = checkSteps(plan, w);
  const units = unitsOf(checked);
  const index = units.findIndex((u) => u.main.step.kind !== 'bank' && u.main.step.kind !== 'offer');
  if (index < 0) return null;
  const u = units[index];
  const info = units.map(unitInfo);
  const c = sc.mainCtx();
  const { options, bestIndex } = sc.mainOptions({ code: 'end' }, knightsAvail, c);
  const best = options[bestIndex];
  const end = options.find((o) => o.code === 'end')!;
  const wait = r1(Math.max(0, best.score - end.score));
  const firstRoad = u.roads[0]?.step;
  const first = firstRoad ?? u.main.step;
  const planned: PlannedUnit = { ...info[index], index, ...(firstRoad && firstRoad.kind === 'road' ? { first: { code: 'road', target: firstRoad.at } } : {}) };
  const done = (code: PlanAdvice['code'], gap: number): PlanAdvice => ({
    code,
    ...(code !== 'planOk' ? { severity: gap >= GAP_MISTAKE ? 'mistake' : 'missed' } : {}),
    planned,
    best,
    gap,
    units: info,
  });
  if (u.status === 'broken') return done('planBlocked', wait);

  const code = unitCode(first) as 'city' | 'settlement' | 'road' | 'dev';
  const target = 'at' in first ? first.at : undefined;
  // Весь пункт (и всё, что в плане перед ним) по карману прямо сейчас
  const lastStep = checked.indexOf(u.main);
  const counts = (x: CheckedPlanStep) => x === u.main || u.roads.includes(x) || x.step.kind === 'bank';
  const allReady = checked.slice(0, lastStep + 1).every((x) => !counts(x) || x.status === 'ready');
  if (firstRoad && allReady) {
    planned.combo = true;
    const opt = sc.option(c, code, target, true);
    if (opt) planned.option = opt;
    return done('planOk', 0);
  }
  const opt = sc.option(c, code, target);
  if (!opt) return wait >= GAP_MISSED && best.code !== 'end' ? done('betterNow', wait) : done('planOk', wait);
  planned.option = opt;
  const gap = r1(Math.max(0, best.score - opt.score));
  if (opt.code === 'road' && best.code === 'road' && !best.why.some((x) => x.k === 'lr')) return done('planOk', gap);
  return done(gap >= GAP_MISSED ? 'planWeak' : 'planOk', gap);
}

// ───────────────────────── живая партия ─────────────────────────

const sumCards = (m: Partial<ResourceMap>) => RESOURCES.reduce((a, r) => a + (m[r] ?? 0), 0);

interface Live {
  sc: Scorer;
  knights: number;
  myTurn: boolean;
  canAct: boolean;
  base: CoachUncertainty[];
}

function live(pub: PublicState, priv: PrivateView, me: string): Live | null {
  if (!pub.players?.[me] || !pub.order?.includes(me) || pub.phase === 'setup' || pub.phase === 'finished') return null;
  const myTurn = pub.order[pub.current] === me;
  const canAct = myTurn && pub.phase === 'main';
  const ref = (pid: string, withState = false): PlayerRef => {
    const p = pub.players[pid];
    return {
      seat: pub.order.indexOf(pid),
      name: p?.name ?? '',
      ...(pid === me ? { me: true } : {}),
      ...(p?.bot && !p.away && !p.kicked ? { bot: p.bot } : {}),
      ...(withState ? { vp: p?.points ?? 0, cards: p?.resourceCount ?? 0 } : {}),
    };
  };
  const sc = makeScorer({
    board: pub.board,
    buildings: pub.buildings ?? {},
    roads: pub.roads ?? {},
    me,
    order: pub.order,
    vpToWin: pub.settings.vpToWin,
    longestRoad: () => pub.longestRoad,
    largestArmy: () => pub.largestArmy,
    knights: (p) => pub.players[p]?.knightsPlayed ?? 0,
    robber: () => pub.robberHex,
    hand: () => ({ lo: priv.resources, total: sumCards(priv.resources) }),
    // Свои скрытые «Победные очки» я знаю — «этим ходом выигрываю» считается с ними
    myVp: () => Math.max(priv.points ?? 0, pub.players[me].points),
    devLeft: () => pub.devDeckCount > 0,
    // Чужая рука скрыта: достаточно, что карт у соперника не меньше, чем нужно выменять (вариант помечается unsure)
    canGive: (p, get) => (pub.players[p]?.resourceCount ?? 0) >= sumCards(get),
    tradeUnsure: true,
    ref,
  });
  // Воин: в свой ход — пока не сыграна карта развития; купленный в этот ход не считается
  const knights = myTurn && pub.devCardPlayed ? 0 : (priv.devCards ?? []).filter((x) => x.type === 'knight' && !x.isNew).length;
  return { sc, knights, myTurn, canAct, base: canAct ? [] : [myTurn ? 'beforeMain' : 'notMyTurn'] };
}

const worldOf = (pub: PublicState, priv: PrivateView, me: string): PlanWorld => ({
  view: { board: pub.board, buildings: pub.buildings ?? {}, roads: pub.roads ?? {} },
  hand: priv.resources,
  ratios: tradeRatios({ board: pub.board, buildings: pub.buildings ?? {}, roads: pub.roads ?? {} }, me),
  pieces: pub.players[me].pieces,
  devLeft: pub.devDeckCount > 0,
  me,
});

const unsureTrade = (o: DecisionOption | undefined) => !!o?.trade?.unsure;

/**
 * Варианты моего хода в текущем состоянии: лучший город, лучшее поселение, лучшая дорога, карта развития,
 * воин (если есть на руке), «копить» — с планами обмена с банком/гаванью и с игроком. Та же оценка, что в разборе.
 * PlayerRef.seat здесь — индекс в pub.order.
 */
export function coachOptions(pub: PublicState, priv: PrivateView, me: string): CoachResult {
  const hand = compact(priv?.resources ?? {});
  const cards = sumCards(priv?.resources ?? {});
  const lv = live(pub, priv, me);
  if (!lv) return { options: [], bestIndex: -1, endIndex: -1, hand, cards, myTurn: false, canAct: false, uncertain: [] };
  const { options, bestIndex } = lv.sc.mainOptions({ code: 'end' }, lv.knights);
  return {
    options,
    bestIndex,
    endIndex: options.findIndex((o) => o.code === 'end'),
    hand,
    cards,
    myTurn: lv.myTurn,
    canAct: lv.canAct,
    uncertain: [...lv.base, ...(options.some(unsureTrade) ? (['partnerHand'] as const) : [])],
  };
}

/**
 * Подсказка к плану: первый строительный пункт плана против лучшего варианта тренера (см. advisePlan).
 * null — подсказывать нечего: партия не идёт, плана нет или в нём одни обмены.
 * Показывать стоит коды, отличные от 'planOk' (у них разрыв ≥ GAP_MISSED либо пункт невозможен).
 */
export function planAdvice(plan: PlanStep[], pub: PublicState, priv: PrivateView, me: string): PlanAdvice | null {
  if (!plan?.length) return null;
  const lv = live(pub, priv, me);
  if (!lv) return null;
  const adv = advisePlan(lv.sc, plan, worldOf(pub, priv, me), lv.knights);
  if (!adv) return null;
  return { ...adv, uncertain: [...lv.base, ...(unsureTrade(adv.best) || unsureTrade(adv.planned.option) ? (['partnerHand'] as const) : [])] };
}
