// Сервер целиком: комната, лобби, боты, выход человека с ботом вместо себя, партия до победы.

import { spawn, execSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { signPortalTicket } from '../server/accounts';
import type { ClientMsg, RoomView, ServerMsg } from '../src/proto';

const PORT = 18790;
const DATA = mkdtempSync(join(tmpdir(), 'hh-'));
let server: ChildProcess;

beforeAll(async () => {
  execSync('npm run -s build:server', { stdio: 'ignore' });
  server = spawn('node', ['dist-server/server.mjs'], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, PORTAL_LOGIN_SECRET: 'test-portal-secret', BOT_DELAY_MS: '1', BOT_REPLY_MS: '1', BOT_PACE_SCALE: '0' },
    stdio: 'pipe',
  });
  await new Promise<void>((ok) => server.stdout!.on('data', (d) => String(d).includes('server on') && ok()));
}, 30_000);

afterAll(() => server?.kill());

class TestClient {
  ws: WebSocket;
  room?: RoomView;
  msgs: ServerMsg[] = [];
  constructor() {
    this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    this.ws.on('message', (d) => {
      const m = JSON.parse(String(d)) as ServerMsg;
      this.msgs.push(m);
      if (m.t === 'room') this.room = m.room;
    });
  }
  ready = () => new Promise<void>((ok) => this.ws.on('open', () => ok()));
  send = (m: ClientMsg) => this.ws.send(JSON.stringify(m));
  async until(pred: () => boolean, ms = 20_000) {
    const end = Date.now() + ms;
    while (!pred()) {
      if (Date.now() > end) throw new Error('timeout');
      await new Promise((r) => setTimeout(r, 20));
    }
  }
}

