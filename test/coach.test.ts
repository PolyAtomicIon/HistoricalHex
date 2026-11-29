// Живой тренер и план хода: варианты на состоянии движка, подсказка к плану, план в логе партии → момент 'plan'.
import { describe, expect, it } from 'vitest';
import type { GameState, PlayerId, ResourceMap } from '../src/engine';
import { applyAction, createGame, legalRoadEdges, seededRng, toPrivateView, toPublicView, topologyFor, tradeRatios } from '../src/engine';
import type { BotMemory } from '../src/bots';
import { botsToAct, decide } from '../src/bots';
import { checkPlan, planUnits, settlementRoutes, type PlanStep } from '../src/app/planner';
import { PLAN_MAX_STEPS, sanitizePlan } from '../src/proto';
import { analyzeGame, rowOf, segmentFor, type FinishedLike, type LogLine } from '../src/review/analyze';
import { checkSteps, coachOptions, planAdvice, planUnitsInfo } from '../src/review/coach';
import { exportMd } from '../src/review/export';
import { GAP_MISSED, GAP_MISTAKE, analyzeMoments, snapLine } from '../src/review/moments';
import type { Moment } from '../src/review/types';
import { PLAYERS, newGame, playSetup, setHand } from './helpers';

type PlanMoment = Extract<Moment, { kind: 'plan' }>;

/** Партия после расстановки: основная фаза первого хода игрока a, руки пустые. */
function mainState(seed = 5): GameState {
  let s = newGame(3, seed);
  s = playSetup(s, seededRng(seed));
  s.phase = 'main';
  for (const p of s.order) setHand(s, p, {});
  return s;
}
const views = (s: GameState, me: PlayerId = 'a') => ({ pub: toPublicView(s), priv: toPrivateView(s, me) });
const coach = (s: GameState, me: PlayerId = 'a') => coachOptions(toPublicView(s), toPrivateView(s, me), me);
const advice = (plan: PlanStep[], s: GameState) => planAdvice(plan, toPublicView(s), toPrivateView(s, 'a'), 'a');
const mySettlements = (s: GameState, me = 'a') => Object.entries(s.buildings).filter(([, b]) => b.owner === me).map(([v]) => v);
/** Поселение в одной дороге от моей сети: [перекрёсток, дорога к нему]. */
function nearSpot(s: GameState, me = 'a'): [string, string] {
  const hit = [...settlementRoutes(s, me)].find(([, path]) => path.length === 1);
  if (!hit) throw new Error('нет места в одной дороге');
  return [hit[0], hit[1][0]];
}
const CITY: Partial<ResourceMap> = { ore: 3, wheat: 2 };
const SETT: Partial<ResourceMap> = { brick: 1, wood: 1, sheep: 1, wheat: 1 };

