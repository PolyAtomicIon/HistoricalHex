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
  /** Очки всех игроков по кругам (индекс — круг, 0 — после расстановки). */
  race?: { name: string; me?: boolean; winner?: boolean; curve: number[] }[];
  why: WhyCode[];
  /** Ключевые моменты партии: ошибки, упущенное и удачные ходы (нужна доска; иначе поля нет). */
  moments?: Moment[];
  /** Переломные точки партии (коротко). */
  turning?: TurningPoint[];
  /** Насколько часто мой выбор совпадал с лучшим вариантом по оценке разбора. */
  accuracy?: PlayAccuracy;
  /** Лента ходов и варианты в каждой точке выбора — только при подробном разборе (до DETAIL_GAMES партий в запросе). */
  play?: GamePlay;
  /** Что нового по сравнению с прошлыми партиями (только при подробном разборе). */
  highlights?: Highlight[];
}

/** Совет (тексты на клиенте). Последние — по ошибкам самой партии (моменты разбора). */
export type TipCode = 'start' | 'city' | 'roads' | 'trade' | 'discard' | 'robber' | 'army' | 'keep' | 'plan' | 'leader' | 'longest' | 'robberUse';

/** Что нового в партии по сравнению с прошлыми (n — значение сейчас, prev — прошлый рекорд / обычное). */
export interface Highlight {
  code: 'firstHardWin' | 'streak' | 'fastestWin' | 'prodRecord' | 'tradesRecord' | 'citiesRecord' | 'knightsRecord' | 'housesRecord' | 'sprintRecord' | 'robbedRecord' | 'stoleRecord' | 'placeUp' | 'incomeUp' | 'incomeDown' | 'cityBack';
  n: number;
  prev?: number;
}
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

// ───────────────────────── ключевые моменты, лента ходов, варианты ─────────────────────────
// Всё — коды и числа; тексты собирает клиент на трёх языках. Чужие руки не раскрываются:
// у соперников только открытое (очки, число карт, постройки), моя рука — по логу.

export type Res = 'brick' | 'wood' | 'sheep' | 'wheat' | 'ore';
export type ResCount = Partial<Record<Res, number>>;

/** Игрок партии: seat — индекс в списке игроков партии (FinishedGame.players), без id. */
export interface PlayerRef {
  seat: number;
  name: string;
  me?: boolean;
  bot?: 'easy' | 'medium' | 'hard';
  /** Открытые очки и число карт на руке в этот момент (если важно). */
  vp?: number;
  cards?: number;
}

export interface HexInfo {
  id: string;
  /** Нет у пустыни. */
  res?: Res;
  number?: number;
  /** Точки числа: 6 и 8 = 5 … 2 и 12 = 1. */
  pips: number;
}

/** Перекрёсток: соседние гексы, сумма точек, гавань. */
export interface SpotInfo {
  id: string;
  pips: number;
  hexes: HexInfo[];
  harbor?: 'any' | Res;
}

export type OptionCode =
  | 'city'
  | 'settlement'
  | 'road'
  | 'dev'
  | 'knight' // сыграть воина (бесплатно, не конкурирует с покупками)
  | 'end' // ничего не покупать, копить
  | 'spot' // стартовое поселение
  | 'hex'; // куда поставить разбойника (и у кого украсть)

/** Слагаемое оценки: k — код причины, v — вклад в очки оценки, n — исходное число (точки, карты, длина). */
export type WhyKey =
  | 'vp' // +1 победное очко сразу (v = 10 за очко)
  | 'win' // этим ходом партия выигрывается
  | 'prod' // прирост дохода, n = точки
  | 'harbor' // новая гавань
  | 'diversity' // старт: разные ресурсы, n = сколько
  | 'newRes' // старт: ресурсы, которых не было у первого поселения, n = сколько
  | 'lr' // забирает «Самую длинную дорогу», n = новая длина
  | 'lrStep' // приближает к ней, n = сколько дорог ещё не хватает
  | 'lrDefend' // удерживает дорогу от догоняющего
  | 'spot' // дорога открывает место под поселение, n = его точки
  | 'dev' // средняя ценность карты развития
  | 'army' // шаг к «Самому большому войску» / забирает его
  | 'unblock' // снимает разбойника с моего гекса, n = точки
  | 'block' // разбойник: отнятый у соперников доход, n = точки
  | 'leader' // разбойник/кража бьёт по лидеру
  | 'steal' // есть у кого украсть карту
  | 'self' // разбойник на моём же гексе, n = мои точки
  | 'bank' // цена обмена с банком, n = лишние отданные карты
  | 'progress' // отбрасывает от ближайшей стройки, n = на сколько карт
  | 'trade' // нужен обмен с игроком 1:1 (бот может отказать), n = сколько карт выменять
  | 'risk'; // риск сброса при семёрке, n = карт на руке после хода

