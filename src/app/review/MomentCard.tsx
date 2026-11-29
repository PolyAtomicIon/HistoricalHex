// Ключевой момент как инфографика: рука — значками, «ты» и «лучше» — двумя строками с цветом как на карте,
// что давал лучший вариант — плашками. Текста минимум: всё читается за пару секунд.

import type { ReactNode } from 'react';
import type { DecisionOption, Moment, Res, ResCount, WhyPart } from '../../review/types';
import { L } from '../../i18n/l';
import { Icon, type IconName } from '../icons';
import { ResIcon } from '../ResIcon';
import { hexLabel, optionLabel, reasonText, spotLabel, unitLabel } from './momentText';

const cardsRu = (n: number) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'карта' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'карты' : 'карт'}`;
const total = (c?: ResCount) => Object.values(c ?? {}).reduce((a, b) => a + (b ?? 0), 0);

/** Набор карт значками: «[руда]×3 [зерно]×2». */
function Cards({ c }: { c?: ResCount }) {
  return (
    <span className="mc-cost">
      {ORDER.filter((r) => (c?.[r] ?? 0) > 0).map((r) => (
        <span key={r}>
          <ResIcon r={r} size={18} />×{c![r]}
        </span>
      ))}
    </span>
  );
}

/** Цена варианта и откуда карты: «стоит [руда]×3 [зерно]×2 · обмен у Айгерим: [дерево] → [зерно]». */
function CostLine({ o }: { o: DecisionOption }) {
  if (!o.cost || !total(o.cost)) return null;
  return (
    <>
      {L('стоит', 'бағасы', 'costs')} <Cards c={o.cost} />
      {o.trade ? (
        <>
          {' · '}
          {L('обмен с {p}:', '{p}-мен айырбас:', 'trade with {p}:', { p: o.trade.with.name })} <Cards c={o.trade.give} /> → <Cards c={o.trade.get} />
        </>
      ) : o.bank?.length ? (
        <>
          {' · '}
          {L('обмен в банке', 'банкте айырбас', 'bank trade')}
        </>
      ) : (
        <> · {L('всё есть на руке', 'бәрі қолда бар', 'all in hand')}</>
      )}
    </>
  );
}

const turnsRu = (n: number) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'ход' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'хода' : 'ходов'}`;
const ORDER: Res[] = ['brick', 'wood', 'sheep', 'wheat', 'ore'];

function Hand({ hand }: { hand?: ResCount }) {
  const cards = ORDER.flatMap((r) => Array.from({ length: Math.min(hand?.[r] ?? 0, 6) }, () => r));
  return (
    <div className="mc-hand">
      <span className="mc-k">{L('На руке', 'Қолда', 'In hand')}</span>
      <span className="mc-cards">
        {cards.length ? cards.map((r, k) => <ResIcon key={k} r={r} size={26} className="mc-card" />) : <em>{L('пусто', 'бос', 'nothing')}</em>}
      </span>
    </div>
  );
}

/** Что дал бы вариант — 1–3 плашки по самым весомым причинам. */
function chipsOf(o?: DecisionOption): { icon: IconName; text: string }[] {
  if (!o) return [];
  const out: { icon: IconName; text: string }[] = [];
  const add = (icon: IconName, text: string) => !out.some((x) => x.text === text) && out.push({ icon, text });
  for (const w of [...o.why].filter((x) => x.v > 0).sort((a, b) => b.v - a.v) as WhyPart[]) {
    const n = w.n ?? 0;
    if (w.k === 'win') add('crown', L('победа', 'жеңіс', 'the win'));
    else if (w.k === 'lr') add('road', L('+2 очка: самая длинная дорога', '+2 ұпай: ең ұзын жол', '+2: longest road'));
    else if (w.k === 'army') add('army', L('+2 очка: самое большое войско', '+2 ұпай: ең үлкен әскер', '+2: largest army'));
    else if (w.k === 'vp') add('star', L('+1 очко', '+1 ұпай', '+1 point'));
    else if (w.k === 'prod' && n) {
      // точки под числами → карты: из 36 исходов двух кубиков число с n точками выпадает n раз
      const x = Math.max(1, Math.round((n * 10) / 36));
      add('dice', L('≈ +{c} за 10 бросков', '10 лақтырыста ≈ +{x} карта', '≈ +{x} cards per 10 rolls', { c: cardsRu(x), x }));
    }
    else if (w.k === 'spot' && n >= 5) add('house', L('путь к месту на {n}', '{n} нүктелі орынға жол', 'path to a {n}-pip spot', { n }));
    else if (w.k === 'newRes') add('plus', L('новый ресурс', 'жаңа ресурс', 'new resource'));
    else if (w.k === 'harbor') add('bank', L('гавань', 'айлақ', 'harbor'));
    else if (w.k === 'block') add('ban', L('режет доход соперникам', 'қарсылас табысын кеседі', 'cuts rivals’ income'));
    else if (w.k === 'leader') add('crown', L('бьёт по лидеру', 'көшбасшыға соққы', 'hits the leader'));
    else if (w.k === 'unblock') add('up', L('твой гекс снова работает', 'гексің қайта жұмыс істейді', 'frees your hex'));
    else if (w.k === 'dev') add('cards', L('карта развития', 'даму картасы', 'dev card'));
    else if (w.k === 'lrStep' && n) add('road', L('ближе к самой длинной', 'ең ұзынға жақын', 'closer to longest road'));
    if (out.length >= 3) break;
  }
  return out;
}