describe('живой тренер: coachOptions', () => {
  it('хватает на город — город лучший вариант, с очком и доходом; «копить» тоже в списке', () => {
    const s = mainState();
    setHand(s, 'a', CITY);
    const { pub, priv } = views(s);
    const r = coachOptions(pub, priv, 'a');
    expect(r.canAct).toBe(true);
    expect(r.myTurn).toBe(true);
    expect(r.uncertain).toEqual([]);
    expect(r.hand).toEqual({ ore: 3, wheat: 2 });
    expect(r.cards).toBe(5);
    const best = r.options[r.bestIndex];
    expect(best.code).toBe('city');
    expect(mySettlements(s)).toContain(best.target);
    expect(best.why.find((w) => w.k === 'vp')?.v).toBe(10);
    expect(best.why.some((w) => w.k === 'prod')).toBe(true);
    expect(best.bank).toBeUndefined();
    expect(r.options[r.endIndex].code).toBe('end');
    for (let i = 1; i < r.options.length; i++) expect(r.options[i - 1].score).toBeGreaterThanOrEqual(r.options[i].score);
  });

  it('пустая рука — остаётся только «копить»', () => {
    const { pub, priv } = views(mainState());
    const r = coachOptions(pub, priv, 'a');
    expect(r.options.map((o) => o.code)).toEqual(['end']);
    expect(r.bestIndex).toBe(0);
  });

  it('не хватает руды, но есть лишнее на обмен с банком — город с шагами банка', () => {
    const s = mainState();
    setHand(s, 'a', { ore: 2, wheat: 2, sheep: 4 });
    const { pub, priv } = views(s);
    const ratio = tradeRatios(s, 'a').sheep;
    const city = coachOptions(pub, priv, 'a').options.find((o) => o.code === 'city')!;
    expect(city.bank?.[0]).toMatchObject({ give: 'sheep', receive: 'ore', giveCount: ratio });
    expect(city.why.some((w) => w.k === 'bank')).toBe(true);
    expect(city.trade).toBeUndefined();
  });

  it('обмен с игроком: партнёр — по числу карт, вариант помечен как неточный; у пустых рук партнёра нет', () => {
    const s = mainState();
    setHand(s, 'a', { ore: 2, wheat: 2, brick: 1 });
    setHand(s, 'b', { wood: 1 });
    const one = coach(s);
    const city = one.options.find((o) => o.code === 'city')!;
    expect(city.trade).toMatchObject({ give: { brick: 1 }, get: { ore: 1 }, unsure: true });
    expect(city.trade!.with).toMatchObject({ seat: s.order.indexOf('b'), cards: 1 });
    expect(city.why.find((w) => w.k === 'trade')).toMatchObject({ v: -4, n: 1 });
    expect(one.uncertain).toEqual(['partnerHand']);
    // Никому нечем меняться — варианта нет
    setHand(s, 'b', {});
    const none = coach(s);
    expect(none.options.some((o) => o.code === 'city')).toBe(false);
    expect(none.uncertain).toEqual([]);
  });

  it('поселение на открытом месте, дорога к новому месту, карта развития', () => {
    const s = mainState();
    const [spot, edge] = nearSpot(s);
    setHand(s, 'a', { brick: 1, wood: 1 });
    let r = coach(s);
    const road = r.options.find((o) => o.code === 'road')!;
    expect(legalRoadEdges(s, 'a')).toContain(road.target);
    expect(road.why.some((w) => w.k === 'spot')).toBe(true);
    // Дорога построена — на её конце можно ставить поселение
    s.roads[edge] = 'a';
    setHand(s, 'a', { ...SETT, ore: 1 });
    r = coach(s);
    const sett = r.options.find((o) => o.code === 'settlement')!;
    expect(sett.target).toBe(spot);
    expect(sett.spot!.id).toBe(spot);
    expect(r.options[r.bestIndex].code).toBe('settlement');
    expect(r.options.some((o) => o.code === 'dev')).toBe(true);
    // Колода пуста — карты развития нет
    s.devDeck = [];
    r = coach(s);
    expect(r.options.some((o) => o.code === 'dev')).toBe(false);
  });

  it('воин на руке — бесплатный вариант, в «лучший» не попадает; купленный в этот ход не считается', () => {
    const s = mainState();
    s.players.a.devCards.push({ type: 'knight', boughtTurn: 0 });
    let r = coach(s);
    const knight = r.options.find((o) => o.code === 'knight')!;
    expect(knight.free).toBe(true);
    expect(r.options[r.bestIndex].code).toBe('end');
    s.players.a.devCards[0].boughtTurn = s.turn;
    r = coach(s);
    expect(r.options.some((o) => o.code === 'knight')).toBe(false);
  });

  it('скрытое победное очко учитывается: город, которым партия выигрывается, получает win', () => {
    const s = mainState();
    s.settings.vpToWin = 4; // два поселения + скрытое очко + город
    s.players.a.devCards.push({ type: 'victoryPoint', boughtTurn: 0 });
    setHand(s, 'a', CITY);
    const { pub, priv } = views(s);
    expect(pub.players.a.points).toBe(2);
    expect(priv.points).toBe(3);
    const best = coachOptions(pub, priv, 'a').options[0];
    expect(best.code).toBe('city');
    expect(best.why.some((w) => w.k === 'win')).toBe(true);
  });

  it('честно про неточность: чужой ход, до броска, расстановка и конец партии', () => {
    const s = mainState();
    setHand(s, 'b', CITY);
    const other = coach(s, 'b');
    expect(other.canAct).toBe(false);
    expect(other.myTurn).toBe(false);
    expect(other.uncertain).toEqual(['notMyTurn']);
    expect(other.options[other.bestIndex].code).toBe('city');
    s.phase = 'roll';
    expect(coach(s).uncertain).toEqual(['beforeMain']);
    const setup = newGame(3, 5);
    expect(coach(setup)).toMatchObject({ options: [], bestIndex: -1 });
    s.phase = 'finished';
    expect(coach(s).options).toEqual([]);
    expect(coachOptions(toPublicView(s), toPrivateView(s, 'a'), 'zzz').options).toEqual([]);
  });
});