export interface WhyPart {
  k: WhyKey;
  v: number;
  n?: number;
}

export interface BankStep {
  give: Res;
  giveCount: number;
  receive: Res;
}

export interface DecisionOption {
  code: OptionCode;
  /** id перекрёстка, ребра или гекса. */
  target?: string;
  spot?: SpotInfo;
  hex?: HexInfo;
  /** Разбойник: у кого украсть. */
  victim?: PlayerRef;
  /** Разбойник: чьи постройки на гексе. */
  owners?: PlayerRef[];
  cost?: ResCount;
  /** Обмены с банком/гаванью, без которых на вариант не хватает. */
  bank?: BankStep[];
  /** Недостающее можно выменять у соперника 1:1: у него это точно есть по открытой информации лога. */
  trade?: {
    with: PlayerRef;
    give: ResCount;
    get: ResCount;
    /** Только у живого тренера: партнёр выбран по числу карт на руке — есть ли у него нужное, неизвестно. В разборе по логу поля нет (там «точно есть»). */
    unsure?: boolean;
  };
  /** Не тратит ресурсы и не мешает остальным (воин) — в сравнении «выбрал/лучший» не участвует. */
  free?: boolean;
  score: number;
  why: WhyPart[];
}

export interface Decision {
  turn: number;
  round: number;
  /** Секунд от начала партии. */
  at: number;
  phase: 'setup' | 'main' | 'robber';
  /** Моя рука в этот момент. */
  hand?: ResCount;
  /** false — после сброса при семёрке состав руки известен не точно (варианты посчитаны по гарантированному минимуму). */
  handExact: boolean;
  /** По убыванию оценки. */
  options: DecisionOption[];
  chosenIndex: number;
  bestIndex: number;
  /** Оценка лучшего минус оценка выбранного. */
  gap: number;
  /** Лучший вариант я всё равно сделал позже в этот же ход — выбор не был ошибкой. */
  doneLater?: boolean;
  /** Лучший вариант — через обмен с игроком, и я в этот ход предлагал обмены (пытался) — не ошибка. */
  tried?: boolean;
  /** Сколько шагов повтора (play.steps) уже на поле в момент выбора. */
  step?: number;
}

export type MomentSeverity = 'mistake' | 'missed' | 'good';

export interface MomentImpact {
  vp?: number;
  /** Точки дохода (за круг ≈ pips / 36 × число бросков). */
  pips?: number;
  cards?: number;
  /** Сколько моих ходов это тянулось / на сколько задержалась стройка. */
  turns?: number;
}

interface MomentBase {
  turn: number;
  round: number;
  at: number;
  severity: MomentSeverity;
  impact?: MomentImpact;
  /** Индекс в play.decisions, если момент вырос из точки выбора. */
  decision?: number;
}

