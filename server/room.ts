// Комната на сервере: единственный источник правды. Движок правил и боты работают здесь.

import type { Action, BotLevel, GameEvent, GameState, HostAction, PlayerColor, PlayerId, Rng } from '../src/engine';
import { appendEvents,
  MAX_PLAYERS,
  MIN_PLAYERS,
  PLAYER_COLORS,
  applyAction,
  applyHostAction,
  createGame,
  cryptoRng,
  normalizeState,
  toPrivateView,
  toPublicView,
} from '../src/engine';
import type { ActionResult } from '../src/engine';
import type { BotMemory } from '../src/bots';
import { BOT_NAMES, botsToAct, decide, HUMAN_TRADE_MS } from '../src/bots';
import { pickPersona } from './personas';
import type { DiceSource, LiveGame, RoomSettings, RoomStatus, RoomView, Seat, ServerMsg } from '../src/proto';
import { DEFAULT_SETTINGS, OFFLINE_BOT_LEVEL, PACE_K, SEAT_POLICIES, PLAN_MAX_LINES, REACTIONS, sanitizePlan } from '../src/proto';
import type { PlanStep } from '../src/app/planner';
import { RandomOrgDice } from '../src/net/randomOrg';

/** Реакции: игроку — не чаще раза в 0,7 с, зрителю — раз в 4 с (зрителей может быть много). */
export const REACT_GAP_PLAYER_MS = 700;
export const REACT_GAP_WATCHER_MS = 4000;

const BOT_DELAY_MS = Number(process.env.BOT_DELAY_MS ?? 1300);
const BOT_REPLY_MS = Number(process.env.BOT_REPLY_MS ?? 900);
const PACE_SCALE = Number(process.env.BOT_PACE_SCALE ?? 1);
/** Сцена атаки в 3D идёт до ~7 с. */
const ATTACK_SCENE_MS = 6800;

/**
 * Сколько дать людям досмотреть последнее событие, прежде чем бот сделает следующий шаг.
 * Иначе бросок, налёт и постройка бота накладываются — «три действия сразу».
 */
export function paceAfter(events: GameEvent[], k = 1): number {
  let ms = 0;
  for (const e of events) {
    const t =
      e.type === 'robberMoved' ? 6800 // сцена налёта/войска в 3D идёт 5–7 с
      : e.type === 'diceRolled' ? (e.total === 7 ? 3000 : 2400) // кубики + доход
      : e.type === 'devCardPlayed' ? 2200
      : e.type === 'monopoly' || e.type === 'yearOfPlenty' ? 2600
      : e.type === 'longestRoad' || e.type === 'largestArmy' ? 2600
      : e.type === 'built' ? (e.kind === 'city' ? 2400 : 1600)
      : e.type === 'stole' ? 1800
      : e.type === 'tradeCompleted' || e.type === 'bankTrade' ? 1600
      : e.type === 'tradeOffered' ? 1400
      : e.type === 'turnStarted' ? 1500
      : 0;
    ms = Math.max(ms, t);
  }
  return Math.round(ms * PACE_SCALE * k);
}
export const NAME_MAX = 20;

/** Общий запас бросков random.org на весь сервер. */
export const randomOrg = new RandomOrgDice();

export interface Client {
  me: PlayerId;
  send(msg: ServerMsg): void;
}

export interface SavedRoom {
  pin: string;
  hostId: PlayerId;
  created: number;
  touched: number;
  status: RoomStatus;
  settings: RoomSettings;
  seats: Omit<Seat, 'online'>[];
  kicked: PlayerId[];
  state?: GameState;
  /** Тайный бан в обмене: кто с кем не торгует (видит только сам игрок). */
  bans?: Record<PlayerId, PlayerId[]>;
  /** Партия на паузе: кто и когда поставил. */
  paused?: { by: PlayerId; at: number };
}

/** От кого игра сейчас ждёт действия. */
function waitingOn(state: GameState): PlayerId[] {
  if (state.phase === 'finished') return [];
  if (state.phase === 'discard') return Object.keys(state.pendingDiscards ?? {});
  return [state.order[state.current]];
}

/** Строка ошибки для человека. */
const err = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Кубики, которые движок выбросит, если rng вернёт эти значения. */
function fixedDiceRng(d: [number, number]): Rng {
  let i = 0;
  return () => (i < 2 ? (d[i++] - 0.5) / 6 : cryptoRng());
}

/** Время на обмен (мс). Половина людей отвечает за 5 с, 80% — за 13 с (по логам партий). */
export const TRADE_TIME = {
  /** За каждый состоявшийся обмен с игроком. */
  done: 10_000,
  /** После предложения до конца хода остаётся не меньше, чем на ответ и решение. */
  offer: 20_000,
  /** После согласия или встречного — не меньше стольких на решение. */
  answer: 10_000,
  /** Столько ждём ответа человека на предложение. */
  reply: 15_000,
  /** Не в сети — ждём меньше. */
  replyOffline: 8_000,
  /** Всего добавок за ход — не больше минуты и не больше самого хода. */
  cap: 60_000,
};

export class Room {
  /** Вызывается один раз, когда партия закончилась (запись статистики). */
  static onFinished?: (room: Room) => void;
  /** Партия начала ждать человека (его ход, сброс) — для уведомлений «Твой ход». */
  /** Человеку предложили обмен — для уведомления, если игра свёрнута. */
  static onOffer?: (room: Room, pid: PlayerId, from: PlayerId) => void;
  /** Место перешло на другое устройство — в журнал партии, чтобы разбор знал, что это тот же игрок. */
  static onRebind?: (room: Room, from: PlayerId, to: PlayerId) => void;
  /** Два устройства одного аккаунта: права ведущего общие (ноутбук — экран, телефон — игрок). */
  static sameAccount?: (a: PlayerId, b: PlayerId) => boolean;
  static onWaiting?: (room: Room, pid: PlayerId) => void;
  readonly pin: string;
  hostId: PlayerId;
  created: number;
  touched: number;
  status: RoomStatus;
  settings: RoomSettings;
  seats = new Map<PlayerId, Omit<Seat, 'online'>>();
  kicked = new Set<PlayerId>();
  state?: GameState;
  diceSource?: DiceSource;
  /** Пауза: таймеры, автоход и боты стоят, ходить нельзя. Живёт хоть неделями. */
  paused?: { by: PlayerId; at: number };

