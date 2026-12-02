// Разбор партий игрока: список из базы, подробности из полных логов (logs/<pin>.jsonl), файл для ИИ-чата.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Board } from '../src/engine/board/generate';
import { LORE_PACKS } from '../src/lore';
import { analyzeGame, buildReview, dedupeLog, rowOf, segmentFor, type AnalyzeOptions, type LogLine } from '../src/review/analyze';
import { exportCsv, exportMd, type ExportGame, type ExportLang } from '../src/review/export';
import type { ReviewData, ReviewGame, ReviewGameRow } from '../src/review/types';
import { gameStats, highlightsFor, type GameStats } from '../src/review/history';
import { mergeRebinds } from '../src/review/rebind';
import { lastFinishedSegment, tableReview, type TableReview } from '../src/review/table';
import { historyOf, type FinishedGame } from './accounts';

let dataDir = '';
export function initReview(dir: string): void {
  dataDir = dir;
}

const pinOf = (id: string) => id.split('-')[0];
const logFile = (pin: string) => join(dataDir, 'logs', `${pin}.jsonl`);

// Логи читаются часто (хаб, сторис, экспорт) — держим разобранными, пока файл не изменился
const cache = new Map<string, { mtime: number; lines: LogLine[] }>();
function readLog(pin: string): LogLine[] | null {
  const f = logFile(pin);
  if (!/^\d{6}$/.test(pin) || !existsSync(f)) return null;
  const mtime = statSync(f).mtimeMs;
  const hit = cache.get(pin);
  if (hit && hit.mtime === mtime) return hit.lines;
  const raw: LogLine[] = [];
  for (const l of readFileSync(f, 'utf8').split('\n')) {
    if (!l) continue;
    try {
      raw.push(JSON.parse(l));
    } catch {
      /* битая строка — пропускаем */
    }
  }
  // После перезапуска сервера хвост журнала мог записаться дважды — повторы убираем
  // игрок сменил устройство — сводим его id в один
  const lines = mergeRebinds(dedupeLog(raw));
  if (cache.size > 200) cache.clear();
  cache.set(pin, { mtime, lines });
  return lines;
}

/** Доска старых партий (до строки 'board' в логе): из сохранённой комнаты, если это её последняя партия. */
function roomBoard(pin: string, lines: LogLine[], seg: LogLine[]): { board?: Board; vpToWin?: number } {
  const lastStart = [...lines].reverse().find((e) => e.type === 'gameStarted');
  if (lastStart !== seg[0]) return {};
  try {
    const room = JSON.parse(readFileSync(join(dataDir, `${pin}.json`), 'utf8')) as { state?: { board?: Board; settings?: { vpToWin?: number } } };
    return { board: room.state?.board, vpToWin: room.state?.settings?.vpToWin };
  } catch {
    return {};
  }
}

/** Лента ходов и варианты (ReviewGame.play) отдаются, только когда разбирают не больше стольких партий сразу. */
export const DETAIL_GAMES = 3;

interface Loaded {
  row: ReviewGameRow;
  g: FinishedGame;
  seg?: LogLine[];
  board?: Board;
  /** Цель партии и стартовый гекс разбойника, если записаны (строка 'board' лога или файл комнаты). */
  opts?: AnalyzeOptions;
}

function load(g: FinishedGame, me: Set<string>): Loaded | null {
  const lines = readLog(pinOf(g.id));
  const part = lines ? segmentFor(lines, g, me) : null;
  const full = !!part && part.seg.some((e) => e.type === 'gameWon');
  const row = rowOf(g, me, full);
  if (!row) return null;
  if (!full || !part || !lines) return { row, g };
  const room = part.board ? {} : roomBoard(pinOf(g.id), lines, part.seg);
  return { row, g, seg: part.seg, board: part.board ?? room.board, opts: { vpToWin: part.vpToWin ?? room.vpToWin, robber: part.robber } };
}

