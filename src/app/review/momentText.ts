// Тексты разбора по ходам: моменты, переломные точки, варианты решений и действия ленты — RU/KZ/EN.
// Данные приходят кодами и числами (src/review/moments.ts), здесь — человеческие фразы.

import { L, en } from '../../i18n/l';
import type { DecisionOption, HexInfo, Moment, PlanReason, PlanUnitInfo, PlayerRef, Res, ResCount, SpotInfo, TimelineAct, TurningPoint, WhyPart } from '../../review/types';

const RES = (): Record<Res, string> => ({
  brick: L('кирпич', 'кірпіш', 'brick'),
  wood: L('дерево', 'ағаш', 'wood'),
  sheep: L('шерсть', 'жүн', 'wool'),
  wheat: L('зерно', 'астық', 'grain'),
  ore: L('руда', 'кен', 'ore'),
});
export const resName = (r: Res) => RES()[r];

export function resList(c?: ResCount): string {
  if (!c) return '';
  const R = RES();
  return (Object.entries(c) as [Res, number][])
    .filter(([, n]) => n)
    .map(([r, n]) => (n > 1 ? `${n} ${R[r]}` : R[r]))
    .join(', ');
}

const pipsW = (n: number) => L(`${n} ${n % 10 === 1 && n % 100 !== 11 ? 'точка' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'точки' : 'точек'}`, `${n} нүкте`, en(n, 'pip', 'pips'));
const turnsW = (n: number) => L(`${n} ${n % 10 === 1 && n % 100 !== 11 ? 'ход' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'хода' : 'ходов'}`, `${n} жүріс`, en(n, 'turn', 'turns'));
const roundsW = (n: number) => L(`${n} ${n % 10 === 1 && n % 100 !== 11 ? 'круг' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'круга' : 'кругов'}`, `${n} айналым`, en(n, 'round', 'rounds'));
const cardsW = (n: number) => L(`${n} ${n % 10 === 1 && n % 100 !== 11 ? 'карта' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'карты' : 'карт'}`, `${n} карта`, en(n, 'card', 'cards'));
/** «на 3 очках», «на 1 очке» */
const vpPrep = (n: number) => L(`${n} ${n % 10 === 1 && n % 100 !== 11 ? 'очке' : 'очках'}`, `${n} ұпай`, en(n, 'point', 'points'));
/** «получил 31 карту» */
const cardsAcc = (n: number) => L(`${n} ${n % 10 === 1 && n % 100 !== 11 ? 'карту' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'карты' : 'карт'}`, `${n} карта`, en(n, 'card', 'cards'));
const vpW = (n: number) => L(`${n} ${n % 10 === 1 && n % 100 !== 11 ? 'очко' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'очка' : 'очков'}`, `${n} ұпай`, en(n, 'point', 'points'));

/** «лес 12 / горы 9» — гексы места. */
export function hexLabel(h?: HexInfo): string {
  if (!h) return '';
  return h.res ? `${resName(h.res)} ${h.number ?? ''}`.trim() : L('пустыня', 'шөл', 'desert');
}
export function spotLabel(s?: SpotInfo): string {
  if (!s) return '';
  const hx = s.hexes.filter((h) => h.res).map(hexLabel).join(' / ');
  return `${hx || L('пустое место', 'бос орын', 'empty spot')} · ${pipsW(s.pips)}${s.harbor ? ` · ${L('гавань', 'айлақ', 'harbor')} ${s.harbor === 'any' ? '3:1' : `2:1 ${resName(s.harbor)}`}` : ''}`;
}
const who = (p?: PlayerRef) => (p ? (p.me ? L('ты', 'сен', 'you') : p.name) : '');