export type Moment = MomentBase &
  (
    | {
        /** Стартовое поселение n (1 или 2): выбранное место против лучшего свободного. */
        kind: 'setup';
        n: 1 | 2;
        /** Для второго поселения: ресурсы, которых не даёт ни одно из двух стартовых мест. */
        lacks?: Res[];
        chosen: DecisionOption;
        best: DecisionOption;
        gap: number;
      }
    | {
        /** В мой ход был заметно более сильный вариант: «мог построить город, а построил дорогу / закончил ход». */
        kind: 'option';
        hand: ResCount;
        handExact: boolean;
        chosen: DecisionOption;
        best: DecisionOption;
        gap: number;
        /** Сколько моих ходов подряд повторялось то же самое (1 — один раз). */
        repeat: number;
        /** Ход, когда я всё же сделал лучший вариант (нет — так и не сделал). */
        doneTurn?: number;
      }
    | {
        /** Удачный ход: выбранный вариант — лучший по оценке и дал очко/награду. */
        kind: 'goodOption';
        hand: ResCount;
        chosen: DecisionOption;
      }
    | {
        /** Разбойник. reason: leaderIgnored — лидер с 7+ очками остался нетронут; selfBlock — закрыл свой гекс; weak — слабый гекс; leaderHit — удачно закрыл лидера. */
        kind: 'robber';
        reason: 'leaderIgnored' | 'selfBlock' | 'weak' | 'leaderHit';
        by: 'seven' | 'knight';
        chosen: DecisionOption;
        best: DecisionOption;
        gap: number;
        leader?: PlayerRef;
      }
    | {
        /** Держал воина и не играл. reason: blocked — разбойник стоял на моём гексе; army — воин давал «Самое большое войско». */
        kind: 'knightHeld';
        reason: 'blocked' | 'army';
        from: number;
        to: number;
        hex?: HexInfo;
        /** Точки моего дохода под разбойником (город считается вдвое). */
        pips?: number;
        /** Ход, когда воин был сыгран. */
        playedTurn?: number;
      }
    | {
        /** Закончил ход с 8+ картами, выпала семёрка — сбросил половину. */
        kind: 'discard';
        /** Карт на руке в конце моего хода. */
        cards: number;
        lost: number;
        sevenTurn: number;
        /** Что можно было купить вместо хранения. */
        could?: DecisionOption;
      }
    | {
        kind: 'monopoly';
        resource: Res;
        total: number;
      }
    | {
        /** Обмен с игроком, у которого 7+ очков и больше, чем у меня. */
        kind: 'fedLeader';
        partner: PlayerRef;
        gave: ResCount;
        got: ResCount;
        myVp: number;
      }
    | {
        /** Серия платных дорог без поселения и без «Самой длинной дороги». */
        kind: 'roadSpree';
        roads: number;
        from: number;
        to: number;
        /** В начале серии уже было открытое место под поселение. */
        hadSpot: boolean;
      }
    | {
        /**
         * Мой план (планировщик хода) против лучшего варианта в начале основной фазы моего хода.
         * code: planWeak — первый пункт плана заметно слабее лучшего; betterNow — на план не хватает, а сильный вариант был доступен сразу;
         * planBlocked — первый пункт стал невозможен (место заняли, фигуры/колода кончились); planOk (severity good) — план и был лучшим ходом, и я его сделал.
         */
        kind: 'plan';
        code: PlanAdviceCode;
        hand: ResCount;
        handExact: boolean;
        planned: PlannedUnit;
        best: DecisionOption;
        /** planWeak: лучший минус план; betterNow / planBlocked: лучший минус «ничего не делать». */
        gap: number;
        /** В этот ход я начал выполнять первый пункт плана. */
        followed: boolean;
        /** Сколько моих ходов подряд повторялось то же самое (1 — один раз). */
        repeat: number;
      }
    | {
        /** Награда перешла: gained — ко мне, иначе от меня. */
        kind: 'award';
        award: 'longestRoad' | 'largestArmy';
        gained: boolean;
        by?: PlayerRef;
        /** Длина дороги / число воинов. */
        size: number;
      }
  );

export type MomentKind = Moment['kind'];

