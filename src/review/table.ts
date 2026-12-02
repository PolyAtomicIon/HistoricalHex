// Итоги стола: гонка очков всех игроков и «кто чем отличился». Только открытое — то, что видел весь стол
// (броски, постройки, обмены, разбойник, сыгранные карты). Чужие руки не раскрываются.

import type { LogLine } from './analyze';

export type TableAwardCode = 'harvest' | 'builder' | 'roads' | 'trader' | 'thief' | 'victim' | 'knights' | 'sprint' | 'sevens' | 'burned' | 'merchant';

export interface TablePlayerStats {
  pid: string;
  /** Очки на конец каждого круга (индекс 0 — после расстановки). */
  curve: number[];
  vp: number;
  prod: number;
  roads: number;
  houses: number;
  cities: number;
  devs: number;
  knights: number;
  trades: number;
  bank: number;
  stole: number;
  stolen: number;
  discarded: number;
  sevens: number;
  /** Лучший рывок: очков за два круга подряд. */
  sprint: number;
  winner: boolean;
}

export interface TableAward {
  code: TableAwardCode;
  pid: string;
  value: number;
}

export interface TableReview {
  rounds: number;
  players: TablePlayerStats[];
  awards: TableAward[];
}

/** Кусок лога последней законченной партии (от gameStarted до gameWon). */
export function lastFinishedSegment(lines: LogLine[]): LogLine[] | null {
  let won = -1;
  for (let i = lines.length - 1; i >= 0; i--)
    if (lines[i].type === 'gameWon') {
      won = i;
      break;
    }
  if (won < 0) return null;
  for (let i = won; i >= 0; i--) if (lines[i].type === 'gameStarted') return lines.slice(i, won + 1);
  return null;
}

const sum = (c: unknown) => Object.values((c as Record<string, number>) ?? {}).reduce((a, b) => a + (Number(b) || 0), 0);

/** Очки и счётчики всех игроков по логу партии. */
export function tableStats(seg: LogLine[]): Omit<TableReview, 'awards'> {
  const order = (seg[0]?.order as string[]) ?? [];
  const n = Math.max(1, order.length);
  const st = new Map<string, TablePlayerStats>();
  const P = (pid: string) => {
    let s = st.get(pid);
    if (!s) {
      s = { pid, curve: [], vp: 0, prod: 0, roads: 0, houses: 0, cities: 0, devs: 0, knights: 0, trades: 0, bank: 0, stole: 0, stolen: 0, discarded: 0, sevens: 0, sprint: 0, winner: false };
      st.set(pid, s);
    }
    return s;
  };
  order.forEach(P);
  let turn = 0;
  let lr: string | undefined;
  let la: string | undefined;
  const round = (t: number) => Math.floor((t + n - 1) / n);
  const mark = () => {
    const r = turn > 0 ? round(turn) : 0;
    for (const s of st.values()) {
      while (s.curve.length < r) s.curve.push(s.curve[s.curve.length - 1] ?? 0);
      s.curve[r] = s.vp;
    }
  };
  for (const e of seg) {
    const p = e.player as string | undefined;
    switch (e.type) {
      case 'turnStarted':
        turn = Number(e.turn) || turn;
        break;
      case 'diceRolled':
        if (p && Number(e.total) === 7) P(p).sevens++;
        break;
      case 'produced':
        for (const [q, g] of Object.entries((e.gains as Record<string, unknown>) ?? {})) P(q).prod += sum(g);
        break;
      case 'built': {
        if (!p) break;
        const s = P(p);
        if (e.kind !== 'road') s.vp++;
        if (e.free) break;
        if (e.kind === 'road') s.roads++;
        else if (e.kind === 'settlement') s.houses++;
        else if (e.kind === 'city') s.cities++;
        break;
      }
      case 'longestRoad':
        if (p) {
          if (lr) P(lr).vp -= 2;
          lr = p;
          P(p).vp += 2;
        }
        break;
      case 'largestArmy':
        if (p) {
          if (la) P(la).vp -= 2;
          la = p;
          P(p).vp += 2;
        }
        break;
      case 'devCardBought':
        if (p) P(p).devs++;
        break;
      case 'devCardPlayed':
        if (p && e.card === 'knight') P(p).knights++;
        break;
      case 'tradeCompleted':
        if (typeof e.from === 'string') P(e.from).trades++;
        if (typeof e.to === 'string') P(e.to).trades++;
        break;
      case 'bankTrade':
        if (p) P(p).bank++;
        break;
      case 'bankTradeUndone':
        if (p) P(p).bank--;
        break;
      case 'stole':
        if (typeof e.thief === 'string') P(e.thief).stole++;
        if (typeof e.victim === 'string') P(e.victim).stolen++;
        break;
      case 'discarded':
        if (p) P(p).discarded += Number(e.count) || 0;
        break;
      case 'gameWon':
        if (p) {
          const s = P(p);
          s.winner = true;
          // скрытые карты очков открываются только в конце
          if (typeof e.points === 'number' && e.points > s.vp) s.vp = e.points;
        }
        break;
    }
    mark();
  }
  const rounds = turn > 0 ? round(turn) : 0;
  for (const s of st.values()) {
    while (s.curve.length <= rounds) s.curve.push(s.vp);
    for (let i = 2; i < s.curve.length; i++) s.sprint = Math.max(s.sprint, s.curve[i] - s.curve[i - 2]);
  }
  return { rounds, players: order.map((pid) => st.get(pid)!).filter(Boolean) };
}

/** Кто чем отличился: у каждой награды один обладатель (при ничьей — никто), значение больше нуля. */
export function tableAwards(players: TablePlayerStats[]): TableAward[] {
  const pick = (code: TableAwardCode, val: (s: TablePlayerStats) => number, min = 1): TableAward | null => {
    const v = players.map((s) => ({ pid: s.pid, value: val(s) })).sort((a, b) => b.value - a.value);
    if (!v.length || v[0].value < min || (v[1] && v[1].value === v[0].value)) return null;
    return { code, ...v[0] };
  };
  const list = [
    pick('harvest', (s) => s.prod, 5),
    pick('builder', (s) => s.houses + s.cities, 2),
    pick('roads', (s) => s.roads, 4),
    pick('trader', (s) => s.trades, 2),
    pick('merchant', (s) => s.bank, 3),
    pick('knights', (s) => s.knights, 2),
    pick('thief', (s) => s.stole, 2),
    pick('victim', (s) => s.stolen, 3),
    pick('sprint', (s) => s.sprint, 3),
    pick('sevens', (s) => s.sevens, 2),
    pick('burned', (s) => s.discarded, 4),
  ];
  // Не больше трёх наград на одного: итоги — про весь стол, а не только про победителя
  const per = new Map<string, number>();
  return list.filter((x): x is TableAward => {
    if (!x) return false;
    const k = per.get(x.pid) ?? 0;
    if (k >= 3) return false;
    per.set(x.pid, k + 1);
    return true;
  });
}

export function tableReview(seg: LogLine[]): TableReview {
  const t = tableStats(seg);
  return { ...t, awards: tableAwards(t.players) };
}
