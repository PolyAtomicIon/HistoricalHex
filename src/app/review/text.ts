// Разбор партий: тексты простыми словами на трёх языках. Цифр — минимум: картинка и одна мысль.

import { L, en } from '../../i18n/l';
import { getLang } from '../learn/lang';
import type { ReviewGame, ReviewSummary, StrengthCode, TipCode, TurningPoint, WhyCode } from '../../review/types';

export interface TipText {
  title: string;
  text: string;
  /** Правило для чек-листа «Перед следующей партией». */
  rule: string;
}

export function tipText(c: TipCode, s?: ReviewSummary): TipText {
  switch (c) {
    case 'start':
      return {
        title: L('Садись на жирные числа', 'Майлы сандарға отыр', 'Settle on rich numbers'),
        text: L(
          'Первые два дома решают половину партии. Ставь их рядом с 6, 8, 5 и 9: чем больше точек под числом, тем чаще оно выпадает. Твои старты заметно беднее лучших мест на карте.',
          'Алғашқы екі үй ойынның жартысын шешеді. Оларды 6, 8, 5 және 9 жанына қой: сан астында нүкте көп болса, ол жиі түседі. Сенің бастауың картадағы ең жақсы орындардан әлдеқайда кедей.',
          'Your first two houses decide half the game. Put them next to 6, 8, 5 and 9: the more dots under a number, the more often it rolls. Your starts are clearly poorer than the best spots on the map.',
        ),
        rule: L('Два первых дома у чисел 5, 6, 8, 9', 'Алғашқы екі үй 5, 6, 8, 9 сандарының жанында', 'First two houses next to 5, 6, 8, 9'),
      };
    case 'city':
      return {
        title: L('Сначала город, потом дорога', 'Алдымен қала, сосын жол', 'City first, road later'),
        text:
          s && s.winCities !== undefined && s.winCities >= 1.5
            ? L(
                'Когда ты выигрываешь, у тебя по два города. Когда проигрываешь, часто нет ни одного. Город удваивает доход и даёт очко без новых дорог. Руду и зерно бери уже на старте.',
                'Жеңгенде сенде екі қаладан болады. Жеңілгенде көбіне бірде-бір қала жоқ. Қала табысты екі есе арттырады және жаңа жолсыз ұпай береді. Кен мен астықты бастаудан ал.',
                'When you win, you have two cities. When you lose, often none. A city doubles income and gives a point without new roads. Take ore and grain from the start.',
              )
            : L(
                'Город удваивает доход с гексов и даёт очко без новых дорог. В твоих партиях города появляются поздно или не появляются вовсе. Руду и зерно бери уже на старте.',
                'Қала гекстерден табысты екі есе арттырады және жаңа жолсыз ұпай береді. Сенің ойындарыңда қала кеш салынады немесе мүлде жоқ. Кен мен астықты бастаудан ал.',
                'A city doubles hex income and gives a point without new roads. In your games cities come late or not at all. Take ore and grain from the start.',
              ),
        rule: L('Руда и зерно рядом с домами, первый город раньше пятой дороги', 'Үй жанында кен мен астық, бірінші қала бесінші жолдан бұрын', 'Ore and grain by your houses, first city before your fifth road'),
      };
    case 'roads':
      return {
        title: L('Дорога ведёт к дому', 'Жол үйге апарады', 'Roads lead to houses'),
        text: L(
          'Ты строишь много дорог, а новых домов мало. Дорога нужна, чтобы дойти до свободного места, а не ради длины. Две дороги — и ставь поселение.',
          'Сен жолды көп саласың, ал жаңа үй аз. Жол бос орынға жету үшін керек, ұзындық үшін емес. Екі жол — сосын қоныс қой.',
          'You build lots of roads but few new houses. A road is there to reach a free spot, not for length. Two roads, then a settlement.',
        ),
        rule: L('Не больше двух дорог на новый дом', 'Жаңа үйге екі жолдан артық емес', 'No more than two roads per new house'),
      };
    case 'trade':
      return {
        title: L('Меньше уговоров, больше гаваней', 'Аз көндір, айлақты көп пайдалан', 'Fewer pleas, more harbors'),
        text: L(
          'Боты отказывают в трёх обменах из четырёх. Сделай одно предложение за ход, а если не согласились, меняйся в гавани.',
          'Боттар төрт айырбастың үшеуінен бас тартады. Бір жүрісте бір ұсыныс жаса, келіспесе — айлақта алмас.',
          'Bots turn down three trades out of four. Make one offer per turn, and if they refuse, trade at a harbor.',
        ),
        rule: L('Одно предложение обмена за ход', 'Бір жүрісте бір айырбас ұсынысы', 'One trade offer per turn'),
      };
    case 'discard':
      return {
        title: L('Не копи больше семи карт', 'Жетіден көп карта жинама', "Don't hold more than seven cards"),
        text: L(
          'На семёрке ты часто сбрасываешь половину руки. Трать карты до чужого броска: дорога, обмен или карта развития лучше сгоревших ресурсов.',
          'Жетіде сен жиі қолыңның жартысын тастайсың. Карталарды басқаның лақтыруына дейін жұмса: жол, айырбас не даму картасы күйген ресурстан жақсы.',
          'On a seven you often lose half your hand. Spend before others roll: a road, a trade or a development card beats burned resources.',
        ),
        rule: L('К концу хода на руке не больше семи карт', 'Жүріс соңында қолда жетіден көп карта жоқ', 'End your turn with seven cards or fewer'),
      };
    case 'robber':
      return {
        title: L('Тебя часто грабят', 'Сені жиі тонайды', 'You get robbed a lot'),
        text: L(
          'Разбойник часто встаёт на твои гексы. Держи рыцаря в запасе и прогоняй его сразу, а дома ставь на разные числа, чтобы один гекс не держал весь доход.',
          'Қарақшы сенің гекстеріңе жиі тұрады. Рыцарьды қорда ұста да, оны бірден қу, үйлерді әртүрлі сандарға қой.',
          'The robber often lands on your hexes. Keep a knight in reserve and chase him off at once, and spread your houses over different numbers.',
        ),
        rule: L('Рыцарь в запасе против разбойника', 'Қарақшыға қарсы қорда рыцарь', 'Keep a knight against the robber'),
      };
    case 'army':
      return {
        title: L('Карты развития — в войско', 'Даму карталары — әскерге', 'Turn dev cards into an army'),
        text: L(
          'Ты покупаешь карты развития, но самое большое войско почти не берёшь. Три сыгранных рыцаря дают два очка — это как целый город.',
          'Сен даму карталарын сатып аласың, бірақ ең үлкен әскерді сирек аласың. Үш ойналған рыцарь екі ұпай береді — бұл бүтін қаладай.',
          'You buy development cards but rarely take the largest army. Three knights played give two points, as much as a city.',
        ),
        rule: L('Рыцарей играть, а не держать', 'Рыцарьды ұстамай, ойна', 'Play knights, don’t hoard them'),
      };
    default:
      if (s && s.full < 2)
        return {
          title: L('Сыграй ещё пару партий', 'Тағы бірнеше ойын ойна', 'Play a couple more games'),
          text: L(
            'Подробных записей пока мало, а по одному итогу совет не дашь. Каждая новая партия записывается целиком — после двух-трёх игр здесь появятся советы.',
            'Толық жазба әзірге аз, тек нәтиже бойынша кеңес беру қиын. Әр жаңа ойын толық жазылады — екі-үш ойыннан кейін мұнда кеңестер шығады.',
            'There are few detailed records yet, and a result alone is not enough for advice. Every new game is recorded in full; tips appear here after two or three games.',
          ),
          rule: L('Сыграть пару партий', 'Бірнеше ойын ойнау', 'Play a couple of games'),
        };
      return {
        title: L('Так держать', 'Осылай жалғастыр', 'Keep it up'),
        text: L('Явных ошибок не видно. Играй дальше и пробуй сильных ботов.', 'Анық қате жоқ. Ойнай бер, мықты боттармен байқап көр.', 'No clear mistakes. Keep playing and try the hard bots.'),
        rule: L('Сыграть с сильными ботами', 'Мықты боттармен ойнау', 'Play the hard bots'),
      };
  }
}

