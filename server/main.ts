// Сервер HistoricalHex: WebSocket на /ws, комнаты в памяти + снимки на диске.
//   PORT=8790 DATA_DIR=/var/lib/historicalhex node dist-server/server.mjs

import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, renameSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ClientMsg, FriendRow, ServerMsg } from '../src/proto';
import { DEFAULT_SETTINGS } from '../src/proto';
import { cryptoRng, victoryPoints } from '../src/engine';
import type { Client, SavedRoom } from './room';
import { Room, randomOrg } from './room';
import { TgBot } from './tgbot';
import { initReview, reviewData, reviewExport, reviewList, tableData } from './review';
import { snapLine } from '../src/review/moments';
import { addSubscription, hasPush, initPush, removeSubscriptions, sendPush, vapidPublicKey } from './push';
import { DEFAULT_NAME, devicesOf, findProfile, renameDefaultProfiles, getProfileById, recentGames, setFriend, ipHash, logEvent, leaderboard, openAccounts, profileByPortal, profileByTg, profileOf, runAiLeague, recordGame, renameProfile, signInPortal, signInTelegram, verifyMiniApp, verifyPortalTicket, verifyWidget, view } from './accounts';

const TG_TOKEN = process.env.TG_BOT_TOKEN ?? '';
const TG_BOT = process.env.TG_BOT_NAME ?? '';
const APP_URL = process.env.APP_URL ?? 'https://bekzaty.abmco.kz/catan/';
const PORTAL_KEY = process.env.PORTAL_API_KEY ?? '';
/** Секрет подписи билетов входа из AQL Portal (по умолчанию — тот же ключ API). */
const PORTAL_SECRET = process.env.PORTAL_LOGIN_SECRET ?? PORTAL_KEY;
/** Адрес портала для кнопки входа; кнопка видна, только когда задан и есть секрет. */
const PORTAL_URL = PORTAL_SECRET ? (process.env.PORTAL_URL ?? '') : '';
const bot = TG_TOKEN && TG_BOT ? new TgBot(TG_TOKEN, TG_BOT, APP_URL) : undefined;
bot?.start();

const PORT = Number(process.env.PORT ?? 8790);
const HOST = process.env.HOST ?? '127.0.0.1';
const DATA_DIR = process.env.DATA_DIR ?? join(process.cwd(), '.data');
/** Комнату без подключений и изменений удаляем через это время. */
const IDLE_MS = 1000 * 60 * 60 * 24 * 2;
/** Партия на паузе ждёт игроков дольше — месяц. */
const PAUSED_IDLE_MS = 1000 * 60 * 60 * 24 * 30;
const MAX_ROOMS = 500;
/** Пустое лобби без подключений живёт час. */
const LOBBY_IDLE_MS = 1000 * 60 * 60;

mkdirSync(DATA_DIR, { recursive: true });
// Полный журнал партий: в состоянии игры (и у клиентов) только последние LOG_LIMIT событий,
// а сюда дописывается каждое событие. Файл остаётся и после удаления комнаты.
const LOG_DIR = join(DATA_DIR, 'logs');
mkdirSync(LOG_DIR, { recursive: true });
initReview(DATA_DIR);
const loggedSeq = new Map<string, number>();
const SNAP_AFTER = new Set(['turnStarted', 'discarded', 'devCardBought', 'gameWon']);
/** Последний seq события в файле лога комнаты (0 — файла нет или он пуст). */
function lastLoggedSeq(pin: string): number {
  try {
    const rows = readFileSync(join(LOG_DIR, `${pin}.jsonl`), 'utf8').trimEnd().split('\n');
    // Хвост может состоять из строк без seq (снимок рук, планы игроков) — смотрим глубже
    for (let i = rows.length - 1; i >= 0 && i >= rows.length - 60; i--) {
      const seq = (JSON.parse(rows[i]) as { seq?: number }).seq;
      if (typeof seq === 'number') return seq;
    }
  } catch {
    /* файла ещё нет */
  }
  return 0;
}
function appendLog(room: Room): void {
  const st = room.state;
  if (!st?.log?.length) return;
  const maxSeq = st.log[st.log.length - 1].seq;
  // После перезапуска счётчик пуст: берём последний записанный seq из файла, иначе хвост журнала запишется второй раз
  let last = loggedSeq.get(room.pin) ?? lastLoggedSeq(room.pin);
  if (maxSeq < last) last = 0; // новая партия в той же комнате — счёт событий начался заново
  const fresh = st.log.filter((e) => e.seq > last);
  if (!fresh.length) return;
  const t = Date.now();
  // Перед началом партии — доска: по ней разбор оценивает стартовые места
  // (там же цель партии и стартовый гекс разбойника — их нет в событиях)
  const lines = fresh.flatMap((e): object[] =>
    e.type === 'gameStarted' ? [{ t, type: 'board', board: st.board, vp: st.settings.vpToWin, robber: st.robberHex }, { t, ...e }] : [{ t, ...e }],
  );
  // Снимок рук — после хода, сброса, покупки карты развития и в конце партии: в событиях нет состава сброса и типов карт,
  // а разбору по ходам нужна точная рука. Только в файл лога на сервере; игрокам и в выгрузку для ИИ не уходит.
  if (fresh.some((e) => SNAP_AFTER.has(e.type))) lines.push({ t, ...snapLine(st) });
  try {
    appendFileSync(join(LOG_DIR, `${room.pin}.jsonl`), lines.map((e) => JSON.stringify(e)).join('\n') + '\n');
    loggedSeq.set(room.pin, maxSeq);
  } catch (e) {
    console.error('log append failed', room.pin, e);
  }
}

