// Разбор партий: метрики по полному логу (logs/<pin>.jsonl), сводка и советы. Без файлов и сети — для сервера и тестов.

import type { Board } from '../engine/board/generate';
import { topologyFor } from '../engine/board/geometry';
import { TERRAIN_RESOURCE } from '../engine/types';
import { analyzeMoments, type MomentsOptions } from './moments';
import { tableStats } from './table';
import type { ReviewData, ReviewGame, ReviewGameRow, ReviewSummary, StrengthCode, TipCode, WhyCode } from './types';

/** Строка лога: событие движка + время записи. */
export type LogLine = { t: number; type: string; [k: string]: unknown };

/** Итог партии из базы (FinishedGame). */
export interface FinishedLike {
  id: string;
  era: string;
  finishedAt: number;
  players: { pid: string; name: string; bot?: 'easy' | 'medium' | 'hard'; persona?: string; vp: number; winner: boolean }[];
}

const PIPS: Record<number, number> = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };

/** Строка списка: итог партии для меня (me — все устройства профиля). */
export function rowOf(g: FinishedLike, me: Set<string>, full: boolean): ReviewGameRow | null {
  const mine = g.players.find((p) => me.has(p.pid));
  if (!mine) return null;
  const others = g.players.filter((p) => p !== mine);
  const place = mine.winner ? 1 : 1 + others.filter((o) => o.winner || o.vp > mine.vp).length;
  return {
    id: g.id,
    era: g.era,
    finishedAt: g.finishedAt,
    won: mine.winner,
    place,
    vp: mine.vp,
    top: mine.winner ? mine.vp : Math.max(...others.map((o) => o.vp)),
    opponents: others.map((o) => ({ name: o.name, ...(o.bot ? { bot: o.bot } : {}) })),
    full,
  };
}

/** Кусок лога одной партии: от её gameStarted до gameWon (партий в комнате может быть несколько). */
export function segmentFor(lines: LogLine[], g: FinishedLike, me: Set<string>): { seg: LogLine[]; board?: Board; vpToWin?: number; robber?: string } | null {
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    const e = lines[i];
    if (e.type !== 'gameStarted' || e.t > g.finishedAt + 5_000) continue;
    const order = (e.order as string[] | undefined) ?? [];
    if (order.some((p) => me.has(p))) start = i;
  }
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].type === 'gameWon') {
      end = i + 1;
      break;
    }
    if (lines[i].type === 'gameStarted') {
      end = i;
      break;
    }
  }
  // Доска пишется строкой 'board' прямо перед gameStarted
  let board: Board | undefined;
  let vpToWin: number | undefined;
  let robber: string | undefined;
  for (let i = start - 1; i >= 0 && i >= start - 3; i--)
    if (lines[i].type === 'board') {
      board = lines[i].board as Board;
      if (typeof lines[i].vp === 'number') vpToWin = lines[i].vp as number;
      if (typeof lines[i].robber === 'string') robber = lines[i].robber as string;
    }
  return { seg: lines.slice(start, end), board, ...(vpToWin ? { vpToWin } : {}), ...(robber ? { robber } : {}) };
}

/**
 * Убирает повторы строк лога. После перезапуска сервер мог дописать в файл хвост журнала ещё раз
 * (те же seq) — без чистки такие события считались бы дважды. Новая партия в той же комнате (seq снова с 1) остаётся.
 */
export function dedupeLog(lines: LogLine[]): LogLine[] {
  const key = (e: LogLine) => [e.type, e.player ?? e.thief ?? e.from ?? '', e.at ?? e.hex ?? e.total ?? e.tradeId ?? '', (e.order as string[] | undefined)?.join() ?? ''].join('|');
  const out: LogLine[] = [];
  let seen = new Map<number, string>();
  let max = 0;
  let skipped: LogLine[] = [];
  for (const e of lines) {
    const seq = e.seq;
    if (typeof seq !== 'number') {
      out.push(e);
      continue;
    }
    if (seq <= max) {
      if (seen.get(seq) === key(e)) {
        skipped.push(e);
        continue;
      }
      // Другая партия: счёт событий начался заново. Если её gameStarted совпал со старым и был принят за повтор — возвращаем
      seen = new Map();
      max = 0;
      if (skipped[0]?.type === 'gameStarted' && skipped.length < seq + 1) {
        for (const x of skipped) {
          out.push(x);
          seen.set(x.seq as number, key(x));
          max = Math.max(max, x.seq as number);
        }
      }
    }
    skipped = [];
    seen.set(seq, key(e));
    max = Math.max(max, seq);
    out.push(e);
  }
  return out;
}