describe('план хода: проверка и подсказка', () => {
  it('checkSteps и пункты совпадают с планировщиком (checkPlan / planUnits)', () => {
    const s = mainState();
    const [spot, edge] = nearSpot(s);
    setHand(s, 'a', { brick: 2, wood: 1, sheep: 5, wheat: 1 });
    const { pub, priv } = views(s);
    const plan: PlanStep[] = [
      { id: 'b1', kind: 'bank', give: 'sheep', receive: 'wood' },
      { id: 'r1', kind: 'road', at: edge, for: 's1' },
      { id: 's1', kind: 'settlement', at: spot },
      { id: 'c1', kind: 'city', at: mySettlements(s)[0] },
      { id: 'c2', kind: 'city', at: spot },
      { id: 'c3', kind: 'city', at: Object.keys(s.buildings).find((v) => s.buildings[v].owner === 'b')! },
      { id: 'd1', kind: 'devCard' },
      { id: 'r2', kind: 'road', at: edge },
      { id: 'o1', kind: 'offer', give: { brick: 0, wood: 0, sheep: 9, wheat: 0, ore: 0 }, want: { brick: 0, wood: 0, sheep: 0, wheat: 0, ore: 1 } },
    ];
    const world = { view: pub, hand: priv.resources, ratios: tradeRatios(pub, 'a'), pieces: pub.players.a.pieces, devLeft: pub.devDeckCount > 0, me: 'a' };
    const theirs = checkPlan(plan, pub, priv, 'a');
    const mine = checkSteps(plan, world);
    expect(mine.map((x) => [x.step.id, x.status, x.missing ?? null])).toEqual(theirs.map((x) => [x.step.id, x.status, x.missing ?? null]));
    expect(mine.find((x) => x.step.id === 'c3')!.reason).toBe('noCityBase');
    expect(mine.find((x) => x.step.id === 'r2')!.reason).toBe('roadTaken');
    const units = planUnitsInfo(plan, world);
    const ref = planUnits(theirs);
    expect(units.map((u) => [u.code, u.n, u.status])).toEqual(ref.map((u) => [u.main.step.kind === 'devCard' ? 'dev' : u.main.step.kind, u.roads.length + 1, u.status]));
    expect(units[1]).toMatchObject({ code: 'settlement', target: spot, n: 2 });
  });

  it('planOk: в плане город, и город — лучший вариант', () => {
    const s = mainState();
    setHand(s, 'a', CITY);
    const { pub, priv } = views(s);
    const best = coachOptions(pub, priv, 'a').options[0];
    const adv = planAdvice([{ id: 'c', kind: 'city', at: best.target! }], pub, priv, 'a')!;
    expect(adv.code).toBe('planOk');
    expect(adv.severity).toBeUndefined();
    expect(adv.gap).toBe(0);
    expect(adv.planned).toMatchObject({ code: 'city', target: best.target, n: 1, status: 'ready', index: 0 });
    expect(adv.planned.option!.score).toBe(best.score);
    expect(adv.best).toEqual(best);
    expect(adv.uncertain).toEqual([]);
  });

  it('planWeak: в плане дорога, а хватает на город — разрыв как в разборе (≥ 10 — mistake)', () => {
    const s = mainState();
    setHand(s, 'a', { ...CITY, brick: 1, wood: 1 });
    const { pub, priv } = views(s);
    const [, edge] = nearSpot(s);
    const adv = planAdvice([{ id: 'r', kind: 'road', at: edge }], pub, priv, 'a')!;
    expect(adv.code).toBe('planWeak');
    expect(adv.best.code).toBe('city');
    expect(adv.planned.option!.code).toBe('road');
    expect(adv.gap).toBeCloseTo(adv.best.score - adv.planned.option!.score, 5);
    expect(adv.gap).toBeGreaterThanOrEqual(GAP_MISTAKE);
    expect(adv.severity).toBe('mistake');
  });

  it('betterNow: на план (поселение с дорогой) не хватает, а город можно строить сейчас; обмены перед пунктом пропускаются', () => {
    const s = mainState();
    setHand(s, 'a', CITY);
    const { pub, priv } = views(s);
    const [spot, edge] = nearSpot(s);
    const plan: PlanStep[] = [
      { id: 'o', kind: 'offer', give: { brick: 0, wood: 0, sheep: 0, wheat: 1, ore: 0 }, want: { brick: 1, wood: 0, sheep: 0, wheat: 0, ore: 0 } },
      { id: 'r', kind: 'road', at: edge, for: 's' },
      { id: 's', kind: 'settlement', at: spot },
    ];
    const adv = planAdvice(plan, pub, priv, 'a')!;
    expect(adv.code).toBe('betterNow');
    expect(adv.planned).toMatchObject({ code: 'settlement', target: spot, n: 2, status: 'short', index: 1, first: { code: 'road', target: edge } });
    expect(adv.planned.option).toBeUndefined();
    expect(adv.planned.missing).toMatchObject({ brick: 2, wood: 2, sheep: 1 });
    expect(adv.best.code).toBe('city');
    expect(adv.gap).toBeGreaterThanOrEqual(GAP_MISSED);
    expect(adv.units.map((u) => u.code)).toEqual(['offer', 'settlement']);
    // Нечего делать сейчас — копить на план нормально
    setHand(s, 'a', { ore: 1 });
    expect(advice(plan, s)!.code).toBe('planOk');
  });

  it('planBlocked: место под поселение заняли — причина кодом, лучший вариант рядом', () => {
    const s = mainState();
    const [spot, edge] = nearSpot(s);
    const plan: PlanStep[] = [
      { id: 'r', kind: 'road', at: edge, for: 's' },
      { id: 's', kind: 'settlement', at: spot },
    ];
    s.buildings[spot] = { owner: 'b', kind: 'settlement' };
    setHand(s, 'a', CITY);
    const { pub, priv } = views(s);
    const adv = planAdvice(plan, pub, priv, 'a')!;
    expect(adv.code).toBe('planBlocked');
    expect(adv.planned).toMatchObject({ status: 'broken', reason: 'spotTaken' });
    expect(adv.best.code).toBe('city');
    expect(adv.severity).toBe('mistake');
    // Сломан, но делать всё равно нечего — всё равно сообщаем (severity missed)
    setHand(s, 'a', {});
    expect(advice(plan, s)).toMatchObject({ code: 'planBlocked', severity: 'missed', gap: 0 });
  });

  it('связка «дорога + поселение» по карману целиком — planOk, с городом не сравнивается', () => {
    const s = mainState();
    const [spot, edge] = nearSpot(s);
    setHand(s, 'a', { brick: 2, wood: 2, sheep: 1, wheat: 3, ore: 3 });
    const { pub, priv } = views(s);
    const adv = planAdvice(
      [
        { id: 'r', kind: 'road', at: edge, for: 's' },
        { id: 's', kind: 'settlement', at: spot },
      ],
      pub,
      priv,
      'a',
    )!;
    expect(adv).toMatchObject({ code: 'planOk', gap: 0 });
    expect(adv.planned.combo).toBe(true);
    expect(adv.planned.option!.code).toBe('road');
  });

  it('нет подсказки: пустой план, одни обмены, партия не идёт', () => {
    const s = mainState();
    setHand(s, 'a', CITY);
    const { pub, priv } = views(s);
    expect(planAdvice([], pub, priv, 'a')).toBeNull();
    expect(planAdvice([{ id: 'b', kind: 'bank', give: 'ore', receive: 'wood' }], pub, priv, 'a')).toBeNull();
    const fin = { ...pub, phase: 'finished' as const };
    expect(planAdvice([{ id: 'c', kind: 'city', at: mySettlements(s)[0] }], fin, priv, 'a')).toBeNull();
  });
});