/** Короткое название варианта: «город (11 точек)», «дорога к месту на 7 точек», «разбойник на холмы 8, украсть у Айгерим». */
export function optionLabel(o?: DecisionOption): string {
  if (!o) return '';
  const bank =
    (o.bank?.length ? ` ${L('через обмен', 'айырбас арқылы', 'via trade')} ${o.bank.map((b) => `${b.giveCount} ${resName(b.give)} → ${resName(b.receive)}`).join(', ')}` : '') +
    (o.trade ? `, ${L('выменяв у {p}: {g} → {r}', '{p}-мен айырбастап: {g} → {r}', 'trading with {p}: {g} → {r}', { p: o.trade.with.name, g: resList(o.trade.give), r: resList(o.trade.get) })}` : '');
  switch (o.code) {
    case 'city':
      return L('город', 'қала', 'city') + (o.spot ? ` (${pipsW(o.spot.pips)})` : '') + bank;
    case 'settlement':
      return L('поселение', 'қоныс', 'settlement') + (o.spot ? ` (${spotLabel(o.spot)})` : '') + bank;
    case 'road': {
      const sp = o.why.find((w) => w.k === 'spot');
      const lr = o.why.find((w) => w.k === 'lr');
      return (
        L('дорога', 'жол', 'road') +
        (lr ? ` — ${L('«Самая длинная дорога»', '«Ең ұзын жол»', '“Longest road”')}` : sp?.n ? ` ${L('к месту на', 'орынға', 'toward a spot of')} ${pipsW(sp.n)}` : '') +
        bank
      );
    }
    case 'dev':
      return L('карта развития', 'даму картасы', 'development card') + bank;
    case 'knight':
      return L('сыграть воина', 'жауынгерді ойнау', 'play a warrior');
    case 'end':
      return L('ничего не строить', 'ештеңе салмау', 'build nothing');
    case 'spot':
      return spotLabel(o.spot);
    case 'hex':
      return `${hexLabel(o.hex)}${o.victim ? `, ${L('украсть у', 'ұрлау:', 'steal from')} ${who(o.victim)}` : ''}`;
  }
}

/** Слагаемые оценки варианта — короткие метки. */
export function whyChip(w: WhyPart): string {
  const n = w.n ?? 0;
  switch (w.k) {
    case 'vp':
      return L('+1 очко', '+1 ұпай', '+1 point');
    case 'win':
      return L('победа', 'жеңіс', 'win');
    case 'prod':
      return L(`+${n} к доходу`, `табыс +${n}`, `+${n} income`);
    case 'harbor':
      return L('гавань', 'айлақ', 'harbor');
    case 'diversity':
      return L(`${n} ${ru3(n, 'разный ресурс', 'разных ресурса', 'разных ресурсов')}`, `${n} түрлі ресурс`, en(n, 'resource', 'resources'));
    case 'newRes':
      return L(`+${n} ${ru3(n, 'новый ресурс', 'новых ресурса', 'новых ресурсов')}`, `+${n} жаңа ресурс`, `+${en(n, 'new resource', 'new resources')}`);
    case 'lr':
      return L('самая длинная дорога', 'ең ұзын жол', 'longest road');
    case 'lrStep':
      return L(`до дороги ещё ${n}`, `жолға тағы ${n}`, `${n} to longest road`);
    case 'lrDefend':
      return L('держит дорогу', 'жолды сақтайды', 'keeps the road');
    case 'spot':
      return L(`место на ${n}`, `${n} нүктелі орын`, `opens a ${n}-pip spot`);
    case 'dev':
      return L('карта развития', 'даму картасы', 'dev card');
    case 'army':
      return L('войско', 'әскер', 'army');
    case 'unblock':
      return L('снимает разбойника', 'қарақшыны алады', 'frees your hex');
    case 'block':
      return L(`отнимает ${n} у соперников`, `қарсыластан ${n} алады`, `blocks ${n} pips`);
    case 'leader':
      return L('бьёт по лидеру', 'көшбасшыға соққы', 'hits the leader');
    case 'steal':
      return L('есть у кого украсть', 'ұрлауға болады', 'can steal');
    case 'self':
      return L(`свой гекс −${n}`, `өз гексің −${n}`, `own hex −${n}`);
    case 'bank':
      return L(`−${n} в банк`, `банкке −${n}`, `−${n} to bank`);
    case 'progress':
      return L(`отбрасывает на ${n}`, `${n} карта кейін`, `${n} cards back`);
    case 'risk':
      return L(`риск сброса (${n})`, `тастау қаупі (${n})`, `discard risk (${n})`);
    case 'trade':
      return L('обмен с игроком — может отказать', 'ойыншымен айырбас — бас тартуы мүмкін', 'player trade — may refuse');
  }
}

