// Файл для ИИ-чата: промпт тренера, сводная таблица и лог событий в CSV. Язык — как в игре.
// Приватность: без id и IP; я — «Я», боты под своими именами, другие люди — «Игрок 2», «Игрок 3».

import type { FinishedLike, LogLine } from './analyze';
import type { ReviewGame } from './types';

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
    prompt: `Ты сильный игрок и тренер по настольной игре про поселения на острове из гексов. Правила классические: ресурсы кирпич, дерево, шерсть, зерно, руда; поселение 1 ПО, город 2 ПО, самая длинная дорога и самое большое войско по 2 ПО, игра до 10 ПО, на семёрке ходит разбойник.

Ниже мои партии: сводная таблица и полный лог событий в CSV (я обозначен как «Я»). Колонка «ход» — номер хода в партии, один круг равен числу игроков. «Старт (точки)» — сумма точек вероятности под двумя стартовыми поселениями (6 и 8 = 5 точек, 5 и 9 = 4, 4 и 10 = 3, 3 и 11 = 2, 2 и 12 = 1), рядом — сколько давали два лучших места карты.

Сделай разбор:
1. Общая картина: почему я выигрываю и проигрываю, 3–5 главных закономерностей с цифрами из данных.
2. По каждой партии: момент, где она решилась, и что надо было сделать иначе (ход, ресурс, постройка).
3. Мой стиль: старт, развитие (дороги, поселения, города, карты развития), торговля, разбойник, сбросы на семёрке.
4. 5 конкретных правил на следующие партии, которые можно проверить по логу.
5. Что потренировать и как понять, что стало лучше.

Пиши по-русски, коротко и без общих слов. Опирайся только на данные ниже; если чего-то из лога не видно, так и скажи.`,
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
    prompt: `Сен гекстерден тұратын аралдағы қоныстар туралы үстел ойынының мықты ойыншысы және жаттықтырушысысың. Ережелер классикалық: ресурстар кірпіш, ағаш, жүн, астық, кен; қоныс 1 ұпай, қала 2 ұпай, ең ұзын жол мен ең үлкен әскер 2 ұпайдан, ойын 10 ұпайға дейін, жетіде қарақшы жүреді.

Төменде менің ойындарым: қорытынды кесте және CSV түріндегі толық оқиғалар журналы (мен «Мен» деп белгіленгенмін). «Жүріс» бағаны — ойындағы жүріс нөмірі, бір айналым ойыншылар санына тең. «Бастау (нүкте)» — екі бастапқы қоныстың астындағы ықтималдық нүктелерінің қосындысы (6 және 8 = 5, 5 және 9 = 4, 4 және 10 = 3, 3 және 11 = 2, 2 және 12 = 1), қасында картадағы ең жақсы екі орынның мәні.

Талдау жаса:
1. Жалпы көрініс: неге жеңемін және жеңілемін, деректерден сандармен 3–5 басты заңдылық.
2. Әр ойын бойынша: ойын шешілген сәт және не істеу керек еді (жүріс, ресурс, құрылыс).
3. Менің стилім: бастау, даму (жол, қоныс, қала, даму карталары), сауда, қарақшы, жетідегі тастау.
4. Журнал арқылы тексеруге болатын келесі ойындарға 5 нақты ереже.
5. Нені жаттықтыру керек және жақсарғанын қалай білемін.

Қазақша, қысқа, жалпы сөзсіз жаз. Тек төмендегі деректерге сүйен; журналдан көрінбесе, солай айт.`,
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
    prompt: `You are a strong player and coach of the board game about settling an island of hexes. Classic rules: resources brick, wood, wool, grain, ore; settlement 1 VP, city 2 VP, longest road and largest army 2 VP each, first to 10 VP wins, a 7 moves the robber.

Below are my games: a summary table and the full event log as CSV (I am "Me"). The "turn" column is the turn number; one round equals the number of players. "Start (pips)" is the sum of probability dots under my two starting settlements (6 and 8 = 5, 5 and 9 = 4, 4 and 10 = 3, 3 and 11 = 2, 2 and 12 = 1), next to what the two best spots on the map offered.

Review:
1. The big picture: why I win and lose, 3–5 key patterns with numbers from the data.
2. Each game: the moment it was decided and what I should have done instead (move, resource, build).
3. My style: setup, development (roads, settlements, cities, development cards), trading, the robber, discards on 7.
4. 5 concrete rules for my next games that can be checked in the log.
5. What to practise and how to tell it improved.

Answer in English, briefly and specifically. Use only the data below; if the log does not show something, say so.`,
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
        continue;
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
  return `# ${T.title(games.length)}

## ${T.task}
${T.prompt}

## ${T.summary}
${T.games(games.length, games.filter((g) => g.game.won).length)}

${table}

## ${T.log}
\`\`\`csv
${exportCsv(games, lang)}\`\`\`
`;
}

export function coachPrompt(lang: ExportLang): string {
  return TX[lang].prompt;
}