describe('server', () => {
  it('continues a paused game on another device of the same account', async () => {
    const dev = async (secret: string, uid?: string) => {
      const c = new TestClient();
      await c.ready();
      c.send({ t: 'hello', secret });
      if (uid) {
        c.send({ t: 'portalAuth', ticket: signPortalTicket({ uid, name: 'Тест', exp: Date.now() / 1000 + 100, jti: secret }, 'test-portal-secret') });
        await c.until(() => c.msgs.some((m) => m.t === 'profile'));
      }
      return c;
    };
    const phone = await dev('seat-phone-0123456789', 'seat-u1');
    phone.send({ t: 'create', settings: { dice: 'random' } });
    await phone.until(() => !!phone.room);
    const pin = phone.room!.pin;
    phone.send({ t: 'join', pin, name: 'Тест' });
    for (let i = 0; i < 2; i++) phone.send({ t: 'addBot', level: 'easy' });
    await phone.until(() => phone.room!.lobby.length === 3);
    phone.send({ t: 'start' });
    await phone.until(() => phone.room?.status === 'playing');
    phone.send({ t: 'pause', on: true });
    await phone.until(() => !!phone.room?.paused);
    const hand = JSON.stringify(phone.room!.private);
    const me = phone.room!.me;

    // Планшет: партия в списке «мои», открывается с моей рукой, пауза снимается
    const pad = await dev('seat-pad-0123456789', 'seat-u1');
    pad.send({ t: 'feed' });
    await pad.until(() => pad.msgs.some((m) => m.t === 'feed'));
    const feed = pad.msgs.find((m) => m.t === 'feed') as Extract<ServerMsg, { t: 'feed' }>;
    expect(feed.live.find((g) => g.pin === pin)?.mine).toBe(true);
    pad.send({ t: 'open', pin });
    await pad.until(() => !!pad.room);
    expect(pad.room!.me).toBe(me);
    expect(pad.room!.isHost).toBe(true);
    expect(JSON.stringify(pad.room!.private)).toBe(hand);
    phone.ws.close();
    pad.send({ t: 'pause', on: false });
    await pad.until(() => !pad.room!.paused);

    // Телефон, с которого начали, стал общим экраном: руки нет, место и права остались планшету
    const wall = await dev('seat-phone-0123456789');
    wall.send({ t: 'open', pin, tv: true });
    await wall.until(() => !!wall.room);
    expect(wall.room!.seated).toBe(false);
    expect(wall.room!.private).toBeUndefined();
    expect(wall.room!.isHost).toBe(true);
    expect(pad.room!.private).toBeTruthy();
    wall.ws.close();

    // Экран ТВ того же аккаунта, чужой аккаунт и гость — только зрители
    const tv = await dev('seat-tv-0123456789ab', 'seat-u1');
    tv.send({ t: 'open', pin, tv: true });
    const other = await dev('seat-other-0123456789', 'seat-u2');
    other.send({ t: 'open', pin });
    const guest = await dev('seat-guest-0123456789');
    guest.send({ t: 'open', pin });
    for (const c of [tv, other, guest]) {
      await c.until(() => !!c.room);
      expect(c.room!.seated).toBe(false);
      expect(c.room!.private).toBeUndefined();
    }
    // Гость вошёл в аккаунт прямо в комнате — сел на своё место
    guest.send({ t: 'portalAuth', ticket: signPortalTicket({ uid: 'seat-u1', name: 'Тест', exp: Date.now() / 1000 + 100, jti: 'late' }, 'test-portal-secret') });
    await guest.until(() => guest.room!.me === me && !!guest.room!.private);
    for (const c of [pad, tv, other, guest]) c.ws.close();
  }, 60_000);

  it('laptop as the shared screen, phone of the same account plays and both can host', async () => {
    const login = async (secret: string) => {
      const c = new TestClient();
      await c.ready();
      c.send({ t: 'hello', secret });
      c.send({ t: 'portalAuth', ticket: signPortalTicket({ uid: 'scr-u1', name: 'Экран', exp: Date.now() / 1000 + 100, jti: secret }, 'test-portal-secret') });
      await c.until(() => c.msgs.some((m) => m.t === 'profile'));
      return c;
    };
    const laptop = await login('screen-laptop-0123456789');
    laptop.send({ t: 'create', settings: { dice: 'random' } });
    await laptop.until(() => !!laptop.room);
    const pin = laptop.room!.pin;
    laptop.send({ t: 'join', pin, name: 'Экран' });
    await laptop.until(() => laptop.room!.lobby.length === 1);
    laptop.send({ t: 'open', pin, tv: true, vacate: true });
    await laptop.until(() => laptop.room!.lobby.length === 0);
    const phone = await login('screen-phone-0123456789');
    phone.send({ t: 'join', pin, name: 'Экран' });
    await phone.until(() => !!phone.room?.seated);
    expect(phone.room!.isHost).toBe(true);
    for (let i = 0; i < 2; i++) laptop.send({ t: 'addBot', level: 'easy' });
    await phone.until(() => phone.room!.lobby.length === 3);
    laptop.send({ t: 'start' });
    await phone.until(() => phone.room?.status === 'playing');
    await laptop.until(() => laptop.room?.status === 'playing');
    expect(phone.room!.private).toBeTruthy();
    expect(laptop.room!.private).toBeUndefined();
    laptop.ws.close();
    phone.ws.close();
  }, 30_000);

  it('runs a full game with bots after the human leaves', async () => {
    const host = new TestClient();
    await host.ready();
    host.send({ t: 'hello', secret: 'host-secret-0123456789' });
    host.send({ t: 'create', settings: { dice: 'random', vpToWin: 8 } });
    await host.until(() => !!host.room);
    const pin = host.room!.pin;
    host.send({ t: 'join', pin, name: 'Бекзат' });
    for (let i = 0; i < 3; i++) host.send({ t: 'addBot', level: 'medium' });
    await host.until(() => host.room!.lobby.length === 4);

    // Второй телефон: зритель (телевизор) видит комнату, но без руки
    const tv = new TestClient();
    await tv.ready();
    tv.send({ t: 'hello', secret: 'tv-secret-01234567890' });
    tv.send({ t: 'open', pin });
    await tv.until(() => !!tv.room);
    expect(tv.room!.seated).toBe(false);

    host.send({ t: 'start' });
    await host.until(() => host.room?.status === 'playing');
    expect(host.room!.private).toBeTruthy();
    expect(tv.room!.private).toBeUndefined();

    host.send({ t: 'act', id: 'a1', action: { type: 'handToBot', level: 'easy' } });
    await host.until(() => host.msgs.some((m) => m.t === 'result' && m.id === 'a1'));
    const res = host.msgs.find((m) => m.t === 'result' && m.id === 'a1');
    expect(res).toMatchObject({ ok: true });

    await tv.until(() => tv.room?.status === 'finished', 60_000);
    expect(tv.room!.public!.winner).toBeTruthy();
    expect(tv.msgs.some((m) => m.t === 'events' && m.events.some((e) => e.type === 'diceRolled'))).toBe(true);
    host.ws.close();
    tv.ws.close();
  }, 90_000);

  it('writes my plan to the game log privately: only when it changed, validated, never broadcast', async () => {
    const c = new TestClient();
    await c.ready();
    c.send({ t: 'hello', secret: 'plan-secret-0123456789' });
    c.send({ t: 'create', settings: { dice: 'random' } });
    await c.until(() => !!c.room);
    const pin = c.room!.pin;
    c.send({ t: 'join', pin, name: 'P' });
    c.send({ t: 'addBot', level: 'easy' });
    c.send({ t: 'addBot', level: 'easy' });
    await c.until(() => c.room!.lobby.length === 3);
    const tv = new TestClient();
    await tv.ready();
    tv.send({ t: 'hello', secret: 'plan-tv-secret-0123456789' });
    tv.send({ t: 'open', pin });
    await tv.until(() => !!tv.room);
    // До начала партии план не пишется
    c.send({ t: 'plan', steps: [{ id: 'early1', kind: 'devCard' }] });
    c.send({ t: 'start' });
    await c.until(() => c.room?.status === 'playing');
    const plan = [
      { id: 'planX1', kind: 'road' as const, at: 'v0_2~v0_4', for: 'planX2' },
      { id: 'planX2', kind: 'settlement' as const, at: 'v0_4' },
    ];
    c.send({ t: 'plan', steps: plan });
    c.send({ t: 'plan', steps: plan }); // тот же — второй строки нет
    c.send({ t: 'plan', steps: [{ id: 'bad', kind: 'castle' }] as never });
    c.send({ t: 'plan', steps: Array.from({ length: 25 }, (_, i) => ({ id: `d${i}`, kind: 'devCard' as const })) });
    c.send({ t: 'plan', steps: [...plan, { id: 'planX3', kind: 'devCard' as const, junk: 'zzz' } as never] });
    c.send({ t: 'plan', steps: [] });
    tv.send({ t: 'plan', steps: plan }); // зритель не за столом — не пишется
    c.send({ t: 'ping' });
    tv.send({ t: 'ping' });
    await c.until(() => c.msgs.some((m) => m.t === 'pong'));
    await tv.until(() => tv.msgs.some((m) => m.t === 'pong'));
    expect(c.msgs.filter((m) => m.t === 'error').length).toBe(2);
    const rows = readFileSync(join(DATA, 'logs', `${pin}.jsonl`), 'utf8').trimEnd().split('\n').map((l) => JSON.parse(l) as { type: string; player?: string; turn?: number; steps?: unknown; seq?: number });
    const plans = rows.filter((r) => r.type === 'plan');
    expect(plans.map((r) => r.steps)).toEqual([plan, [...plan, { id: 'planX3', kind: 'devCard' }], []]);
    for (const r of plans) {
      expect(r.player).toBe(c.room!.me);
      expect(typeof r.turn).toBe('number');
      expect(r.seq).toBeUndefined();
    }
    // Строка плана — после начала партии (сначала дописаны накопившиеся события)
    expect(rows.findIndex((r) => r.type === 'gameStarted')).toBeGreaterThanOrEqual(0);
    expect(rows.findIndex((r) => r.type === 'gameStarted')).toBeLessThan(rows.findIndex((r) => r.type === 'plan'));
    // Никому не ушло: ни зрителю, ни мне самому
    expect(JSON.stringify(tv.msgs)).not.toContain('planX');
    expect(JSON.stringify(c.msgs)).not.toContain('planX');
    c.ws.close();
    tv.ws.close();
  }, 30_000);

  it('accepts physical dice only with valid values', async () => {
    const c = new TestClient();
    await c.ready();
    c.send({ t: 'hello', secret: 'phys-secret-0123456789' });
    c.send({ t: 'create', settings: { dice: 'physical' } });
    await c.until(() => !!c.room);
    c.send({ t: 'join', pin: c.room!.pin, name: 'A' });
    c.send({ t: 'addBot', level: 'easy' });
    c.send({ t: 'addBot', level: 'easy' });
    await c.until(() => c.room!.lobby.length === 3);
    c.send({ t: 'start' });
    await c.until(() => c.room?.status === 'playing');
    // Отдаём расстановку боту и возвращаемся, когда дойдёт до броска
    c.send({ t: 'act', id: 'h', action: { type: 'handToBot', level: 'easy' } });
    await c.until(() => c.room!.public!.phase !== 'setup');
    c.send({ t: 'act', id: 'r', action: { type: 'returnFromBot' } });
    await c.until(() => c.msgs.some((m) => m.t === 'result' && m.id === 'r'));
    // Вернулись посреди своего хода — заканчиваем его и ждём следующий с фазой броска
    let ended = 0;
    await c.until(() => {
      const p = c.room!.public!;
      const mine = p.order[p.current] === c.room!.me;
      if (mine && p.phase === 'main' && ended < p.turn) {
        ended = p.turn;
        c.send({ t: 'act', id: `end${p.turn}`, action: { type: 'endTurn' } });
      }
      return mine && p.phase === 'roll';
    }, 30_000);
    c.send({ t: 'act', id: 'bad', action: { type: 'rollDice' }, dice: [7, 1] });
    c.send({ t: 'act', id: 'good', action: { type: 'rollDice' }, dice: [4, 3] });
    await c.until(() => c.msgs.some((m) => m.t === 'result' && m.id === 'good'));
    expect(c.msgs.find((m) => m.t === 'result' && m.id === 'bad')).toMatchObject({ ok: false });
    const good = c.msgs.find((m) => m.t === 'result' && m.id === 'good');
    expect(good, JSON.stringify(good)).toMatchObject({ ok: true });
    expect(c.room!.public!.dice).toEqual([4, 3]);
    c.ws.close();
  }, 60_000);

  it('lets a player reclaim their seat from a new device by name', async () => {
    const a = new TestClient();
    await a.ready();
    a.send({ t: 'hello', secret: 'old-phone-0123456789' });
    a.send({ t: 'create', settings: { dice: 'random' } });
    await a.until(() => !!a.room);
    const pin = a.room!.pin;
    a.send({ t: 'join', pin, name: 'Айгерим' });
    a.send({ t: 'addBot', level: 'easy' });
    a.send({ t: 'addBot', level: 'easy' });
    await a.until(() => a.room!.lobby.length === 3);
    a.send({ t: 'start' });
    await a.until(() => a.room?.status === 'playing');
    const oldId = a.room!.me;
    a.ws.close();
    await new Promise((r) => setTimeout(r, 200));

    const b = new TestClient();
    await b.ready();
    b.send({ t: 'hello', secret: 'new-phone-0123456789' });
    // Сервер может ещё не заметить, что старое устройство отключилось (под нагрузкой всего набора тестов):
    // тогда вход по имени отклоняется — повторяем, как игрок, который жмёт «Войти» ещё раз
    for (let k = 0; k < 15 && !b.room?.private; k++) {
      b.send({ t: 'join', pin, name: 'айгерим' });
      await b.until(() => !!b.room?.private, 1000).catch(() => undefined);
    }
    await b.until(() => !!b.room?.private);
    expect(b.room!.seated).toBe(true);
    expect(b.room!.isHost).toBe(true);
    expect(b.room!.public!.order).toContain(b.room!.me);
    expect(b.room!.public!.order).not.toContain(oldId);

    // Чужое имя не подходит
    const c = new TestClient();
    await c.ready();
    c.send({ t: 'hello', secret: 'stranger-0123456789' });
    c.send({ t: 'join', pin, name: 'Незнакомец' });
    await c.until(() => c.msgs.some((m) => m.t === 'error'));
    expect(c.room).toBeUndefined();
    b.ws.close();
    c.ws.close();
  }, 30_000);
});

