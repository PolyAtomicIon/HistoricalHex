// Разбор партий: тексты простыми словами на трёх языках. Цифр — минимум: картинка и одна мысль.

import { L, en } from '../../i18n/l';
import { getLang } from '../learn/lang';
import type { Highlight, ReviewGame, ReviewSummary, StrengthCode, TipCode, TurningPoint, WhyCode } from '../../review/types';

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
    case 'plan':
      return {
        title: L('План — не приговор', 'Жоспар — үкім емес', 'A plan is not a promise'),
        text: L(
          'Ты держался за план, когда на руке уже было на что-то сильнее. Каждый ход смотри: хватает ли на город или поселение прямо сейчас? Если да — строй, а план подождёт.',
          'Қолда күштірек нәрсеге жеткенде де жоспарыңды ұстадың. Әр жүрісте қара: дәл қазір қалаға не қонысқа жете ме? Жетсе — сал, жоспар күте тұрады.',
          'You stuck to the plan when your hand already paid for something stronger. Each turn, check: can you build a city or settlement right now? If so, build; the plan can wait.',
        ),
        rule: L('Каждый ход сверяй план с рукой', 'Әр жүрісте жоспарды қолмен салыстыр', 'Check the plan against your hand every turn'),
      };
    case 'leader':
      return {
        title: L('Не корми лидера', 'Көшбасшыны асырама', 'Don’t feed the leader'),
        text: L(
          'Ты менялся с тем, кто впереди, и отдавал ему нужные карты. Лидеру — только если обмен даёт тебе очко в этот же ход. Иначе гавань или отстающий соперник.',
          'Алдағымен айырбастап, оған керек карталарды бердің. Көшбасшымен тек осы жүрісте ұпай берсе ғана алмас. Әйтпесе айлақ не артта қалған қарсылас.',
          'You traded with whoever was ahead and handed them what they needed. Trade with the leader only if it scores you a point this turn. Otherwise use a harbor or a trailing rival.',
        ),
        rule: L('С лидером — только ради своего очка', 'Көшбасшымен — тек өз ұпайың үшін', 'Trade with the leader only for your own point'),
      };
    case 'longest':
      return {
        title: L('Две дороги — два очка', 'Екі жол — екі ұпай', 'Two roads, two points'),
        text: L(
          'Ты был в одной дороге от «Самой длинной дороги» и ждал. Эти +2 очка — самые дешёвые в игре: кирпич и дерево. Видишь, что не хватает одного звена, — ставь сразу.',
          '«Ең ұзын жолға» бір жол қалғанда күттің. Бұл +2 ұпай — ойындағы ең арзаны: кірпіш пен ағаш. Бір буын жетпесе — бірден сал.',
          'You were one road from the Longest road and waited. Those +2 points are the cheapest in the game: brick and wood. One link short? Build it right away.',
        ),
        rule: L('Не хватает одной дороги до «Самой длинной» — ставь сразу', '«Ең ұзынға» бір жол жетпесе — бірден сал', 'One road short of the Longest road: build it now'),
      };
    case 'robberUse':
      return {
        title: L('Разбойник — по лидеру', 'Қарақшы — көшбасшыға', 'Robber on the leader'),
        text: L(
          'Ты ставил разбойника туда, где он почти никому не мешал. Ставь на самый доходный гекс того, кто ближе всех к победе, — и кради у него же.',
          'Қарақшыны ешкімге кедергі болмайтын жерге қойдың. Жеңіске ең жақынның ең табысты гексіне қой — сол адамнан ұрла.',
          'You placed the robber where it barely hurt anyone. Put it on the richest hex of whoever is closest to winning, and steal from them.',
        ),
        rule: L('Разбойник — на лучший гекс лидера', 'Қарақшы — көшбасшының ең жақсы гексіне', 'Robber goes on the leader’s best hex'),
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
  if (!s || s.rounds < 4) return undefined;
  // Само по себе «стоял на 2 очках» бывает в каждой партии — говорим, только если соперник за это время ушёл вперёд
  const n = Math.max(1, g.race?.length ?? 3);
  const r0 = Math.max(0, Math.ceil(s.from / n));
  const r1 = Math.ceil(s.to / n);
  const rival = (g.race ?? []).filter((p) => !p.me).map((p) => ({ name: p.name, gain: (p.curve[Math.min(r1, p.curve.length - 1)] ?? 0) - (p.curve[Math.min(r0, p.curve.length - 1)] ?? 0) }));
  const top = rival.sort((a, b) => b.gain - a.gain)[0];
  if (!top || top.gain < 3) return undefined;
  return L('{r} ты стоял на {v}, а {p} за это время набрал +{g}.', '{r} {v} тұрдың, ал {p} осы уақытта +{g} жинады.', 'You sat on {v} for {r} while {p} gained +{g}.', { r: roundsN(s.rounds), v: vpOn(s.vp), p: top.name, g: top.gain });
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
    case 'plan': {
      const ms = (g.moments ?? []).filter((m) => m.kind === 'plan' && m.severity !== 'good');
      return ms.length ? L('{n} в партии план был слабее того, на что хватало руки (первый раз — ход {t}).', 'Ойында {n} рет жоспар қолдағы мүмкіндіктен әлсіз болды (алғаш — {t}-жүріс).', '{n} times the plan was weaker than what your hand allowed (first on turn {t}).', { n: L(`${ms.length} ${ru3(ms.length, 'раз', 'раза', 'раз')}`, String(ms.length), String(ms.length)), t: ms[0].turn }) : undefined;
    }
    case 'leader': {
      const ms = (g.moments ?? []).filter((m) => m.kind === 'fedLeader');
      const m = ms[0];
      return m && m.kind === 'fedLeader' ? L('Ход {t}: обмен с {p}, у него уже было {v}.', '{t}-жүріс: {p}-мен айырбас, оның {v} ұпайы бар еді.', 'Turn {t}: a trade with {p}, who already had {v} points.', { t: m.turn, p: m.partner.name, v: m.partner.vp ?? '?' }) : undefined;
    }
    case 'longest': {
      const m = (g.moments ?? []).find((x) => x.kind === 'option' && x.best.why.some((w) => w.k === 'lr' && w.v > 0));
      return m && m.kind === 'option' ? (m.doneTurn ? L('Ход {t}: хватало на дорогу и +2 очка, поставил только на ходу {d}.', '{t}-жүріс: жолға жетті, +2 ұпай, тек {d}-жүрісте салдың.', 'Turn {t}: you could build the road for +2, you did it on turn {d}.', { t: m.turn, d: m.doneTurn }) : L('Ход {t}: хватало на дорогу и +2 очка.', '{t}-жүріс: жолға және +2 ұпайға жетті.', 'Turn {t}: you could build the road for +2.', { t: m.turn })) : undefined;
    }
    case 'robberUse': {
      const n = (g.moments ?? []).filter((m) => m.kind === 'robber' && m.severity !== 'good').length;
      return n ? L('{n} разбойник стоял не там, где сильнее всего мешал бы лидеру.', '{n} рет қарақшы көшбасшыға ең көп кедергі болатын жерде тұрмады.', '{n} times the robber was not where it hurt the leader most.', { n: L(`${n} ${ru3(n, 'раз', 'раза', 'раз')}`, String(n), String(n)) }) : undefined;
    }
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
  // Ошибки самой партии: какой вид встречался чаще и дороже всего — про то и совет (у побед тоже есть чему учиться)
  const score = new Map<TipCode, number>();
  const add = (c: TipCode, v: number) => score.set(c, (score.get(c) ?? 0) + v);
  for (const m of g.moments ?? []) {
    if (m.severity === 'good') continue;
    const w = m.severity === 'mistake' ? 2 : 1;
    if (m.kind === 'fedLeader') add('leader', w * 1.5);
    else if (m.kind === 'plan') add('plan', w);
    else if (m.kind === 'robber') add('robberUse', w);
    else if (m.kind === 'setup') add('start', w * 0.8);
    else if (m.kind === 'option' && m.best.why.some((x) => x.k === 'lr' && x.v > 0)) add('longest', w * 1.2);
    else if (m.kind === 'option' && (m.best.code === 'city' || m.best.code === 'settlement')) add('plan', w * 0.8);
    else if (m.kind === 'discard') add('discard', w);
    else if (m.kind === 'knightHeld') add('army', w);
  }
  const best = [...score.entries()].sort((a, b) => b[1] - a[1])[0];
  if (best && best[1] >= 1.5) return best[0];
  // Обмены — только если партия проиграна и боты правда почти всё отклоняли
  if (!g.won && g.offers >= 15 && g.trades / Math.max(1, g.offers) < 0.2) return 'trade';
  if (!g.won && g.city < 2) return 'city';
  return best?.[0] ?? 'keep';
}