/** Что давал вариант — по-человечески, с последствием: «сразу +2 очка за самую длинную дорогу». */
function gainPhrase(w: WhyPart): string | undefined {
  const n = w.n ?? 0;
  switch (w.k) {
    case 'win':
      return L('победу в этот же ход', 'осы жүрісте жеңіс', 'the win on the spot');
    case 'lr':
      return L('«Самую длинную дорогу» — сразу +2 очка', '«Ең ұзын жол» — бірден +2 ұпай', 'the Longest road: +2 points at once');
    case 'army':
      return L('«Самое большое войско» — +2 очка', '«Ең үлкен әскер» — +2 ұпай', 'the Largest army: +2 points');
    case 'vp':
      return L('+1 очко сразу', 'бірден +1 ұпай', '+1 point at once');
    case 'prod':
      return n ? L('доход +{n} (лишняя карта примерно каждые {k} бросков)', 'табыс +{n} (шамамен әр {k} лақтырыста қосымша карта)', '+{n} income (an extra card about every {k} rolls)', { n: pipsW(n), k: Math.max(1, Math.round(36 / n)) }) : undefined;
    case 'spot':
      return n >= 5 ? L('путь к хорошему месту под дом ({n})', 'үйге жақсы орынға жол ({n})', 'a path to a good house spot ({n})', { n: pipsW(n) }) : undefined;
    case 'lrStep':
      return n ? L('ещё {n} до «Самой длинной дороги»', '«Ең ұзын жолға» тағы {n}', '{n} closer to the Longest road', { n }) : undefined;
    case 'lrDefend':
      return L('защиту твоей «Самой длинной дороги»', '«Ең ұзын жолыңды» қорғау', 'protection for your Longest road');
    case 'newRes':
      return L('ресурс, которого у тебя не было', 'сенде жоқ ресурс', 'a resource you lacked');
    case 'harbor':
      return L('гавань — обмены дешевле', 'айлақ — айырбас арзанырақ', 'a harbor for cheaper trades');
    case 'dev':
      return L('карту развития', 'даму картасы', 'a development card');
    case 'block':
      return L('меньше карт соперникам с этого гекса', 'қарсыластарға бұл гекстен аз карта', 'fewer cards for rivals from that hex');
    case 'leader':
      return L('удар по лидеру', 'көшбасшыға соққы', 'a hit on the leader');
    case 'unblock':
      return L('твой гекс снова приносит карты', 'гексің қайта карта береді', 'your hex producing again');
    default:
      return undefined;
  }
}
function gainsOf(o?: DecisionOption): string {
  if (!o) return '';
  const g = [...o.why]
    .filter((w) => w.v > 0)
    .sort((a, b) => b.v - a.v)
    .map(gainPhrase)
    .filter((x): x is string => !!x);
  return [...new Set(g)].slice(0, 2).join(L(' и ', ' және ', ' and '));
}
/** Короткое имя постройки для фразы «хватало на …». */
function thing(o: DecisionOption): string {
  switch (o.code) {
    case 'city':
      return L('город', 'қала', 'a city');
    case 'settlement':
      return L('поселение', 'қоныс', 'a settlement');
    case 'road':
      return L('дорогу', 'жол', 'a road');
    case 'dev':
      return L('карту развития', 'даму картасы', 'a dev card');
    default:
      return optionLabel(o);
  }
}

export interface MomentText {
  title: string;
  body: string;
  better?: string;
}

