// Сесть вместо бота посреди партии: решает ведущий (никто / друзья / все).
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type SeatPolicy } from '../src/proto';
import { Room } from '../server/room';
import { mainPhase, newGame } from './helpers';

const T0 = 1_700_000_000_000;
function room(seatTakeover?: SeatPolicy) {
  const state = mainPhase(newGame(3));
  state.players.c.bot = 'medium';
  const r = new Room(
    {
      pin: '222222',
      hostId: 'a',
      created: T0,
      touched: T0,
      status: 'playing',
      settings: { ...DEFAULT_SETTINGS, autoRoll: false, offlineBot: false, ...(seatTakeover ? { seatTakeover } : {}) },
      seats: state.order.map((id, i) => ({ id, name: id, joinedAt: i, ...(id === 'c' ? { bot: 'medium' as const } : {}) })),
      kicked: [],
      state,
    },
    () => undefined,
  );
  return r;
}

describe('место бота', () => {
  it('по умолчанию занять нельзя', () => {
    const r = room();
    expect(() => r.takeBotSeat('z', 'c', 'Зритель', true)).toThrow();
    r.dispose();
  });

  it('«друзья» — только другу ведущего', () => {
    const r = room('friends');
    expect(() => r.takeBotSeat('z', 'c', 'Зритель', false)).toThrow();
    r.takeBotSeat('z', 'c', 'Зритель', true);
    expect(r.state!.players.z?.name).toBe('Зритель');
    r.dispose();
  });

  it('«все» — сел, в журнале отмечено, с какого хода', () => {
    const r = room('anyone');
    r.takeBotSeat('z', 'c', 'Зритель');
    const ev = r.state!.log.find((e) => e.type === 'seatTaken');
    expect(ev).toMatchObject({ type: 'seatTaken', player: 'z', bot: 'c', turn: r.state!.turn });
    r.dispose();
  });
});