/** Что нового по сравнению с прошлыми партиями. */
export function highlightText(h: Highlight): { title: string; text?: string } {
  const pr = h.prev;
  switch (h.code) {
    case 'firstHardWin':
      return { title: L('Впервые обыграл {n} сильных ботов', '{n} мықты ботты алғаш рет жеңдің', 'First win over {n} hard bots', { n: h.n }) };
    case 'streak':
      return { title: L('{w} подряд', 'Қатарынан {n} жеңіс', '{n} wins in a row', { n: h.n, w: winsWord(h.n) }) };
    case 'fastestWin':
      return { title: L('Самая быстрая победа', 'Ең жылдам жеңіс', 'Your fastest win'), text: L('{n} — прежний рекорд {p}', '{n} — бұрынғы рекорд {p}', '{n}, previous best {p}', { n: roundsN(h.n), p: pr ?? '' }) };
    case 'prodRecord':
      return { title: L('Рекорд урожая', 'Өнім рекорды', 'Harvest record'), text: L('{n} с бросков, раньше максимум {p}', 'лақтырыстан {n}, бұрын ең көбі {p}', '{n} from rolls, previous best {p}', { n: cardsN(h.n), p: pr ?? '' }) };
    case 'tradesRecord':
      return { title: L('Больше всего обменов', 'Ең көп айырбас', 'Most trades ever'), text: L('{n} обменов с игроками, раньше максимум {p}', 'ойыншылармен {n} айырбас, бұрын {p}', '{n} player trades, previous best {p}', { n: h.n, p: pr ?? '' }) };
    case 'citiesRecord':
      return { title: L('Рекорд городов', 'Қала рекорды', 'City record'), text: L('{n} за партию, раньше максимум {p}', 'бір ойында {n}, бұрын {p}', '{n} in one game, previous best {p}', { n: h.n, p: pr ?? '' }) };
    case 'knightsRecord':
      return { title: L('Самое большое войско', 'Ең үлкен әскер', 'Biggest army yet'), text: L('{n} воинов в бою, раньше максимум {p}', '{n} жауынгер, бұрын {p}', '{n} warriors played, previous best {p}', { n: h.n, p: pr ?? '' }) };
    case 'housesRecord':
      return { title: L('Больше всего новых домов', 'Ең көп жаңа үй', 'Most new houses'), text: L('{n} за партию, раньше максимум {p}', 'бір ойында {n}, бұрын {p}', '{n} in one game, previous best {p}', { n: h.n, p: pr ?? '' }) };
    case 'sprintRecord':
      return { title: L('Самый сильный рывок', 'Ең күшті серпіліс', 'Your strongest sprint'), text: L('+{n} очков за два круга', 'екі айналымда +{n} ұпай', '+{n} points in two rounds', { n: h.n }) };
    case 'robbedRecord':
      return { title: L('Тебя грабили как никогда', 'Сені бұрын-соңды мұндай тонамаған', 'Robbed like never before'), text: L('{n} раз, раньше максимум {p}', '{n} рет, бұрын {p}', '{n} times, previous worst {p}', { n: h.n, p: pr ?? '' }) };
    case 'stoleRecord':
      return { title: L('Самые ловкие руки', 'Ең епті қол', 'Quickest hands yet'), text: L('украл {n} раз, раньше максимум {p}', '{n} рет ұрладың, бұрын {p}', 'stole {n} times, previous best {p}', { n: h.n, p: pr ?? '' }) };
    case 'placeUp':
      return { title: L('Выше, чем в прошлый раз', 'Өткен жолғыдан жоғары', 'Higher than last time'), text: L('{n}-е место после {p}-го', '{p}-орыннан кейін {n}-орын', 'place {n} after place {p}', { n: h.n, p: pr ?? '' }) };
    case 'incomeUp':
      return { title: L('Доход выше обычного', 'Табыс әдеттегіден жоғары', 'Income above your usual'), text: L('{n}% от лидера по картам, обычно {p}%', 'көшбасшының {n}%-ы, әдетте {p}%', '{n}% of the top earner, usually {p}%', { n: h.n, p: pr ?? '' }) };
    case 'incomeDown':
      return { title: L('Доход ниже обычного', 'Табыс әдеттегіден төмен', 'Income below your usual'), text: L('{n}% от лидера по картам, обычно {p}%', 'көшбасшының {n}%-ы, әдетте {p}%', '{n}% of the top earner, usually {p}%', { n: h.n, p: pr ?? '' }) };
    case 'cityBack':
      return { title: L('Снова с городом', 'Қайтадан қаламен', 'Cities are back'), text: L('впервые за пять партий', 'бес ойында алғаш рет', 'first time in five games') };
  }
}

/** Из чего сложились очки победы: дома, города, награды, карты очков. */
export function pointsOf(g: ReviewGame): { houses: number; cities: number; road: boolean; army: boolean; cards: number } {
  const houses = Math.max(0, 2 + g.sett - g.city);
  const known = houses + g.city * 2 + (g.longestRoad ? 2 : 0) + (g.largestArmy ? 2 : 0);
  return { houses, cities: g.city, road: g.longestRoad, army: g.largestArmy, cards: Math.max(0, g.vp - known) };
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