  private clients = new Set<Client>();
  /** Когда игрок ушёл из сети (если не в сети). */
  private offlineSince = new Map<PlayerId, number>();
  private waitingSince = new Map<PlayerId, number>();
  /** Добавленное за обмены время этого хода. */
  private bonus = { turn: -1, ms: 0 };
  /** Когда сделано каждое открытое предложение. */
  private offerSince = new Map<number, number>();
  private botMemory: Record<PlayerId, BotMemory> = {};
  private botTimer?: ReturnType<typeof setTimeout>;
  private bans: Record<PlayerId, PlayerId[]> = {};
  /** Раньше этого момента бот не ходит: люди досматривают прошлое событие. */
  private paceUntil = 0;
  /** Состояние до последней постройки игрока — для «Отменить» (живёт до любого следующего действия). */
  private undoSnap?: { player: PlayerId; state: GameState; turn: number; kind: 'road' | 'settlement' | 'city' };
  /** До какого момента идёт сцена атаки: кубики (и людям, и автоброску) — только после неё. */
  private attackUntil = 0;
  private queue: Promise<unknown> = Promise.resolve();
  /** Когда кто последний раз реагировал (троттлинг). */
  private lastReact = new Map<PlayerId, number>();
  /** Последний записанный в лог план каждого игрока и сколько строк плана уже записано за партию (в лог идут только изменения). */
  private plans = new Map<PlayerId, { json: string; lines: number }>();
  private disposed = false;

  constructor(
    data: SavedRoom,
    private readonly onChange: (room: Room) => void,
  ) {
    this.pin = data.pin;
    this.hostId = data.hostId;
    this.created = data.created;
    this.touched = data.touched;
    this.status = data.status;
    this.settings = { ...DEFAULT_SETTINGS, ...data.settings };
    for (const s of data.seats) this.seats.set(s.id, s);
    for (const k of data.kicked) this.kicked.add(k);
    this.bans = data.bans ?? {};
    this.paused = data.paused;
    if (data.state) {
      this.state = normalizeState(data.state);
      const now = Date.now();
      for (const pid of waitingOn(this.state)) this.waitingSince.set(pid, now);
      // После перезапуска сервера все считаются отключёнными, пока не подключатся снова
      for (const pid of this.state.order) if (!this.state.players[pid].bot) this.offlineSince.set(pid, now);
      this.scheduleBots();
    }
    if (this.settings.dice === 'randomOrg') void randomOrg.refill();
  }

  toJSON(): SavedRoom {
    return {
      pin: this.pin,
      hostId: this.hostId,
      created: this.created,
      touched: this.touched,
      status: this.status,
      settings: this.settings,
      seats: [...this.seats.values()],
      kicked: [...this.kicked],
      bans: this.bans,
      ...(this.paused ? { paused: this.paused } : {}),
      state: this.state,
    };
  }

  // ───────────────────────── подключения ─────────────────────────

  attach(c: Client): void {
    this.clients.add(c);
    this.offlineSince.delete(c.me);
    this.touch();
    this.broadcast();
  }

  detach(c: Client): void {
    this.clients.delete(c);
    if (![...this.clients].some((o) => o.me === c.me)) this.offlineSince.set(c.me, Date.now());
    this.broadcast();
  }

  isOnline(pid: PlayerId): boolean {
    return [...this.clients].some((c) => c.me === pid);
  }

  get clientCount(): number {
    return this.clients.size;
  }

  /** За столом (и не выгнан) — игрок; иначе зритель. */
  isSeated(pid: PlayerId): boolean {
    return this.seats.has(pid) && !this.kicked.has(pid);
  }

  /**
   * Чьё место занимает это устройство: своё, а если его здесь нет — место другого устройства того же аккаунта
   * (начал на телефоне, продолжил на планшете). Ведущий не за столом (общий экран) остаётся собой — чужую руку не показывает.
   */
  seatFor(me: PlayerId, devices: PlayerId[]): PlayerId {
    if (this.seats.has(me) || this.kicked.has(me) || this.hostId === me) return me;
    return devices.find((d) => this.isSeated(d)) ?? devices.find((d) => this.kicked.has(d)) ?? me;
  }

  /** Устройство стало общим экраном ещё в лобби: освобождаем его место, если с него никто больше не играет. */
  vacate(c: Client, me: PlayerId): void {
    if (this.status !== 'lobby' || !this.seats.has(me)) return;
    if ([...this.clients].some((o) => o !== c && o.me === me)) return;
    this.seats.delete(me);
    this.changed();
  }

  /** Сколько разных зрителей подключено (не за столом). */
  get watchers(): number {
    return new Set([...this.clients].filter((c) => !this.isSeated(c.me)).map((c) => c.me)).size;
  }

  /** Сводка для ленты «Сейчас играют»: только идущая партия, где есть живой человек. */
  liveSummary(me?: PlayerId): LiveGame | undefined {
    const st = this.state;
    if (this.status !== 'playing' || !st || st.phase === 'finished') return undefined;
    const pub = toPublicView(st);
    const humans = st.order.filter((id) => !this.seats.get(id)?.bot && !pub.players[id].kicked);
    if (!humans.length) return undefined;
    return {
      pin: this.pin,
      era: this.settings.lore,
      turn: st.turn,
      current: st.current,
      watchers: this.watchers,
      ...(me && this.isSeated(me) ? { mine: true } : {}),
      ...(this.paused ? { paused: true } : {}),
      players: st.order.map((id) => {
        const p = pub.players[id];
        return { name: p.name, color: p.color, points: p.points, ...(p.bot ? { bot: true } : {}), online: p.bot ? true : this.isOnline(id) };
      }),
    };
  }

  // ───────────────────────── лобби ─────────────────────────

