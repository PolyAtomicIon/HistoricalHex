// Разбор партий: общие типы сервера и клиента.

/** Партия в списке разбора (история профиля). */
export interface ReviewGameRow {
  id: string;
  era: string;
  finishedAt: number;
  won: boolean;
  /** Место (1 — победа). */
  place: number;
  vp: number;
  /** Очки победителя (если выиграл я — мои). */
  top: number;
  opponents: { name: string; bot?: 'easy' | 'medium' | 'hard' }[];
  /** Есть полный лог — можно разобрать подробно. */
  full: boolean;
}

/** Почему партия сложилась так (коды — текст на клиенте, на трёх языках). */
export type WhyCode =
  | 'win'
  | 'winCities'
  | 'weakStart'
  | 'noCity'
  | 'lateCity'
  | 'roads'
  | 'lowProd'
  | 'robbed'
  | 'discards'
  | 'offline'
  | 'close';

/** Подробный разбор одной партии. */
export interface ReviewGame extends ReviewGameRow {
  rounds: number;
  /** Сумма точек под двумя стартовыми поселениями и у двух лучших мест карты (если доска известна). */
  setupPips?: number;
  bestPips?: number;
  /** Числа под стартовыми поселениями (для фишек в сторис). */
  setupNumbers?: number[];
  hasOreWheat?: boolean;
  /** Карт ресурсов с бросков: у меня и у лучшего соперника. */
  prod: number;
  topProd: number;
  city: number;
  sett: number;
  road: number;
  dev: number;
  offers: number;
  trades: number;
  bankPort: number;
  bank4: number;
  stolen: number;
  stole: number;
  discards: number;
  firstCityRound?: number;
  longestRoad: boolean;
  largestArmy: boolean;
  offline: boolean;
  /** Очки по кругам: [круг, я, победитель]. */
  curve: [number, number, number][];
  why: WhyCode[];
}

/** Совет (тексты на клиенте). */
export type TipCode = 'start' | 'city' | 'roads' | 'trade' | 'discard' | 'robber' | 'army' | 'keep';
/** Сильная сторона. */
export type StrengthCode = 'roads' | 'ports' | 'hand' | 'start' | 'cities' | 'army' | 'wins';

export interface ReviewSummary {
  n: number;
  wins: number;
  hardN: number;
  hardWins: number;
  /** Сколько партий разобрано подробно (с логом). */
  full: number;
  avgPips?: number;
  avgBest?: number;
  /** Мой доход к доходу лучшего соперника (медиана), 0..2. */
  prodShare?: number;
  noCity: number;
  winCities?: number;
  lossCities?: number;
  roads: number;
  setts: number;
  cities: number;
  offers: number;
  trades: number;
  bankPort: number;
  bank4: number;
  discards: number;
  stolen: number;
  longestRoad: number;
  largestArmy: number;
  /** Средние очки к 10-му кругу. */
  vpAt10?: number;
  tips: TipCode[];
  strengths: StrengthCode[];
}

export interface ReviewData {
  games: ReviewGame[];
  /** Партии без полного лога — только итог. */
  short: ReviewGameRow[];
  summary: ReviewSummary;
}