export function strengthText(c: StrengthCode): string {
  switch (c) {
    case 'roads':
      return L('Ты мастер дорог: самая длинная дорога часто твоя', 'Сен жол шеберісің: ең ұзын жол жиі сенікі', 'You master roads: the longest road is often yours');
    case 'ports':
      return L('Ты умело меняешься в гаванях', 'Сен айлақта шебер айырбастайсың', 'You trade smartly at harbors');
    case 'hand':
      return L('Ты бережёшь руку: на семёрке почти ничего не теряешь', 'Қолыңды сақтайсың: жетіде ештеңе жоғалтпайсың', 'You guard your hand: sevens barely hurt you');
    case 'start':
      return L('Ты выбираешь сильные стартовые места', 'Сен мықты бастапқы орын таңдайсың', 'You pick strong starting spots');
    case 'cities':
      return L('Ты быстро строишь города', 'Сен қаланы тез саласың', 'You build cities fast');
    case 'army':
      return L('Твоё войско часто самое большое', 'Сенің әскерің жиі ең үлкен', 'Your army is often the largest');
    case 'wins':
      return L('Ты выигрываешь часто', 'Сен жиі жеңесің', 'You win often');
  }
}

export function whyText(c: WhyCode, g?: ReviewGame): string {
  switch (c) {
    case 'win':
      return L('Победа', 'Жеңіс', 'Victory');
    case 'winCities':
      return L('Победа: два города и хороший доход', 'Жеңіс: екі қала және жақсы табыс', 'Victory: two cities and good income');
    case 'weakStart':
      return L('Бедный старт: числа под домами выпадали редко', 'Кедей бастау: үй астындағы сандар сирек түсті', 'Poor start: your numbers rarely rolled');
    case 'noCity':
      return L('Не дошёл до города', 'Қалаға жетпедің', 'Never got to a city');
    case 'lateCity':
      return L('Город появился слишком поздно', 'Қала тым кеш салынды', 'The city came too late');
    case 'roads':
      return L('Много дорог, мало домов', 'Жол көп, үй аз', 'Many roads, few houses');
    case 'lowProd':
      return L('Соперник собирал вдвое больше карт', 'Қарсылас екі есе көп карта жинады', 'An opponent collected twice the cards');
    case 'robbed':
      return L('Тебя часто грабили', 'Сені жиі тонады', 'You were robbed a lot');
    case 'discards':
      return L('Карты сгорели на семёрке', 'Карталар жетіде күйді', 'Cards burned on a seven');
    case 'offline':
      return L('Пропадала связь, ходил бот', 'Байланыс үзілді, бот жүрді', 'Connection dropped, a bot played');
    case 'close':
      return g && g.top - g.vp === 1
        ? L('Не хватило одного очка', 'Бір ұпай жетпеді', 'One point short')
        : L('Шёл рядом с победителем', 'Жеңімпазбен қатар жүрдің', 'Close behind the winner');
  }
}