export type TimelineAct =
  | { a: 'road' | 'settlement' | 'city'; at: number; target: string; free?: boolean; spot?: SpotInfo }
  | { a: 'dev'; at: number }
  | { a: 'play'; at: number; card: 'knight' | 'roadBuilding' | 'yearOfPlenty' | 'monopoly'; resources?: Res[]; resource?: Res; total?: number }
  | { a: 'robber'; at: number; hex: HexInfo; victim?: PlayerRef; /** Что украдено — только если вор или жертва я. */ resource?: Res }
  | { a: 'bank'; at: number; give: Res; giveCount: number; receive: Res; receiveCount: number }
  | { a: 'trade'; at: number; with: PlayerRef; gave: ResCount; got: ResCount }
  | { a: 'discard'; at: number; count: number }
  | { a: 'award'; at: number; award: 'longestRoad' | 'largestArmy'; to?: PlayerRef; size: number }
  | { a: 'left' | 'returned'; at: number }
  | { a: 'joined'; at: number; bot: string }
  | { a: 'won'; at: number; points: number };

/** Один ход ленты. Мой ход — всё, что я сделал; чужой — только важное (постройки, разбойник, награды, сделки со мной). */
export interface TimelineTurn {
  /** 0 — расстановка. */
  turn: number;
  round: number;
  who: PlayerRef;
  me: boolean;
  /** Секунд от начала партии и длительность хода. */
  at: number;
  dur: number;
  dice?: [number, number];
  total?: number;
  /** Что я получил с этого броска (и за второе поселение на расстановке). */
  gained?: ResCount;
  acts: TimelineAct[];
  /** Мой ход: сколько предложений обмена сделал и сколько приняли. Чужой: сколько дорог и карт развития купил. */
  offers?: number;
  roads?: number;
  devs?: number;
  /** Моя рука в конце моего хода. */
  hand?: ResCount;
  /** Сколько у меня карт после хода (любого). */
  cards: number;
  /** Открытые очки после хода: мои и лучшего соперника. */
  vp: number;
  lead: number;
  leader: number;
  /** За меня в этот ход играл бот. */
  away?: boolean;
  /** Индексы точек выбора этого хода в play.decisions. */
  decisions?: number[];
  /** Мой план на начало основной фазы этого хода (пункты по порядку, не больше 8) и итог сравнения первого пункта с лучшим вариантом. */
  plan?: PlanUnitInfo[];
  planCode?: PlanAdviceCode;
}

export type TurningPoint =
  | { code: 'ahead'; turn: number; round: number; vp: number; top: number; by: PlayerRef } // с этого хода победитель впереди до конца
  | { code: 'lastLead'; turn: number; round: number; vp: number; top: number } // последний ход, когда я был единоличным лидером
  | { code: 'stall'; from: number; to: number; rounds: number; vp: number } // самая длинная полоса без новых очков
  | { code: 'sprint'; turn: number; round: number; by: PlayerRef; fromVp: number; toVp: number; rounds: number } // финишный рывок победителя
  | { code: 'income'; got: number; expected: number; top?: PlayerRef & { got: number; expected: number } } // карт с бросков: получил / ожидалось по точкам построек; то же у самого доходного соперника
  | { code: 'drought'; from: number; to: number; rounds: number; rolls: number } // самая длинная полоса бросков подряд без единой карты мне
  | { code: 'robbed'; times: number; stolen: number; blocked: number } // разбойника ставили на мой гекс, украли карт, недополучил карт из-под разбойника
  | { code: 'firstCity'; round?: number; oppRound?: number; by?: PlayerRef }; // мой первый город и первый город соперников

export interface PlayAccuracy {
  /** Точек выбора в мои ходы (расстановка, основная фаза, разбойник). */
  decisions: number;
  /** В скольких выбран лучший вариант (или отставание меньше 2). */
  best: number;
  /** Средний разрыв с лучшим вариантом. */
  avgGap: number;
  /** Рука восстановлена точно всю партию (не было моих сбросов без снимка). */
  handExact: boolean;
}

/** Шаг повтора партии: [ход, место игрока (seat), что, где]. r — дорога, s — поселение, c — город, x — разбойник. */
export type ReplayStep = [number, number, 'r' | 's' | 'c' | 'x', string];

export interface ReplayBoard {
  layout: 'standard' | 'extended';
  hexes: { id: string; q: number; r: number; terrain: string; number?: number }[];
  harbors: { edge: string; type: 'any' | Res }[];
  /** Где стоял разбойник до первой семёрки. */
  robber?: string;
}