/** Ключевой момент простыми словами. */
export function momentText(m: Moment): MomentText {
  const turn = m.turn ? L('Ход {t}', '{t}-жүріс', 'Turn {t}', { t: m.turn }) : L('Расстановка', 'Орналастыру', 'Setup');
  switch (m.kind) {
    case 'setup':
      return {
        title:
          m.severity === 'good' || !m.chosen.spot || !m.best.spot
            ? L('Стартовый дом {n}: сильное место', '{n}-бастапқы үй: мықты орын', 'Starting house {n}: a strong spot', { n: m.n })
            : m.chosen.spot.pips >= m.best.spot.pips
              ? L('Стартовый дом {n}: точек столько же, но ресурсы хуже', '{n}-бастапқы үй: нүкте сонша, ресурс нашар', 'Starting house {n}: same pips, weaker resources', { n: m.n })
            : L('Стартовый дом {n}: {a} вместо {b}', '{n}-бастапқы үй: {b} орнына {a}', 'Starting house {n}: {a} instead of {b}', { n: m.n, a: pipsW(m.chosen.spot.pips), b: m.best.spot.pips }),
        body: L('Выбрал: {s}.', 'Таңдадың: {s}.', 'You chose: {s}.', { s: spotLabel(m.chosen.spot) }) + (m.lacks?.length ? ' ' + L('На старте не было: {r}.', 'Бастауда болмады: {r}.', 'Your start lacked: {r}.', { r: m.lacks.map(resName).join(', ') }) : ''),
        better: m.severity === 'good' ? undefined : L('Лучше было: {s}.', 'Жақсырақ еді: {s}.', 'Better: {s}.', { s: spotLabel(m.best.spot) }),
      };
    case 'option': {
      const b = m.best;
      const hasLr = b.why.some((w) => w.k === 'lr' && w.v > 0);
      const title = hasLr
        ? L('упустил «Самую длинную дорогу»', '«Ең ұзын жолды» жіберіп алдың', 'missed the Longest road')
        : b.why.some((w) => w.k === 'win' && w.v > 0)
          ? L('мог выиграть', 'жеңуге болатын еді', 'you could have won')
          : b.code === 'city'
            ? L('можно было поставить город', 'қала салуға болатын еді', 'a city was possible')
            : b.code === 'settlement'
              ? L('можно было поставить поселение', 'қоныс салуға болатын еді', 'a settlement was possible')
              : L('ход был сильнее', 'күштірек жүріс болды', 'a stronger move existed');
      const via = b.bank?.length || b.trade ? L(' (через обмен)', ' (айырбас арқылы)', ' (with a trade)') : '';
      const did =
        m.chosen.code === 'end'
          ? L('Ты закончил ход, ничего не построив', 'Сен ештеңе салмай жүрісті аяқтадың', 'You ended the turn without building')
          : L('Ты выбрал: {c}', 'Сен таңдадың: {c}', 'You chose: {c}', { c: optionLabel(m.chosen) });
      const again = m.repeat > 1 ? L(' — и так {n} подряд', ' — қатарынан {n}', ', {n} in a row', { n: turnsW(m.repeat) }) : '';
      const gain = gainsOf(b);
      return {
        title: `${turn}: ${title}`,
        body:
          L('На руке: {h} — хватало на {t}{v}.', 'Қолда: {h} — {t} салуға жетті{v}.', 'In hand: {h}, enough for {t}{v}.', { h: resList(m.hand) || L('пусто', 'бос', 'nothing'), t: thing(b), v: via }) +
          ' ' + did + again + '.',
        better:
          L('Лучше: построить {b}{v} — оранжевым на карте.', 'Жақсырақ: {b} салу{v} — картада сарғышпен.', 'Better: build {b}{v}, orange on the map.', { b: thing(b), v: via }) +
          (gain ? ' ' + L('Это давало {g}.', 'Бұл берер еді: {g}.', 'It gave {g}.', { g: gain }) : '') +
          (m.doneTurn ? ' ' + L('Ты сделал это только на ходу {t} — на {d} позже.', 'Мұны тек {t}-жүрісте жасадың — {d} кейін.', 'You only did it on turn {t}, {d} later.', { t: m.doneTurn, d: turnsW(m.doneTurn - m.turn) }) : ''),
      };
    }
    case 'goodOption':
      return { title: `${turn}: ${L('точный ход', 'дәл жүріс', 'sharp move')}`, body: L('{c} — лучший вариант из возможных.', '{c} — ең жақсы нұсқа.', '{c} was the best option.', { c: cap(optionLabel(m.chosen)) }) };
    case 'robber': {
      const hex = optionLabel(m.chosen);
      const lead = m.leader ? `${m.leader.name} (${vpW(m.leader.vp ?? 0)})` : '';
      if (m.reason === 'leaderHit')
        return {
          title: `${turn}: ${L('разбойник точно в цель', 'қарақшы дәл нысанада', 'robber on target')}`,
          body: L('Разбойник на {h} — прямо по лидеру {l}.', 'Қарақшы {h} гексінде — тура көшбасшыға: {l}.', 'Robber on {h}, straight at the leader {l}.', { h: hexLabel(m.chosen.hex), l: lead }),
        };
      const why =
        m.reason === 'leaderIgnored'
          ? L('Лидер {l} остался нетронут.', 'Көшбасшы {l} аман қалды.', 'The leader {l} was left alone.', { l: lead })
          : m.reason === 'selfBlock'
            ? L('Закрыл свой же гекс.', 'Өз гексіңді жаптың.', 'You blocked your own hex.')
            : L('Слабое место для разбойника.', 'Қарақшыға әлсіз орын.', 'A weak spot for the robber.');
      const rg = gainsOf(m.best);
      return {
        title: `${turn}: ${m.reason === 'leaderIgnored' ? L('разбойник мимо лидера', 'қарақшы көшбасшыға тимеді', 'robber missed the leader') : m.reason === 'selfBlock' ? L('разбойник на своём гексе', 'қарақшы өз гексіңде', 'robber on your own hex') : L('разбойник не туда', 'қарақшы дұрыс емес жерде', 'robber in the wrong place')}`,
        body: L('Ты поставил разбойника: {h}. {w}', 'Қарақшыны қойдың: {h}. {w}', 'You put the robber on {h}. {w}', { h: hex, w: why }),
        better: L('Лучше: {b} (оранжевым на карте).', 'Жақсырақ: {b} (картада сарғышпен).', 'Better: {b} (orange on the map).', { b: optionLabel(m.best) }) + (rg ? ' ' + L('Это давало {g}.', 'Бұл берер еді: {g}.', 'It gave {g}.', { g: rg }) : ''),
      };
    }
    case 'knightHeld':
      return {
        title: L('Воин лежал без дела', 'Жауынгер бос жатты', 'A warrior sat in your hand'),
        body:
          L('С хода {a} по {b}', '{a}-жүрістен {b}-жүріске дейін', 'From turn {a} to {b}', { a: m.from, b: m.to }) +
          (m.reason === 'blocked'
            ? L(', а разбойник стоял на твоём гексе {h} ({p}).', ', ал қарақшы сенің {h} гексіңде тұрды ({p}).', ', while the robber sat on your {h} ({p}).', { h: hexLabel(m.hex), p: pipsW(m.pips ?? 0) })
            : L(', а он давал «Самое большое войско».', ', ал ол «Ең үлкен әскерді» беретін еді.', ', and it would have given you the largest army.')),
        better: L('Сыграй воина в начале хода.', 'Жауынгерді жүріс басында ойна.', 'Play the warrior at the start of your turn.'),
      };
    case 'discard':
      return {
        title: `${turn}: ${L('сгорели карты', 'карталар күйді', 'cards burned')}`,
        body: L('Закончил ход с {c}, на семёрке сбросил {l}.', 'Жүрісті {c} аяқтадың, жетіде {l} тастадың.', 'You ended the turn with {c} and lost {l} on the seven.', { c: cardsW(m.cards), l: m.lost }),
        better: m.could ? L('Можно было: {o}.', 'Болатын еді: {o}.', 'You could have: {o}.', { o: optionLabel(m.could) }) : undefined,
      };
    case 'monopoly':
      return {
        title: `${turn}: ${L('монополия', 'монополия', 'monopoly')}`,
        body: L('На {r} — получил {n}.', '{r} — {n} алдың.', 'On {r}: got {n}.', { r: resName(m.resource), n: m.total }),
        better: m.severity === 'good' ? undefined : L('Объявляй ресурс, который соперники получали на последних бросках.', 'Қарсыластар соңғы лақтыруларда алған ресурсты ата.', 'Name a resource your rivals got on recent rolls.'),
      };
    case 'fedLeader':
      return {
        title: `${turn}: ${L('обмен с лидером', 'көшбасшымен айырбас', 'trade with the leader')}`,
        body: L('{p} ({v}): отдал {g}, получил {r}.', '{p} ({v}): {g} бердің, {r} алдың.', '{p} ({v}): gave {g}, got {r}.', { p: m.partner.name, v: vpW(m.partner.vp ?? 0), g: resList(m.gave), r: resList(m.got) }),
        better: L('Лидеру не помогай — меняйся в гавани или с отстающим.', 'Көшбасшыға көмектеспе — айлақта не артта қалғанмен алмас.', 'Don’t feed the leader: use a harbor or trade with whoever trails.'),
      };
    case 'roadSpree':
      return {
        title: L('Дороги без домов', 'Үйсіз жолдар', 'Roads without houses'),
        body: L('{n} дорог подряд с хода {a} по {b}, ни одного поселения.', '{a}-жүрістен {b}-жүріске дейін қатарынан {n} жол, бірде-бір қоныс жоқ.', '{n} roads in a row from turn {a} to {b}, no settlement.', { n: m.roads, a: m.from, b: m.to }) + (m.hadSpot ? ' ' + L('Место под поселение уже было.', 'Қоныс орны бар еді.', 'A free spot was already there.') : ''),
        better: L('Две дороги — и ставь поселение.', 'Екі жол — сосын қоныс.', 'Two roads, then a settlement.'),
      };
    case 'plan': {
      const planned = unitLabel(m.planned);
      if (m.severity === 'good') return { title: `${turn}: ${L('план сработал', 'жоспар іске асты', 'the plan worked')}`, body: L('В плане было: {p} — и это был лучший ход.', 'Жоспарда: {p} — бұл ең жақсы жүріс еді.', 'Planned: {p}, and it was the best move.', { p: planned }) };
      const why =
        m.code === 'planBlocked'
          ? L('Этот шаг плана уже не сработал бы{r}.', 'Жоспардың бұл қадамы енді жүрмейтін еді{r}.', 'That plan step could no longer work{r}.', { r: m.planned.reason ? ` (${reasonText(m.planned.reason)})` : '' })
          : m.code === 'betterNow'
            ? L('На него не хватало карт даже через обмен.', 'Оған айырбаспен де карта жетпеді.', 'You couldn’t afford it even with trades.')
            : L('Он был слабее лучшего хода.', 'Ол ең жақсы жүрістен әлсіз еді.', 'It was weaker than the best move.');
      return {
        title:
          m.code === 'planBlocked'
            ? `${turn}: ${L('план уже не работал', 'жоспар енді жүрмейтін еді', 'the plan no longer worked')}`
            : `${turn}: ${L('{b} сильнее твоего плана', '{b} жоспарыңнан күштірек', '{b} beats your plan', { b: { city: L('город', 'қала', 'a city'), settlement: L('поселение', 'қоныс', 'a settlement'), road: L('дорога', 'жол', 'a road'), dev: L('карта развития', 'даму картасы', 'a dev card') }[m.best.code as 'city'] ?? L('другой ход', 'басқа жүріс', 'another move') })}`,
        body: L('В плане было: {p}. {w}', 'Жоспарда: {p}. {w}', 'Planned: {p}. {w}', { p: planned, w: why }) + (m.repeat > 1 ? ' ' + L('Так {n} подряд.', 'Қатарынан {n}.', '{n} in a row.', { n: turnsW(m.repeat) }) : ''),
        better: L('Лучше было: {b}.', 'Жақсырақ еді: {b}.', 'Better: {b}.', { b: optionLabel(m.best) }),
      };
    }
    case 'award': {
      const name = m.award === 'longestRoad' ? L('«Самая длинная дорога»', '«Ең ұзын жол»', '“Longest road”') : L('«Самое большое войско»', '«Ең үлкен әскер»', '“Largest army”');
      return m.gained
        ? { title: `${turn}: ${L('+2 очка', '+2 ұпай', '+2 points')}`, body: L('{a} теперь твоя ({s}).', '{a} енді сенікі ({s}).', '{a} is yours ({s}).', { a: name, s: m.size }) }
        : { title: `${turn}: ${L('−2 очка', '−2 ұпай', '−2 points')}`, body: L('{p} забрал {a} ({s}).', '{p} {a} алды ({s}).', '{p} took {a} ({s}).', { p: m.by?.name ?? '', a: name, s: m.size }) };
    }
  }
}