// ───────────────────────── факты с цифрами ─────────────────────────
// Короткая причина («Не дошёл до города») — для списков. Для сторис к ней — факт из самой партии.

const ru3 = (n: number, one: string, few: string, many: string) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many);
const rw = (n: number, ru: [string, string, string], kz: string, e: [string, string]) => L(`${n} ${ru3(n, ...ru)}`, `${n} ${kz}`, en(n, ...e));
const roadsN = (n: number) => rw(n, ['дорога', 'дороги', 'дорог'], 'жол', ['road', 'roads']);
const housesN = (n: number) => rw(n, ['новый дом', 'новых дома', 'новых домов'], 'жаңа үй', ['new house', 'new houses']);
const cardsN = (n: number) => rw(n, ['карту', 'карты', 'карт'], 'карта', ['card', 'cards']);
const roundsN = (n: number) => rw(n, ['круг', 'круга', 'кругов'], 'айналым', ['round', 'rounds']);
const pipsN = (n: number) => rw(n, ['точка', 'точки', 'точек'], 'нүкте', ['pip', 'pips']);
const vpOn = (n: number) => L(`${n} ${n % 10 === 1 && n % 100 !== 11 ? 'очке' : 'очках'}`, `${n} ұпайда`, en(n, 'point', 'points'));