function Row({ tone, label, text, extra, sub }: { tone: 'me' | 'best'; label: string; text: ReactNode; extra?: ReactNode; sub?: ReactNode }) {
  return (
    <div className={`mc-row ${tone}`}>
      <i />
      <span className="mc-v">
        <span className="mc-k">{label}</span>
        <b>{text}</b>
        {extra && <span className="mc-x">{extra}</span>}
        {sub && <span className="mc-x">{sub}</span>}
      </span>
    </div>
  );
}

const via = (o: DecisionOption) => (o.trade ? L('обмен с {p}', '{p}-мен айырбас', 'trade with {p}', { p: o.trade.with.name }) : o.bank?.length ? L('через банк', 'банк арқылы', 'via bank') : undefined);
const pipsN = (n: number) => L(`${n} ${n % 10 === 1 && n % 100 !== 11 ? 'точка' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'точки' : 'точек'}`, `${n} нүкте`, `${n} pips`);

/** Гексы места или разбойника — жетонами как на поле: значок ресурса и число. Те же гексы обведены на карте. */
function Tokens({ o, what, robber }: { o: DecisionOption; what?: string; robber?: string }) {
  const hexes = o.spot ? o.spot.hexes.filter((h) => h.res) : o.hex?.res ? [o.hex] : [];
  if (!hexes.length) return <>{short(o)}</>;
  return (
    <span className="mc-tokens">
      {what && <span className="mc-what">{what}</span>}
      {hexes.map((h) => (
        <span key={h.id} className={`mc-tok ${h.id === robber && o.code !== 'hex' ? 'robbed' : ''}`} title={h.id === robber ? L('под разбойником', 'қарақшы астында', 'under the robber') : undefined}>
          <ResIcon r={h.res!} size={20} />
          <b className={h.number === 6 || h.number === 8 ? 'hot' : ''}>{h.number}</b>
          {h.id === robber && o.code !== 'hex' && <Icon name="ban" size={14} />}
        </span>
      ))}
      {o.spot && <em>{pipsN(o.spot.pips)}</em>}
      {o.code === 'hex' && o.victim && <em>{L('украсть у {p}', '{p}-дан ұрлау', 'steal from {p}', { p: o.victim.me ? L('себя', 'өзің', 'you') : o.victim.name })}</em>}
    </span>
  );
}
const what = (o: DecisionOption) => (o.code === 'city' ? L('город', 'қала', 'city') : o.code === 'settlement' ? L('поселение', 'қоныс', 'settlement') : undefined);
/** Текст строки: у мест и разбойника — жетоны гексов, иначе короткое название. */
let robberNow: string | undefined;
const cell = (o: DecisionOption): ReactNode => (o.spot || o.hex ? <Tokens o={o} what={what(o)} robber={robberNow} /> : short(o));

const short = (o: DecisionOption): string => {
  switch (o.code) {
    case 'end':
      return L('закончил ход, ничего не построив', 'ештеңе салмай аяқтадың', 'ended the turn, built nothing');
    case 'road':
      return L('дорога', 'жол', 'road');
    case 'settlement':
      return L('поселение', 'қоныс', 'settlement');
    case 'city':
      return L('город', 'қала', 'city');
    case 'dev':
      return L('карта развития', 'даму картасы', 'dev card');
    case 'hex':
      return `${hexLabel(o.hex)}${o.victim ? ` · ${L('у', '', 'from')} ${o.victim.me ? L('себя', 'өзің', 'you') : o.victim.name}` : ''}`.trim();
    case 'spot':
      return spotLabel(o.spot);
    default:
      return optionLabel(o);
  }
};

/** Есть ли у момента инфографика (иначе остаётся текст). */
export const hasCard = (m: Moment) => m.kind === 'option' || m.kind === 'robber' || m.kind === 'plan' || m.kind === 'goodOption' || m.kind === 'setup';