describe("сообщение 'plan': проверка и ограничения", () => {
  it('оставляет только известные поля и отсекает плохое', () => {
    const ok = sanitizePlan([
      { id: 'a1', kind: 'road', at: 'v0_2~v0_4', for: 's1', junk: 1 },
      { id: 's1', kind: 'settlement', at: 'v-2_-4', owner: 'x' },
      { id: 'c1', kind: 'city', at: 'v0_4' },
      { id: 'd1', kind: 'devCard', at: 'ignored' },
      { id: 'b1', kind: 'bank', give: 'ore', receive: 'wood', giveCount: 99 },
      { id: 'o1', kind: 'offer', give: { ore: 2 }, want: { wood: 1, gold: 5 } },
    ]);
    expect(ok).toEqual([
      { id: 'a1', kind: 'road', at: 'v0_2~v0_4', for: 's1' },
      { id: 's1', kind: 'settlement', at: 'v-2_-4' },
      { id: 'c1', kind: 'city', at: 'v0_4' },
      { id: 'd1', kind: 'devCard' },
      { id: 'b1', kind: 'bank', give: 'ore', receive: 'wood' },
      { id: 'o1', kind: 'offer', give: { brick: 0, wood: 0, sheep: 0, wheat: 0, ore: 2 }, want: { brick: 0, wood: 1, sheep: 0, wheat: 0, ore: 0 } },
    ]);
    expect(sanitizePlan([])).toEqual([]);
    const bad: unknown[] = [
      'x',
      null,
      { steps: [] },
      [null],
      [{ id: 'a', kind: 'castle', at: 'v0_4' }],
      [{ kind: 'city', at: 'v0_4' }],
      [{ id: 'a'.repeat(17), kind: 'devCard' }],
      [{ id: 'a b', kind: 'devCard' }],
      [{ id: 'a', kind: 'city', at: 'v'.repeat(33) }],
      [{ id: 'a', kind: 'city', at: '<script>' }],
      [{ id: 'a', kind: 'road', at: 'v0_2~v0_4', for: 5 }],
      [{ id: 'a', kind: 'bank', give: 'ore', receive: 'ore' }],
      [{ id: 'a', kind: 'bank', give: 'gold', receive: 'ore' }],
      [{ id: 'a', kind: 'offer', give: { ore: 21 }, want: {} }],
      [{ id: 'a', kind: 'offer', give: { ore: 1.5 }, want: {} }],
      [{ id: 'a', kind: 'offer', give: [1], want: {} }],
      Array.from({ length: PLAN_MAX_STEPS + 1 }, (_, i) => ({ id: `d${i}`, kind: 'devCard' })),
    ];
    for (const b of bad) expect(sanitizePlan(b), JSON.stringify(b)).toBeNull();
    expect(sanitizePlan(Array.from({ length: PLAN_MAX_STEPS }, (_, i) => ({ id: `d${i}`, kind: 'devCard' })))).toHaveLength(PLAN_MAX_STEPS);
  });
});

