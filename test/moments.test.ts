// Разбор по ходам: рука и поле по логу сходятся с движком, варианты в точках выбора, ключевые моменты на собранных вручную логах.
import { describe, expect, it } from 'vitest';
import type { Board, GameState, PlayerId, ResourceMap } from '../src/engine';
import { RESOURCES, applyAction, createGame, publicVictoryPoints, seededRng, toPrivateView, toPublicView, topologyFor, totalResources } from '../src/engine';
import type { BotMemory } from '../src/bots';
import { botsToAct, decide } from '../src/bots';
import { analyzeGame, dedupeLog, rowOf, segmentFor, type FinishedLike, type LogLine } from '../src/review/analyze';
import { exportMd } from '../src/review/export';
import { affordPlan, analyzeMoments, snapLine } from '../src/review/moments';
import type { Moment } from '../src/review/types';
import { PLAYERS } from './helpers';

/** Партия трёх ботов с логом как на сервере: доска, события, а после хода/сброса/покупки карты — снимок рук (если snaps). */
function playLogged(seed: number, snaps: boolean): { s: GameState; lines: LogLine[] } {
  const rng = seededRng(seed);
  const players = PLAYERS.slice(0, 3).map((p) => ({ ...p, bot: 'medium' as const }));
  let s: GameState = createGame(players, rng);
  let t = 1_000_000;
  const lines: LogLine[] = [{ t, type: 'board', board: s.board, vp: s.settings.vpToWin, robber: s.robberHex }, ...s.log.map((e) => ({ t, ...e }))];
  const memory: Record<PlayerId, BotMemory> = Object.fromEntries(players.map((p) => [p.id, {}]));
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
        if (snaps && res.events.some((e) => ['turnStarted', 'discarded', 'devCardBought', 'gameWon'].includes(e.type))) lines.push({ t, ...snapLine(s) });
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
  players: s.order.map((id) => ({ pid: id, name: s.players[id].name, ...(id === 'a' || id === 'b' ? {} : { bot: 'medium' as const }), vp: s.winner === id ? 10 : 5, winner: s.winner === id })),
});

