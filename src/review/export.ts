// Файл для ИИ-чата: промпт тренера, сводная таблица и лог событий в CSV. Язык — как в игре.
// Приватность: без id и IP; я — «Я», боты под своими именами, другие люди — «Игрок 2», «Игрок 3».

import type { FinishedLike, LogLine } from './analyze';
import type { DecisionOption, HexInfo, Moment, PlayerRef, ResCount, ReviewGame, SpotInfo } from './types';

export type ExportLang = 'ru' | 'kz' | 'en';

const RES: Record<ExportLang, Record<string, string>> = {
  ru: { brick: 'кирпич', wood: 'дерево', sheep: 'шерсть', wheat: 'зерно', ore: 'руда' },
  kz: { brick: 'кірпіш', wood: 'ағаш', sheep: 'жүн', wheat: 'астық', ore: 'кен' },
  en: { brick: 'brick', wood: 'wood', sheep: 'wool', wheat: 'grain', ore: 'ore' },
};

const TX = {
  ru: {
    me: 'Я',
    human: 'Игрок',
    title: (n: number) => `Разбор ${n === 1 ? 'партии' : `${n} партий`} HistoricalHex`,
    task: 'Задание',
    summary: 'Сводка',
    log: 'Лог событий (CSV)',
    games: (n: number, w: number) => `Партий: ${n}, побед: ${w}.`,
    cols: ['Партия', 'Эпоха', 'Соперники', 'Итог', 'Мои ПО', 'ПО победителя', 'Кругов', 'Старт (точки / лучшие)', 'Карт получил / у лучшего соперника', 'Городов', 'Поселений', 'Дорог'],
    win: 'победа',
    place: (p: number) => `место ${p}`,
    csv: ['партия', 'ход', 'игрок', 'событие', 'детали'],
    start: 'старт',
    give: 'даёт',
    want: 'хочет',
    with: 'с',
    from: 'у',
    gave: 'отдал',
    got: 'получил',
    cards: 'карт',
    order: 'порядок',
    prompt: `Ты сильный игрок и тренер по стратегическим настольным играм на гексах. HistoricalHex — самостоятельная игра этого жанра: если знаешь похожие настолки про заселение острова, правила в целом совпадают, но сверяйся с правилами ниже — они взяты прямо из движка игры.

ПРАВИЛА HISTORICALHEX:
- Поле: 19 гексов (3–4 игрока) или 30 (5–6), на каждом число 2–12, пустыня без числа. Ресурсы: кирпич (холмы), дерево (лес), шерсть (пастбище), зерно (поле), руда (горы). В банке по 19 карт каждого ресурса (24 для 5–6 игроков).
- Старт: два поселения и две дороги; за второе поселение сразу даются ресурсы соседних гексов.
- Бросок: гекс с выпавшим числом даёт 1 карту каждому поселению рядом и 2 — каждому городу. Кубики по умолчанию — настоящая случайность (random.org); в режиме «сбалансированные» это колода из всех 36 бросков, и у одного игрока не бывает двух семёрок подряд.
- Семёрка: у кого больше 7 карт, сбрасывает половину (с округлением вниз). Бросивший переносит захватчиков (разбойника) на гекс — он перестаёт давать ресурсы — и забирает случайную карту у игрока рядом.
- Стоимость: дорога — кирпич + дерево; поселение — кирпич + дерево + шерсть + зерно; город — 3 руды + 2 зерна (из своего поселения); карта развития — руда + шерсть + зерно. Фишек: 15 дорог, 5 поселений, 4 города.
- Поселения не ближе двух рёбер друг к другу и только у своей дороги (кроме старта).
- Торговля: с игроками — любой обмен; с банком 4:1; в гавани 3:1 (любой ресурс) или 2:1 (свой ресурс гавани).
- Карты развития (25): 14 воинов (рыцарь — переносит захватчиков и крадёт карту), 5 победных очков, 2 «строительство дорог», 2 «изобретение» (2 любых ресурса), 2 «монополия». Одна карта за ход и не в ход покупки; очко победы считается сразу.
- Очки: поселение 1, город 2, самая длинная дорога (от 5 подряд) 2, самое большое войско (от 3 воинов) 2, карта очка 1. Победа — 10 ПО (по умолчанию, цель можно поменять в настройках) на своём ходу.
- События лога названы по-английски: built (road/settlement/city), diceRolled, gained (мои карты с броска), stole, robberMoved, bankTrade, tradeOffered/tradeCompleted, devCardBought/devCardPlayed (knight = воин), discarded, longestRoad, largestArmy, gameWon.

Ниже мои партии: сводная таблица и полный лог событий в CSV (я — «Я»). «Ход» — номер хода, один круг равен числу игроков. «Старт» — сумма точек под двумя стартовыми поселениями (6 и 8 = 5, 5 и 9 = 4, 4 и 10 = 3, 3 и 11 = 2, 2 и 12 = 1) и сколько давали два лучших места карты. Если в логе есть playerLeft за «Я», дальше за меня ходил бот — такие партии отмечай отдельно и не делай по ним выводов о моей игре.

ФОРМАТ — ГЛАВНОЕ:
- Ответ — инфографика, а не полотно текста. Сначала визуал, потом пара слов.
- Используй всё, что умеешь показывать: карточки с крупными цифрами, горизонтальные бар-чарты, сравнительные таблицы, цветовые метки (зелёный — хорошо, жёлтый — так себе, красный — плохо). Если умеешь строить графики или делать интерактивную страницу (артефакт, canvas, дашборд) — сделай.
- Оформление в стиле игры HistoricalHex: фон тёмно-синий #07131d, карточки #121a24, текст кремовый #f6f3ec, акцент и победы — золотой #f2b544, проблемы — терракотовый #d94841, хорошо — зелёный #58b46b. Шрифты: заголовки Unbounded, текст Manrope (Google Fonts). Логотип игры вверху: https://bekzaty.abmco.kz/catan/icons/icon-512.png
- Никаких цветных полосок и цветных обводок у карточек (ни сверху, ни сбоку). Цвет — только у цифр, точек-меток и столбиков графиков; карточки — ровный фон без рамок.
- На каждый пункт не больше двух коротких предложений. Без вступлений, без общих слов, без «важно отметить». Только цифры из данных и конкретные действия.

СТРУКТУРА:
1. Вывод в одну строку: главная причина поражений.
2. Карточки ключевых цифр: партий, % побед (отдельно против hard), средний старт против лучших мест, мой доход в % от лучшего соперника, городов за партию.
3. Графики:
   - старт по партиям (мой против лучшего на карте), победы выделить;
   - доход по партиям: я против лучшего соперника;
   - победы против поражений: города, поселения, дороги, доход, старт — одной таблицей;
   - распределение мест (1/2/3).
4. Пять закономерностей: у каждой заголовок, одна цифра или мини-график и одна строка «что делать».
5. Три–пять самых показательных партий (не все): номер, ключевой ход, что надо было сделать — одной строкой каждая.
6. Пять правил на следующие партии — таблица: правило | как проверить по логу | цель.
7. План тренировки — таблица: метрика | сейчас | цель.

Пиши по-русски. Опирайся только на данные ниже; если чего-то из лога не видно, скажи одной строкой.`,
  },
  kz: {
    me: 'Мен',
    human: 'Ойыншы',
    title: (n: number) => `HistoricalHex: ${n} ойынды талдау`,
    task: 'Тапсырма',
    summary: 'Қорытынды',
    log: 'Оқиғалар журналы (CSV)',
    games: (n: number, w: number) => `Ойын: ${n}, жеңіс: ${w}.`,
    cols: ['Ойын', 'Дәуір', 'Қарсыластар', 'Нәтиже', 'Менің ұпайым', 'Жеңімпаз ұпайы', 'Айналым', 'Бастау (нүкте / ең жақсы)', 'Алған карта / ең мықты қарсылас', 'Қала', 'Қоныс', 'Жол'],
    win: 'жеңіс',
    place: (p: number) => `${p}-орын`,
    csv: ['ойын', 'жүріс', 'ойыншы', 'оқиға', 'толығырақ'],
    start: 'бастау',
    give: 'береді',
    want: 'қалайды',
    with: 'кіммен',
    from: 'кімнен',
    gave: 'берді',
    got: 'алды',
    cards: 'карта',
    order: 'кезек',
    prompt: `Сен гекстегі стратегиялық үстел ойындарының мықты ойыншысы және жаттықтырушысысың. HistoricalHex — осы жанрдың өзіндік ойыны: аралды игеру туралы ұқсас үстел ойындарын білсең, ережелер жалпы сәйкес келеді, бірақ төмендегі ережелерге сүйен — олар ойынның қозғалтқышынан алынған.

HISTORICALHEX ЕРЕЖЕЛЕРІ:
- Алаң: 19 гекс (3–4 ойыншы) немесе 30 (5–6), әрқайсысында 2–12 сан, шөлде сан жоқ. Ресурстар: кірпіш (төбелер), ағаш (орман), жүн (жайылым), астық (егістік), кен (таулар). Банкте әр ресурстан 19 карта (5–6 ойыншыға 24).
- Бастау: екі қоныс және екі жол; екінші қоныс үшін көрші гекстердің ресурстары бірден беріледі.
- Лақтыру: түскен саны бар гекс жанындағы әр қонысқа 1 карта, әр қалаға 2 карта береді. Сүйектер әдепкіде — нағыз кездейсоқтық (random.org); «теңгерілген» режимде бұл 36 лақтырыстың колодасы, бір ойыншыға қатарынан екі жеті түспейді.
- Жеті: 7-ден көп картасы барлар жартысын тастайды (төмен қарай дөңгелектеп). Лақтырған басқыншыларды (қарақшыны) гекске ауыстырады — гекс ресурс бермейді — және жанындағы ойыншыдан кездейсоқ карта алады.
- Бағасы: жол — кірпіш + ағаш; қоныс — кірпіш + ағаш + жүн + астық; қала — 3 кен + 2 астық (өз қонысынан); даму картасы — кен + жүн + астық. Фишкалар: 15 жол, 5 қоныс, 4 қала.
- Қоныстар бір-бірінен екі қырдан жақын емес және тек өз жолының жанында (бастаудан басқа).
- Сауда: ойыншылармен — кез келген айырбас; банкпен 4:1; айлақта 3:1 (кез келген ресурс) немесе 2:1 (айлақтың өз ресурсы).
- Даму карталары (25): 14 жауынгер (рыцарь — басқыншыларды ауыстырып, карта ұрлайды), 5 жеңіс ұпайы, 2 «жол салу», 2 «өнертабыс» (кез келген 2 ресурс), 2 «монополия». Бір жүрісте бір карта және сатып алған жүрісте емес; жеңіс ұпайы бірден есептеледі.
- Ұпайлар: қоныс 1, қала 2, ең ұзын жол (қатарынан 5-тен) 2, ең үлкен әскер (3 жауынгерден) 2, ұпай картасы 1. Жеңіс — өз жүрісіңде 10 ұпай (әдепкіде, баптауда өзгертуге болады).
- Журнал оқиғалары ағылшынша аталады: built (road/settlement/city), diceRolled, gained (лақтырыстан менің карталарым), stole, robberMoved, bankTrade, tradeOffered/tradeCompleted, devCardBought/devCardPlayed (knight = жауынгер), discarded, longestRoad, largestArmy, gameWon.

Төменде менің ойындарым: қорытынды кесте және CSV түріндегі толық оқиғалар журналы (мен — «Мен»). «Жүріс» — жүріс нөмірі, бір айналым ойыншылар санына тең. «Бастау» — екі бастапқы қоныстың астындағы нүктелер қосындысы (6 және 8 = 5, 5 және 9 = 4, 4 және 10 = 3, 3 және 11 = 2, 2 және 12 = 1) және картадағы ең жақсы екі орынның мәні. Журналда «Мен» үшін playerLeft болса, одан кейін мен үшін бот жүрді — мұндай ойындарды бөлек белгіле, олар бойынша менің ойыным туралы қорытынды жасама.

ФОРМАТ — ЕҢ МАҢЫЗДЫСЫ:
- Жауап — ұзын мәтін емес, инфографика. Алдымен визуал, сосын бір-екі сөз.
- Көрсете алатыныңның бәрін қолдан: ірі сандары бар карточкалар, көлденең бар-диаграммалар, салыстыру кестелері, түсті белгілер (жасыл — жақсы, сары — орташа, қызыл — нашар). График сала алсаң немесе интерактивті бет (артефакт, canvas, дашборд) жасай алсаң — жаса.
- HistoricalHex ойынының стилінде безендір: фон қою көк #07131d, карточкалар #121a24, мәтін кремді #f6f3ec, акцент пен жеңістер — алтын #f2b544, проблемалар — терракота #d94841, жақсы — жасыл #58b46b. Қаріптер: тақырыптар Unbounded, мәтін Manrope (Google Fonts). Ойын логотипі жоғарыда: https://bekzaty.abmco.kz/catan/icons/icon-512.png
- Карточкаларда түсті жолақ пен түсті жиек болмасын (жоғарыда да, бүйірде де). Түс тек сандарда, белгі-нүктелерде және график бағандарында; карточкалар — жиексіз біркелкі фон.
- Әр тармаққа екі қысқа сөйлемнен артық емес. Кіріспесіз, жалпы сөзсіз. Тек деректердегі сандар мен нақты әрекеттер.

ҚҰРЫЛЫМЫ:
1. Бір жолдағы қорытынды: жеңілістің басты себебі.
2. Негізгі сандардың карточкалары: ойын саны, жеңіс % (hard-қа қарсы бөлек), орташа бастау мен ең жақсы орындар, менің табысым ең мықты қарсыласқа қатысты %, бір ойындағы қала саны.
3. Графиктер:
   - ойындар бойынша бастау (менікі мен картадағы ең жақсысы), жеңістерді бөліп көрсет;
   - ойындар бойынша табыс: мен және ең мықты қарсылас;
   - жеңістер мен жеңілістер: қала, қоныс, жол, табыс, бастау — бір кестеде;
   - орындардың бөлінуі (1/2/3).
4. Бес заңдылық: әрқайсысына тақырып, бір сан немесе шағын график және «не істеу керек» деген бір жол.
5. Ең көрнекі үш–бес ойын (бәрі емес): нөмірі, шешуші жүріс, не істеу керек еді — әрқайсысы бір жол.
6. Келесі ойындарға бес ереже — кесте: ереже | журнал арқылы қалай тексеру | мақсат.
7. Жаттығу жоспары — кесте: көрсеткіш | қазір | мақсат.

Қазақша жаз. Тек төмендегі деректерге сүйен; журналдан көрінбесе, бір жолмен айт.`,
  },
  en: {
    me: 'Me',
    human: 'Player',
    title: (n: number) => `HistoricalHex review: ${n} ${n === 1 ? 'game' : 'games'}`,
    task: 'Task',
    summary: 'Summary',
    log: 'Event log (CSV)',
    games: (n: number, w: number) => `Games: ${n}, wins: ${w}.`,
    cols: ['Game', 'Era', 'Opponents', 'Result', 'My VP', 'Winner VP', 'Rounds', 'Start (pips / best)', 'Cards gained / top opponent', 'Cities', 'Settlements', 'Roads'],
    win: 'win',
    place: (p: number) => `place ${p}`,
    csv: ['game', 'turn', 'player', 'event', 'details'],
    start: 'setup',
    give: 'gives',
    want: 'wants',
    with: 'with',
    from: 'from',
    gave: 'gave',
    got: 'got',
    cards: 'cards',
    order: 'order',
    prompt: `You are a strong player and coach of hex-based strategy board games. HistoricalHex is a standalone game in this genre: if you know similar island-settling board games, the rules broadly match, but check against the rules below, taken straight from the game engine.

HISTORICALHEX RULES:
- Board: 19 hexes (3–4 players) or 30 (5–6), each with a number 2–12, the desert has none. Resources: brick (hills), wood (forest), wool (pasture), grain (fields), ore (mountains). The bank holds 19 cards of each (24 for 5–6 players).
- Setup: two settlements and two roads; the second settlement immediately yields its neighbouring hexes.
- Rolls: a hex with the rolled number gives 1 card per adjacent settlement and 2 per city. Dice are truly random by default (random.org); in "balanced" mode they are a deck of all 36 rolls and one player never rolls two sevens in a row.
- Seven: anyone with more than 7 cards discards half (rounded down). The roller moves the raiders (robber) to a hex, which then produces nothing, and steals a random card from a player there.
- Costs: road brick + wood; settlement brick + wood + wool + grain; city 3 ore + 2 grain (upgrades a settlement); development card ore + wool + grain. Pieces: 15 roads, 5 settlements, 4 cities.
- Settlements at least two edges apart and only on your own road (except in setup).
- Trade: any deal with players; bank 4:1; harbors 3:1 (any) or 2:1 (the harbor's resource).
- Development cards (25): 14 warriors (knight: moves the raiders and steals a card), 5 victory points, 2 road building, 2 year of plenty (any 2 resources), 2 monopoly. One per turn and not on the turn bought; a victory point counts at once.
- Points: settlement 1, city 2, longest road (5+ in a row) 2, largest army (3+ warriors) 2, VP card 1. Win with 10 VP (the default; the target can be changed in settings) on your own turn.
- Log events are named in English: built (road/settlement/city), diceRolled, gained (my cards from a roll), stole, robberMoved, bankTrade, tradeOffered/tradeCompleted, devCardBought/devCardPlayed (knight = warrior), discarded, longestRoad, largestArmy, gameWon.

Below are my games: a summary table and the full event log as CSV (I am "Me"). "Turn" is the turn number; one round equals the number of players. "Start" is the sum of probability dots under my two starting settlements (6 and 8 = 5, 5 and 9 = 4, 4 and 10 = 3, 3 and 11 = 2, 2 and 12 = 1) next to what the two best spots on the map offered. If the log has playerLeft for "Me", a bot played for me after that: mark those games separately and draw no conclusions about my play from them.

FORMAT FIRST:
- The answer is an infographic, not a wall of text. Visuals first, then a few words.
- Use everything you can render: cards with big numbers, horizontal bar charts, comparison tables, colour tags (green good, yellow so-so, red bad). If you can draw charts or build an interactive page (artifact, canvas, dashboard), do it.
- Style it like the HistoricalHex game: background deep navy #07131d, cards #121a24, text cream #f6f3ec, accent and wins gold #f2b544, problems terracotta #d94841, good green #58b46b. Fonts: Unbounded for headings, Manrope for text (Google Fonts). The game logo at the top: https://bekzaty.abmco.kz/catan/icons/icon-512.png
- No coloured stripes or coloured borders on cards (not on top, not on the side). Colour only on numbers, dot tags and chart bars; cards are a flat fill without outlines.
- At most two short sentences per point. No intros, no filler. Only numbers from the data and concrete actions.

STRUCTURE:
1. One-line verdict: the main reason I lose.
2. Key number cards: games, win % (separately vs hard), average start vs best spots, my income as % of the top opponent, cities per game.
3. Charts:
   - start per game (mine vs the best on the map), wins highlighted;
   - income per game: me vs the top opponent;
   - wins vs losses: cities, settlements, roads, income, start in one table;
   - finishing places (1st/2nd/3rd).
4. Five patterns: each with a title, one number or mini chart and one "what to do" line.
5. Three to five most telling games (not all): number, the key turn, what to do instead, one line each.
6. Five rules for my next games as a table: rule | how to check it in the log | target.
7. Training plan as a table: metric | now | target.

Answer in English. Use only the data below; if the log does not show something, say so in one line.`,
  },
};

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csvRow = (r: (string | number)[]) => r.map(csvCell).join(',');