const ru3 = (n: number, one: string, few: string, many: string) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many);
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Переломная точка одной строкой. */
export function turningText(t: TurningPoint): string {
  switch (t.code) {
    case 'ahead':
      return L('С хода {n} {p} впереди до конца ({a}:{b}).', '{n}-жүрістен {p} соңына дейін алда ({a}:{b}).', 'From turn {n}, {p} led to the end ({a}:{b}).', { n: t.turn, p: t.by.name, a: t.top, b: t.vp });
    case 'lastLead':
      return L('Ход {n} — последний раз ты лидировал ({a}:{b}).', '{n}-жүріс — соңғы рет алда болдың ({a}:{b}).', 'Turn {n} was your last lead ({a}:{b}).', { n: t.turn, a: t.vp, b: t.top });
    case 'stall':
      return L('Ходы {a}–{b}: {r} на {v}.', '{a}–{b} жүрістер: {r} {v} күйінде.', 'Turns {a}–{b}: {r} stuck on {v}.', { a: t.from, b: t.to, r: roundsW(t.rounds), v: vpPrep(t.vp) });
    case 'sprint':
      return L('{p} рванул с {a} до {b} очков за {r}.', '{p} {r} ішінде {a}-ден {b} ұпайға жетті.', '{p} sprinted from {a} to {b} points in {r}.', { p: t.by.name, a: t.fromVp, b: t.toVp, r: roundsW(t.rounds) });
    case 'income':
      return (
        L('Получил {g} при ожидаемых {e}.', 'Күтілген {e} орнына {g} алдың.', 'You got {g} vs {e} expected.', { g: cardsAcc(t.got), e: Math.round(t.expected) }) +
        (t.top ? ' ' + L('У {p}: {g} при {e}.', '{p}: {g} / {e}.', '{p}: {g} vs {e}.', { p: t.top.name, g: t.top.got, e: Math.round(t.top.expected) }) : '')
      );
    case 'drought':
      return L('{r} ({n} бросков) без единой карты.', '{r} ({n} лақтырыс) бірде-бір карта жоқ.', '{r} ({n} rolls) without a single card.', { r: cap(roundsW(t.rounds)), n: t.rolls });
    case 'robbed':
      return L('Разбойник вставал на твои гексы {n} раз: украли {s}, недополучил {b}.', 'Қарақшы сенің гекстеріңе {n} рет тұрды: {s} ұрланды, {b} алынбады.', 'The robber hit your hexes {n} times: {s} stolen, {b} not produced.', { n: t.times, s: cardsW(t.stolen), b: cardsW(t.blocked) });
    case 'firstCity':
      return t.round
        ? L('Первый город — {a}-й круг', 'Бірінші қала — {a}-айналым', 'First city in round {a}', { a: t.round }) + (t.oppRound ? L(' (у соперников — {b}-й).', ' (қарсыластарда — {b}).', ' (rivals: round {b}).', { b: t.oppRound }) : '.')
        : L('Города так и не было.', 'Қала болмады.', 'You never built a city.');
  }
}