type Counter = Record<string, number>;
const sum = (c: Counter | undefined) => Object.values(c ?? {}).reduce((a, b) => a + b, 0);

export interface AnalyzeOptions extends MomentsOptions {
  /** Отдать ленту ходов и варианты в точках выбора (play) — тяжёлая часть, только для подробного разбора немногих партий. */
  detail?: boolean;
}

/** Подробный разбор одной партии. board — если известна (для оценки стартовых мест). */
export function analyzeGame(row: ReviewGameRow, g: FinishedLike, seg: LogLine[], me: Set<string>, board?: Board, opts: AnalyzeOptions = {}): ReviewGame {
  const mePid = g.players.find((p) => me.has(p.pid))!.pid;
  const order = (seg[0].order as string[]) ?? g.players.map((p) => p.pid);
  const n = Math.max(1, order.length);
  const winner = g.players.find((p) => p.winner)?.pid;
  let turn = 0;
  const prod: Record<string, number> = {};
  const vp: Record<string, number> = {};
  let lr: string | undefined;
  let la: string | undefined;
  const curve: [number, number, number][] = [];
  const builds = { city: 0, settlement: 0, road: 0 };
  let firstCityTurn: number | undefined;
  const setup: string[] = [];
  let dev = 0, offers = 0, trades = 0, bankPort = 0, bank4 = 0, stolen = 0, stole = 0, discards = 0;
  let offline = false;
  const round = (t: number) => Math.floor((t + n - 1) / n);
  for (const e of seg) {
    switch (e.type) {
      case 'turnStarted':
        turn = e.turn as number;
        break;
      case 'produced':
        for (const [p, gains] of Object.entries((e.gains as Record<string, Counter>) ?? {})) prod[p] = (prod[p] ?? 0) + sum(gains);
        break;
      case 'built': {
        const p = e.player as string;
        const kind = e.kind as 'city' | 'settlement' | 'road';
        if (kind !== 'road') vp[p] = (vp[p] ?? 0) + 1;
        if (p === mePid) {
          if (e.free) {
            if (kind === 'settlement') setup.push(e.at as string);
          } else {
            builds[kind]++;
            if (kind === 'city' && firstCityTurn === undefined) firstCityTurn = turn;
          }
        }
        break;
      }
      case 'longestRoad':
        if (e.player) {
          if (lr) vp[lr] -= 2;
          lr = e.player as string;
          vp[lr] = (vp[lr] ?? 0) + 2;
        }
        break;
      case 'largestArmy':
        if (e.player) {
          if (la) vp[la] -= 2;
          la = e.player as string;
          vp[la] = (vp[la] ?? 0) + 2;
        }
        break;
      case 'devCardBought':
        if (e.player === mePid) dev++;
        break;
      case 'tradeOffered':
        if (e.player === mePid) offers++;
        break;
      case 'tradeCompleted':
        if (e.from === mePid || e.to === mePid) trades++;
        break;
      case 'bankTrade':
        if (e.player === mePid) (Number(e.giveCount) >= 4 ? bank4++ : bankPort++);
        break;
      case 'bankTradeUndone':
        if (e.player === mePid) (Number(e.giveCount) >= 4 ? bank4-- : bankPort--);
        break;
      case 'stole':
        if (e.victim === mePid) stolen++;
        if (e.thief === mePid) stole++;
        break;
      case 'discarded':
        if (e.player === mePid) discards += Number(e.count) || 0;
        break;
      case 'playerLeft':
        if (e.player === mePid && turn > 0) offline = true;
        break;
    }
    if (turn > 0) {
      const r = round(turn);
      const last = curve[curve.length - 1];
      const pt: [number, number, number] = [r, vp[mePid] ?? 0, winner ? vp[winner] ?? 0 : 0];
      if (last && last[0] === r) curve[curve.length - 1] = pt;
      else curve.push(pt);
    }
  }
  const rounds = round(turn);
  const myProd = prod[mePid] ?? 0;
  const topProd = Math.max(0, ...Object.entries(prod).filter(([p]) => p !== mePid).map(([, v]) => v));

  // Стартовые места: сумма точек под двумя поселениями и у двух лучших развилок карты
  let setupPips: number | undefined, bestPips: number | undefined, setupNumbers: number[] | undefined, hasOreWheat: boolean | undefined;
  if (board && setup.length) {
    try {
      const topo = topologyFor(board.layout);
      const hexes = new Map(board.hexes.map((h) => [h.id, h]));
      const pipsAt = (v: string) => (topo.vertices.get(v as never)?.hexes ?? []).reduce((a, h) => a + (PIPS[hexes.get(h)?.number ?? 0] ?? 0), 0);
      const all = [...topo.vertices.keys()].map((v) => pipsAt(v)).sort((a, b) => b - a);
      bestPips = all[0] + all[1];
      setupPips = setup.slice(0, 2).reduce((a, v) => a + pipsAt(v), 0);
      const res = new Set<string>();
      setupNumbers = [];
      for (const v of setup.slice(0, 2))
        for (const h of topo.vertices.get(v as never)?.hexes ?? []) {
          const hx = hexes.get(h);
          if (!hx || hx.terrain === 'desert') continue;
          res.add(TERRAIN_RESOURCE[hx.terrain]);
          if (hx.number) setupNumbers.push(hx.number);
        }
      hasOreWheat = res.has('ore') && res.has('wheat');
    } catch {
      /* незнакомая раскладка — без оценки старта */
    }
  }

  // Ключевые моменты и лента ходов — нужна доска
  let extra: Pick<ReviewGame, 'moments' | 'turning' | 'accuracy' | 'play'> = {};
  if (board) {
    try {
      const m = analyzeMoments(seg, board, g, me, { vpToWin: opts.vpToWin, robber: opts.robber });
      extra = { moments: m.moments, turning: m.turning, accuracy: m.accuracy, ...(opts.detail ? { play: m.play } : {}) };
    } catch {
      /* лог не сошёлся с доской — остаёмся со сводкой */
    }
  }

  const firstCityRound = firstCityTurn !== undefined ? round(firstCityTurn) : undefined;
  const why: WhyCode[] = [];
  if (row.won) why.push(builds.city >= 2 ? 'winCities' : 'win');
  else {
    if (setupPips !== undefined && bestPips !== undefined && setupPips < Math.min(15, bestPips - 6)) why.push('weakStart');
    if (!builds.city) why.push('noCity');
    else if (firstCityRound !== undefined && firstCityRound > 14) why.push('lateCity');
    if (builds.road >= 5 && builds.road >= 2 * Math.max(1, builds.settlement + builds.city)) why.push('roads');
    if (topProd > 0 && myProd < 0.6 * topProd) why.push('lowProd');
    if (stolen >= 6) why.push('robbed');
    if (discards >= 4) why.push('discards');
    if (offline) why.push('offline');
    if (row.top - row.vp <= 2) why.unshift('close');
  }
  // Гонка очков всех игроков — для графика с подписями
  const names = new Map(g.players.map((p) => [p.pid, p]));
  const race = tableStats(seg).players.map((s) => ({ name: names.get(s.pid)?.name ?? '?', ...(s.pid === mePid ? { me: true } : {}), ...(names.get(s.pid)?.winner ? { winner: true } : {}), curve: s.curve }));
  return {
    ...row,
    rounds,
    race,
    ...(setupPips !== undefined ? { setupPips, bestPips, setupNumbers, hasOreWheat } : {}),
    prod: myProd,
    topProd,
    city: builds.city,
    sett: builds.settlement,
    road: builds.road,
    dev,
    offers,
    trades,
    bankPort,
    bank4,
    stolen,
    stole,
    discards,
    ...(firstCityRound !== undefined ? { firstCityRound } : {}),
    longestRoad: lr === mePid,
    largestArmy: la === mePid,
    offline,
    curve,
    why,
    ...extra,
  };
}