import { paceAfter } from '../server/room';
describe('зрители', () => {
  it('видят партию в ленте, реагируют не чаще раза в 4 секунды и считаются', async () => {
    const host = new TestClient();
    await host.ready();
    host.send({ t: 'hello', secret: 'watch-host-secret-0123456789' });
    host.send({ t: 'create', settings: { dice: 'random' } });
    await host.until(() => !!host.room);
    const pin = host.room!.pin;
    host.send({ t: 'join', pin, name: 'Айдана' });
    for (let i = 0; i < 2; i++) host.send({ t: 'addBot', level: 'easy' });
    await host.until(() => host.room!.lobby.length === 3);
    host.send({ t: 'start' });
    await host.until(() => host.room!.status === 'playing');

    const fan = new TestClient();
    await fan.ready();
    fan.send({ t: 'hello', secret: 'watch-fan-secret-0123456789' });
    fan.send({ t: 'feed' });
    await fan.until(() => fan.msgs.some((m) => m.t === 'feed'));
    const feed = fan.msgs.find((m) => m.t === 'feed') as Extract<ServerMsg, { t: 'feed' }>;
    const live = feed.live.find((g) => g.pin === pin);
    expect(live).toBeTruthy();
    expect(live!.players.map((p) => p.name)).toContain('Айдана');
    expect(live!.mine).toBeUndefined();

    fan.send({ t: 'open', pin });
    await fan.until(() => !!fan.room && fan.room.seated === false);
    await host.until(() => host.room!.watchers === 1);

    fan.send({ t: 'react', emoji: '🔥' });
    fan.send({ t: 'react', emoji: '😂' });
    fan.send({ t: 'react', emoji: 'не эмодзи' });
    await host.until(() => host.msgs.some((m) => m.t === 'react'));
    await new Promise((r) => setTimeout(r, 300));
    const got = host.msgs.filter((m): m is Extract<ServerMsg, { t: 'react' }> => m.t === 'react');
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ emoji: '🔥', watcher: true });

    fan.ws.close();
    await host.until(() => !host.room!.watchers);
    host.ws.close();
  });
});