export interface ExportGame {
  game: ReviewGame;
  finished: FinishedLike;
  seg: LogLine[];
  me: Set<string>;
}

function stamp(t: number, lang: ExportLang): string {
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : lang === 'kz' ? 'kk-KZ' : 'ru-RU', { timeZone: 'Asia/Almaty', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(t));
}

function namer(x: ExportGame, lang: ExportLang) {
  const T = TX[lang];
  const names = new Map<string, string>();
  let k = 2;
  for (const p of x.finished.players) {
    if (x.me.has(p.pid)) names.set(p.pid, T.me);
    else if (p.bot) names.set(p.pid, p.name);
    else names.set(p.pid, `${T.human} ${k++}`);
  }
  return (pid: unknown) => names.get(String(pid)) ?? '';
}

function logRows(x: ExportGame, lang: ExportLang): (string | number)[][] {
  const T = TX[lang];
  const R = RES[lang];
  const nm = namer(x, lang);
  const mine = (pid: unknown) => x.me.has(String(pid));
  const rs = (c: unknown) =>
    Object.entries((c as Record<string, number>) ?? {})
      .filter(([, v]) => v)
      .map(([k, v]) => `${v}×${R[k] ?? k}`)
      .join(' ');
  const gid = `${stamp(x.finished.finishedAt, lang)} #${x.finished.id.split('-')[0]}`;
  const rows: (string | number)[][] = [];
  let turn = 0;
  for (const e of x.seg) {
    let who: unknown = e.player;
    let det = '';
    let type = e.type;
    switch (e.type) {
      case 'turnStarted':
        turn = e.turn as number;
        continue;
      case 'tradeResponded':
      case 'tradeCancelled':
      case 'mustDiscard':
      case 'setupResources':
      case 'board':
      case 'snap': // снимок рук всех игроков — только для серверного разбора, в файл не идёт
        continue;
      case 'plan': {
        // Планы приватны: в выгрузку идёт только мой
        if (!mine(e.player)) continue;
        const steps = Array.isArray(e.steps) ? (e.steps as { kind?: unknown; at?: unknown; give?: unknown; receive?: unknown; want?: unknown }[]) : [];
        det =
          steps
            .map((s) =>
              s.kind === 'bank'
                ? `bank ${R[String(s.give)] ?? '?'}→${R[String(s.receive)] ?? '?'}`
                : s.kind === 'offer'
                  ? `offer ${rs(s.give)}→${rs(s.want)}`
                  : `${String(s.kind)}${typeof s.at === 'string' ? ` ${s.at}` : ''}`,
            )
            .join(' > ') || '—';
        break;
      }
      case 'gameStarted':
        who = '';
        det = `${T.order}: ${((e.order as string[]) ?? []).map(nm).join(', ')}`;
        break;
      case 'diceRolled':
        det = String(e.total);
        break;
      case 'produced': {
        const mineGain = Object.entries((e.gains as Record<string, unknown>) ?? {}).find(([p]) => mine(p));
        if (!mineGain) continue;
        who = mineGain[0];
        type = 'gained';
        det = rs(mineGain[1]);
        break;
      }
      case 'built':
        det = `${e.kind}${e.free ? ` (${T.start})` : ''}`;
        break;
      case 'stole':
        who = e.thief;
        // Чужие руки не раскрываем: что именно украли, видно только в моих кражах
        det = `${T.from} ${nm(e.victim)}: ${mine(e.thief) || mine(e.victim) ? R[String(e.resource)] ?? '?' : '?'}`;
        break;
      case 'robberMoved':
        det = String(e.hex);
        break;
      case 'bankTradeUndone':
      case 'bankTrade':
        det = `${e.giveCount} ${R[String(e.give)]} → ${e.receiveCount} ${R[String(e.receive)]}`;
        break;
      case 'tradeOffered':
        det = `${T.give} ${rs(e.give)}, ${T.want} ${rs(e.want)}`;
        break;
      case 'tradeCompleted':
        who = e.from;
        det = `${T.with} ${nm(e.to)}: ${T.gave} ${rs(e.give)}, ${T.got} ${rs(e.want)}`;
        break;
      case 'devCardPlayed':
        det = String(e.card);
        break;
      case 'discarded':
        det = `${e.count} ${T.cards}`;
        break;
      case 'monopoly':
        det = `${R[String(e.resource)]} ×${e.total}`;
        break;
      case 'yearOfPlenty':
        det = ((e.resources as string[]) ?? []).map((r) => R[r] ?? r).join(' ');
        break;
      case 'longestRoad':
      case 'largestArmy':
        det = String(e.length ?? e.knights ?? '');
        break;
      case 'gameWon':
        det = `${e.points}`;
        break;
    }
    rows.push([gid, turn, who ? nm(who) : '', type, det]);
  }
  return rows;
}