  join(me: PlayerId, name: string): void {
    if (this.kicked.has(me)) throw new Error('Ведущий убрал тебя из этой игры');
    const clean = name.trim().replace(/\s+/g, ' ').slice(0, NAME_MAX);
    if (this.seats.has(me)) {
      if (clean && this.status === 'lobby') this.seats.get(me)!.name = clean;
      return this.changed();
    }
    if (this.status !== 'lobby') {
      // Новый телефон/браузер: занять своё место по имени, если старое устройство не в сети
      const seat = [...this.seats.values()].find((x) => !x.bot && x.name.toLowerCase() === clean.toLowerCase());
      if (seat && !this.kicked.has(seat.id) && !this.isOnline(seat.id)) {
        this.rebind(seat.id, me);
        return this.changed();
      }
      throw new Error('Игра уже идёт — войти можно под своим именем из этой партии');
    }
    if (!clean) throw new Error('Напиши имя');
    if (this.seats.size >= MAX_PLAYERS) throw new Error(`За столом уже ${MAX_PLAYERS} игроков`);
    if ([...this.seats.values()].some((s) => s.name.toLowerCase() === clean.toLowerCase())) {
      throw new Error('Такое имя уже занято');
    }
    const color = PLAYER_COLORS.find((c) => ![...this.seats.values()].some((s) => s.color === c));
    this.seats.set(me, { id: me, name: clean, color, joinedAt: Date.now() });
    this.changed();
  }

  /** Живой человек садится на место бота посреди партии: бот уходит, его постройки и карты — человеку. */
  takeBotSeat(me: PlayerId, pid: PlayerId, name: string, friendOfHost = false): void {
    const policy = this.settings.seatTakeover ?? 'off';
    if (policy === 'off') throw new Error('Ведущий не разрешил занимать места ботов');
    if (policy === 'friends' && !friendOfHost) throw new Error('Места ботов могут занять только друзья ведущего');
    if (this.status !== 'playing' || !this.state) throw new Error('Занять место бота можно только во время партии');
    if (this.kicked.has(me)) throw new Error('Ведущий убрал тебя из этой игры');
    if (this.seats.has(me)) throw new Error('Ты уже за столом');
    const seat = this.seats.get(pid);
    if (!seat || !seat.bot) throw new Error('Это место не бота');
    const clean = name.trim().replace(/\s+/g, ' ').slice(0, NAME_MAX);
    if (!clean) throw new Error('Напиши имя');
    if ([...this.seats.values()].some((x) => x.id !== pid && x.name.toLowerCase() === clean.toLowerCase())) throw new Error('Такое имя уже занято');
    this.rebind(pid, me);
    const s2 = this.seats.get(me)!;
    this.seats.set(me, { ...s2, name: clean, bot: undefined, persona: undefined });
    const st = this.state;
    const pl = st.players[me];
    if (pl) {
      this.state = { ...st, players: { ...st.players, [me]: { ...pl, name: clean, bot: undefined } } };
    }
    // В журнал партии и всем на экран: с какого хода играет человек
    const took: GameEvent = { type: 'seatTaken', player: me, bot: seat.name, turn: st.turn };
    appendEvents(this.state, [took]);
    this.sendEvents([took]);
    const now = Date.now();
    if (this.waitingSince.has(me)) this.waitingSince.set(me, now);
    this.changed();
  }

  /** Перенести место игрока на новый id (вход с другого устройства). */
  private rebind(oldId: PlayerId, newId: PlayerId): void {
    const seat = this.seats.get(oldId)!;
    this.seats.delete(oldId);
    this.seats.set(newId, { ...seat, id: newId });
    if (this.hostId === oldId) this.hostId = newId;
    if (this.state) Room.onRebind?.(this, oldId, newId);
    if (this.state) {
      // id — случайные строки, в состоянии они встречаются только как id игрока
      this.state = normalizeState(JSON.parse(JSON.stringify(this.state).split(JSON.stringify(oldId)).join(JSON.stringify(newId))));
    }
    for (const m of [this.offlineSince, this.waitingSince]) {
      if (m.has(oldId)) {
        m.set(newId, m.get(oldId)!);
        m.delete(oldId);
      }
    }
    this.offlineSince.delete(newId);
    delete this.botMemory[oldId];
  }

  setColor(me: PlayerId, color: PlayerColor): void {
    this.lobbyOnly();
    const seat = this.seats.get(me);
    if (!seat) throw new Error('Сначала войди в игру');
    if (!PLAYER_COLORS.includes(color)) throw new Error('Нет такого цвета');
    const owner = [...this.seats.values()].find((s) => s.color === color);
    if (owner && owner.id !== me) throw new Error('Этот цвет уже занят');
    seat.color = color;
    this.changed();
  }

  leaveLobby(me: PlayerId): void {
    if (this.status !== 'lobby') return;
    this.seats.delete(me);
    this.changed();
  }

  updateSettings(me: PlayerId, patch: Partial<RoomSettings>): void {
    this.hostOnly(me);
    const next = { ...this.settings };
    // Таймер хода и автобросок ведущий может менять и посреди партии
    if (typeof patch.turnSeconds === 'number' && Number.isFinite(patch.turnSeconds)) {
      next.turnSeconds = patch.turnSeconds <= 0 ? 0 : Math.min(3600, Math.max(20, Math.round(patch.turnSeconds)));
    }
    if (patch.autoRoll !== undefined) next.autoRoll = !!patch.autoRoll;
    if (patch.pace && patch.pace in PACE_K) next.pace = patch.pace;
    if (patch.seatTakeover && SEAT_POLICIES.includes(patch.seatTakeover)) next.seatTakeover = patch.seatTakeover;
    if (patch.listed && SEAT_POLICIES.includes(patch.listed)) next.listed = patch.listed;
    if (this.status !== 'lobby') {
      this.settings = { ...this.settings, turnSeconds: next.turnSeconds, autoRoll: next.autoRoll, pace: next.pace, seatTakeover: next.seatTakeover, listed: next.listed };
      if (patch.freeTrade !== undefined && this.state && this.state.phase !== 'finished') {
        this.settings.freeTrade = !!patch.freeTrade;
        // открытые предложения «на что угодно» без правила теряют смысл — снимаем вместе с ним
        const st = this.state;
        const full = (m: object) => Object.values(m).some((n) => n > 0);
        const trades = (st.trades ?? []).filter((t) => patch.freeTrade || (full(t.give) && full(t.want)));
        this.state = { ...st, settings: { ...st.settings, freeTrade: !!patch.freeTrade }, trades, trade: trades[trades.length - 1] };
      }
      // новый таймер считается с этого момента
      const now = Date.now();
      for (const k of this.waitingSince.keys()) this.waitingSince.set(k, now);
      this.changed();
      return;
    }
    if (patch.vpToWin !== undefined && [8, 10, 12].includes(patch.vpToWin)) next.vpToWin = patch.vpToWin;
    if (patch.reconnectSeconds !== undefined && patch.reconnectSeconds >= 15 && patch.reconnectSeconds <= 600) {
      next.reconnectSeconds = Math.round(patch.reconnectSeconds);
    }
    if (patch.offlineBot !== undefined) next.offlineBot = !!patch.offlineBot;
    if (patch.multiDev !== undefined) next.multiDev = !!patch.multiDev;
    if (patch.freeTrade !== undefined) next.freeTrade = !!patch.freeTrade;
    if (patch.vpNextTurn !== undefined) next.vpNextTurn = !!patch.vpNextTurn;
    if (patch.dice && ['randomOrg', 'balanced', 'random', 'physical'].includes(patch.dice)) next.dice = patch.dice;
    if (typeof patch.lore === 'string' && /^[a-z0-9-]{1,32}$/.test(patch.lore)) next.lore = patch.lore;
    this.settings = next;
    if (next.dice === 'randomOrg') void randomOrg.refill();
    this.changed();
  }