/**
 * План игрока — приватной строкой в лог партии (для разбора). Сначала дописываются накопившиеся события,
 * чтобы строка плана встала в лог после всего, что уже случилось. Игрокам не рассылается.
 */
function appendPlan(room: Room, line: object): void {
  appendLog(room);
  try {
    appendFileSync(join(LOG_DIR, `${room.pin}.jsonl`), JSON.stringify({ t: Date.now(), ...line }) + '\n');
  } catch (e) {
    console.error('plan append failed', room.pin, e);
  }
}

const rooms = new Map<string, Room>();
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();

function save(room: Room): void {
  if (saveTimers.has(room.pin)) return;
  saveTimers.set(
    room.pin,
    setTimeout(() => {
      saveTimers.delete(room.pin);
      if (room.isDisposed) return;
      appendLog(room);
      const file = join(DATA_DIR, `${room.pin}.json`);
      try {
        writeFileSync(file + '.tmp', JSON.stringify(room.toJSON()));
        renameSync(file + '.tmp', file);
      } catch (e) {
        console.error('save failed', room.pin, e);
      }
    }, 300),
  );
}

function drop(pin: string): void {
  rooms.get(pin)?.dispose();
  rooms.delete(pin);
  rmSync(join(DATA_DIR, `${pin}.json`), { force: true });
}

void openAccounts(join(DATA_DIR, 'hh.sqlite')).then((kind) => {
  console.log(`accounts: ${kind}`);
  const renamed = renameDefaultProfiles();
  if (renamed) console.log(`accounts: ${renamed} «Игрок» → случайные имена`);
  if (process.env.AI_LEAGUE !== '0') runAiLeague();
});
initPush(DATA_DIR);
/** Игроки, у которых вкладка свёрнута (по id). */
const hiddenTabs = new Set<string>();

/** Живые подключения: кто (устройство) и в какой комнате — для статуса друзей и приглашений. */
interface LiveConn {
  me?: string;
  /** Место в комнате: своё устройство или другое устройство того же аккаунта. */
  seat?: string;
  room?: Room;
  send: (m: ServerMsg) => void;
}
const conns = new Set<LiveConn>();
/** Профиль устройства (без создания нового). */
const profileIdOf = (pid: string) => findProfile(pid)?.id ?? pid;

/** Все устройства того же профиля (включая это). */
const myDevices = (me: string): string[] => {
  const p = findProfile(me);
  return p ? [...new Set([me, ...devicesOf(p.id), p.id])] : [me];
};