describe('пауза', () => {
  it('стоп: боты не ходят, ходить нельзя; продолжить — снова идёт', async () => {
    const host = new TestClient();
    await host.ready();
    host.send({ t: 'hello', secret: 'pause-host-secret-0123456789' });
    host.send({ t: 'create', settings: { dice: 'random' } });
    await host.until(() => !!host.room);
    expect(host.room!.settings).toMatchObject({ pace: 'turbo', turnSeconds: 0 });
    const pin = host.room!.pin;
    host.send({ t: 'join', pin, name: 'Бекзат' });
    for (let i = 0; i < 3; i++) host.send({ t: 'addBot', level: 'easy' });
    await host.until(() => host.room!.lobby.length === 4);
    host.send({ t: 'start' });
    await host.until(() => host.room!.status === 'playing');
    host.send({ t: 'pause', on: true });
    await host.until(() => !!host.room!.paused);
    expect(host.room!.paused!.name).toBe('Бекзат');
    expect(host.room!.deadlines).toEqual({});
    const frozen = JSON.stringify(host.room!.public);
    await new Promise((r) => setTimeout(r, 400));
    expect(JSON.stringify(host.room!.public)).toBe(frozen);

    host.send({ t: 'act', id: 'p1', action: { type: 'endTurn' } });
    await host.until(() => host.msgs.some((m) => m.t === 'result' && m.id === 'p1'));
    const res = host.msgs.find((m) => m.t === 'result' && m.id === 'p1') as Extract<ServerMsg, { t: 'result' }>;
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/пауз/);

    host.send({ t: 'feed' });
    await host.until(() => host.msgs.some((m) => m.t === 'feed'));
    const feed = host.msgs.find((m) => m.t === 'feed') as Extract<ServerMsg, { t: 'feed' }>;
    expect(feed.live.find((g) => g.pin === pin)?.paused).toBe(true);

    host.send({ t: 'pause', on: false });
    await host.until(() => !host.room!.paused);
    host.ws.close();
  });
});

