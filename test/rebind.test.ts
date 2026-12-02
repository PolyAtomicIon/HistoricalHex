import { describe, expect, it } from 'vitest';
import type { LogLine } from '../src/review/analyze';
import { mergeRebinds } from '../src/review/rebind';
import { tableReview } from '../src/review/table';

const L = (x: object) => x as unknown as LogLine;
const snap = (...ids: string[]) => L({ type: 'snap', p: Object.fromEntries(ids.map((i) => [i, { r: [0, 0, 0, 0, 0] }])) });
const start = L({ type: 'gameStarted', order: ['a', 'old', 'c'] });
const built = (player: string) => L({ type: 'built', player, kind: 'settlement', free: true });

describe('игрок сменил устройство', () => {
  it('по снимкам: один пропал, один появился — до первого снимка и посреди партии', () => {
    const seg = mergeRebinds([start, built('old'), snap('c', 'new1', 'a'), built('new1'), snap('c', 'new2', 'a'), built('new2'), L({ type: 'gameWon', player: 'new2', points: 10 })]);
    expect(seg[0].order).toEqual(['a', 'new2', 'c']);
    const t = tableReview(seg);
    expect(t.players.map((p) => p.pid)).toEqual(['a', 'new2', 'c']);
    expect(t.players[1]).toMatchObject({ winner: true, vp: 10 });
  });
  it('по явной записи; другие партии комнаты и партии без смены не трогаем', () => {
    const plain = [L({ type: 'gameStarted', order: ['a', 'old'] }), snap('a', 'old')];
    const out = mergeRebinds([...plain, start, L({ type: 'rebind', from: 'old', to: 'x' }), built('x')]);
    expect(out[0].order).toEqual(['a', 'old']);
    expect(out[2].order).toEqual(['a', 'x', 'c']);
  });
});