describe('разбор по ходам: партия ботов', () => {
  const me = new Set(['a']);

  for (const snaps of [false, true]) {
    it(`рука, число карт и очки по логу сходятся с движком (${snaps ? 'со снимками' : 'без снимков'})`, () => {
      for (const seed of [7, 11, 23]) {
        const { s, lines } = playLogged(seed, snaps);
        expect(s.phase).toBe('finished');
        const fin = finishedOf(s, lines[lines.length - 1].t);
        const part = segmentFor(lines, fin, me)!;
        const r = analyzeMoments(part.seg, part.board!, fin, me, { vpToWin: part.vpToWin, robber: part.robber });
        // Число карт на руке открыто и должно сойтись у всех
        for (const id of s.order) expect(r.finalCards[id]).toBe(totalResources(s.players[id].resources));
        // Моя рука: точно, если не было сброса (или есть снимки); иначе — гарантированный минимум
        for (const res of RESOURCES) {
          if (r.accuracy.handExact || snaps) expect(r.finalHand[res]).toBe(s.players.a.resources[res]);
          else expect(r.finalHand[res]).toBeLessThanOrEqual(s.players.a.resources[res]);
        }
        if (snaps) expect(r.accuracy.handExact || part.seg.some((e) => e.type === 'discarded' && e.player === 'a')).toBe(true);
        // Лента: расстановка + по записи на каждый ход, в конце — победа; очки как у движка
        const turns = r.play.timeline.filter((x) => x.turn > 0);
        expect(turns.length).toBe(s.turn);
        expect(turns.map((x) => x.turn)).toEqual(turns.map((_, i) => i + 1));
        const last = turns[turns.length - 1];
        expect(last.acts.some((a) => a.a === 'won')).toBe(true);
        expect(last.vp).toBe(publicVictoryPoints(s, 'a'));
        expect(r.play.timeline.filter((x) => x.turn === 0 && x.me).length).toBe(2);
        // Точки выбора: варианты по убыванию, выбранный и лучший на месте, две расстановки
        expect(r.play.decisions.filter((d) => d.phase === 'setup').length).toBe(2);
        for (const d of r.play.decisions) {
          expect(d.options.length).toBeGreaterThan(0);
          expect(d.options[d.chosenIndex]).toBeTruthy();
          expect(d.options[d.bestIndex]).toBeTruthy();
          expect(d.gap).toBeGreaterThanOrEqual(0);
          for (let i = 1; i < d.options.length && d.phase !== 'setup' && d.phase !== 'robber'; i++) expect(d.options[i - 1].score).toBeGreaterThanOrEqual(d.options[i].score);
        }
        // Каждая моя платная постройка — точка выбора с этим вариантом
        const paid = part.seg.filter((e) => e.type === 'built' && e.player === 'a' && !e.free);
        for (const e of paid) expect(r.play.decisions.some((d) => d.phase === 'main' && d.options[d.chosenIndex].code === e.kind && d.options[d.chosenIndex].target === e.at)).toBe(true);
        expect(r.accuracy.decisions).toBe(r.play.decisions.length);
        expect(r.turning.some((x) => x.code === 'income')).toBe(true);
      }
    });
  }

  it('analyzeGame отдаёт моменты всегда, ленту — только при detail; файл для ИИ без чужих имён и без снимков рук', () => {
    const { s, lines } = playLogged(7, true);
    const fin = finishedOf(s, lines[lines.length - 1].t);
    const part = segmentFor(lines, fin, me)!;
    const row = rowOf(fin, me, true)!;
    const brief = analyzeGame(row, fin, part.seg, me, part.board);
    expect(brief.moments).toBeDefined();
    expect(brief.accuracy!.decisions).toBeGreaterThan(5);
    expect(brief.play).toBeUndefined();
    const full = analyzeGame(row, fin, part.seg, me, part.board, { detail: true });
    expect(full.play!.timeline.length).toBeGreaterThan(s.turn);
    // Без id игроков в ответе клиенту
    expect(JSON.stringify(full.play)).not.toContain('"pid"');
    const md = exportMd([{ game: full, finished: fin, seg: part.seg, me }], 'ru', (id) => id);
    expect(md).toContain('## Ключевые моменты (CSV)');
    expect(md).not.toContain(s.players.b.name);
    expect(md).not.toContain('snap');
    expect(analyzeGame(row, fin, part.seg, me).moments).toBeUndefined(); // без доски — только сводка
  });
});

// ───────────────────────── собранные вручную логи ─────────────────────────

/** Доска и расстановка: у каждого два поселения с дорогой; my — куда поставить мои (иначе первые свободные). */
function scene(seed = 3) {
  const s = createGame(PLAYERS.slice(0, 3), seededRng(seed));
  const board: Board = s.board;
  const topo = topologyFor(board.layout);
  const order = ['a', 'b', 'c'];
  let t = 1000;
  let seq = 0;
  const lines: LogLine[] = [];
  const push = (e: Record<string, unknown>) => lines.push({ t: (t += 1000), seq: ++seq, ...e } as unknown as LogLine);
  const taken = new Set<string>();
  const free = (v: string) => !taken.has(v) && topo.vertices.get(v)!.neighbors.every((n) => !taken.has(n));
  const place = (player: string, v: string, kind: 'settlement' | 'city' = 'settlement') => {
    taken.add(v);
    push({ type: 'built', player, kind, at: v, free: true });
    if (kind === 'settlement') push({ type: 'built', player, kind: 'road', at: topo.vertices.get(v)!.edges[0], free: true });
  };
  const hexNum = (h: string) => board.hexes.find((x) => x.id === h)!.number ?? 0;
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
  push({ type: 'gameStarted', order });
  const gains = (m: Partial<ResourceMap>) => m;
  const run = (opts = {}) => analyzeMoments(lines, board, fin, new Set(['a']), opts);
  const kinds = (ms: Moment[]) => ms.map((m) => `${m.kind}:${m.severity}`);
  return { board, topo, lines, push, place, free, taken, hexNum, fin, gains, run, kinds, robber: s.robberHex };
}