// ───────────────────────── план в логе партии → момент 'plan' ─────────────────────────

/** Партия трёх ботов с логом как на сервере (доска, события, снимки рук). plan(s) — что «игрок a» держал в плане перед своим ходом. */
function playLogged(seed: number, plan?: (s: GameState) => { player: string; steps: unknown } | null): { s: GameState; lines: LogLine[] } {
  const rng = seededRng(seed);
  const players = PLAYERS.slice(0, 3).map((p) => ({ ...p, bot: 'medium' as const }));
  let s: GameState = createGame(players, rng);
  let t = 1_000_000;
  const lines: LogLine[] = [{ t, type: 'board', board: s.board, vp: s.settings.vpToWin, robber: s.robberHex }, ...s.log.map((e) => ({ t, ...e }))];
  const memory: Record<PlayerId, BotMemory> = Object.fromEntries(players.map((p) => [p.id, {}]));
  const sent = new Map<string, string>();
  for (let step = 0; step < 4000 && s.phase !== 'finished'; step++) {
    t += 1000;
    const pub = toPublicView(s);
    for (const id of botsToAct(pub, () => true)) {
      const action = decide({ level: 'medium', pub, priv: toPrivateView(s, id), me: id, rng, memory: memory[id], now: t });
      if (!action) continue;
      let res = applyAction(s, id, action, rng);
      if (!res.ok) {
        const fb = decide({ level: 'easy', pub, priv: toPrivateView(s, id), me: id, rng, memory: {}, now: t });
        res = fb ? applyAction(s, id, fb, rng) : res;
      }
      if (res.ok) {
        s = res.state;
        lines.push(...res.events.map((e, k) => ({ t, ...e, seq: s.logSeq - res.events.length + k + 1 }) as LogLine));
        if (res.events.some((e) => ['turnStarted', 'discarded', 'devCardBought', 'gameWon'].includes(e.type))) lines.push({ t, ...snapLine(s) });
        // Как сервер: строка плана — без seq, только когда план изменился
        const p = s.phase !== 'finished' && res.events.some((e) => e.type === 'turnStarted') ? plan?.(s) : null;
        if (p && sent.get(p.player) !== JSON.stringify(p.steps)) {
          sent.set(p.player, JSON.stringify(p.steps));
          lines.push({ t, type: 'plan', player: p.player, turn: s.turn, steps: p.steps });
        }
      }
      break;
    }
  }
  return { s, lines };
}

