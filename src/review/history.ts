// «Что нового в этой партии»: лёгкие цифры каждой партии игрока и сравнение текущей с прошлыми —
// рекорды, «впервые», серия побед, заметно лучше или хуже обычного. Чтобы разбор каждый раз говорил новое.

import type { LogLine } from './analyze';
import { tableStats } from './table';
import type { Highlight, ReviewGameRow } from './types';

export interface GameStats {
  id: string;
  finishedAt: number;
  won: boolean;
  place: number;
  rounds: number;
  hardOpp: number;
  prod: number;
  trades: number;
  roads: number;
  houses: number;
  cities: number;
  knights: number;
  stolen: number;
  stole: number;
  sprint: number;
  /** Мой доход к доходу лучшего соперника. */
  share: number;
}

/** Цифры партии для сравнения (по открытому логу, без разбора ходов). */
export function gameStats(row: ReviewGameRow, seg: LogLine[], me: Set<string>): GameStats | null {
  const t = tableStats(seg);
  const mine = t.players.find((p) => me.has(p.pid));
  if (!mine) return null;
  const top = Math.max(1, ...t.players.filter((p) => p !== mine).map((p) => p.prod));
  return {
    id: row.id,
    finishedAt: row.finishedAt,
    won: row.won,
    place: row.place,
    rounds: t.rounds,
    hardOpp: row.opponents.filter((o) => o.bot === 'hard').length,
    prod: mine.prod,
    trades: mine.trades,
    roads: mine.roads,
    houses: mine.houses,
    cities: mine.cities,
    knights: mine.knights,
    stolen: mine.stolen,
    stole: mine.stole,
    sprint: mine.sprint,
    share: mine.prod / top,
  };
}

/**
 * Что в этой партии впервые, рекордно или заметно иначе, чем обычно. prev — прошлые партии (раньше этой).
 * Возвращает до трёх самых интересных, по порядку важности.
 */
export function highlightsFor(cur: GameStats, prev: GameStats[]): Highlight[] {
  if (prev.length < 3) return [];
  const out: (Highlight & { w: number })[] = [];
  const max = (k: keyof GameStats) => Math.max(...prev.map((p) => Number(p[k])));
  const avg = (k: keyof GameStats) => prev.reduce((a, p) => a + Number(p[k]), 0) / prev.length;
  const wins = prev.filter((p) => p.won);

  // впервые
  if (cur.won && cur.hardOpp >= 2 && !wins.some((p) => p.hardOpp >= cur.hardOpp)) out.push({ code: 'firstHardWin', n: cur.hardOpp, w: 100 });
  // серия побед (подряд, включая эту)
  if (cur.won) {
    const sorted = [...prev].sort((a, b) => b.finishedAt - a.finishedAt);
    let streak = 1;
    for (const p of sorted) {
      if (!p.won) break;
      streak++;
    }
    if (streak >= 2) out.push({ code: 'streak', n: streak, w: 60 + streak * 5 });
  }
  // рекорды
  if (cur.won && wins.length && cur.rounds < Math.min(...wins.map((p) => p.rounds))) out.push({ code: 'fastestWin', n: cur.rounds, prev: Math.min(...wins.map((p) => p.rounds)), w: 90 });
  const rec = (code: Highlight['code'], k: keyof GameStats, min: number, w: number) => {
    const v = Number(cur[k]);
    const m = max(k);
    if (v >= min && v > m) out.push({ code, n: v, prev: m, w });
  };
  rec('prodRecord', 'prod', 30, 80);
  rec('tradesRecord', 'trades', 6, 55);
  rec('citiesRecord', 'cities', 2, 70);
  rec('knightsRecord', 'knights', 3, 60);
  rec('housesRecord', 'houses', 3, 65);
  rec('sprintRecord', 'sprint', 4, 50);
  rec('robbedRecord', 'stolen', 6, 40);
  rec('stoleRecord', 'stole', 5, 45);
  // место лучше, чем в прошлой партии
  const last = [...prev].sort((a, b) => b.finishedAt - a.finishedAt)[0];
  if (last && cur.place < last.place) out.push({ code: 'placeUp', n: cur.place, prev: last.place, w: 25 });
  // заметно лучше / хуже обычного по доходу (доля от лучшего соперника)
  const s = avg('share');
  if (cur.share >= s + 0.18 && cur.share >= 0.85) out.push({ code: 'incomeUp', n: Math.round(cur.share * 100), prev: Math.round(s * 100), w: 45 });
  else if (cur.share <= s - 0.18) out.push({ code: 'incomeDown', n: Math.round(cur.share * 100), prev: Math.round(s * 100), w: 35 });
  // впервые без городов давно / первая партия с городом
  if (cur.cities >= 1 && prev.length >= 5 && [...prev].sort((a, b) => b.finishedAt - a.finishedAt).slice(0, 5).every((p) => p.cities === 0)) out.push({ code: 'cityBack', n: cur.cities, w: 50 });

  return out
    .sort((a, b) => b.w - a.w)
    .slice(0, 3)
    .map(({ w: _w, ...h }) => h); // eslint-disable-line @typescript-eslint/no-unused-vars
}