export interface GamePlay {
  timeline: TimelineTurn[];
  decisions: Decision[];
  /** Доска и шаги построек/разбойника — по ним клиент собирает поле на любой момент партии. */
  board?: ReplayBoard;
  steps?: ReplayStep[];
  /** Игроки по seat (для цветов и подписей на поле). */
  seats?: PlayerRef[];
  /** Я сел на место бота посреди партии: с какого хода играл сам. Раньше за меня ходил бот. */
  joined?: { turn: number; bot: string };
}

// ───────────────────────── план хода и живой тренер ─────────────────────────

export type PlanUnitCode = 'city' | 'settlement' | 'road' | 'dev' | 'bank' | 'offer';
export type PlanStatus = 'ready' | 'short' | 'broken';
/** Почему пункт плана невозможен (те же проверки, что в планировщике). */
export type PlanReason =
  | 'roadTaken' // на ребре уже есть дорога
  | 'roadNoLink' // нет связи с моими дорогами
  | 'noRoads' // фигуры дорог кончились
  | 'spotTaken' // на перекрёстке чужая постройка
  | 'spotIllegal' // правило расстояния или нет моей дороги
  | 'noSettlements'
  | 'noCityBase' // здесь нет моего поселения
  | 'noCities'
  | 'deckEmpty';

/** Пункт плана: главный шаг вместе с дорогами к нему (как planUnits в планировщике). */
export interface PlanUnitInfo {
  code: PlanUnitCode;
  /** id перекрёстка или ребра главного шага (нет у карты развития и обменов). */
  target?: string;
  /** Сколько шагов в пункте (дороги к поселению + оно само). */
  n: number;
  status: PlanStatus;
  /** Чего не хватает (short). */
  missing?: ResCount;
  reason?: PlanReason;
}

export type PlanAdviceCode = 'planOk' | 'betterNow' | 'planWeak' | 'planBlocked';

/** Первый «строительный» пункт плана (обмены перед ним пропускаются) и его оценка. */
export interface PlannedUnit extends PlanUnitInfo {
  /** Номер пункта в плане (с нуля). */
  index: number;
  /** К поселению ведут дороги: первым шагом будет эта дорога — оценивается она. */
  first?: { code: 'road'; target: string };
  /** Оценка первого шага по тем же правилам, что у вариантов тренера. Нет — сейчас на него не хватает (даже через банк). */
  option?: DecisionOption;
  /** Дороги и поселение пункта целиком по карману прямо сейчас — связка «дорога + поселение», с лучшим не сравнивается. */
  combo?: boolean;
}

/** Что в живой оценке неточно. */
export type CoachUncertainty =
  | 'notMyTurn' // ходит другой: поле и моя рука ещё изменятся до моего хода
  | 'beforeMain' // мой ход, но основная фаза ещё не началась (бросок, сброс, разбойник)
  | 'partnerHand'; // вариант через обмен с игроком: у партнёра хватает числа карт, но состав его руки неизвестен

/** Варианты моего хода в текущем состоянии партии (та же оценка, что в разборе). */
export interface CoachResult {
  /** По убыванию оценки; пусто — партия не идёт (расстановка, конец) или меня нет за столом. */
  options: DecisionOption[];
  /** Лучший вариант, не считая бесплатных (воин); -1 — вариантов нет. */
  bestIndex: number;
  /** Индекс варианта «копить» (end). */
  endIndex: number;
  hand: ResCount;
  cards: number;
  myTurn: boolean;
  /** Сейчас моя основная фаза — варианты можно выполнять. */
  canAct: boolean;
  uncertain: CoachUncertainty[];
}

export interface PlanAdvice {
  code: PlanAdviceCode;
  /** Есть у всего, кроме planOk: missed — разрыв от 6, mistake — от 10. */
  severity?: 'missed' | 'mistake';
  planned: PlannedUnit;
  best: DecisionOption;
  /** planWeak / planOk с оценённым планом: лучший минус план; betterNow / planBlocked: лучший минус «ничего не делать». */
  gap: number;
  /** Все пункты плана по порядку. */
  units: PlanUnitInfo[];
  /** Только вживую. */
  uncertain?: CoachUncertainty[];
}