describe('друзья', () => {
  it('добавить друга, видеть его статус и позвать в партию', async () => {
    const a = new TestClient();
    const b = new TestClient();
    await Promise.all([a.ready(), b.ready()]);
    a.send({ t: 'hello', secret: 'friend-a-secret-0123456789' });
    b.send({ t: 'hello', secret: 'friend-b-secret-0123456789' });
    a.send({ t: 'profile' });
    b.send({ t: 'profile' });
    const prof = (c: TestClient) => c.msgs.filter((m): m is Extract<ServerMsg, { t: 'profile' }> => m.t === 'profile').at(-1);
    await a.until(() => !!prof(a));
    await b.until(() => !!prof(b));
    const bid = prof(b)!.profile.id;

    // Звать не-друга нельзя
    a.send({ t: 'create', settings: { dice: 'random' } });
    await a.until(() => !!a.room);
    a.send({ t: 'join', pin: a.room!.pin, name: 'Аня' });
    await a.until(() => !!a.room!.seated);
    a.send({ t: 'invite', id: bid });
    await a.until(() => a.msgs.some((m) => m.t === 'error' && /друзей/.test(m.message)));

    a.send({ t: 'friend', id: bid, on: true });
    await a.until(() => (prof(a)!.friends ?? []).includes(bid));
    a.send({ t: 'friends' });
    const fl = () => a.msgs.filter((m): m is Extract<ServerMsg, { t: 'friends' }> => m.t === 'friends').at(-1)?.list ?? [];
    await a.until(() => fl().some((f) => f.id === bid && f.online));

    a.send({ t: 'invite', id: bid });
    await b.until(() => b.msgs.some((m) => m.t === 'invite'));
    const inv = b.msgs.find((m) => m.t === 'invite') as Extract<ServerMsg, { t: 'invite' }>;
    expect(inv.pin).toBe(a.room!.pin);
    // Повтор сразу — отказ (раз в 30 секунд)
    a.send({ t: 'invite', id: bid });
    await a.until(() => a.msgs.some((m) => m.t === 'error' && /Уже позвали/.test(m.message)));

    // Друг сел за стол — в списке видно, где он
    b.send({ t: 'join', pin: a.room!.pin, name: 'Боря' });
    await b.until(() => !!b.room?.seated);
    a.send({ t: 'friends' });
    await a.until(() => fl().some((f) => f.id === bid && f.where?.pin === a.room!.pin && f.where.state === 'lobby'));

    a.send({ t: 'friend', id: bid, on: false });
    await a.until(() => !(prof(a)!.friends ?? []).includes(bid));
    a.ws.close();
    b.ws.close();
  });
});

describe('темп ботов', () => {
  it('после налёта ждём сцену, после кубиков — анимацию, по максимуму из событий', () => {
    expect(paceAfter([{ type: 'robberMoved', player: 'a', hex: 'h' }])).toBeGreaterThanOrEqual(6000);
    expect(paceAfter([{ type: 'diceRolled', player: 'a', dice: [2, 3], total: 5 }])).toBeGreaterThanOrEqual(2000);
    expect(paceAfter([{ type: 'turnSkipped', player: 'a' }])).toBe(0);
    expect(paceAfter([{ type: 'built', player: 'a', kind: 'road', at: 'e' }, { type: 'longestRoad', player: 'a', length: 5 }])).toBe(2600);
  });
});