/** Список партий для хаба и выбора (свежие первыми). */
export function reviewList(pid: string, from?: number, to?: number): ReviewGameRow[] {
  const { me, games } = historyOf(pid, from ?? 0, to ?? Date.now());
  // Для списка логи не разбираем: «полный» — есть файл лога (точно проверится при разборе)
  const pins = new Map<string, boolean>();
  const has = (pin: string) => pins.get(pin) ?? (pins.set(pin, /^\d{6}$/.test(pin) && existsSync(logFile(pin))), pins.get(pin)!);
  return games.map((g) => rowOf(g, me, has(pinOf(g.id)))).filter((r): r is ReviewGameRow => !!r);
}

function pick(pid: string, ids: string[]): { me: Set<string>; loaded: Loaded[] } {
  const want = new Set(ids.slice(0, 100));
  const { me, games } = historyOf(pid, 0, Date.now(), 2000);
  const loaded = games
    .filter((g) => want.has(g.id))
    .map((g) => load(g, me))
    .filter((x): x is Loaded => !!x);
  return { me, loaded };
}

// Цифры партий для «что нового»: партия закончена — её цифры не меняются, держим в памяти
const statsCache = new Map<string, GameStats | null>();
function statsOf(g: FinishedGame, me: Set<string>): GameStats | null {
  if (statsCache.has(g.id)) return statsCache.get(g.id)!;
  const x = load(g, me);
  const st = x?.seg ? gameStats(x.row, x.seg, me) : null;
  if (statsCache.size > 5000) statsCache.clear();
  statsCache.set(g.id, st);
  return st;
}

/** Рекорды и «впервые» этой партии против прошлых партий игрока (до 80 последних). */
function highlightsOf(pid: string, gameId: string): ReviewGame['highlights'] {
  const { me, games } = historyOf(pid, 0, Date.now(), 2000);
  const cur = games.find((g) => g.id === gameId);
  if (!cur) return undefined;
  const now = statsOf(cur, me);
  if (!now) return undefined;
  const prev = games
    .filter((g) => g.finishedAt < cur.finishedAt)
    .sort((a, b) => b.finishedAt - a.finishedAt)
    .slice(0, 80)
    .map((g) => statsOf(g, me))
    .filter((s): s is GameStats => !!s);
  const h = highlightsFor(now, prev);
  return h.length ? h : undefined;
}

export function reviewData(pid: string, ids: string[]): ReviewData {
  const { me, loaded } = pick(pid, ids);
  const games: ReviewGame[] = [];
  const short: ReviewGameRow[] = [];
  const detail = loaded.length <= DETAIL_GAMES;
  for (const x of loaded) {
    if (x.seg) {
      const g = analyzeGame(x.row, x.g, x.seg, me, x.board, { ...x.opts, detail });
      if (detail) {
        const h = highlightsOf(pid, x.g.id);
        if (h) g.highlights = h;
      }
      games.push(g);
    } else short.push(x.row);
  }
  return buildReview(games, short);
}

const eraName = (id: string) => {
  const p = LORE_PACKS.find((e) => e.id === id);
  return p ? (p.short ?? p.title.replace(/^Эпоха /, '')) : id;
};

export function reviewExport(pid: string, ids: string[], format: 'md' | 'csv', lang: ExportLang): { name: string; text: string } {
  const { me, loaded } = pick(pid, ids);
  const items: ExportGame[] = loaded
    .filter((x) => x.seg)
    .sort((a, b) => a.g.finishedAt - b.g.finishedAt)
    .map((x) => ({ game: analyzeGame(x.row, x.g, x.seg!, me, x.board, x.opts), finished: x.g, seg: x.seg!, me }));
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Almaty' }).format(new Date());
  const name = `historicalhex-${items.length === 1 ? 'game' : `${items.length}-games`}-${day}.${format}`;
  return { name, text: format === 'md' ? exportMd(items, lang, eraName) : exportCsv(items, lang) };
}

/** Итоги стола последней законченной партии комнаты (только открытое — всем за столом и телевизору). */
export function tableData(pin: string): TableReview | null {
  const lines = readLog(pin);
  const seg = lines && lastFinishedSegment(lines);
  return seg ? tableReview(seg) : null;
}