/** Друзья со статусом: в сети, в лобби или за столом. Сначала играющие, потом в сети. */
function friendsList(me: string): FriendRow[] {
  const ids = findProfile(me)?.friends ?? [];
  if (!ids.length) return [];
  const want = new Set(ids);
  const at = new Map<string, { online: boolean; where?: FriendRow['where']; seatName?: string }>();
  for (const c of conns) {
    if (!c.me) continue;
    const id = profileIdOf(c.me);
    if (!want.has(id)) continue;
    const cur = at.get(id) ?? { online: true };
    const r = c.room;
    const seat = c.seat ?? c.me;
    if (r && r.isSeated(seat) && r.status !== 'finished' && !cur.where) {
      cur.where = { pin: r.pin, state: r.status === 'lobby' ? 'lobby' : 'playing', era: r.settings.lore };
      cur.seatName = r.seats.get(seat)?.name;
    }
    at.set(id, cur);
  }
  const rank = (f: FriendRow) => (f.where?.state === 'playing' ? 0 : f.where ? 1 : f.online ? 2 : 3);
  return ids
    .map((id) => {
      const p = getProfileById(id);
      if (!p) return undefined;
      const s = at.get(id);
      // Профиль без своего имени («Игрок») — показываем имя, под которым сидит за столом
      const name = p.name === DEFAULT_NAME && s?.seatName ? s.seatName : p.name;
      return { id, name, rating: Math.round(p.rating), online: !!s, ...(p.photo ? { photo: p.photo } : {}), ...(s?.where ? { where: s.where } : {}) };
    })
    .filter((x): x is FriendRow => !!x)
    .sort((a, b) => rank(a) - rank(b) || b.rating - a.rating);
}

/** Сообщение профиля (одно на все места, где он отправляется). */
const profileMsg = (me: string): ServerMsg => {
  const p = profileOf(me);
  return { t: 'profile', profile: view(p), leaders: leaderboard(30), humans: leaderboard(30, true), tgBot: TG_BOT || undefined, portal: PORTAL_URL || undefined, friends: p.friends ?? [] };
};

/** Кого кто звал недавно: не чаще раза в 30 секунд на друга. */
const invitedAt = new Map<string, number>();
Room.sameAccount = (a, b) => profileIdOf(a.replace(/:tv$/, '')) === profileIdOf(b);
// «Твой ход»: если через 8 с человек всё ещё не ответил и он не в сети или игра свёрнута — пуш
Room.onWaiting = (room, pid) => {
  const devices = myDevices(pid).filter(hasPush);
  if (!devices.length) return;
  setTimeout(() => {
    if (!room.isWaitingOn(pid) || room.isDisposed) return;
    // Игра открыта хоть на одном его устройстве — пуш не нужен
    if ([...conns].some((c) => c.room === room && c.seat === pid && c.me && !hiddenTabs.has(c.me))) return;
    const st = room.state;
    const discard = st?.phase === 'discard';
    const push = {
      title: discard ? 'Сбрось карты' : 'Твой ход',
      body: discard ? `Выпала семёрка — нужно сбросить половину. Комната ${room.pin}` : `HistoricalHex · комната ${room.pin}. Кубики ждут!`,
      url: `${APP_URL}?pin=${room.pin}`,
      tag: `turn-${room.pin}`,
    };
    for (const d of devices) void sendPush(d, push);
  }, 8000);
};

// Предложили обмен, а игра свёрнута или телефон спит — сразу пуш (ответа ждут 15 секунд)
Room.onOffer = (room, pid, from) => {
  if ([...conns].some((c) => c.room === room && c.seat === pid && c.me && !hiddenTabs.has(c.me))) return;
  const name = room.state?.players[from]?.name ?? 'Игрок';
  for (const d of myDevices(pid).filter(hasPush)) void sendPush(d, { title: `${name} предлагает обмен`, body: `HistoricalHex · комната ${room.pin}. Ответь, пока ждут`, url: `${APP_URL}?pin=${room.pin}`, tag: `offer-${room.pin}` });
};

Room.onRebind = (room, from, to) => appendPlan(room, { type: 'rebind', from, to });

Room.onFinished = (room) => {
  try {
    const st = room.state!;
    recordGame({
      id: `${room.pin}-${room.created}`,
      era: room.settings.lore,
      finishedAt: Date.now(),
      players: st.order.map((pid) => {
        const seat = room.seats.get(pid);
        const pl = st.players[pid];
        return { pid, name: pl.name, bot: seat?.bot, persona: seat?.persona, vp: victoryPoints(st, pid), winner: st.winner === pid };
      }),
    });
  } catch (e) {
    console.error('recordGame failed', e);
  }
};