describe('ключевые моменты на собранных логах', () => {
  it('хватало на город, но ход закончен — момент «option» с рукой и лучшим вариантом; повтор сливается в один', () => {
    const sc = scene();
    const vs = [...sc.topo.vertices.keys()];
    for (const p of ['a', 'b', 'c', 'c', 'b', 'a']) sc.place(p, vs.find(sc.free)!);
    sc.push({ type: 'turnStarted', player: 'a', turn: 1 });
    sc.push({ type: 'diceRolled', player: 'a', dice: [1, 1], total: 2 });
    sc.push({ type: 'produced', total: 2, gains: { a: sc.gains({ ore: 3, wheat: 2 }) }, shortages: [] });
    sc.push({ type: 'turnStarted', player: 'b', turn: 2 });
    sc.push({ type: 'turnStarted', player: 'c', turn: 3 });
    sc.push({ type: 'turnStarted', player: 'a', turn: 4 });
    sc.push({ type: 'diceRolled', player: 'a', dice: [1, 1], total: 2 });
    sc.push({ type: 'turnStarted', player: 'b', turn: 5 });
    sc.push({ type: 'turnStarted', player: 'c', turn: 6 });
    sc.push({ type: 'turnStarted', player: 'a', turn: 7 });
    sc.push({ type: 'built', player: 'a', kind: 'city', at: [...sc.taken][0] });
    sc.push({ type: 'turnStarted', player: 'b', turn: 8 });
    const r = sc.run();
    const opt = r.moments.filter((m) => m.kind === 'option');
    expect(opt.length).toBe(1);
    const m = opt[0] as Extract<Moment, { kind: 'option' }>;
    expect(m.turn).toBe(1);
    expect(m.severity).toBe('mistake');
    expect(m.hand).toEqual({ ore: 3, wheat: 2 });
    expect(m.chosen.code).toBe('end');
    expect(m.best.code).toBe('city');
    expect(m.best.why.find((w) => w.k === 'vp')?.v).toBe(10);
    expect(m.repeat).toBe(2);
    expect(m.doneTurn).toBe(7);
    expect(r.finalHand).toEqual({ brick: 0, wood: 0, sheep: 0, wheat: 0, ore: 0 });
    // На ход 7 город построен: выбранный вариант — лучший, момента нет
    const d = r.play.decisions.find((x) => x.turn === 7 && x.phase === 'main')!;
    expect(d.options[d.chosenIndex].code).toBe('city');
    expect(d.gap).toBe(0);
  });

  it('город через обмен с банком: не хватает руды, но есть четыре лишних шерсти', () => {
    const sc = scene();
    const vs = [...sc.topo.vertices.keys()];
    for (const p of ['a', 'b', 'c', 'c', 'b', 'a']) sc.place(p, vs.find(sc.free)!);
    sc.push({ type: 'turnStarted', player: 'a', turn: 1 });
    sc.push({ type: 'produced', total: 2, gains: { a: sc.gains({ ore: 2, wheat: 2, sheep: 4 }) }, shortages: [] });
    sc.push({ type: 'turnStarted', player: 'b', turn: 2 });
    const m = sc.run().moments.find((x) => x.kind === 'option') as Extract<Moment, { kind: 'option' }>;
    expect(m.best.code).toBe('city');
    expect(m.best.bank?.[0]).toMatchObject({ give: 'sheep', receive: 'ore' });
    expect(m.best.why.some((w) => w.k === 'bank')).toBe(true);
  });

  it('разбойник: лидер с 8 очками не тронут — «leaderIgnored», с вариантом лучше; удар по лидеру — «leaderHit»', () => {
    const build = (leaderHex?: string) => {
      const onLeader = !!leaderHex;
      const sc = scene();
      const vs = [...sc.topo.vertices.keys()];
      const hexesOf = (v: string) => sc.topo.vertices.get(v)!.hexes;
      // Вика — на гексе, где нет ни лидера, ни меня
      const cv = vs.find((v) => sc.free(v) && hexesOf(v).some((h) => sc.hexNum(h) && h !== sc.robber))!;
      sc.place('c', cv);
      const cHexes = new Set(hexesOf(cv));
      const apart = (v: string) => sc.free(v) && hexesOf(v).every((h) => !cHexes.has(h));
      const bv: string[] = [];
      for (let i = 0; i < 4; i++) {
        const v = vs.find((x) => apart(x) && hexesOf(x).some((h) => sc.hexNum(h) && h !== sc.robber))!;
        sc.place('b', v);
        bv.push(v);
      }
      for (const v of bv) sc.place('b', v, 'city');
      const bHexes = new Set(bv.flatMap(hexesOf));
      for (let i = 0; i < 2; i++) sc.place('a', vs.find((x) => apart(x) && hexesOf(x).every((h) => !bHexes.has(h)))!);
      sc.push({ type: 'turnStarted', player: 'a', turn: 1 });
      sc.push({ type: 'produced', total: 2, gains: { b: sc.gains({ ore: 2 }), c: sc.gains({ wood: 2 }) }, shortages: [] });
      sc.push({ type: 'diceRolled', player: 'a', dice: [3, 4], total: 7 });
      const weak = [...cHexes].find((h) => sc.hexNum(h) && h !== sc.robber)!;
      sc.push({ type: 'robberMoved', player: 'a', hex: leaderHex ?? weak });
      sc.push({ type: 'stole', thief: 'a', victim: onLeader ? 'b' : 'c', resource: onLeader ? 'ore' : 'wood' });
      sc.push({ type: 'turnStarted', player: 'b', turn: 2 });
      return sc.run({ robber: sc.robber });
    };
    const bad = build();
    const m = bad.moments.find((x) => x.kind === 'robber') as Extract<Moment, { kind: 'robber' }>;
    expect(m.reason).toBe('leaderIgnored');
    expect(m.severity).toBe('mistake');
    expect(m.leader).toMatchObject({ name: 'Борис', vp: 8, cards: 2 });
    expect(m.chosen.victim?.name).toBe('Вика');
    expect(m.best.owners?.some((o) => o.name === 'Борис')).toBe(true);
    expect(m.gap).toBeGreaterThan(4);
    expect(bad.finalHand.wood).toBe(1);
    const good = build(m.best.target).moments.find((x) => x.kind === 'robber') as Extract<Moment, { kind: 'robber' }>;
    expect(good.reason).toBe('leaderHit');
    expect(good.severity).toBe('good');
  });

  it('8+ карт в конце хода и семёрка: момент «discard»; рука после сброса — границы, снимок возвращает точность', () => {
    const sc = scene();
    const vs = [...sc.topo.vertices.keys()];
    for (const p of ['a', 'b', 'c', 'c', 'b', 'a']) sc.place(p, vs.find(sc.free)!);
    sc.push({ type: 'turnStarted', player: 'a', turn: 1 });
    sc.push({ type: 'produced', total: 2, gains: { a: sc.gains({ brick: 3, wood: 3, sheep: 3 }) }, shortages: [] });
    sc.push({ type: 'turnStarted', player: 'b', turn: 2 });
    sc.push({ type: 'diceRolled', player: 'b', dice: [3, 4], total: 7 });
    sc.push({ type: 'mustDiscard', players: { a: 4 } });
    sc.push({ type: 'discarded', player: 'a', count: 4 });
    sc.push({ type: 'turnStarted', player: 'c', turn: 3 });
    let r = sc.run();
    const m = r.moments.find((x) => x.kind === 'discard') as Extract<Moment, { kind: 'discard' }>;
    expect(m).toMatchObject({ turn: 1, cards: 9, lost: 4, sevenTurn: 2, severity: 'mistake' });
    expect(m.could?.code).toBe('road');
    expect(r.accuracy.handExact).toBe(false);
    expect(r.finalCards.a).toBe(5);
    expect(r.finalHand).toEqual({ brick: 0, wood: 0, sheep: 0, wheat: 0, ore: 0 }); // гарантированно не осталось ничего: 3−4 < 0
    sc.lines.push({ t: 9e6, type: 'snap', after: 99, turn: 3, robber: sc.robber, p: { a: { r: [3, 1, 1, 0, 0], d: [0, 0, 0, 0, 0], k: 0 } } });
    r = sc.run();
    expect(r.finalHand).toEqual({ brick: 3, wood: 1, sheep: 1, wheat: 0, ore: 0 });
  });

  it('воин на руке, разбойник на моём гексе — «knightHeld» с числом ходов', () => {
    const sc = scene();
    const vs = [...sc.topo.vertices.keys()];
    const mine = vs.find((v) => sc.free(v) && sc.topo.vertices.get(v)!.hexes.some((h) => sc.hexNum(h) === 6 || sc.hexNum(h) === 8))!;
    sc.place('a', mine);
    for (const p of ['b', 'c', 'c', 'b', 'a']) sc.place(p, vs.find(sc.free)!);
    const hex = sc.topo.vertices.get(mine)!.hexes.find((h) => sc.hexNum(h) === 6 || sc.hexNum(h) === 8)!;
    sc.push({ type: 'turnStarted', player: 'a', turn: 1 });
    sc.push({ type: 'produced', total: 2, gains: { a: sc.gains({ ore: 1, wheat: 1, sheep: 1 }) }, shortages: [] });
    sc.push({ type: 'devCardBought', player: 'a' });
    sc.push({ type: 'turnStarted', player: 'b', turn: 2 });
    sc.push({ type: 'robberMoved', player: 'b', hex });
    sc.push({ type: 'turnStarted', player: 'c', turn: 3 });
    for (const t of [4, 7]) {
      sc.push({ type: 'turnStarted', player: 'a', turn: t });
      sc.push({ type: 'turnStarted', player: 'b', turn: t + 1 });
      sc.push({ type: 'turnStarted', player: 'c', turn: t + 2 });
    }
    sc.push({ type: 'turnStarted', player: 'a', turn: 10 });
    sc.push({ type: 'devCardPlayed', player: 'a', card: 'knight' });
    sc.push({ type: 'robberMoved', player: 'a', hex: sc.robber });
    sc.push({ type: 'turnStarted', player: 'b', turn: 11 });
    const m = sc.run().moments.find((x) => x.kind === 'knightHeld') as Extract<Moment, { kind: 'knightHeld' }>;
    expect(m).toMatchObject({ reason: 'blocked', from: 4, to: 7, playedTurn: 10, severity: 'mistake' });
    expect(m.pips).toBe(5);
    expect(m.impact?.turns).toBe(2);
  });

  it('обмен с лидером (7+ очков) и пустая монополия', () => {
    const sc = scene();
    const vs = [...sc.topo.vertices.keys()];
    const bv: string[] = [];
    for (let i = 0; i < 4; i++) {
      const v = vs.find(sc.free)!;
      sc.place('b', v);
      bv.push(v);
    }
    for (const v of bv.slice(0, 3)) sc.place('b', v, 'city');
    for (const p of ['a', 'c', 'c', 'a']) sc.place(p, vs.find(sc.free)!);
    sc.push({ type: 'turnStarted', player: 'a', turn: 1 });
    sc.push({ type: 'produced', total: 2, gains: { a: sc.gains({ wood: 1 }), b: sc.gains({ brick: 1 }) }, shortages: [] });
    sc.push({ type: 'tradeCompleted', from: 'a', to: 'b', give: { brick: 0, wood: 1, sheep: 0, wheat: 0, ore: 0 }, want: { brick: 1, wood: 0, sheep: 0, wheat: 0, ore: 0 } });
    sc.push({ type: 'devCardPlayed', player: 'a', card: 'monopoly' });
    sc.push({ type: 'monopoly', player: 'a', resource: 'ore', total: 0 });
    sc.push({ type: 'turnStarted', player: 'b', turn: 2 });
    const r = sc.run();
    expect(sc.kinds(r.moments)).toEqual(expect.arrayContaining(['fedLeader:mistake', 'monopoly:mistake']));
    const fed = r.moments.find((x) => x.kind === 'fedLeader') as Extract<Moment, { kind: 'fedLeader' }>;
    expect(fed).toMatchObject({ partner: { name: 'Борис', vp: 7 }, gave: { wood: 1 }, got: { brick: 1 }, myVp: 2 });
    expect(r.finalHand.brick).toBe(1);
  });

  it('старт: слабое второе поселение против лучшего свободного, с перечнем ресурсов, которых нет', () => {
    const sc = scene();
    const pipsOf = (v: string) => sc.topo.vertices.get(v)!.hexes.reduce((a, h) => a + (sc.hexNum(h) ? 6 - Math.abs(7 - sc.hexNum(h)) : 0), 0);
    const vs = [...sc.topo.vertices.keys()].sort((x, y) => pipsOf(y) - pipsOf(x));
    sc.place('a', vs.find(sc.free)!); // лучшее место поля
    for (const p of ['b', 'c', 'c', 'b']) sc.place(p, [...vs].reverse().find(sc.free)!);
    sc.place('a', [...vs].reverse().find(sc.free)!); // худшее из оставшихся
    sc.push({ type: 'turnStarted', player: 'a', turn: 1 });
    const ms = sc.run().moments.filter((x) => x.kind === 'setup') as Extract<Moment, { kind: 'setup' }>[];
    expect(ms[0]).toMatchObject({ n: 1, severity: 'good' });
    expect(ms[1]).toMatchObject({ n: 2, severity: 'mistake' });
    expect(ms[1].best.spot!.pips).toBeGreaterThan(ms[1].chosen.spot!.pips);
    expect(Array.isArray(ms[1].lacks)).toBe(true);
  });
});