/** Заголовок и пояснение раздела «Ключевые моменты» (вне промпта тренера). */
const MOMENTS_TX: Record<ExportLang, { head: string; note: string; cols: string[] }> = {
  ru: {
    head: 'Ключевые моменты (CSV)',
    note: 'Автоматический разбор по ходам: mistake — ошибка, missed — упущено, good — удачно. «оценка» — условные очки варианта (10 = одно победное очко, плюс доход в точках, минус риск сброса); «разрыв» — насколько лучший вариант сильнее выбранного. Моя рука восстановлена по логу.',
    cols: ['партия', 'ход', 'оценка', 'момент', 'детали'],
  },
  kz: {
    head: 'Негізгі сәттер (CSV)',
    note: 'Жүрістер бойынша автоматты талдау: mistake — қате, missed — жіберіп алынған, good — сәтті. «Баға» — нұсқаның шартты ұпайы (10 = бір жеңіс ұпайы, оған қоса нүктелермен табыс, тастау қаупі шегеріледі); «айырма» — ең жақсы нұсқа таңдалғаннан қаншалықты күшті. Менің қолым журнал бойынша қалпына келтірілген.',
    cols: ['партия', 'жүріс', 'баға', 'сәт', 'мәлімет'],
  },
  en: {
    head: 'Key moments (CSV)',
    note: 'Automatic move-by-move review: mistake, missed, good. "score" is the option value in points (10 = one victory point, plus income in pips, minus discard risk); "gap" is how much stronger the best option was than the chosen one. My hand is reconstructed from the log.',
    cols: ['game', 'turn', 'severity', 'moment', 'details'],
  },
};