  addBot(me: PlayerId, level: BotLevel): void {
    this.hostOnly(me);
    this.lobbyOnly();
    if (!['easy', 'medium', 'hard'].includes(level)) throw new Error('Нет такого уровня');
    if (this.seats.size >= MAX_PLAYERS) throw new Error(`Уже ${MAX_PLAYERS} игроков`);
    const used = new Set([...this.seats.values()].flatMap((s) => [s.name, s.persona ?? '']));
    const color = PLAYER_COLORS.find((c) => ![...this.seats.values()].some((s) => s.color === c));
    const per = pickPersona(level, used);
    const base = per?.name ?? BOT_NAMES.find((n) => !used.has(n)) ?? `Бот ${this.seats.size + 1}`;
    const id = `bot-${Math.floor(cryptoRng() * 1e9).toString(36)}`;
    this.seats.set(id, { id, name: base, color, bot: level, ...(per ? { persona: per.id } : {}), joinedAt: Date.now() });
    this.changed();
  }

  kick(me: PlayerId, pid: PlayerId, level: BotLevel = 'medium'): void {
    this.hostOnly(me);
    if (pid === this.hostId) throw new Error('Себя выгнать нельзя — нажми «Выйти»');
    if (this.status === 'lobby') {
      const seat = this.seats.get(pid);
      this.seats.delete(pid);
      if (seat && !seat.bot) this.kicked.add(pid);
      return this.changed();
    }
    const res = this.applyHost({ type: 'kick', player: pid, level });
    if (!res.ok) throw new Error(res.error);
    this.kicked.add(pid);
    this.changed();
  }

  start(me: PlayerId): void {
    this.hostOnly(me);
    this.lobbyOnly();
    const seats = [...this.seats.values()].sort((a, b) => a.joinedAt - b.joinedAt);
    if (seats.length < MIN_PLAYERS) throw new Error(`Нужно минимум ${MIN_PLAYERS} игрока — добавь ботов`);
    if (seats.every((s) => s.bot)) throw new Error('Нужен хотя бы один живой игрок');
    const noColor = seats.filter((s) => !s.color);
    if (noColor.length) throw new Error('Не все выбрали цвет: ' + noColor.map((p) => p.name).join(', '));
    const state = createGame(
      seats.map((s) => ({ id: s.id, name: s.name, color: s.color!, ...(s.bot ? { bot: s.bot } : {}) })),
      cryptoRng,
      { vpToWin: this.settings.vpToWin, balancedDice: this.settings.dice === 'balanced', multiDev: !!this.settings.multiDev, vpNextTurn: !!this.settings.vpNextTurn, freeTrade: !!this.settings.freeTrade },
    );
    this.status = 'playing';
    this.plans.clear();
    this.commit(state, [{ type: 'gameStarted', order: state.order }]);
  }

  // ───────────────────────── ходы ─────────────────────────

  act(me: PlayerId, action: Action, dice?: [number, number]): Promise<ActionResult> {
    return this.enqueue(async () => {
      // Бросок во время сцены атаки — подождать её конца, чтобы кубики не летели поверх налёта
      if (action?.type === 'rollDice') {
        const wait = this.attackUntil - Date.now();
        if (wait > 0) await new Promise((r) => setTimeout(r, Math.min(wait, ATTACK_SCENE_MS)));
      }
      const state = this.state;
      if (!state) return { ok: false, error: 'Игра ещё не началась' };
      if (this.kicked.has(me)) return { ok: false, error: 'Ведущий убрал тебя из игры' };
      if (!Object.hasOwn(state.players, me)) return { ok: false, error: 'Ты не участвуешь в этой партии' };
      if (!action || typeof action !== 'object' || typeof action.type !== 'string') return { ok: false, error: 'Непонятное действие' };
      if (this.paused && action.type !== 'returnFromBot') return { ok: false, error: 'Партия на паузе — сначала «Продолжить»' };
      if (state.players[me].bot && action.type !== 'returnFromBot') {
        return { ok: false, error: 'За тебя сейчас играет бот — нажми «Вернуться в игру»' };
      }
      if (action?.type === 'rollDice') {
        if (state.order[state.current] !== me) return { ok: false, error: 'Сейчас не твой ход' };
        if (state.phase !== 'roll') return { ok: false, error: 'Кубики уже брошены' };
      }
      let rng: Rng;
      try {
        rng = this.rngFor(action, dice);
      } catch (e) {
        return { ok: false, error: err(e) };
      }
      const build = action.type === 'buildRoad' ? 'road' : action.type === 'buildSettlement' ? 'settlement' : action.type === 'buildCity' ? 'city' : null;
      const before = build && (state.phase === 'main' || state.phase === 'roadBuilding') ? structuredClone(state) : null;
      const res = applyAction(state, me, action, rng);
      if (res.ok) {
        if (action.type === 'handToBot' || action.type === 'returnFromBot') delete this.botMemory[me];
        this.commit(res.state, res.events);
        // commit сбросил прошлый снимок; новый — только для только что сделанной постройки
        if (before && build) {
          this.undoSnap = { player: me, state: before, turn: before.turn, kind: build };
          this.broadcast();
        }
      }
      return res;
    });
  }