const finishedOf = (s: GameState, t: number): FinishedLike => ({
  id: `123456-${t}`,
  era: 'genghis',
  finishedAt: t,
  players: s.order.map((id) => ({ pid: id, name: s.players[id].name, ...(id === 'a' ? {} : { bot: 'medium' as const }), vp: s.winner === id ? 10 : 5, winner: s.winner === id })),
});

function review(lines: LogLine[], s: GameState) {
  const me = new Set(['a']);
  const fin = finishedOf(s, lines[lines.length - 1].t);
  const part = segmentFor(lines, fin, me)!;
  const r = analyzeMoments(part.seg, part.board!, fin, me, { vpToWin: part.vpToWin, robber: part.robber });
  return { r, fin, part, me };
}
const withoutPlan = (r: ReturnType<typeof analyzeMoments>) => ({
  ...r,
  moments: r.moments.filter((m) => m.kind !== 'plan'),
  play: { ...r.play, timeline: r.play.timeline.map(({ plan: _p, planCode: _c, ...x }) => x) },
});

describe('план в логе партии', () => {
  const SEED = 7;
  const base = playLogged(SEED);
  const baseline = review(base.lines, base.s).r;

  it('без строк плана моментов plan нет', () => {
    expect(baseline.moments.some((m) => m.kind === 'plan')).toBe(false);
    expect(baseline.play.timeline.some((x) => x.plan)).toBe(false);
  });

  it('чужой план и мусор в строке плана на разбор не влияют', () => {
    const cityB = (s: GameState) => ({ player: 'b', steps: [{ id: 'c', kind: 'city', at: Object.keys(s.buildings).find((v) => s.buildings[v].owner === 'b') }] });
    const other = playLogged(SEED, cityB);
    expect(other.lines.some((e) => e.type === 'plan')).toBe(true);
    expect(review(other.lines, other.s).r).toEqual(baseline);
    const junk = playLogged(SEED, () => ({ player: 'a', steps: [{ id: 'x', kind: 'castle' }] }));
    expect(review(junk.lines, junk.s).r).toEqual(baseline);
  });

  it('мой план «город на чужом месте» — planBlocked: момент с планом и лучшим вариантом, пункт в ленте; остальной разбор не меняется', () => {
    // Боты играют одинаково (план на них не влияет) — партия та же, что в baseline
    const foreign = (s: GameState) => Object.keys(s.buildings).find((v) => s.buildings[v].owner === 'b')!;
    const g = playLogged(SEED, (s) => (s.order[s.current] === 'a' ? { player: 'a', steps: [{ id: 'c1', kind: 'city', at: foreign(s) }] } : null));
    expect(g.lines.filter((e) => e.type === 'plan').length).toBeGreaterThan(0);
    const { r, fin, part, me } = review(g.lines, g.s);
    expect(withoutPlan(r)).toEqual(baseline);

    const plans = r.moments.filter((m): m is PlanMoment => m.kind === 'plan');
    expect(plans.length).toBeGreaterThan(0);
    const myTurns = r.play.timeline.filter((x) => x.me && x.turn > 0 && x.dice);
    for (const m of plans) {
      expect(m.code).toBe('planBlocked');
      expect(['missed', 'mistake']).toContain(m.severity);
      expect(m.planned).toMatchObject({ code: 'city', n: 1, status: 'broken', reason: 'noCityBase', index: 0 });
      expect(m.followed).toBe(false);
      expect(m.gap).toBeGreaterThanOrEqual(0);
      expect(m.repeat).toBeGreaterThanOrEqual(1);
      expect(m.severity).toBe(m.gap >= GAP_MISTAKE ? 'mistake' : 'missed');
      const tl = myTurns.find((x) => x.turn === m.turn)!;
      expect(tl.plan).toEqual([{ code: 'city', target: m.planned.target, n: 1, status: 'broken', reason: 'noCityBase' }]);
      expect(tl.planCode).toBe('planBlocked');
    }
    // Подряд идущие ходы слиты: суммарно повторов столько же, сколько ходов с проверенным планом без «сделал лучший вариант»
    const checked = myTurns.filter((x) => x.planCode);
    expect(checked.length).toBeGreaterThan(3);
    expect(plans.reduce((a, m) => a + m.repeat, 0)).toBeLessThanOrEqual(checked.length);
    // Чужие ходы — без плана
    expect(r.play.timeline.some((x) => !x.me && x.plan)).toBe(false);

    // Выгрузка для ИИ-чата: мой план и момент есть, чужих id нет
    const row = rowOf(fin, me, true)!;
    const full = analyzeGame(row, fin, part.seg, me, part.board, { detail: true });
    expect(full.moments!.some((m) => m.kind === 'plan')).toBe(true);
    const md = exportMd([{ game: full, finished: fin, seg: part.seg, me }], 'en', (id) => id);
    expect(md).toContain('planBlocked: hand');
    expect(md).toMatch(/,plan,city v/);
  });

  it('в выгрузку чужой план не попадает', () => {
    const g = playLogged(SEED, (s) => ({ player: 'b', steps: [{ id: 'zz', kind: 'road', at: 'SECRET-EDGE' }] }));
    const { fin, part, me } = review(g.lines, g.s);
    expect(part.seg.some((e) => e.type === 'plan')).toBe(true);
    const full = analyzeGame(rowOf(fin, me, true)!, fin, part.seg, me, part.board, { detail: true });
    const md = exportMd([{ game: full, finished: fin, seg: part.seg, me }], 'en', (id) => id);
    expect(md).not.toContain('SECRET-EDGE');
    expect(md).not.toContain(',plan,');
  });

  it('мой план «город на своём поселении»: коды и разрывы по тем же порогам; выполненный лучший план — good', () => {
    const own = (s: GameState) => Object.keys(s.buildings).find((v) => s.buildings[v].owner === 'a' && s.buildings[v].kind === 'settlement');
    const g = playLogged(SEED, (s) => {
      if (s.order[s.current] !== 'a') return null;
      const v = own(s);
      // Как клиент: сделанное из плана уходит; поселений не осталось — план пуст
      return { player: 'a', steps: v && s.players.a.pieces.cities > 0 ? [{ id: 'c1', kind: 'city', at: v }] : [] };
    });
    const { r } = review(g.lines, g.s);
    expect(withoutPlan(r)).toEqual(baseline);
    const codes = r.play.timeline.filter((x) => x.planCode).map((x) => x.planCode);
    expect(codes.length).toBeGreaterThan(3);
    for (const m of r.moments.filter((x): x is PlanMoment => x.kind === 'plan')) {
      if (m.severity === 'good') {
        expect(m.code).toBe('planOk');
        expect(m.followed).toBe(true);
        expect(m.planned.option!.code).toBe('city');
        expect(m.gap).toBeLessThan(2);
      } else {
        expect(['betterNow', 'planWeak']).toContain(m.code);
        expect(m.gap).toBeGreaterThanOrEqual(GAP_MISSED);
        if (m.code === 'betterNow') expect(m.planned.option).toBeUndefined();
      }
    }
  });
});