describe('служебное', () => {
  it('affordPlan: сразу, через банк по курсу гавани, не хватает', () => {
    const r4 = { brick: 4, wood: 4, sheep: 4, wheat: 4, ore: 4 };
    const hand = (m: Partial<ResourceMap>): ResourceMap => ({ brick: 0, wood: 0, sheep: 0, wheat: 0, ore: 0, ...m });
    const city = hand({ ore: 3, wheat: 2 });
    expect(affordPlan(hand({ ore: 3, wheat: 2 }), city, r4)).toEqual([]);
    expect(affordPlan(hand({ ore: 2, wheat: 2, wood: 3 }), city, r4)).toBeNull();
    expect(affordPlan(hand({ ore: 2, wheat: 2, wood: 2 }), city, { ...r4, wood: 2 })).toEqual([{ give: 'wood', giveCount: 2, receive: 'ore' }]);
    expect(affordPlan(hand({ ore: 1, wheat: 2, sheep: 8 }), city, r4)).toEqual([{ give: 'sheep', giveCount: 8, receive: 'ore' }]);
    // Нужные для самой покупки карты в обмен не идут
    expect(affordPlan(hand({ ore: 6, wheat: 1 }), city, r4)).toBeNull();
  });

  it('dedupeLog: хвост, записанный повторно после перезапуска, убирается; новая партия остаётся', () => {
    const g1: LogLine[] = [
      { t: 1, seq: 1, type: 'gameStarted', order: ['a', 'b', 'c'] },
      { t: 2, seq: 2, type: 'built', player: 'a', kind: 'settlement', at: 'v1' },
      { t: 3, seq: 3, type: 'mustDiscard', players: { a: 4 } },
      { t: 4, seq: 4, type: 'discarded', player: 'a', count: 4 },
    ];
    const again = g1.slice(1).map((e) => ({ ...e, t: 50, ...(e.type === 'mustDiscard' ? { players: {} } : {}) }));
    const tail: LogLine[] = [{ t: 60, seq: 5, type: 'turnStarted', player: 'b', turn: 2 }];
    expect(dedupeLog([...g1, ...again, ...tail]).map((e) => e.seq)).toEqual([1, 2, 3, 4, 5]);
    const g2: LogLine[] = [
      { t: 70, type: 'board', board: {} },
      { t: 70, seq: 1, type: 'gameStarted', order: ['a', 'b', 'c'] },
      { t: 71, seq: 2, type: 'built', player: 'a', kind: 'settlement', at: 'v9' },
    ];
    const both = dedupeLog([...g1, ...tail, ...g2]);
    expect(both.filter((e) => e.type === 'gameStarted').length).toBe(2);
    expect(both.length).toBe(g1.length + tail.length + g2.length);
  });
});

import { tradeGive } from '../src/review/moments';
import { COSTS as TRADE_COSTS, resourceMap as rm } from '../src/engine';

describe('обмен с игроком как вариант', () => {
  it('не хватает зерна на город — отдаём лишнее 1:1', () => {
    const t = tradeGive(rm({ wood: 2, wheat: 1, ore: 3 }), TRADE_COSTS.city)!;
    expect(t.n).toBe(1);
    expect(t.get).toEqual({ wheat: 1 });
    expect(t.give).toEqual({ wood: 1 });
  });
  it('не хватает трёх карт или нечего отдать — варианта нет', () => {
    expect(tradeGive(rm({ ore: 1 }), TRADE_COSTS.city)).toBeNull();
    expect(tradeGive(rm({ wheat: 2, ore: 2 }), TRADE_COSTS.city)).toBeNull();
  });
  it('хватает и так — обмен не нужен', () => {
    expect(tradeGive(rm({ wheat: 2, ore: 3 }), TRADE_COSTS.city)).toBeNull();
  });
});