  /** Отменить свою последнюю постройку: ресурсы возвращаются, деталь снимается с карты. */
  undo(me: PlayerId): Promise<{ ok: boolean; error?: string }> {
    return this.enqueue(() => {
      const snap = this.undoSnap;
      const state = this.state;
      if (!snap || !state || snap.player !== me || state.turn !== snap.turn || state.order[state.current] !== me) {
        return { ok: false, error: 'Отменить уже нельзя — после постройки что-то произошло' };
      }
      this.undoSnap = undefined;
      this.state = snap.state;
      this.changed();
      return { ok: true };
    });
  }

  hostAction(me: PlayerId, action: HostAction): Promise<ActionResult> {
    return this.enqueue(() => {
      if (!this.isHost(me)) return { ok: false, error: 'Это может только ведущий' };
      if (this.paused) return { ok: false, error: 'Партия на паузе' };
      return this.applyHost(action);
    });
  }

  /**
   * Пауза / продолжить — любой человек за столом. На паузе стоят таймер хода, автобросок,
   * замена отвалившихся ботом и сами боты. После паузы все отсчёты начинаются заново.
   */
  setPaused(me: PlayerId, on: boolean): void {
    const st = this.state;
    if (this.status !== 'playing' || !st || st.phase === 'finished') throw new Error('Пауза — только во время партии');
    if (!this.isSeated(me) || !Object.hasOwn(st.players, me)) throw new Error('Паузу ставят игроки за столом');
    if (on === !!this.paused) return;
    if (on) {
      this.paused = { by: me, at: Date.now() };
      clearTimeout(this.botTimer);
      this.botTimer = undefined;
    } else {
      this.paused = undefined;
      const now = Date.now();
      for (const pid of this.waitingSince.keys()) this.waitingSince.set(pid, now);
      for (const pid of this.offlineSince.keys()) this.offlineSince.set(pid, now);
      for (const id of this.offerSince.keys()) this.offerSince.set(id, now);
      this.paceUntil = now + 1500;
      for (const pid of this.waitingSince.keys()) if (!st.players[pid]?.bot && pid !== me) Room.onWaiting?.(this, pid);
      this.scheduleBots();
    }
    this.changed();
  }

  close(me: PlayerId): void {
    this.hostOnly(me);
    for (const c of this.clients) c.send({ t: 'error', message: 'Ведущий закрыл комнату', fatal: true });
    this.dispose();
  }

  /** Реакция игрока или зрителя. Зрителю — реже и с подписью «зритель». false — слишком часто. */
  react(me: PlayerId, emoji: string, watcherName?: string): boolean {
    if (!(REACTIONS as readonly string[]).includes(emoji)) return false;
    const player = this.isSeated(me) || me === this.hostId;
    const at = Date.now();
    if (at - (this.lastReact.get(me) ?? 0) < (player ? REACT_GAP_PLAYER_MS : REACT_GAP_WATCHER_MS)) return false;
    this.lastReact.set(me, at);
    const msg: ServerMsg = player
      ? { t: 'react', from: me, emoji, at }
      : { t: 'react', from: me, emoji, at, watcher: true, name: (watcherName || 'Зритель').slice(0, 24) };
    for (const c of this.clients) c.send(msg);
    return true;
  }

  /**
   * План хода игрока (планировщик на телефоне) — для разбора партии. Возвращает строку для лога партии,
   * если план изменился; null — писать нечего (не изменился, партия не идёт, игрок не за столом, лимит строк).
   * Приватно: никому не рассылается, в состояние комнаты и в журнал событий не попадает.
   */
  setPlan(me: PlayerId, raw: unknown): { type: 'plan'; player: PlayerId; turn: number; steps: PlanStep[] } | null {
    const steps = sanitizePlan(raw);
    if (!steps) throw new Error('Плохой план');
    const st = this.state;
    const p = st?.players[me];
    if (this.status !== 'playing' || !st || st.phase === 'finished' || !p || this.kicked.has(me) || (p.bot && !p.away)) return null;
    const json = JSON.stringify(steps);
    const prev = this.plans.get(me);
    if ((prev?.json ?? '[]') === json) return null;
    const lines = prev?.lines ?? 0;
    if (lines >= PLAN_MAX_LINES) return null;
    this.plans.set(me, { json, lines: lines + 1 });
    return { type: 'plan', player: me, turn: st.turn, steps };
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.botTimer);
    this.clients.clear();
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  // ───────────────────────── внутреннее ─────────────────────────

  private applyHost(action: HostAction): ActionResult {
    const state = this.state;
    if (!state) return { ok: false, error: 'Игра ещё не началась' };
    if (!action || typeof action !== 'object' || typeof action.type !== 'string') return { ok: false, error: 'Непонятное действие' };
    if ('player' in action && !Object.hasOwn(state.players, action.player)) return { ok: false, error: 'Нет такого игрока' };
    const res = applyHostAction(state, action, cryptoRng);
    if (res.ok) {
      if (action.type === 'handToBot' || action.type === 'kick') delete this.botMemory[action.player];
      this.commit(res.state, res.events);
    }
    return res;
  }

  private rngFor(action: Action, dice?: [number, number]): Rng {
    if (action.type !== 'rollDice') return cryptoRng;
    const mode = this.settings.dice;
    if (mode === 'physical') {
      if (!dice) throw new Error('Введи, что выпало на кубиках');
      const ok = Array.isArray(dice) && dice.length === 2 && dice.every((d) => Number.isInteger(d) && d >= 1 && d <= 6);
      if (!ok) throw new Error('На кубике от 1 до 6');
      this.diceSource = 'physical';
      return fixedDiceRng(dice);
    }
    if (mode === 'randomOrg') {
      const { rng, source } = randomOrg.rollRng();
      this.diceSource = source;
      return rng;
    }
    this.diceSource = mode;
    return cryptoRng;
  }