// Восстановить комнаты после перезапуска
for (const f of readdirSync(DATA_DIR)) {
  if (!/^\d{6}\.json$/.test(f)) continue;
  try {
    const data = JSON.parse(readFileSync(join(DATA_DIR, f), 'utf8')) as SavedRoom;
    if (Date.now() - data.touched > (data.paused ? PAUSED_IDLE_MS : IDLE_MS)) {
      rmSync(join(DATA_DIR, f), { force: true });
      continue;
    }
    rooms.set(data.pin, new Room(data, save));
    // то, что уже в сохранении, записано в журнал до перезапуска
    const lg = data.state?.log;
    if (lg?.length) loggedSeq.set(data.pin, lg[lg.length - 1].seq);
  } catch (e) {
    console.error('load failed', f, e);
  }
}
console.log(`loaded ${rooms.size} rooms from ${DATA_DIR}`);

/** Публичный id игрока из секрета клиента: секрет никому не показываем. */
const playerId = (secret: string) => 'p' + createHash('sha256').update('hh:' + secret).digest('base64url').slice(0, 12);

function newPin(): string {
  for (let i = 0; i < 50; i++) {
    const pin = String(100000 + Math.floor(cryptoRng() * 900000));
    if (!rooms.has(pin)) return pin;
  }
  throw new Error('Не удалось придумать PIN');
}

const http = createServer((req, res) => {
  // Для AQL Portal: статистика по Telegram id. GET /api/portal/players?tg_ids=1,2  (Authorization: Bearer <PORTAL_API_KEY>)
  if (req.url?.includes('/api/portal/players')) {
    if (!PORTAL_KEY || req.headers.authorization !== `Bearer ${PORTAL_KEY}`) {
      res.writeHead(401).end();
      return;
    }
    const q = new URL(req.url, 'http://x').searchParams;
    const ids = (q.get('tg_ids') ?? '').split(',').filter((x) => /^\d{1,20}$/.test(x)).slice(0, 500);
    const pids = (q.get('portal_ids') ?? '').split(',').filter((x) => /^[\w-]{1,64}$/.test(x)).slice(0, 500);
    const out = [
      ...ids.flatMap((id) => {
        const p = profileByTg(id);
        return p ? [{ tg_id: id, ...view(p) }] : [];
      }),
      ...pids.flatMap((id) => {
        const p = profileByPortal(id);
        return p ? [{ portal_id: id, ...view(p) }] : [];
      }),
    ];
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(out));
    return;
  }
  if (req.url?.endsWith('/api/leaderboard')) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'max-age=30' });
    res.end(JSON.stringify(leaderboard(50)));
    return;
  }
  if (req.url?.endsWith('/health')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, dice: { ...randomOrg.stats, pool: randomOrg.size, failures: randomOrg.failures } }));
    return;
  }
  res.writeHead(404).end();
});

// Состояние партии — JSON по 10–20 КБ на каждое изменение; сжатие уменьшает его в 5–10 раз (заметно на мобильном интернете)
const wss = new WebSocketServer({
  server: http,
  maxPayload: 64 * 1024,
  perMessageDeflate: { threshold: 1024, zlibDeflateOptions: { level: 3 }, serverNoContextTakeover: false, clientNoContextTakeover: true },
});

wss.on('error', (e) => console.error('wss error', e));

// Сколько пингов подряд осталось без ответа. На раздаче с телефона пакеты иногда опаздывают —
// рвём соединение только после двух пропусков подряд (~30–45 с тишины), а не после первого.
const missed = new WeakMap<WebSocket, number>();

// Вход через AQL Portal «на другом экране»: приложение с главного экрана iPhone живёт отдельно от Safari,
// и вход в портале (пароль, Telegram) заканчивается в Safari. Приложение заранее берёт код ожидания и
// кладёт его в адрес возврата; где бы ни вернулся билет, сервер входит и в ожидающем приложении.
const PORTAL_WAIT_MS = 15 * 60_000;
const portalWaiting = new Map<string, { pid: string; push: (m: ServerMsg) => void; exp: number }>();
/** События интерфейса, которые клиент может прислать в журнал. */
const TRACK = new Set(['tutorialStart', 'tutorialDone', 'tutorialSkip', 'rulesOpen', 'rulesSearch']);
/** Сколько комнат создало соединение (защита от спама комнатами). */
const CREATE_LIMIT = 5;