const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : undefined);
const median = (a: number[]) => {
  if (!a.length) return undefined;
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const r1 = (x: number | undefined) => (x === undefined ? undefined : Math.round(x * 10) / 10);

/** Сводка по набору партий, советы и сильные стороны. */
export function summarize(games: ReviewGame[], short: ReviewGameRow[]): ReviewSummary {
  const rows: ReviewGameRow[] = [...games, ...short];
  const hard = rows.filter((r) => r.opponents.some((o) => o.bot === 'hard'));
  const withStart = games.filter((g) => g.setupPips !== undefined);
  const wins = games.filter((g) => g.won);
  const losses = games.filter((g) => !g.won);
  const s: ReviewSummary = {
    n: rows.length,
    wins: rows.filter((r) => r.won).length,
    hardN: hard.length,
    hardWins: hard.filter((r) => r.won).length,
    full: games.length,
    avgPips: r1(avg(withStart.map((g) => g.setupPips!))),
    avgBest: r1(avg(withStart.map((g) => g.bestPips!))),
    prodShare: r1(median(games.filter((g) => g.topProd > 0).map((g) => g.prod / g.topProd))),
    noCity: games.filter((g) => !g.city).length,
    winCities: r1(avg(wins.map((g) => g.city))),
    lossCities: r1(avg(losses.map((g) => g.city))),
    roads: games.reduce((a, g) => a + g.road, 0),
    setts: games.reduce((a, g) => a + g.sett, 0),
    cities: games.reduce((a, g) => a + g.city, 0),
    offers: games.reduce((a, g) => a + g.offers, 0),
    trades: games.reduce((a, g) => a + g.trades, 0),
    bankPort: games.reduce((a, g) => a + g.bankPort, 0),
    bank4: games.reduce((a, g) => a + g.bank4, 0),
    discards: games.reduce((a, g) => a + g.discards, 0),
    stolen: games.reduce((a, g) => a + g.stolen, 0),
    longestRoad: games.filter((g) => g.longestRoad).length,
    largestArmy: games.filter((g) => g.largestArmy).length,
    vpAt10: r1(avg(games.map((g) => g.curve.find((c) => c[0] >= 10)?.[1]).filter((x): x is number => x !== undefined))),
    tips: [],
    strengths: [],
  };
  const n = Math.max(1, games.length);
  // Советы по силе отставания: самое важное первым, не больше трёх
  const tips: [TipCode, number][] = [];
  if (s.avgPips !== undefined && s.avgBest !== undefined && s.avgBest - s.avgPips >= 5) tips.push(['start', s.avgBest - s.avgPips]);
  if (s.noCity / n >= 0.3 || (s.lossCities ?? 2) < 1) tips.push(['city', 6 + (s.noCity / n) * 10]);
  if (s.roads > 2.2 * Math.max(1, s.setts + s.cities) && s.roads / n >= 4) tips.push(['roads', 4 + s.roads / Math.max(1, s.setts + s.cities)]);
  // боты отклоняют многое всегда — совет про обмены только когда обмены правда провалены и партии проигрываются
  if (s.offers >= 8 * n && s.trades / Math.max(1, s.offers) < 0.2 && s.wins / Math.max(1, s.n) < 0.5) tips.push(['trade', 3 + s.offers / n / 10]);
  if (s.discards / n >= 3) tips.push(['discard', 3 + s.discards / n]);
  if (s.stolen / n >= 5) tips.push(['robber', 2 + s.stolen / n / 2]);
  if (games.some((g) => g.dev >= 3) && s.largestArmy === 0 && games.reduce((a, g) => a + g.dev, 0) / n >= 2) tips.push(['army', 2]);
  s.tips = tips.sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c]) => c);
  if (!s.tips.length) s.tips = ['keep'];
  const st: StrengthCode[] = [];
  if (s.wins / Math.max(1, s.n) >= 0.4) st.push('wins');
  // «мастер дорог» рядом с советом «много дорог» — противоречие, такую сильную сторону не показываем
  if (s.longestRoad / n >= 0.3 && !s.tips.includes('roads')) st.push('roads');
  if (s.bankPort > 2 * s.bank4 && s.bankPort / n >= 2) st.push('ports');
  if (s.discards / n < 1.5 && games.length >= 3) st.push('hand');
  if (s.avgPips !== undefined && s.avgBest !== undefined && s.avgBest - s.avgPips < 3) st.push('start');
  if (s.cities / n >= 2) st.push('cities');
  if (s.largestArmy / n >= 0.3) st.push('army');
  s.strengths = st.slice(0, 2);
  return s;
}

export function buildReview(games: ReviewGame[], short: ReviewGameRow[]): ReviewData {
  return { games, short, summary: summarize(games, short) };
}