const tp = <C extends TurningPoint['code']>(g: ReviewGame, c: C) => g.turning?.find((t): t is Extract<TurningPoint, { code: C }> => t.code === c);

/** Факт с цифрами к причине — «Соперник построил город на 7-м круге, у тебя его не было». */
export function whyFact(c: WhyCode, g: ReviewGame): string | undefined {
  const fc = tp(g, 'firstCity');
  const inc = tp(g, 'income');
  switch (c) {
    case 'weakStart':
      return g.setupPips !== undefined && g.bestPips !== undefined
        ? L('Под двумя первыми домами {a}, у лучших мест карты — {b}.', 'Алғашқы екі үй астында {a}, картаның ең жақсы орындарында — {b}.', 'Your first two houses had {a}; the best spots had {b}.', { a: pipsN(g.setupPips), b: pipsN(g.bestPips) })
        : undefined;
    case 'noCity':
      return fc?.oppRound
        ? L('{p} построил город на {o}-м круге. У тебя за {r} — ни одного.', '{p} қаланы {o}-айналымда салды. Сенде {r} ішінде — бірде-бір.', '{p} built a city in round {o}. You built none in {r}.', { p: fc.by?.name ?? L('Соперник', 'Қарсылас', 'A rival'), o: fc.oppRound, r: roundsN(g.rounds) })
        : L('За {r} — ни одного города.', '{r} ішінде — бірде-бір қала жоқ.', 'No city in {r}.', { r: roundsN(g.rounds) });
    case 'lateCity':
      return g.firstCityRound
        ? L('Твой первый город — на {a}-м круге', 'Бірінші қалаң — {a}-айналымда', 'Your first city came in round {a}', { a: g.firstCityRound }) +
            (fc?.oppRound ? L(', у {p} — на {o}-м.', ', {p} — {o}-айналымда.', '; {p}’s in round {o}.', { p: fc.by?.name ?? L('соперника', 'қарсылас', 'a rival'), o: fc.oppRound }) : '.')
        : undefined;
    case 'roads':
      return L('{r} — и всего {h}.', '{r} — бар болғаны {h}.', '{r} for just {h}.', { r: roadsN(g.road), h: housesN(g.sett) });
    case 'lowProd':
      return L('С бросков ты получил {a}, {p} — {b}.', 'Лақтырыстан сен {a} алдың, {p} — {b}.', 'You got {a} from rolls, {p} got {b}.', { a: cardsN(g.prod), p: inc?.top?.name ?? L('лидер', 'көшбасшы', 'the leader'), b: g.topProd });
    case 'robbed': {
      const r = tp(g, 'robbed');
      return r ? L('Разбойник вставал на тебя {n} раз, ты потерял {s}.', 'Қарақшы саған {n} рет тұрды, {s} жоғалттың.', 'The robber hit you {n} times; you lost {s}.', { n: r.times, s: cardsN(r.stolen + r.blocked) }) : undefined;
    }
    case 'discards':
      return L('На семёрках сгорело {n}.', 'Жетіде {n} күйді.', '{n} burned on sevens.', { n: cardsN(g.discards) });
    default:
      return undefined;
  }
}

/** Самый долгий застой: «8 кругов стоял на 2 очках». */
export function stallFact(g: ReviewGame): string | undefined {
  const s = tp(g, 'stall');
  return s && s.rounds >= 4 ? L('{r} подряд ты стоял на {v}.', '{r} қатарынан {v} тұрдың.', 'You sat on {v} for {r} in a row.', { r: roundsN(s.rounds), v: vpOn(s.vp) }) : undefined;
}

