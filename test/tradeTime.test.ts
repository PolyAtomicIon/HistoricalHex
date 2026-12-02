// Таймер и обмены: добавка времени, предел, отказ за молчащих.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resourceMap as R } from '../src/engine';
import { DEFAULT_SETTINGS } from '../src/proto';
import { Room, TRADE_TIME } from '../server/room';
import { mainPhase, newGame, setHand } from './helpers';

const T0 = 1_700_000_000_000;
function room(turnSeconds = 60) {
  const state = mainPhase(newGame(3));
  state.current = state.order.indexOf('a');
  setHand(state, 'a', { brick: 9 });
  setHand(state, 'b', { ore: 9 });
  setHand(state, 'c', { ore: 9 });
  const r = new Room(
    { pin: '111111', hostId: 'a', created: T0, touched: T0, status: 'playing', settings: { ...DEFAULT_SETTINGS, turnSeconds, autoRoll: false, offlineBot: false }, seats: state.order.map((id, i) => ({ id, name: id, joinedAt: i })), kicked: [], state },
    () => undefined,
  );
  for (const me of state.order) r.attach({ me, send: () => undefined });
  return r;
}
const offer = { type: 'offerTrade' as const, give: R({ brick: 1 }), want: R({ ore: 1 }) };
const left = (r: Room) => r.deadlines().a - Date.now();

describe('таймер и обмены', () => {
  beforeEach(() => void vi.useFakeTimers({ now: T0 }));
  afterEach(() => void vi.useRealTimers());

  it('предложение в конце хода — остаётся время на ответ; в начале — таймер не меняется', async () => {
    const r = room();
    await r.act('a', offer);
    expect(left(r)).toBe(60_000);
    vi.setSystemTime(T0 + 57_000);
    await r.act('a', offer);
    expect(left(r)).toBe(TRADE_TIME.offer);
    r.dispose();
  });

  it('согласие в последнюю секунду — есть время решить; обмен — ещё +10 с', async () => {
    const r = room();
    await r.act('a', offer);
    vi.setSystemTime(T0 + 59_000);
    const id = r.state!.trade!.id;
    await r.act('b', { type: 'respondTrade', tradeId: id, kind: 'accept' });
    expect(left(r)).toBe(TRADE_TIME.answer);
    await r.act('a', { type: 'confirmTrade', tradeId: id, with: 'b' });
    expect(left(r)).toBe(TRADE_TIME.answer + TRADE_TIME.done);
    r.dispose();
  });

  it('добавка не бесконечна: за ход не больше минуты и не больше самого хода; со следующего хода — с нуля', async () => {
    const r = room(30);
    for (let i = 0; i < 6; i++) {
      await r.act('a', offer);
      const id = r.state!.trade!.id;
      await r.act('b', { type: 'respondTrade', tradeId: id, kind: 'accept' });
      await r.act('a', { type: 'confirmTrade', tradeId: id, with: 'b' });
    }
    expect(left(r)).toBe(60_000);
    await r.act('a', { type: 'endTurn' });
    expect(r.deadlines()[r.state!.order[r.state!.current]] - Date.now()).toBe(30_000);
    r.dispose();
  });

  it('молчащий через 15 с получает отказ с пометкой, ответивший — нет; без таймера не торопим', async () => {
    const r = room();
    await r.act('a', offer);
    const id = r.state!.trade!.id;
    await r.act('b', { type: 'respondTrade', tradeId: id, kind: 'accept' });
    vi.setSystemTime(T0 + 14_000);
    r.tick();
    await vi.advanceTimersByTimeAsync(0);
    expect(r.state!.trade!.responses.c).toBeUndefined();
    vi.setSystemTime(T0 + 15_500);
    r.tick();
    await vi.advanceTimersByTimeAsync(0);
    expect(r.state!.trade!.responses).toEqual({ b: { kind: 'accept' }, c: { kind: 'decline', late: true } });
    r.dispose();
    const free = room(0);
    await free.act('a', offer);
    vi.setSystemTime(T0 + 90_000);
    free.tick();
    await vi.advanceTimersByTimeAsync(0);
    expect(free.state!.trade!.responses).toEqual({});
    free.dispose();
  });
});