wss.on('connection', (ws: WebSocket, req) => {
  const ip = ipHash(String(req.headers['x-real-ip'] ?? req.socket.remoteAddress ?? ''));
  let me: string | undefined;
  let created = 0;
  let errs = 0;
  missed.set(ws, 0);
  ws.on('pong', () => missed.set(ws, 0));
  ws.on('error', () => ws.terminate());
  let room: Room | undefined;
  let msgCount = 0;
  const window = setInterval(() => (msgCount = 0), 10_000);

  const send = (msg: ServerMsg) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  };
  /** Место в текущей комнате (см. Room.seatFor); меняется только между detach и attach. */
  let seat: string | undefined;
  /** Экран ТВ (?tv): всегда зритель, руку хозяина аккаунта не показывает. */
  let tv = false;
  const client: Client = {
    get me() {
      return seat ?? me!;
    },
    send,
  };

  const live: LiveConn = { send };
  conns.add(live);
  // Экран, с которого раньше играли, смотрит под отдельным id: рука и ходы остаются телефону
  const seatIn = (r: Room) => (tv ? (r.isSeated(me!) ? `${me!}:tv` : me!) : r.seatFor(me!, myDevices(me!)));
  const enter = (r: Room) => {
    const next = seatIn(r);
    if (room === r && seat === next) return;
    room?.detach(client);
    room = r;
    seat = next;
    live.room = r;
    live.seat = next;
    r.attach(client);
  };

  const handle = async (msg: ClientMsg) => {
    if (msg.t === 'ping') return send({ t: 'pong', now: Date.now() });
    if (msg.t === 'hello') {
      if (typeof msg.secret !== 'string' || msg.secret.length < 16 || msg.secret.length > 128) {
        throw new Error('Плохой ключ клиента');
      }
      const first = !me;
      me = playerId(msg.secret);
      live.me = me;
      if (first) logEvent('hello', me, undefined, ip);
      return send({ t: 'welcome', me, vapid: vapidPublicKey(), push: hasPush(me) });
    }
    if (!me) throw new Error('Сначала hello');

    switch (msg.t) {
      case 'profile':
        return send(profileMsg(me));
      case 'rename': {
        if (typeof msg.name !== 'string') throw new Error('Плохое имя');
        renameProfile(me, msg.name);
        return send(profileMsg(me));
      }
      case 'pushSub':
        if (!addSubscription(me, msg.sub)) throw new Error('Не удалось включить уведомления');
        return send({ t: 'welcome', me, vapid: vapidPublicKey(), push: true });
      case 'pushOff':
        removeSubscriptions(me);
        return send({ t: 'welcome', me, vapid: vapidPublicKey(), push: false });
      case 'clientError':
        // Ошибки браузера игрока — в журнал сервера (не больше 20 за соединение), чтобы видеть, что ломается у людей.
        if (++errs <= 20) {
          console.warn(`client error [${me}] ${String(msg.ua ?? '').slice(0, 160)} :: ${String(msg.msg ?? '').slice(0, 600)}`);
          logEvent('clientError', me, { msg: String(msg.msg ?? '').slice(0, 600), ua: String(msg.ua ?? '').slice(0, 200) }, ip);
        }
        return;
      case 'track':
        // Небольшая статистика интерфейса: прошёл ли обучение, открывал ли правила
        if (TRACK.has(String(msg.event)) && ++errs <= 40) logEvent(String(msg.event), me, msg.data, ip);
        return;
      case 'vis':
        if (msg.hidden) hiddenTabs.add(me);
        else hiddenTabs.delete(me);
        return;
      case 'takeSeat': {
        if (!room) throw new Error('Сначала открой комнату');
        if (typeof msg.pid !== 'string' || typeof msg.name !== 'string') throw new Error('Плохой запрос');
        const host = findProfile(room.hostId);
        room.takeBotSeat(seat ?? me, msg.pid, msg.name, !!host?.friends?.includes(profileIdOf(me)));
        return;
      }
      case 'friends':
        return send({ t: 'friends', list: friendsList(me) });
      case 'friend': {
        if (typeof msg.id !== 'string' || msg.id.length > 64) throw new Error('Такого игрока нет');
        setFriend(me, msg.id, !!msg.on);
        send(profileMsg(me));
        return send({ t: 'friends', list: friendsList(me) });
      }
      case 'invite': {
        if (typeof msg.id !== 'string' || msg.id.length > 64) throw new Error('Такого игрока нет');
        const r = room;
        if (!r || !r.isSeated(seat ?? me) || r.status === 'finished') throw new Error('Сначала сядь за стол');
        const my = findProfile(me);
        if (!my?.friends?.includes(msg.id)) throw new Error('Звать можно только друзей');
        const key = `${my.id}>${msg.id}`;
        if (Date.now() - (invitedAt.get(key) ?? 0) < 30_000) throw new Error('Уже позвали — подожди немного');
        invitedAt.set(key, Date.now());
        const from = my.name;
        // Онлайн — всплывашка на главной; плюс пуш на все его устройства
        for (const c of conns) if (c.me && profileIdOf(c.me) === msg.id) c.send({ t: 'invite', from, pin: r.pin, era: r.settings.lore });
        for (const d of devicesOf(msg.id)) void sendPush(d, { title: `${from} зовёт в партию`, body: `HistoricalHex · комната ${r.pin}. Заходи!`, url: `${APP_URL}?pin=${r.pin}`, tag: `invite-${r.pin}` });
        logEvent('invite', me, { pin: r.pin, to: msg.id }, ip);
        return;
      }
      case 'feed': {
        // Идущие партии: сначала мои, потом где больше людей в сети
        const fr = new Set(findProfile(me)?.friends ?? []);
        const who = me;
        const devs = myDevices(who);
        const games = [...rooms.values()]
          .filter((x) => {
            // Ведущий решает, кому партия видна в ленте; свою видно всегда
            const listed = x.settings.listed ?? 'anyone';
            if (listed === 'anyone' || x.isSeated(x.seatFor(who, devs))) return true;
            return listed === 'friends' && !!findProfile(x.hostId)?.friends?.includes(profileIdOf(who));
          })
          .map((x) => {
            const g = x.liveSummary(x.seatFor(who, devs));
            if (!g || !fr.size) return g;
            const names = [...x.seats.values()].filter((st) => !st.bot && x.isSeated(st.id) && fr.has(profileIdOf(st.id))).map((st) => st.name);
            return names.length ? { ...g, friends: names } : g;
          })
          .filter((x): x is NonNullable<typeof x> => !!x)
          .sort((a, b) => Number(!!b.mine) - Number(!!a.mine) || Number(!!b.friends) - Number(!!a.friends) || b.players.filter((p) => !p.bot && p.online).length - a.players.filter((p) => !p.bot && p.online).length)
          .slice(0, 12);
        return send({ t: 'feed', live: games, recent: recentGames(me, 8) });
      }
      case 'reviewList': {
        const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
        return send({ t: 'reviewList', games: reviewList(me, num(msg.from), num(msg.to)) });
      }
      case 'review': {
        if (!Array.isArray(msg.ids) || msg.ids.length > 100) throw new Error('Плохой список партий');
        const ids = msg.ids.filter((x): x is string => typeof x === 'string' && x.length < 64);
        return send({ t: 'review', ids, data: reviewData(me, ids) });
      }
      case 'reviewExport': {
        if (!Array.isArray(msg.ids) || msg.ids.length > 100) throw new Error('Плохой список партий');
        const ids = msg.ids.filter((x): x is string => typeof x === 'string' && x.length < 64);
        const lang = msg.lang === 'kz' || msg.lang === 'en' ? msg.lang : 'ru';
        const format = msg.format === 'csv' ? 'csv' : 'md';
        return send({ t: 'reviewExport', format, ...reviewExport(me, ids, format, lang) });
      }
      case 'playerProfile': {
        if (typeof msg.pid !== 'string' || msg.pid.length > 64) throw new Error('Нет такого игрока');
        // Ищем место за столом в любой комнате этого соединения: ИИ — по персонажу
        const seat = room?.seats.get(msg.pid);
        const prof = findProfile(msg.pid, seat?.persona);
        return send({ t: 'playerProfile', pid: msg.pid, profile: prof ? view(prof) : null });
      }
      case 'tgLink': {
        if (!bot) throw new Error('Вход через Telegram ещё не настроен');
        const who = me;
        const url = bot.loginLink(who, (u) => {
          signInTelegram(who, u);
          if (room) enter(room);
          send(profileMsg(who));
        });
        return send({ t: 'tgLink', url });
      }
      case 'portalAuth': {
        if (!PORTAL_SECRET) throw new Error('Вход через AQL Portal ещё не настроен');
        const u = verifyPortalTicket(String(msg.ticket ?? ''), PORTAL_SECRET);
        if (!u) throw new Error('Ссылка входа из AQL Portal устарела — открой игру из портала ещё раз');
        signInPortal(me, u);
        if (room) enter(room); // вошёл уже в комнате — садимся на своё место
        const w = typeof msg.link === 'string' ? portalWaiting.get(msg.link) : undefined;
        if (w && msg.link) {
          portalWaiting.delete(msg.link);
          if (w.exp > Date.now() && w.pid !== me) {
            signInPortal(w.pid, u);
            w.push(profileMsg(w.pid));
            send({ t: 'portalLinked' });
          }
        }
        return send(profileMsg(me));
      }
      case 'portalWait': {
        const now = Date.now();
        for (const [k, v] of portalWaiting) if (v.exp < now || v.pid === me) portalWaiting.delete(k);
        if (portalWaiting.size > 5000) throw new Error('Сервер занят, попробуй позже');
        const code = randomBytes(12).toString('base64url');
        const who = me;
        const push = (m: ServerMsg) => {
          if (room && me === who) enter(room);
          send(m);
        };
        portalWaiting.set(code, { pid: me, push, exp: now + PORTAL_WAIT_MS });
        return send({ t: 'portalWait', code });
      }
      case 'tgAuth': {
        if (!TG_TOKEN) throw new Error('Вход через Telegram ещё не настроен');
        const u =
          typeof msg.initData === 'string'
            ? verifyMiniApp(msg.initData, TG_TOKEN)
            : msg.widget && typeof msg.widget === 'object'
              ? verifyWidget(msg.widget, TG_TOKEN)
              : null;
        if (!u || typeof u.id !== 'number') throw new Error('Telegram не подтвердил вход');
        signInTelegram(me, u);
        if (room) enter(room);
        return send(profileMsg(me));
      }
      case 'create': {
        if (++created > CREATE_LIMIT) throw new Error('Слишком много новых комнат — подожди');
        if (rooms.size >= MAX_ROOMS) throw new Error('Сервер переполнен, попробуй позже');
        const pin = newPin();
        const r = new Room(
          {
            pin,
            hostId: me,
            created: Date.now(),
            touched: Date.now(),
            status: 'lobby',
            settings: { ...DEFAULT_SETTINGS },
            seats: [],
            kicked: [],
          },
          save,
        );
        if (msg.settings) r.updateSettings(me, msg.settings);
        rooms.set(pin, r);
        save(r);
        send({ t: 'created', pin });
        logEvent('create', me, { pin, era: r.settings.lore }, ip);
        return enter(r);
      }
      case 'open': {
        const r = rooms.get(String(msg.pin).replace(/\D/g, ''));
        if (!r) throw Object.assign(new Error('Игра с таким PIN не найдена'), { fatal: true });
        tv = !!msg.tv;
        if (tv && msg.vacate) r.vacate(client, me);
        return enter(r);
      }
      case 'join': {
        const r = rooms.get(String(msg.pin).replace(/\D/g, ''));
        if (!r) throw Object.assign(new Error('Игра с таким PIN не найдена'), { fatal: true });
        tv = false;
        const who = seatIn(r);
        r.join(who, String(msg.name ?? ''));
        // Сел со своим именем — профиль со случайным именем берёт его
        const sat = r.seats.get(who) ?? r.seats.get(me);
        if (sat) profileOf(me, sat.name);
        return enter(r);
      }
    }

    if (!room) throw new Error('Сначала открой комнату');
    const r = room;
    const who = seat ?? me;
    switch (msg.t) {
      case 'color':
        return r.setColor(who, msg.color);
      case 'leaveLobby':
        return r.leaveLobby(who);
      case 'settings':
        return r.updateSettings(who, msg.settings ?? {});
      case 'addBot':
        return r.addBot(who, msg.level);
      case 'kick':
        return r.kick(who, msg.player, msg.level);
      case 'start': {
        const res = r.start(who);
        logEvent('start', me, { pin: r.pin, era: r.settings.lore, seats: r.seats.size, bots: [...r.seats.values()].filter((x) => x.bot).length, settings: r.settings }, ip);
        return res;
      }
      case 'act': {
        const res = await r.act(who, msg.action, msg.dice);
        return send({ t: 'result', id: msg.id, ok: res.ok, ...(res.ok ? {} : { error: res.error }) });
      }
      case 'host': {
        const res = await r.hostAction(who, msg.action);
        return send({ t: 'result', id: msg.id, ok: res.ok, ...(res.ok ? {} : { error: res.error }) });
      }
      case 'react':
        r.react(who, String(msg.emoji ?? ''), r.isSeated(who) ? undefined : findProfile(me)?.name);
        return;
      case 'tableReview':
        // сначала дописываем хвост журнала: партия могла закончиться только что
        appendLog(r);
        return send({ t: 'tableReview', pin: r.pin, data: tableData(r.pin) });
      case 'plan': {
        // План из планировщика хода: только в файл лога (и только когда изменился); никому не уходит, ответа нет
        const line = r.setPlan(who, msg.steps);
        if (line) appendPlan(r, line);
        return;
      }
      case 'ban':
        if (typeof msg.player !== 'string') throw new Error('Плохой запрос');
        return r.setBan(who, msg.player, !!msg.on);
      case 'pause':
        return r.setPaused(who, !!msg.on);
      case 'undo': {
        const res = await r.undo(who);
        if (!res.ok) send({ t: 'error', message: res.error ?? 'Отменить нельзя' });
        return;
      }
      case 'close':
        r.close(who);
        return drop(r.pin);
    }
  };

  ws.on('message', (raw) => {
    missed.set(ws, 0); // любое сообщение от клиента — знак, что связь жива
    let msg: ClientMsg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return send({ t: 'error', message: 'Непонятное сообщение' });
    }
    if (!msg || typeof msg !== 'object' || typeof (msg as { t?: unknown }).t !== 'string') {
      return send({ t: 'error', message: 'Непонятное сообщение' });
    }
    if (++msgCount > 200) {
      const id = (msg as { id?: unknown }).id;
      if (typeof id === 'string') return send({ t: 'result', id, ok: false, error: 'Слишком много действий — подожди' });
      return send({ t: 'error', message: 'Слишком много сообщений' });
    }
    handle(msg).catch((e: unknown) => {
      const message = e instanceof Error ? e.message : String(e);
      const fatal = !!(e as { fatal?: boolean })?.fatal;
      const id = (msg as { id?: unknown })?.id;
      if (typeof id === 'string' && (msg.t === 'act' || msg.t === 'host')) send({ t: 'result', id, ok: false, error: message });
      else send({ t: 'error', message, ...(fatal ? { fatal } : {}) });
    });
  });

  ws.on('close', () => {
    conns.delete(live);
    clearInterval(window);
    room?.detach(client);
  });
});

// Таймеры: замена отвалившихся ботами и уборка старых комнат
setInterval(() => {
  const now = Date.now();
  for (const r of rooms.values()) {
    r.tick();
    const idle = now - r.touched;
    if (r.clientCount === 0 && (idle > (r.paused ? PAUSED_IDLE_MS : IDLE_MS) || (r.status === 'lobby' && idle > LOBBY_IDLE_MS))) drop(r.pin);
  }
}, 2000);

// Пинг: держит соединение через прокси и закрывает «мёртвые» (телефон уснул, пропала сеть),
// чтобы игрок считался отключённым и его вовремя заменил бот.
setInterval(() => {
  for (const ws of wss.clients) {
    const m = missed.get(ws) ?? 0;
    if (m >= 2) {
      ws.terminate();
      continue;
    }
    missed.set(ws, m + 1);
    if (ws.readyState === ws.OPEN) ws.ping();
  }
}, 15_000);

process.on('unhandledRejection', (e) => console.error('unhandledRejection', e));
process.on('uncaughtException', (e) => console.error('uncaughtException', e));

http.listen(PORT, HOST, () => console.log(`historicalhex server on ${HOST}:${PORT}`));