/** Действие в ленте ходов. */
export function actText(a: TimelineAct): string {
  switch (a.a) {
    case 'road':
      return L('дорога', 'жол', 'road');
    case 'settlement':
      return L('поселение', 'қоныс', 'settlement') + (a.spot ? ` (${pipsW(a.spot.pips)})` : '');
    case 'city':
      return L('город', 'қала', 'city') + (a.spot ? ` (${pipsW(a.spot.pips)})` : '');
    case 'dev':
      return L('карта развития', 'даму картасы', 'dev card');
    case 'play':
      return (
        { knight: L('воин', 'жауынгер', 'warrior'), roadBuilding: L('строительство дорог', 'жол салу', 'road building'), yearOfPlenty: L('изобретение', 'өнертабыс', 'year of plenty'), monopoly: L('монополия', 'монополия', 'monopoly') }[a.card] +
        (a.resource ? `: ${resName(a.resource)}${a.total !== undefined ? ` ×${a.total}` : ''}` : a.resources ? `: ${a.resources.map(resName).join(', ')}` : '')
      );
    case 'robber':
      return L('разбойник → {h}', 'қарақшы → {h}', 'robber → {h}', { h: hexLabel(a.hex) }) + (a.victim ? `, ${L('у', 'кімнен:', 'from')} ${who(a.victim)}${a.resource ? ` (${resName(a.resource)})` : ''}` : '');
    case 'bank':
      return `${a.giveCount} ${resName(a.give)} → ${a.receiveCount} ${resName(a.receive)}`;
    case 'trade':
      return L('обмен с {p}: {g} → {r}', '{p}-мен айырбас: {g} → {r}', 'trade with {p}: {g} → {r}', { p: who(a.with), g: resList(a.gave), r: resList(a.got) });
    case 'discard':
      return L('сброс {n}', '{n} тастады', 'discarded {n}', { n: a.count });
    case 'award':
      return (a.award === 'longestRoad' ? L('самая длинная дорога', 'ең ұзын жол', 'longest road') : L('самое большое войско', 'ең үлкен әскер', 'largest army')) + (a.to ? ` → ${who(a.to)}` : '');
    case 'left':
      return L('вышел, ходит бот', 'шықты, бот жүреді', 'left, a bot plays');
    case 'returned':
      return L('вернулся', 'оралды', 'returned');
    case 'joined':
      return L('сел вместо бота {b}', '{b} ботының орнына отырды', 'took the seat of bot {b}', { b: a.bot });
    case 'won':
      return L('победа', 'жеңіс', 'victory');
  }
}