describe('момент plan на собранном вручную логе', () => {
  it('в плане дорога, хватало на город, построил дорогу — planWeak (mistake), план выполнен; на следующий ход город — уже без момента', () => {
    const s = createGame(PLAYERS.slice(0, 3), seededRng(3));
    const topo = topologyFor(s.board.layout);
    let t = 1000;
    let seq = 0;
    const lines: LogLine[] = [];
    const push = (e: Record<string, unknown>, noSeq = false) => lines.push({ t: (t += 1000), ...(noSeq ? {} : { seq: ++seq }), ...e } as unknown as LogLine);
    const taken = new Set<string>();
    const free = (v: string) => !taken.has(v) && topo.vertices.get(v)!.neighbors.every((n) => !taken.has(n));
    const roads = new Map<string, string>();
    push({ type: 'gameStarted', order: ['a', 'b', 'c'] });
    const mine: string[] = [];
    for (const p of ['a', 'b', 'c', 'c', 'b', 'a']) {
      const v = [...topo.vertices.keys()].find(free)!;
      taken.add(v);
      if (p === 'a') mine.push(v);
      push({ type: 'built', player: p, kind: 'settlement', at: v, free: true });
      roads.set(topo.vertices.get(v)!.edges[0], p);
      push({ type: 'built', player: p, kind: 'road', at: topo.vertices.get(v)!.edges[0], free: true });
    }
    // Свободное ребро у моего первого поселения
    const edge = topo.vertices.get(mine[0])!.edges.find((e) => !roads.has(e))!;
    const fin: FinishedLike = {
      id: '654321-1',
      era: 'genghis',
      finishedAt: 9e12,
      players: [
        { pid: 'a', name: 'Аня', vp: 3, winner: false },
        { pid: 'b', name: 'Борис', bot: 'hard', vp: 10, winner: true },
        { pid: 'c', name: 'Вика', bot: 'hard', vp: 4, winner: false },
      ],
    };
    push({ type: 'plan', player: 'a', turn: 0, steps: [{ id: 'r1', kind: 'road', at: edge }] }, true);
    push({ type: 'turnStarted', player: 'a', turn: 1 });
    push({ type: 'diceRolled', player: 'a', dice: [1, 1], total: 2 });
    push({ type: 'produced', total: 2, gains: { a: { ore: 6, wheat: 4, brick: 1, wood: 1 } }, shortages: [] });
    push({ type: 'built', player: 'a', kind: 'road', at: edge });
    // План изменился: дорога сделана, теперь город
    push({ type: 'plan', player: 'a', turn: 1, steps: [{ id: 'c1', kind: 'city', at: mine[0] }] }, true);
    push({ type: 'turnStarted', player: 'b', turn: 2 });
    push({ type: 'turnStarted', player: 'c', turn: 3 });
    push({ type: 'turnStarted', player: 'a', turn: 4 });
    push({ type: 'diceRolled', player: 'a', dice: [1, 1], total: 2 });
    push({ type: 'built', player: 'a', kind: 'city', at: mine[0] });
    push({ type: 'plan', player: 'a', turn: 4, steps: [] }, true);
    push({ type: 'turnStarted', player: 'b', turn: 5 });
    push({ type: 'turnStarted', player: 'c', turn: 6 });
    push({ type: 'turnStarted', player: 'a', turn: 7 });
    push({ type: 'diceRolled', player: 'a', dice: [1, 1], total: 2 });
    push({ type: 'turnStarted', player: 'b', turn: 8 });

    const r = analyzeMoments(lines, s.board, fin, new Set(['a']));
    const plans = r.moments.filter((m): m is PlanMoment => m.kind === 'plan');
    expect(plans.map((m) => [m.turn, m.code, m.severity])).toEqual([
      [1, 'planWeak', 'mistake'],
      [4, 'planOk', 'good'],
    ]);
    const weak = plans[0];
    expect(weak.hand).toEqual({ ore: 6, wheat: 4, brick: 1, wood: 1 });
    expect(weak.handExact).toBe(true);
    expect(weak.planned).toMatchObject({ code: 'road', target: edge, n: 1, status: 'ready', index: 0 });
    expect(weak.planned.option!.code).toBe('road');
    expect(weak.best.code).toBe('city');
    expect(weak.gap).toBeCloseTo(weak.best.score - weak.planned.option!.score, 5);
    expect(weak.followed).toBe(true);
    expect(weak.repeat).toBe(1);
    expect(weak.impact).toMatchObject({ vp: 1 });
    const good = plans[1];
    expect(good.planned).toMatchObject({ code: 'city', target: mine[0], status: 'ready' });
    expect(good.followed).toBe(true);
    expect(good.impact).toEqual({ vp: 1 });
    // Лента: план на начало основной фазы каждого моего хода; на ход 7 плана уже нет
    const tl = (n: number) => r.play.timeline.find((x) => x.turn === n)!;
    expect(tl(1).plan).toEqual([{ code: 'road', target: edge, n: 1, status: 'ready' }]);
    expect(tl(1).planCode).toBe('planWeak');
    expect(tl(4).plan).toEqual([{ code: 'city', target: mine[0], n: 1, status: 'ready' }]);
    expect(tl(4).planCode).toBe('planOk');
    expect(tl(7).plan).toBeUndefined();
    expect(tl(2).plan).toBeUndefined();
    // Обычные моменты разбора остались: дорога вместо города — тот же ход
    expect(r.moments.some((m) => m.kind === 'option' && m.turn === 1 && m.best.code === 'city')).toBe(true);
  });
});