function momentRows(x: ExportGame, lang: ExportLang): (string | number)[][] {
  const R = RES[lang];
  const nm = namer(x, lang);
  const who = (p: PlayerRef | undefined) => (p ? `${nm(x.finished.players[p.seat]?.pid)}${p.vp !== undefined ? ` ${p.vp}vp` : ''}${p.cards !== undefined ? ` ${p.cards}c` : ''}` : '');
  const rs = (c: ResCount | undefined) =>
    Object.entries(c ?? {})
      .filter(([, v]) => v)
      .map(([k, v]) => `${v}×${R[k] ?? k}`)
      .join(' ') || '0';
  const hex = (h: HexInfo) => (h.res ? `${R[h.res]} ${h.number}` : 'desert');
  const spot = (s: SpotInfo) => `[${s.hexes.map(hex).join(', ')}${s.harbor ? `; harbor ${s.harbor === 'any' ? '3:1' : R[s.harbor]}` : ''}] ${s.pips} pips`;
  const opt = (o: DecisionOption) => {
    let t: string = o.code;
    if (o.spot) t += ` ${spot(o.spot)}`;
    if (o.hex) t += ` ${hex(o.hex)}${o.owners?.length ? ` (${o.owners.map(who).join(', ')})` : ''}${o.victim ? ` steal from ${who(o.victim)}` : ''}`;
    if (o.bank?.length) t += ` via bank ${o.bank.map((b) => `${b.giveCount}×${R[b.give]}→${R[b.receive]}`).join(', ')}`;
    return `${t} {score ${o.score}: ${o.why.map((w) => `${w.k}${w.v >= 0 ? '+' : ''}${w.v}`).join(' ')}}`;
  };
  const det = (m: Moment): string => {
    switch (m.kind) {
      case 'setup':
        return `start settlement ${m.n}: chose ${opt(m.chosen)}; best free ${opt(m.best)}; gap ${m.gap}${m.lacks?.length ? `; no ${m.lacks.map((r) => R[r]).join(', ')} at start` : ''}`;
      case 'option':
        return `hand ${rs(m.hand)}${m.handExact ? '' : ' (at least)'}; chose ${opt(m.chosen)}; better ${opt(m.best)}; gap ${m.gap}${m.repeat > 1 ? `; repeated ${m.repeat} turns` : ''}${m.doneTurn ? `; done on turn ${m.doneTurn}` : '; never done'}`;
      case 'goodOption':
        return `hand ${rs(m.hand)}; ${opt(m.chosen)}`;
      case 'robber':
        return `${m.reason} (${m.by}): chose ${opt(m.chosen)}; best ${opt(m.best)}; gap ${m.gap}${m.leader ? `; leader ${who(m.leader)}` : ''}`;
      case 'knightHeld':
        return `${m.reason}: knight in hand, not played on turns ${m.from}-${m.to}${m.hex ? `; robber on my ${hex(m.hex)} (${m.pips} pips)` : ''}${m.playedTurn ? `; played on turn ${m.playedTurn}` : ''}`;
      case 'discard':
        return `ended turn with ${m.cards} cards, 7 on turn ${m.sevenTurn}, discarded ${m.lost}${m.could ? `; could ${opt(m.could)}` : ''}`;
      case 'monopoly':
        return `${R[m.resource]} ×${m.total}`;
      case 'fedLeader':
        return `trade with ${who(m.partner)} (me ${m.myVp}vp): gave ${rs(m.gave)}, got ${rs(m.got)}`;
      case 'roadSpree':
        return `${m.roads} paid roads on turns ${m.from}-${m.to}, no settlement, no longest road${m.hadSpot ? '; a settlement spot was already open' : ''}`;
      case 'plan': {
        const p = m.planned;
        const what = `${p.code}${p.option?.spot ? ` ${spot(p.option.spot)}` : ''}${p.n > 1 ? ` (+${p.n - 1} roads)` : ''}${p.status === 'broken' ? ` [blocked: ${p.reason}]` : p.missing ? ` [missing ${rs(p.missing)}]` : ''}${p.option ? ` {score ${p.option.score}}` : ''}`;
        return `${m.code}: hand ${rs(m.hand)}${m.handExact ? '' : ' (at least)'}; planned ${what}; best ${opt(m.best)}; gap ${m.gap}; ${m.followed ? 'followed the plan' : 'did not follow the plan'}${m.repeat > 1 ? `; repeated ${m.repeat} turns` : ''}`;
      }
      case 'award':
        return `${m.award} ${m.gained ? 'gained' : `lost${m.by ? ` to ${who(m.by)}` : ''}`} (${m.size})`;
    }
  };
  const gid = `${stamp(x.finished.finishedAt, lang)} #${x.finished.id.split('-')[0]}`;
  return (x.game.moments ?? []).map((m) => [gid, m.turn, m.severity, m.kind, det(m)]);
}