/** since — с какого хода в разборе этот же план (та же цель). */
export function MomentCard({ m, since, robber }: { m: Moment; since?: number; /** Гекс разбойника в этот момент. */ robber?: string }) {
  robberNow = robber;
  const you = L('Ты', 'Сен', 'You');
  const better = L('Лучше', 'Жақсырақ', 'Better');
  let rows: ReactNode;
  let chips: { icon: IconName; text: string }[] = [];
  let hand: ResCount | undefined;
  let late: string | undefined;
  let note: string | undefined;
  switch (m.kind) {
    case 'option':
      hand = m.hand;
      chips = chipsOf(m.best);
      rows = (
        <>
          <Row tone="me" label={you} text={cell(m.chosen)} extra={m.repeat > 1 ? L('×{n} подряд', 'қатарынан ×{n}', '×{n} in a row', { n: m.repeat }) : undefined} />
          <Row tone="best" label={better} text={cell(m.best)} extra={<CostLine o={m.best} />} />
        </>
      );
      if (m.doneTurn) late = L('Сделал только на ходу {t}, на {d} позже.', 'Тек {t}-жүрісте жасадың, {d} жүрістен кейін.', 'You only did it on turn {t}, {d} turns later.', { t: m.doneTurn, d: L(turnsRu(m.doneTurn - m.turn), String(m.doneTurn - m.turn), String(m.doneTurn - m.turn)) });
      break;
    case 'robber':
      chips = chipsOf(m.best);
      rows = (
        <>
          <Row tone="me" label={you} text={cell(m.chosen)} />
          <Row tone="best" label={better} text={cell(m.best)} />
        </>
      );
      if (m.leader && m.reason === 'leaderIgnored') note = L('Лидер {p} ({v}) остался нетронут.', 'Көшбасшы {p} ({v}) аман қалды.', 'Leader {p} ({v}) was left alone.', { p: m.leader.name, v: L(`${m.leader.vp} оч.`, `${m.leader.vp} ұп.`, `${m.leader.vp} pts`) });
      break;
    case 'plan':
      hand = m.hand;
      chips = m.severity === 'good' ? [] : chipsOf(m.best);
      rows = (
        <>
          <Row
            tone="me"
            label={L('Твой план', 'Жоспарың', 'Your plan')}
            text={unitLabel(m.planned)}
            extra={
              total(m.planned.missing) ? (
                <>
                  {L('не хватает', 'жетпейді', 'missing')} <Cards c={m.planned.missing} />
                </>
              ) : undefined
            }
            sub={since && since < m.turn ? L('этот план стоял с хода {t}', 'бұл жоспар {t}-жүрістен бері тұрды', 'this plan sat there since turn {t}', { t: since }) : undefined}
          />
          {m.severity !== 'good' && <Row tone="best" label={better} text={cell(m.best)} extra={<CostLine o={m.best} />} />}
        </>
      );
      if (m.code === 'planBlocked' && m.planned.reason) note = reasonText(m.planned.reason);
      else if (m.severity !== 'good') {
        const k = total(m.planned.missing);
        const b = what(m.best) ?? short(m.best);
        note =
          k > 0
            ? L('{b} — в этот ход и сразу очко. Плану не хватает ещё {k}: это несколько ходов ожидания.', '{b} — осы жүрісте, бірден ұпай. Жоспарға тағы {k} карта жетпейді: бұл бірнеше жүріс күту.', '{b} now, with a point at once. The plan still needs {k} cards: several turns of waiting.', { b: b[0].toUpperCase() + b.slice(1), k: L(cardsRu(k), String(k), String(k)) })
            : L('{b} давал больше, чем первый шаг плана.', '{b} жоспардың бірінші қадамынан көбірек береді.', '{b} gave more than the plan’s first step.', { b: b[0].toUpperCase() + b.slice(1) });
      }
      break;
    case 'goodOption':
      hand = m.hand;
      chips = chipsOf(m.chosen);
      rows = <Row tone="best" label={you} text={cell(m.chosen)} />;
      break;
    case 'setup':
      chips = m.severity === 'good' ? chipsOf(m.chosen) : chipsOf(m.best);
      rows = (
        <>
          <Row tone="me" label={you} text={cell(m.chosen)} />
          {m.severity !== 'good' && <Row tone="best" label={better} text={cell(m.best)} />}
        </>
      );
      break;
    default:
      return null;
  }
  return (
    <div className="mc">
      {hand && <Hand hand={hand} />}
      <div className="mc-rows">{rows}</div>
      {chips.length > 0 && (
        <div className="mc-chips">
          {chips.map((c) => (
            <span key={c.text}>
              <Icon name={c.icon} size={16} />
              {c.text}
            </span>
          ))}
        </div>
      )}
      {note && <p className="mc-note">{note}</p>}
      {late && (
        <p className="mc-late">
          <Icon name="timer" size={16} /> {late}
        </p>
      )}
    </div>
  );
}