export const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/** Пункт плана: «2 дороги и поселение», «город», «карта развития». */
export function unitLabel(u: PlanUnitInfo): string {
  switch (u.code) {
    case 'city':
      return L('город', 'қала', 'city');
    case 'settlement':
      return u.n > 1 ? L('{r} и поселение', '{r} және қоныс', '{r} and a settlement', { r: L(`${u.n - 1} ${ru3(u.n - 1, 'дорога', 'дороги', 'дорог')}`, `${u.n - 1} жол`, en(u.n - 1, 'road', 'roads')) }) : L('поселение', 'қоныс', 'settlement');
    case 'road':
      return u.n > 1 ? L(`${u.n} ${ru3(u.n, 'дорога', 'дороги', 'дорог')}`, `${u.n} жол`, en(u.n, 'road', 'roads')) : L('дорога', 'жол', 'road');
    case 'dev':
      return L('карта развития', 'даму картасы', 'development card');
    case 'bank':
      return L('обмен с банком', 'банкпен айырбас', 'bank trade');
    case 'offer':
      return L('предложение обмена', 'айырбас ұсынысы', 'trade offer');
  }
}

export function reasonText(r: PlanReason): string {
  switch (r) {
    case 'roadTaken':
      return L('дорогу уже заняли', 'жол бос емес', 'the road is taken');
    case 'roadNoLink':
      return L('дорога не связана с твоими', 'жол сенікімен жалғаспайды', 'the road isn’t connected');
    case 'noRoads':
      return L('дороги кончились', 'жол таусылды', 'no roads left');
    case 'spotTaken':
      return L('место заняли', 'орын бос емес', 'the spot is taken');
    case 'spotIllegal':
      return L('место стало недоступно', 'орын қолжетімсіз', 'the spot is no longer legal');
    case 'noSettlements':
      return L('поселения кончились', 'қоныс таусылды', 'no settlements left');
    case 'noCityBase':
      return L('там нет твоего поселения', 'онда сенің қонысың жоқ', 'no settlement of yours there');
    case 'noCities':
      return L('города кончились', 'қала таусылды', 'no cities left');
    case 'deckEmpty':
      return L('колода карт развития пуста', 'даму карталары бітті', 'the dev deck is empty');
  }
}