  /** Боты бросают с random.org, даже если люди бросают настоящие кубики. */
  private botRng(action: Action): Rng {
    if (action.type !== 'rollDice') return cryptoRng;
    if (this.settings.dice === 'balanced') {
      this.diceSource = 'balanced';
      return cryptoRng;
    }
    const { rng, source } = randomOrg.rollRng();
    this.diceSource = source;
    return rng;
  }

  private enqueue<T>(job: () => T | Promise<T>): Promise<T> {
    const run = this.queue.then(job);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private commit(state: GameState, events: GameEvent[]): void {
    // Тайный бан: предложение от игрока, с которым ты не торгуешь, сразу получает твой отказ
    const offered = events.find((e) => e.type === 'tradeOffered');
    const newOffer = offered && state.trades?.find((t) => t.id === (offered as { tradeId: number }).tradeId);
    if (newOffer) {
      const from = state.order[state.current];
      for (const pid of state.order) {
        if (pid === from || newOffer.responses[pid] || (newOffer.to && !newOffer.to.includes(pid))) continue;
        // авто-отказ: тайный бан или у человека пустая рука (ответить всё равно нечем)
        const empty = !state.players[pid].bot && Object.values(state.players[pid].resources).every((n) => !n);
        if (!this.bans[pid]?.includes(from) && !empty) continue;
        const r = applyAction(state, pid, { type: 'respondTrade', tradeId: newOffer.id, kind: 'decline' }, cryptoRng);
        if (r.ok) {
          state = r.state;
          events = [...events, ...r.events];
        }
      }
    }
    this.undoSnap = undefined; // любое новое действие — отменить прошлую постройку уже нельзя
    this.state = state;
    if (state.phase === 'finished' && this.status !== 'finished') {
      this.status = 'finished';
      Room.onFinished?.(this);
    }
    if (state.phase === 'finished') this.status = 'finished';
    const now = Date.now();
    const next = new Map<PlayerId, number>();
    for (const pid of waitingOn(state)) next.set(pid, this.waitingSince.get(pid) ?? now);
    const fresh = [...next.keys()].filter((pid) => !this.waitingSince.has(pid) && !state.players[pid]?.bot);
    this.waitingSince = next;
    for (const pid of fresh) Room.onWaiting?.(this, pid);
    this.tradeTime(state, events, now);
    this.changed();
    this.sendEvents(events);
    // бот ждёт, пока люди досмотрят событие (налёт, кубики…), — по одному действию за раз
    this.paceUntil = Math.max(this.paceUntil, now + paceAfter(events, this.paceK));
    if (events.some((e) => e.type === 'robberMoved')) this.attackUntil = now + Math.round(ATTACK_SCENE_MS * PACE_SCALE * Math.min(1, this.paceK));
    this.scheduleBots();
  }

  private sendEvents(events: GameEvent[]): void {
    if (!events.length) return;
    for (const c of this.clients) {
      const own = events.map((e) =>
        e.type === 'stole' && c.me !== e.thief && c.me !== e.victim ? { ...e, resource: undefined } : e,
      );
      c.send({ t: 'events', events: own, diceSource: this.diceSource });
    }
  }

  private changed(): void {
    this.touch();
    this.broadcast();
    this.onChange(this);
  }

  private touch(): void {
    this.touched = Date.now();
  }

  private isHost(me: PlayerId): boolean {
    return me === this.hostId || !!Room.sameAccount?.(me, this.hostId);
  }

  private hostOnly(me: PlayerId): void {
    if (!this.isHost(me)) throw new Error('Это может только ведущий');
  }

  private lobbyOnly(): void {
    if (this.status !== 'lobby') throw new Error('Это можно только в лобби');
  }

  /** Ждёт ли партия этого игрока прямо сейчас. */
  isWaitingOn(pid: PlayerId): boolean {
    return this.waitingSince.has(pid) && !!this.state && this.state.phase !== 'finished';
  }

  /** Время хода с добавками за обмены. */
  private turnEnd(pid: PlayerId, since: number): number {
    const st = this.state;
    const extra = st && st.order[st.current] === pid && this.bonus.turn === st.turn ? this.bonus.ms : 0;
    return since + this.settings.turnSeconds * 1000 + extra;
  }

  private addTime(turn: number, ms: number): void {
    if (this.bonus.turn !== turn) this.bonus = { turn, ms: 0 };
    const cap = Math.min(TRADE_TIME.cap, this.settings.turnSeconds * 1000);
    this.bonus.ms = Math.min(cap, this.bonus.ms + Math.max(0, ms));
  }

  /** Обмены добавляют времени: состоялся — +10 с; предложил или согласились — хватит на ответ и решение. */
  private tradeTime(state: GameState, events: GameEvent[], now: number): void {
    const open = new Set((state.trades ?? []).map((t) => t.id));
    for (const id of this.offerSince.keys()) if (!open.has(id)) this.offerSince.delete(id);
    for (const id of open) if (!this.offerSince.has(id)) this.offerSince.set(id, now);
    const cur = state.order[state.current];
    const offered = events.find((e) => e.type === 'tradeOffered');
    const offer = offered && state.trades?.find((t) => t.id === (offered as { tradeId: number }).tradeId);
    const asked = offer ? this.silent(state, offer) : [];
    for (const pid of asked) Room.onOffer?.(this, pid, cur);
    const since = this.waitingSince.get(cur);
    if (!this.settings.turnSeconds || since === undefined || state.phase !== 'main' || state.players[cur]?.bot) return;
    const atLeast = (ms: number) => this.addTime(state.turn, now + ms - this.turnEnd(cur, since));
    for (const e of events) {
      if (e.type === 'tradeCompleted') this.addTime(state.turn, TRADE_TIME.done);
      if (e.type === 'tradeResponded' && e.kind !== 'decline' && open.has(e.tradeId)) atLeast(TRADE_TIME.answer);
    }
    if (asked.length) atLeast(TRADE_TIME.offer);
  }

  /** Люди, от которых ещё ждут ответа на предложение. */
  private silent(state: GameState, t: { to?: PlayerId[]; responses: Record<PlayerId, unknown> }): PlayerId[] {
    const cur = state.order[state.current];
    return state.order.filter((p) => p !== cur && !state.players[p].bot && !t.responses[p] && (!t.to || t.to.includes(p)));
  }

  /** До какого момента ждём ответов: человек предлагает в партии с таймером — 15 с; бот ждёт сам. */
  private offerEnds(): Record<number, number> {
    const st = this.state;
    if (!st || this.paused || st.phase !== 'main') return {};
    const bot = !!st.players[st.order[st.current]]?.bot;
    if (!bot && !this.settings.turnSeconds) return {};
    return Object.fromEntries((st.trades ?? []).map((t) => [t.id, (this.offerSince.get(t.id) ?? Date.now()) + (bot ? HUMAN_TRADE_MS : TRADE_TIME.reply)]));
  }

  /** Молчащих больше не ждём: отказ за них, чтобы предложивший видел ответ и не терял ход. */
  private declineSilent(now: number): void {
    const st = this.state;
    if (!st || !this.settings.turnSeconds || st.phase !== 'main' || st.players[st.order[st.current]]?.bot) return;
    for (const t of st.trades ?? []) {
      const since = this.offerSince.get(t.id) ?? now;
      const late = this.silent(st, t).filter((p) => now - since >= (this.isOnline(p) ? TRADE_TIME.reply : TRADE_TIME.replyOffline));
      if (!late.length) continue;
      void this.enqueue(() => {
        let state = this.state;
        const events: GameEvent[] = [];
        for (const p of late) {
          const cur = state?.trades?.find((x) => x.id === t.id);
          if (!state || !cur || cur.responses[p] || this.paused) continue;
          const r = applyAction(state, p, { type: 'respondTrade', tradeId: t.id, kind: 'decline', late: true }, cryptoRng);
          if (!r.ok) continue;
          state = r.state;
          events.push(...r.events);
        }
        if (state && events.length) this.commit(state, events);
      }).catch((e) => console.error('late decline failed', this.pin, e));
    }
  }

  /** Дедлайны для экрана: что наступит раньше — таймер хода или замена отвалившегося ботом. */
  deadlines(): Record<PlayerId, number> {
    if (this.paused) return {};
    const out = this.offlineDeadlines();
    const state = this.state;
    const sec = this.settings.turnSeconds;
    if (!state || !sec) return out;
    for (const [pid, since] of this.waitingSince) {
      if (state.players[pid]?.bot) continue;
      const t = this.turnEnd(pid, since);
      out[pid] = out[pid] === undefined ? t : Math.min(out[pid], t);
    }
    return out;
  }

  /** Кто будет заменён ботом (насовсем) и когда — только отвалившиеся. */
  offlineDeadlines(): Record<PlayerId, number> {
    const out: Record<PlayerId, number> = {};
    const state = this.state;
    if (!state || !this.settings.offlineBot) return out;
    for (const [pid, since] of this.waitingSince) {
      if (state.players[pid]?.bot) continue;
      const off = this.offlineSince.get(pid);
      if (off === undefined) continue;
      out[pid] = Math.max(off, since) + this.settings.reconnectSeconds * 1000;
    }
    return out;
  }

  /** Раз в пару секунд (из main): заменить ботом тех, кто не вернулся вовремя. */
  tick(): void {
    if (this.disposed || this.paused || !this.state || this.state.phase === 'finished') return;
    const now = Date.now();
    for (const [pid, deadline] of Object.entries(this.offlineDeadlines())) {
      if (now < deadline) continue;
      void this.enqueue(() => {
        if (this.state?.players[pid]?.bot) return;
        this.applyHost({ type: 'handToBot', player: pid, level: OFFLINE_BOT_LEVEL, auto: true });
      }).catch((e) => console.error('takeover failed', this.pin, e));
    }
    const state = this.state;
    // Автобросок: сервер бросает за человека сразу в начале хода (кнопки броска у него нет) (карты развития — только после броска)
    if (this.settings.autoRoll && this.settings.dice !== 'physical' && state.phase === 'roll') {
      const pid = state.order[state.current];
      const since = this.waitingSince.get(pid);
      const from = since === undefined ? undefined : Math.max(since, this.attackUntil);
      if (!state.players[pid]?.bot && from !== undefined && now - from > 700 * this.paceK) {
        void this.enqueue(() => this.autoMove(pid, 'roll')).catch((e) => console.error('autoroll failed', this.pin, e));
        return;
      }
    }
    this.declineSilent(now);
    // Таймер хода: время вышло — сервер делает за игрока минимальный ход (не забирая место насовсем)
    const sec = this.settings.turnSeconds;
    if (sec > 0) {
      for (const [pid, since] of this.waitingSince) {
        if (state.players[pid]?.bot || now < this.turnEnd(pid, since)) continue;
        void this.enqueue(() => this.autoMove(pid, 'timeout')).catch((e) => console.error('timeout move failed', this.pin, e));
        break;
      }
    }
  }

  /** Минимальный ход за человека: бросок, сброс, разбойник/постройка как у лёгкого бота, конец хода. */
  private autoMove(pid: PlayerId, why: 'roll' | 'timeout'): void {
    const state = this.state;
    if (!state || state.phase === 'finished' || state.players[pid]?.bot) return;
    const waiting = waitingOn(state);
    if (!waiting.includes(pid)) return;
    let res: ActionResult;
    if (state.phase === 'roll') {
      res = applyAction(state, pid, { type: 'rollDice' }, this.botRng({ type: 'rollDice' }));
    } else if (why === 'roll') {
      return;
    } else if (state.phase === 'discard') {
      res = applyHostAction(state, { type: 'forceDiscard', player: pid }, cryptoRng);
    } else if (state.phase === 'main') {
      res = applyAction(state, pid, { type: 'endTurn' }, cryptoRng);
      if (!res.ok) res = applyHostAction(state, { type: 'skipTurn' }, cryptoRng);
    } else {
      const pub = toPublicView(state);
      const action = decide({ level: 'easy', pub, priv: toPrivateView(state, pid), me: pid, rng: cryptoRng, memory: {}, now: Date.now() });
      res = action ? applyAction(state, pid, action, this.botRng(action)) : { ok: false, error: 'нет хода' };
      if (!res.ok) res = applyHostAction(state, { type: 'skipTurn' }, cryptoRng);
    }
    if (res.ok) this.commit(res.state, res.events);
  }

  view(me: PlayerId): RoomView {
    const state = this.state;
    const online: Record<PlayerId, boolean> = {};
    for (const s of this.seats.values()) online[s.id] = s.bot ? true : this.isOnline(s.id);
    const lobby: Seat[] = [...this.seats.values()]
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((s) => ({ ...s, online: online[s.id] }));
    const seated = this.seats.has(me) && !this.kicked.has(me);
    return {
      pin: this.pin,
      status: this.status,
      settings: this.settings,
      lobby,
      hostId: this.hostId,
      me,
      seated,
      isHost: this.isHost(me),
      ...(this.kicked.has(me) ? { kicked: true } : {}),
      ...(state ? { public: toPublicView(state) } : {}),
      ...(state && Object.hasOwn(state.players, me) && !this.kicked.has(me) ? { private: toPrivateView(state, me) } : {}),
      deadlines: this.deadlines(),
      offerEnds: this.offerEnds(),
      online,
      diceSource: this.diceSource,
      serverNow: Date.now(),
      ...(this.status === 'playing' ? { watchers: this.watchers } : {}),
      ...(this.undoSnap && this.undoSnap.player === me && state?.turn === this.undoSnap.turn ? { canUndo: this.undoSnap.kind } : {}),
      ...(this.bans[me]?.length ? { bans: this.bans[me] } : {}),
      ...(this.paused ? { paused: { by: this.paused.by, name: state?.players[this.paused.by]?.name ?? 'Игрок', at: this.paused.at } } : {}),
    };
  }

  /** Тайный бан в обмене: включить/снять. Видит только сам игрок. */
  setBan(me: PlayerId, player: PlayerId, on: boolean): void {
    if (player === me || !this.seats.has(player)) throw new Error('Такого игрока нет');
    const list = new Set(this.bans[me] ?? []);
    if (on) list.add(player);
    else list.delete(player);
    this.bans[me] = [...list];
    // забанил посреди открытого предложения — сразу отказ
    const st = this.state;
    if (on && st && st.phase === 'main' && st.order[st.current] === player) {
      for (const t of st.trades ?? []) {
        if (t.responses[me] || (t.to && !t.to.includes(me))) continue;
        const r = applyAction(this.state!, me, { type: 'respondTrade', tradeId: t.id, kind: 'decline' }, cryptoRng);
        if (r.ok) {
          this.state = r.state;
          this.sendEvents(r.events);
          this.scheduleBots();
        }
      }
    }
    this.changed();
    for (const c of this.clients) if (c.me === me) c.send({ t: 'room', room: this.view(me) });
  }

  private broadcast(): void {
    for (const c of this.clients) c.send({ t: 'room', room: this.view(c.me) });
  }

  // ───────────────────────── боты ─────────────────────────

  private isBot = (id: PlayerId) => !!this.state?.players[id]?.bot;

  /** Множитель пауз по темпу комнаты (старые комнаты без поля — «обычный»). */
  private get paceK(): number {
    return PACE_K[this.settings.pace ?? 'normal'] ?? 1;
  }

  private scheduleBots(delay?: number): void {
    if (this.botTimer || this.disposed || this.paused) return;
    const state = this.state;
    if (!state || state.phase === 'finished') return;
    const pub = toPublicView(state);
    const actors = botsToAct(pub, this.isBot);
    if (!actors.length) return;
    const isTurn = actors[0] === pub.order[pub.current] && pub.phase !== 'discard';
    this.botTimer = setTimeout(
      () => {
        this.botTimer = undefined;
        void this.enqueue(() => {
          try {
            this.runBots();
          } catch (e) {
            console.error('bot failed', this.pin, e);
            this.scheduleBots(3000);
          }
        }).catch((e) => console.error('bot queue failed', this.pin, e));
      },
      // ответы ботов на обмен — сразу, без пауз «досмотреть событие»
      delay ?? (pub.trade && !isTurn ? 300 : Math.max((isTurn ? BOT_DELAY_MS : BOT_REPLY_MS) * this.paceK, this.paceUntil - Date.now())),
    );
  }

  private runBots(): void {
    if (this.disposed || this.paused) return;
    const state = this.state;
    if (!state || state.phase === 'finished') return;
    const pub = toPublicView(state);
    // Все боты отвечают на обмен разом — одним обновлением
    if (pub.phase === 'main' && pub.trade) {
      const current = pub.order[pub.current];
      const responders = botsToAct(pub, this.isBot).filter((id) => id !== current);
      if (responders.length) {
        let st = state;
        let evs: GameEvent[] = [];
        for (let pass = 0; pass < 6; pass++) {
          let any = false;
          for (const id of responders) {
            const p2 = toPublicView(st);
            if (!botsToAct(p2, this.isBot).includes(id)) continue;
            const action = decide({ level: st.players[id].bot!, pub: p2, priv: toPrivateView(st, id), me: id, rng: cryptoRng, memory: (this.botMemory[id] ??= {}), now: Date.now() });
            if (!action || action.type !== 'respondTrade') continue;
            const r = applyAction(st, id, action, cryptoRng);
            if (r.ok) {
              st = r.state;
              evs = [...evs, ...r.events];
              any = true;
            }
          }
          if (!any) break;
        }
        if (evs.length) return this.commit(st, evs);
      }
    }
    for (const id of botsToAct(pub, this.isBot)) {
      const ctx = {
        level: state.players[id].bot!,
        pub,
        priv: toPrivateView(state, id),
        me: id,
        rng: cryptoRng,
        memory: (this.botMemory[id] ??= {}),
        now: Date.now(),
      };
      const action = decide(ctx);
      if (!action) continue;
      let res = applyAction(state, id, action, this.botRng(action));
      if (!res.ok) {
        const fallback = decide({ ...ctx, level: 'easy', memory: {} });
        if (fallback) res = applyAction(state, id, fallback, this.botRng(fallback));
        if (!res.ok && pub.phase === 'discard') res = applyHostAction(state, { type: 'forceDiscard', player: id }, cryptoRng);
        else if (!res.ok && pub.order[pub.current] === id) res = applyHostAction(state, { type: 'skipTurn' }, cryptoRng);
      }
      if (res.ok) {
        this.commit(res.state, res.events);
        return;
      }
    }
    this.scheduleBots(1500);
  }
}
