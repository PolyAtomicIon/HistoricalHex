import { describe, expect, it } from 'vitest';
import { lastFinishedSegment, tableReview } from '../src/review/table';
import type { LogLine } from '../src/review/analyze';

const L = (type: string, x: Record<string, unknown> = {}): LogLine => ({ t: 0, type, ...x });

function game(): LogLine[] {
  const out: LogLine[] = [L('gameStarted', { order: ['a', 'b'] })];
  for (const p of ['a', 'b']) out.push(L('built', { player: p, kind: 'settlement', free: true }), L('built', { player: p, kind: 'road', free: true }));
  let turn = 0;
  for (let r = 0; r < 6; r++)
    for (const p of ['a', 'b']) {
      out.push(L('turnStarted', { player: p, turn: ++turn }), L('diceRolled', { player: p, total: p === 'b' ? 7 : 6 }));
      out.push(L('produced', { gains: { a: { wood: 2 }, b: { ore: 1 } } }));
      if (p === 'a') out.push(L('built', { player: 'a', kind: 'road' }));
      if (p === 'b' && r % 2 === 0) out.push(L('stole', { thief: 'b', victim: 'a' }));
    }
  out.push(L('built', { player: 'a', kind: 'settlement' }), L('built', { player: 'a', kind: 'city' }), L('gameWon', { player: 'a', points: 10 }));
  return out;
}

describe('table review', () => {
  it('takes the last finished game and counts everyone', () => {
    const lines = [L('gameStarted', { order: ['x'] }), L('gameWon', { player: 'x', points: 10 }), ...game()];
    const seg = lastFinishedSegment(lines)!;
    expect(seg[0].order).toEqual(['a', 'b']);
    const t = tableReview(seg);
    expect(t.rounds).toBe(6);
    const a = t.players.find((p) => p.pid === 'a')!;
    const b = t.players.find((p) => p.pid === 'b')!;
    expect(a.curve).toHaveLength(7);
    expect(a.curve[0]).toBe(1);
    expect(a.vp).toBe(10); // скрытые очки открылись в конце
    expect(a.winner).toBe(true);
    expect(a.prod).toBe(24);
    expect(a.roads).toBe(6);
    expect(b.sevens).toBe(6);
    expect(b.stole).toBe(3);
    expect(a.stolen).toBe(3);
  });

  it('gives each award to one player, ties to nobody, at most three each', () => {
    const t = tableReview(lastFinishedSegment(game())!);
    const codes = t.awards.map((x) => x.code);
    expect(codes).toContain('harvest');
    expect(codes).toContain('sevens');
    expect(t.awards.find((x) => x.code === 'sevens')!.pid).toBe('b');
    const per = new Map<string, number>();
    for (const x of t.awards) per.set(x.pid, (per.get(x.pid) ?? 0) + 1);
    for (const n of per.values()) expect(n).toBeLessThanOrEqual(3);
  });

  it('has nothing for an unfinished game', () => {
    expect(lastFinishedSegment([L('gameStarted', { order: ['a'] }), L('turnStarted', { turn: 1 })])).toBeNull();
  });
});