export function exportCsv(games: ExportGame[], lang: ExportLang): string {
  return [csvRow(TX[lang].csv), ...games.flatMap((g) => logRows(g, lang).map(csvRow))].join('\n') + '\n';
}

export function exportMd(games: ExportGame[], lang: ExportLang, eraName: (id: string) => string): string {
  const T = TX[lang];
  const table = [
    `| ${T.cols.join(' | ')} |`,
    `|${T.cols.map(() => '---').join('|')}|`,
    ...games.map(({ game: g, finished }) => {
      const opp = g.opponents.map((o) => (o.bot ? `${o.name} (${o.bot})` : T.human)).join(', ');
      const start = g.setupPips !== undefined ? `${g.setupPips} / ${g.bestPips}` : '—';
      return `| ${stamp(finished.finishedAt, lang)} #${finished.id.split('-')[0]} | ${eraName(g.era)} | ${opp} | ${g.won ? T.win : T.place(g.place)} | ${g.vp} | ${g.top} | ${g.rounds} | ${start} | ${g.prod} / ${g.topProd} | ${g.city} | ${g.sett} | ${g.road} |`;
    }),
  ].join('\n');
  const M = MOMENTS_TX[lang];
  const rows = games.flatMap((g) => momentRows(g, lang));
  const moments = rows.length ? `## ${M.head}\n${M.note}\n\n\`\`\`csv\n${[csvRow(M.cols), ...rows.map(csvRow)].join('\n')}\n\`\`\`\n\n` : '';
  return `# ${T.title(games.length)}

## ${T.task}
${T.prompt}

## ${T.summary}
${T.games(games.length, games.filter((g) => g.game.won).length)}

${table}

${moments}## ${T.log}
\`\`\`csv
${exportCsv(games, lang)}\`\`\`
`;
}

export function coachPrompt(lang: ExportLang): string {
  return TX[lang].prompt;
}