/** Доказательство совета из партии: что именно было в этой игре. */
export function tipFact(c: TipCode, g: ReviewGame): string | undefined {
  switch (c) {
    case 'start':
      return whyFact('weakStart', g);
    case 'city':
      return g.city ? whyFact('lateCity', g) : whyFact('noCity', g);
    case 'roads':
      return whyFact('roads', g);
    case 'trade':
      return g.offers ? L('{o} предложений обмена — согласились на {t}.', '{o} айырбас ұсынысы — {t} келісті.', '{o} trade offers, {t} accepted.', { o: g.offers, t: g.trades }) : undefined;
    case 'discard':
      return g.discards ? whyFact('discards', g) : undefined;
    case 'robber':
      return whyFact('robbed', g);
    default:
      return undefined;
  }
}

/** Совет для одной партии по её главной причине. */
export function tipForGame(g: ReviewGame): TipCode {
  for (const w of g.why) {
    if (w === 'weakStart') return 'start';
    if (w === 'noCity' || w === 'lateCity') return 'city';
    if (w === 'roads') return 'roads';
    if (w === 'discards') return 'discard';
    if (w === 'robbed') return 'robber';
  }
  if (g.offers >= 15 && g.trades / Math.max(1, g.offers) < 0.35) return 'trade';
  if (!g.won && g.city < 2) return 'city';
  return 'keep';
}

export const placeText = (p: number) => (p === 1 ? L('Победа', 'Жеңіс', 'Victory') : L('{p}-е место', '{p}-орын', '{p}th place', { p }).replace('2th', '2nd').replace('3th', '3rd'));

export function gamesWord(n: number): string {
  const m = n % 10;
  const h = n % 100;
  const ru = m === 1 && h !== 11 ? 'партия' : m >= 2 && m <= 4 && (h < 12 || h > 14) ? 'партии' : 'партий';
  return L(`${n} ${ru}`, `${n} ойын`, en(n, 'game', 'games'));
}

export function winsWord(n: number): string {
  const m = n % 10;
  const h = n % 100;
  const ru = m === 1 && h !== 11 ? 'победа' : m >= 2 && m <= 4 && (h < 12 || h > 14) ? 'победы' : 'побед';
  return L(`${n} ${ru}`, `${n} жеңіс`, en(n, 'win', 'wins'));
}

export function pointsWord(n: number): string {
  const m = n % 10;
  const h = n % 100;
  const ru = m === 1 && h !== 11 ? 'очка' : 'очков';
  return L(`${n} ${ru}`, `${n} ұпай`, en(n, 'point', 'points'));
}

// Казахской локали в браузерах часто нет (выходит «M11 29, Sun») — месяцы и дни недели вручную
const KZ_MONTHS = ['қаң', 'ақп', 'нау', 'сәу', 'мам', 'мау', 'шіл', 'там', 'қыр', 'қаз', 'қар', 'жел'];
const KZ_DAYS = ['жс', 'дс', 'сс', 'ср', 'бс', 'жм', 'сн'];
const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** «29 нояб.» */
export function fmtDay(t: number): string {
  const d = new Date(t);
  if (getLang() === 'kz') return `${d.getDate()} ${KZ_MONTHS[d.getMonth()]}`;
  return new Intl.DateTimeFormat(getLang() === 'en' ? 'en-GB' : 'ru-RU', { day: 'numeric', month: 'short' }).format(d);
}

/** «вс, 29 нояб., 02:43» */
export function fmtWhen(t: number): string {
  const d = new Date(t);
  if (getLang() === 'kz') return `${KZ_DAYS[d.getDay()]}, ${d.getDate()} ${KZ_MONTHS[d.getMonth()]}, ${hm(d)}`;
  return new Intl.DateTimeFormat(getLang() === 'en' ? 'en-GB' : 'ru-RU', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d);
}
