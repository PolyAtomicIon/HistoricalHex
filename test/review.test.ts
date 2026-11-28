// Разбор партий: метрики по полному логу сходятся с итоговым состоянием движка, файл для ИИ без чужих имён.
import { describe, expect, it } from 'vitest';
import type { GameState, PlayerId } from '../src/engine';
import { PIECES, applyAction, createGame, seededRng, toPrivateView, toPublicView } from '../src/engine';
import type { BotMemory } from '../src/bots';
import { botsToAct, decide } from '../src/bots';
import { analyzeGame, buildReview, rowOf, segmentFor, type FinishedLike, type LogLine } from '../src/review/analyze';
import { exportCsv, exportMd } from '../src/review/export';
import { PLAYERS } from './helpers';

/** Партия трёх средних ботов; лог пишется так же, как на сервере: строка доски, потом события. */
function playLogged(seed: number): { s: GameState; lines: LogLine[] } {
  const rng = seededRng(seed);
  const players = PLAYERS.slice(0, 3).map((p) => ({ ...p, bot: 'medium' as const }));
  let s: GameState = createGame(players, rng);
  let t = 1_000_000;
  const lines: LogLine[] = [{ t, type: 'board', board: s.board }, ...s.log.map((e) => ({ t, ...e }))];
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
        lines.push(...res.events.map((e) => ({ t, ...e }) as LogLine));
      }
      break;
    }
  }
  return { s, lines };
}

const finishedOf = (s: GameState, t: number, humanOther?: PlayerId): FinishedLike => ({
  id: `123456-${t}`,
  era: 'genghis',
  finishedAt: t,
  players: s.order.map((id) => ({
    pid: id,
    name: s.players[id].name,
    ...(id === 'a' || id === humanOther ? {} : { bot: 'medium' as const }),
    vp: s.winner === id ? 10 : 5,
    winner: s.winner === id,
  })),
});

describe('разбор партий', () => {
  const { s, lines } = playLogged(7);
  const me = new Set(['a']);
  const fin = finishedOf(s, lines[lines.length - 1].t, 'b');

  it('находит партию в логе и доску перед ней', () => {
    expect(s.phase).toBe('finished');
    const part = segmentFor(lines, fin, me)!;
    expect(part.seg[0].type).toBe('gameStarted');
    expect(part.seg[part.seg.length - 1].type).toBe('gameWon');
    expect(part.board?.hexes.length).toBe(19);
  });

  it('постройки, старт и кривая очков сходятся с итогом движка', () => {
    const part = segmentFor(lines, fin, me)!;
    const row = rowOf(fin, me, true)!;
    const g = analyzeGame(row, fin, part.seg, me, part.board);
    const pieces = s.players.a.pieces;
    expect(g.city).toBe(PIECES.cities - pieces.cities);
    // Поселения: построенные минус ставшие городами, плюс два стартовых → остаток на руке
    expect(g.sett + 2).toBe(PIECES.settlements - pieces.settlements + g.city);
    expect(g.road + 2).toBe(PIECES.roads - pieces.roads);
    expect(g.setupPips).toBeGreaterThan(0);
    expect(g.setupPips!).toBeLessThanOrEqual(g.bestPips!);
    expect(g.setupNumbers!.length).toBeGreaterThanOrEqual(2);
    expect(g.prod).toBeGreaterThan(0);
    // Победитель по кривой доходит до победных очков без карт ПО (они не видны в логе)
    const last = g.curve[g.curve.length - 1];
    expect(last[0]).toBe(g.rounds);
    expect(g.why.length).toBeGreaterThan(0);
  });

  it('сводка даёт советы, файл для ИИ прячет чужих людей', () => {
    const part = segmentFor(lines, fin, me)!;
    const row = rowOf(fin, me, true)!;
    const game = analyzeGame(row, fin, part.seg, me, part.board);
    const data = buildReview([game], []);
    expect(data.summary.n).toBe(1);
    expect(data.summary.tips.length).toBeGreaterThan(0);
    const md = exportMd([{ game, finished: fin, seg: part.seg, me }], 'ru', (id) => id);
    expect(md).toContain('## Задание');
    expect(md).toContain('партия,ход,игрок,событие,детали');
    expect(md).toContain('Игрок 2');
    expect(md).not.toContain(s.players.b.name);
    expect(md).toContain('Я');
    const csv = exportCsv([{ game, finished: fin, seg: part.seg, me }], 'en');
    expect(csv.split('\n')[0]).toBe('game,turn,player,event,details');
    expect(csv).toContain('Me');
  });
});
