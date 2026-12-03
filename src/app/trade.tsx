// Обмен: свой (с игроками и банком) и входящие предложения от активного игрока.
// Своя рука всегда видна сверху; условия — иконками, а не словами.

import { useEffect, useMemo, useRef, useState } from 'react';
import { conn } from '../client/conn';
import { tableHarvest } from './income';
import type { Action, PrivateView, PublicState, Resource, ResourceMap } from '../engine';
import { RESOURCES, emptyResources, hasResources } from '../engine';
import { RESOURCE_NAME, namesFrom } from '../i18n/ru';
import { HandMini, ResChips, TradeGrid, sum } from './widgets';
import { ResIcon } from './ResIcon';
import { STEP_ICON, STEP_LABEL, counterIdeas, incomingTradeHint, quickTrades } from './planner';
import { Icon } from './icons';
import { PLAYER_HEX } from '../ui/theme';
import { L } from '../i18n/l';
import { TRADE_LOOK_DEFAULT, setAutoTrade, setTradeLook, useAutoTrade, useTradeLook, type TradeLook } from './prefs';

type Send = (a: Action) => Promise<void>;

/** Обмен на одном экране: что отдаю, что хочу — и две кнопки: игрокам или банку. */
export function TradeSheet({ pub, priv, me, send, busy, bans = [], need, start, setup, setupDone, close }: { pub: PublicState; priv: PrivateView; me: string; send: Send; busy: boolean; bans?: string[]; /** Чего не хватает — сразу в «хочу». */ need?: Partial<ResourceMap>; /** Что отдаю — уже выбрано. */ start?: Partial<ResourceMap>; /** Открыты настройки окна. */ setup?: boolean; setupDone: () => void; /** Закрыть окно. */ close: () => void }) {
  const opponents = pub.order.filter((id) => id !== me && !pub.players[id].kicked);
  // Кому предложить: по умолчанию всем, кроме тех, с кем ты не торгуешь
  const look = useTradeLook();
  const everyone = opponents.filter((id) => !bans.includes(id));
  const [picked, setTo] = useState<string[]>(everyone);
  const to = look.who ? picked : everyone;
  const [give, setGive] = useState<ResourceMap>(() => ({ ...emptyResources(), ...start }));
  const [want, setWant] = useState<ResourceMap>(() => ({ ...emptyResources(), ...need }));
  const auto = useAutoTrade();
  const name = namesFrom(pub);
  const hand = priv.resources;
  const ratios = priv.tradeRatios;
  const mine = pub.order[pub.current] === me ? (pub.trades ?? (pub.trade ? [pub.trade] : [])) : [];

  // Значок у игрока: он добывает то, что ты хочешь
  const wanted = RESOURCES.filter((r) => want[r] > 0);
  const given = RESOURCES.filter((r) => give[r] > 0);
  const producers = useMemo(() => {
    const m = new Map<string, Resource>();
    if (!wanted.length) return m;
    const { supply } = tableHarvest(pub);
    for (const r of wanted) for (const b of supply.find((x) => x.r === r)?.by ?? []) if (!m.has(b.who)) m.set(b.who, r);
    return m;
  }, [wanted.join(','), pub.buildings, pub.robberHex]); // eslint-disable-line react-hooks/exhaustive-deps

  const free = !!pub.settings?.freeTrade;
  const filled = given.length > 0 && wanted.length > 0;
  const valid = (filled || (free && given.length + wanted.length > 0)) && to.length > 0;
  const all = to.length === opponents.length;
  const quick = look.quick ? quickTrades(hand) : [];

  // Банк: одна карта за курс. Что отдать — выбранное, а если не выбрано, то, чего больше всего
  const bankWant = wanted.length === 1 && want[wanted[0]] === 1 && pub.bank[wanted[0]] > 0 ? wanted[0] : undefined;
  const can = (r: Resource) => r !== bankWant && hand[r] >= ratios[r];
  const bankGive = !bankWant ? undefined : given.length === 1 ? (can(given[0]) ? given[0] : undefined) : given.length ? undefined : RESOURCES.filter(can).sort((a, b) => ratios[a] - ratios[b] || hand[b] - hand[a])[0];

  // Такое же предложение уже висит — второй раз не отправить
  const sent = valid && mine.some((t) => sameTerms(t.give, give) && sameTerms(t.want, want) && (t.to ?? opponents).length === to.length && to.every((id) => (t.to ?? opponents).includes(id)));
  const scroll = useRef<HTMLDivElement>(null);
  // Карты на руке изменились (обмен состоялся) — выбор с чистого листа
  const handKey = RESOURCES.map((r) => hand[r]).join(',');
  const seen = useRef(handKey);
  useEffect(() => {
    if (seen.current === handKey) return;
    seen.current = handKey;
    setGive(emptyResources());
    setWant(emptyResources());
  }, [handKey]);
  // Появилось предложение или ответ — полоска снова с начала, там самое важное
  const answers = mine.map((t) => `${t.id}:${Object.values(t.responses ?? {}).filter((r) => r.kind !== 'decline').length}`).join();
  useEffect(() => {
    if (scroll.current) scroll.current.scrollLeft = 0;
  }, [answers]);
  // Отказались все — предложение исчезло; на пару секунд говорим почему
  const [refused, setRefused] = useState(false);
  useEffect(() => conn.onEvents((events) => {
    if (events.some((e) => e.type === 'tradeCancelled' && e.refused && e.player === me)) setRefused(true);
  }), [me]);
  useEffect(() => {
    if (!refused) return;
    const t = setTimeout(() => setRefused(false), 4000);
    return () => clearTimeout(t);
  }, [refused]);
  const note = refused
    ? L('Никто не согласился — попробуй другие условия', 'Ешкім келіспеді — басқа шарт ұсын', 'Nobody agreed. Try different terms')
    : free && (given.length > 0) !== (wanted.length > 0)
      ? L('Пустая сторона значит «что угодно»', 'Бос жақ «кез келген» дегенді білдіреді', 'An empty side means "anything"')
      : '';

  const name1 = (ids: string[]) => ids.map(name).join(', ');
  const undo = canUndoBank(pub, priv);
  const offers = [...mine].reverse();
  const title =
    note ||
    (offers.some((t) => Object.entries(t.responses ?? {}).some(([id, r]) => r.kind !== 'decline' && !bans.includes(id)))
      ? L('Тебе ответили', 'Саған жауап берді', 'You got an answer')
      : mine.length
      ? L('Твои предложения', 'Сенің ұсыныстарың', 'Your offers')
      : quick.length
        ? L('Один обмен — и хватит на постройку:', 'Бір айырбас — құрылысқа жетеді:', 'One trade away from building:')
        : undo
          ? L('Последний обмен', 'Соңғы айырбас', 'Last trade')
          : L('Предложения', 'Ұсыныстар', 'Offers'));

  return (
    <div className={`trade-sheet size-${look.size} ${look.main === 'right' ? 'main-right' : ''}`}>
      {setup && <TradeSetup auto={auto} done={setupDone} />}
      <div className="tp-scroll">
      {/* Полоска постоянной высоты: предложения, ответы, готовые обмены. Карты и кнопки под ней не сдвигаются */}
      <div className="tp-slot">
        <small role="status">{title}</small>
        <div className="tp-strip" ref={scroll} data-drawer-no-drag>
          {offers.flatMap((t) => Object.keys(t.responses ?? {}).filter((id) => t.responses[id].kind !== 'decline' && !bans.includes(id)).sort((a, b) => Number(t.responses[a].kind === 'counter') - Number(t.responses[b].kind === 'counter')).map((id) => <AnswerRow key={`${t.id}-${id}`} pub={pub} priv={priv} t={t} id={id} busy={busy} send={send} />))}
          {offers.map((t) => {
            const asked = pub.order.filter((id) => id !== me && (!t.to || t.to.includes(id)) && !bans.includes(id));
            const wait = asked.filter((id) => !t.responses?.[id]);
            const no = asked.filter((id) => t.responses?.[id]?.kind === 'decline');
            return (
              <div key={t.id} className="tp-offer">
                <span className="tp-offer-t">
                  <ResChips value={t.give} empty={L('что угодно', 'кез келген', 'anything')} />
                  <Icon name="next" size={14} />
                  <ResChips value={t.want} empty={L('что угодно', 'кез келген', 'anything')} />
                </span>
                <small>{wait.length ? `${L('думают', 'ойланып жатыр', 'thinking')}: ${name1(wait)}` : no.length ? `${L('отказ', 'бас тартты', 'declined')}: ${name1(no)}` : L('все согласны', 'бәрі келіседі', 'everyone agrees')}</small>
                <button className="offer-x" disabled={busy} onClick={() => send({ type: 'cancelTrade', tradeId: t.id })} aria-label={L('Отменить предложение', 'Ұсынысты болдырмау', 'Cancel offer')}>
                  <Icon name="close" size={16} />
                </button>
              </div>
            );
          })}
          {undo && <UndoBank pub={pub} busy={busy} send={send} className="btn tp-undo" />}
          {quick.map((q) => (
            <button
              key={q.goal}
              className="tp-q"
              aria-pressed={sum(give) === 1 && sum(want) === 1 && give[q.give] === 1 && want[q.want] === 1}
              onClick={() => {
                setGive({ ...emptyResources(), [q.give]: 1 });
                setWant({ ...emptyResources(), [q.want]: 1 });
              }}
            >
              <span>
                <ResIcon r={q.give} size={22} /> <Icon name="next" size={13} /> <ResIcon r={q.want} size={22} />
              </span>
              <b>
                <Icon name={STEP_ICON[q.goal]} size={14} /> {q.goal === 'devCard' ? L('Карта', 'Карта', 'Card') : STEP_LABEL[q.goal]}
              </b>
            </button>
          ))}
          {!offers.length && !undo && !quick.length && <p className="tp-empty">{L('Здесь появятся твои предложения и ответы игроков', 'Мұнда ұсыныстарың мен ойыншылардың жауаптары шығады', 'Your offers and the answers will show here')}</p>}
        </div>
      </div>
      <TradeGrid
        flip={look.low === 'give'}
        give={give}
        want={want}
        hand={hand}
        ratios={ratios}
        onChange={(g, w) => {
          setGive(g);
          setWant(w);
        }}
      />
      <button className="tp-auto" aria-pressed={auto} onClick={() => setAutoTrade(!auto)}>
        <span className={`switch ${auto ? 'on' : ''}`} aria-hidden />
        <span>{auto ? L('Менять сразу с первым согласным', 'Бірінші келіскенмен бірден айырбастау', 'Trade at once with the first yes') : L('Я сам выберу, с кем меняться', 'Кіммен айырбастайтынымды өзім таңдаймын', 'I pick who to trade with')}</span>
      </button>
      </div>
      <div className="tp-foot">
      {look.who && <div className="tp-to" data-drawer-no-drag role="group" aria-label={L('Кому предложить', 'Кімге ұсыну', 'Offer to')}>
        {opponents.map((id) => {
          const on = to.includes(id);
          const banned = bans.includes(id);
          const pl = pub.players[id];
          const makes = producers.get(id);
          return (
            <button
              key={id}
              className={`${on ? 'on' : ''} ${banned ? 'banned' : ''}`}
              aria-pressed={on}
              aria-label={`${name(id)}${banned ? L(', ты с ним не торгуешь', ', онымен сауда жасамайсың', ", you don't trade with them") : ''}`}
              onClick={() => {
                if (banned) {
                  conn.send({ t: 'ban', player: id, on: false });
                  setTo((t) => [...t, id]);
                  return;
                }
                setTo((t) => (on ? t.filter((x) => x !== id) : [...t, id]));
              }}
            >
              <i style={{ background: PLAYER_HEX[pl.color] }}>{banned ? <Icon name="ban" size={12} /> : on ? <Icon name="check" size={12} /> : null}</i>
              <span>{name(id)}</span>
              {makes && !banned ? <ResIcon r={makes} size={18} /> : <small>{pl.resourceCount}</small>}
            </button>
          );
        })}
      </div>}
        <div className="tp-go">
          <button
            className="btn primary big"
            disabled={!valid || busy || sent}
            onClick={async () => {
              setRefused(false);
              await send({ type: 'offerTrade', give, want, ...(all ? {} : { to }) });
              if (look.close) close();
            }}
          >
            <Icon name="users" size={20} />
            {sent ? L('Ждём ответа', 'Жауап күтеміз', 'Waiting') : !look.who ? L('Игрокам', 'Ойыншыларға', 'To players') : to.length === 0 ? L('Выбери, кому', 'Кімге екенін таңда', 'Choose who') : all ? L('Игрокам', 'Ойыншыларға', 'To players') : to.length === 1 ? name(to[0]) : L('Игрокам: {n}', 'Ойыншыларға: {n}', 'Players: {n}', { n: to.length })}
          </button>
          <button
            className="btn big"
            disabled={!bankGive || busy}
            onClick={async () => {
              await send({ type: 'bankTrade', give: bankGive!, receive: bankWant! });
              setGive(emptyResources());
              setWant(emptyResources());
            }}
          >
            <Icon name="bank" size={20} />
            {bankGive ? (
              <>
                {ratios[bankGive]} <ResIcon r={bankGive} size={22} /> <Icon name="next" size={13} /> 1 <ResIcon r={bankWant!} size={22} />
              </>
            ) : (
              L('Банк', 'Банк', 'Bank')
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Можно ли отменить последний обмен с банком: полученные карты на месте и курс тот же. */
export function canUndoBank(pub: PublicState, priv: PrivateView): boolean {
  const t = pub.lastBank;
  return !!t && pub.phase === 'main' && priv.resources[t.receive] >= t.receiveCount && priv.tradeRatios[t.give] * t.receiveCount === t.giveCount && pub.bank[t.give] >= t.giveCount;
}

/** «Отменить обмен с банком: 4 дерева → 1 руда». */
export function UndoBank({ pub, busy, send, className }: { pub: PublicState; busy: boolean; send: Send; className: string }) {
  const t = pub.lastBank!;
  return (
    <button className={className} disabled={busy} onClick={() => void send({ type: 'undoBankTrade' })} aria-label={L('Отменить обмен с банком', 'Банкпен айырбасты болдырмау', 'Undo the bank trade')}>
      <Icon name="undo" size={18} /> {L('Отменить обмен:', 'Айырбасты болдырмау:', 'Undo trade:')} {t.giveCount} <ResIcon r={t.give} size={20} /> → {t.receiveCount} <ResIcon r={t.receive} size={20} />
    </button>
  );
}

/** Предложение от активного игрока — для остальных. */
export function IncomingTrade({ pub, priv, me, send, busy, done }: { pub: PublicState; priv: PrivateView; me: string; send: Send; busy: boolean; done?: () => void }) {
  const trade = pub.trade!;
  const from = namesFrom(pub)(pub.order[pub.current]);
  const mine = trade.responses?.[me];
  const [counter, setCounter] = useState(!mine);
  // С точки зрения отвечающего: «отдаю» = то, что хочет активный; «получаю» = то, что он отдаёт
  // Нечем ответить — встречное сразу заполнено готовым вариантом (можно поправить)
  const idea = counterIdeas(trade.want, trade.give, priv.resources)[0];
  const [myGive, setMyGive] = useState<ResourceMap>(() => ({ ...emptyResources(), ...(idea?.give ?? clampTo({ ...trade.want }, priv.resources)) }));
  const [myGet, setMyGet] = useState<ResourceMap>(() => ({ ...emptyResources(), ...(idea?.get ?? trade.give) }));
  const canAccept = sum(trade.want) > 0 && sum(trade.give) > 0 && hasResources(priv.resources, trade.want);
  const hint = incomingTradeHint(trade.want, trade.give, priv.resources);

  if (counter) {
    const valid = sum(myGive) > 0 && sum(myGet) > 0;
    return (
      <div className="stack">
        <TradeGrid
          give={myGive}
          want={myGet}
          hand={priv.resources}
          wantLabel={L('Получаю', 'Аламын', 'Receive')}
          free={!!pub.settings?.freeTrade}
          onChange={(g, w) => {
            setMyGive(g);
            setMyGet(w);
          }}
        />
        <div className="row">
          <button className="btn ghost grow" onClick={() => setCounter(false)}>
            {L('Назад', 'Артқа', 'Back')}
          </button>
          <button
            className="btn primary grow"
            disabled={!valid || busy}
            onClick={async () => {
              await send({ type: 'respondTrade', tradeId: trade.id, kind: 'counter', give: myGet, want: myGive });
              setCounter(false);
              done?.();
            }}
          >
            {L('Предложить {name}', '{name} адамына ұсыну', 'Offer to {name}', { name: from })}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="stack">
      <HandMini hand={priv.resources} />
      <div className="terms-card">
        <div className="tc-side">
          <span className="tc-l">{L('Ты отдаёшь', 'Сен бересің', 'You give')}</span>
          <ResChips value={trade.want} empty={L('что угодно', 'кез келген', 'anything')} />
        </div>
        <Icon name="trade" size={20} className="tc-arrow" />
        <div className="tc-side">
          <span className="tc-l">{L('Ты получаешь', 'Сен аласың', 'You get')}</span>
          <ResChips value={trade.give} empty={L('что угодно', 'кез келген', 'anything')} />
        </div>
      </div>
      <div className={`hint-card ${hint.canAccept ? 'good' : ''}`}>
        <Icon name="bulb" size={18} /> {hint.text}
      </div>
      {mine && <p className="faint small center">{L('Твой ответ: {a}', 'Сенің жауабың: {a}', 'Your answer: {a}', { a: mine.kind === 'accept' ? L('согласен', 'келісемін', 'agree') : mine.kind === 'decline' ? L('отказ', 'бас тарту', 'decline') : L('встречное', 'қарсы ұсыныс', 'counteroffer') })}</p>}
      <div className="row">
        <button className="btn grow" disabled={busy} onClick={() => void send({ type: 'respondTrade', tradeId: trade.id, kind: 'decline' }).then(done)}>
          {L('Отказ', 'Бас тарту', 'Decline')}
        </button>
        <button className="btn grow" onClick={() => setCounter(true)}>
          {L('Встречное', 'Қарсы ұсыныс', 'Counter')}
        </button>
        <button className="btn primary grow" disabled={!canAccept || busy} onClick={() => void send({ type: 'respondTrade', tradeId: trade.id, kind: 'accept' }).then(done)}>
          {L('Согласен', 'Келісемін', 'Agree')}
        </button>
      </div>
    </div>
  );
}

function clampTo(m: ResourceMap, hand: ResourceMap): ResourceMap {
  const out = { ...m };
  for (const r of RESOURCES) out[r] = Math.min(out[r], hand[r]);
  return out;
}

export { RESOURCE_NAME };

type Offer = NonNullable<PublicState['trade']>;

/** Настройки окна обмена: у каждого своя рука и свои привычки. Хранятся на устройстве. */
function TradeSetup({ auto, done }: { auto: boolean; done: () => void }) {
  const look = useTradeLook();
  const seg = <K extends keyof TradeLook>(key: K, label: string, opts: [TradeLook[K], string][]) => (
    <div className="ts-row">
      <span>{label}</span>
      <div className="seg" role="group" aria-label={label}>
        {opts.map(([v, t]) => (
          <button key={t} aria-pressed={look[key] === v} onClick={() => setTradeLook({ [key]: v } as Partial<TradeLook>)}>
            {t}
          </button>
        ))}
      </div>
    </div>
  );
  const flag = (label: string, on: boolean, set: (v: boolean) => void) => (
    <button className="ts-flag" role="switch" aria-checked={on} onClick={() => set(!on)}>
      <span>{label}</span>
      <span className={`switch ${on ? 'on' : ''}`} aria-hidden />
    </button>
  );
  return (
    <div className="tp-setup">
      <div className="ts-list">
        {seg('size', L('Размер карт', 'Карта өлшемі', 'Card size'), [
          ['small', L('Мелкие', 'Кіші', 'Small')],
          ['normal', L('Обычные', 'Қалыпты', 'Normal')],
          ['big', L('Крупные', 'Үлкен', 'Big')],
        ])}
        {seg('low', L('Ближе к пальцу', 'Саусаққа жақын', 'Closer to the thumb'), [
          ['want', L('Хочу', 'Қалаймын', 'I want')],
          ['give', L('Отдаю', 'Беремін', 'I give')],
        ])}
        {seg('main', L('Кнопка «Игрокам»', '«Ойыншыларға» түймесі', '"To players" button'), [
          ['left', L('Слева', 'Сол жақта', 'Left')],
          ['right', L('Справа', 'Оң жақта', 'Right')],
        ])}
        {seg('close', L('После предложения', 'Ұсыныстан кейін', 'After an offer'), [
          [false, L('Остаться', 'Қалу', 'Stay')],
          [true, L('Закрыть', 'Жабу', 'Close')],
        ])}
        {flag(L('Готовые обмены', 'Дайын айырбастар', 'Ready trades'), look.quick, (v) => setTradeLook({ quick: v }))}
        {flag(L('Выбирать, кому предложить', 'Кімге ұсынуды таңдау', 'Choose who to offer to'), look.who, (v) => setTradeLook({ who: v }))}
        {flag(L('Менять сразу с первым согласным', 'Бірінші келіскенмен бірден айырбастау', 'Trade at once with the first yes'), auto, setAutoTrade)}
      </div>
      <div className="ts-foot">
        <button className="btn big" onClick={() => setTradeLook(TRADE_LOOK_DEFAULT)}>
          {L('Как было', 'Бастапқы', 'Reset')}
        </button>
        <button className="btn primary big" onClick={done}>
          {L('Готово', 'Дайын', 'Done')}
        </button>
      </div>
    </div>
  );
}

const sameTerms = (a: ResourceMap, b: ResourceMap) => RESOURCES.every((r) => (a[r] ?? 0) === (b[r] ?? 0));

/** Ответ игрока. Согласие — одна кнопка; встречное — другие условия, поэтому в два нажатия. */
export function AnswerRow({ pub, priv, t, id, busy, send }: { pub: PublicState; priv: PrivateView; t: Offer; id: string; busy: boolean; send: Send }) {
  const r = t.responses[id];
  const counter = r?.kind === 'counter';
  const terms = r?.kind === 'counter' ? r : t;
  const key = `${r?.kind}-${JSON.stringify(terms.give)}-${JSON.stringify(terms.want)}`;
  const pl = pub.players[id];
  const enough = hasResources(priv.resources, terms.give);
  if (!r || r.kind === 'decline') return null;
  return (
    <div className={`ans ${counter ? 'counter' : 'accept'}`}>
      <span className="tw-ava" style={{ width: 34, height: 34, background: PLAYER_HEX[pl.color], color: pl.color === 'white' ? '#11161d' : '#fff' }}>
        {pl.name.charAt(0).toUpperCase()}
      </span>
      <span className="ans-t">
        <b>{pl.name}</b>
        {counter ? (
          <>
            {enough && <small>{L('другие: отдашь → получишь', 'басқа: бересің → аласың', 'new: you give → you get')}</small>}
            <span className="ans-terms">
              <ResChips value={terms.give} />
              <Icon name="next" size={14} />
              <ResChips value={terms.want} />
            </span>
          </>
        ) : (
          <small>{L('готов меняться', 'айырбасқа келіседі', 'agrees to trade')}</small>
        )}
        {!enough && <small className="no">{L('у тебя не хватает карт', 'сенде карта жетпейді', "you don't have the cards")}</small>}
      </span>
      <SafeConfirm key={key} twice={counter && !(sameTerms(terms.give, t.give) && sameTerms(terms.want, t.want))} disabled={busy || !enough} onGo={() => void send({ type: 'confirmTrade', tradeId: t.id, with: id, expect: { give: terms.give, want: terms.want } })} />
    </div>
  );
}

/** Кнопка, которую нельзя нажать случайно: первые 0,7 с после появления не работает, встречное — в два нажатия. */
function SafeConfirm({ twice, disabled, onGo }: { twice: boolean; disabled: boolean; onGo: () => void }) {
  const [armed, setArmed] = useState(false);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setArmed(true), 700);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!asked) return;
    setArmed(false);
    const a = setTimeout(() => setArmed(true), 350);
    const t = setTimeout(() => setAsked(false), 4000);
    return () => {
      clearTimeout(a);
      clearTimeout(t);
    };
  }, [asked]);
  return (
    <button className={`btn ${twice && !asked ? '' : 'primary'}`} disabled={disabled || !armed} onClick={() => (twice && !asked ? setAsked(true) : onGo())}>
      {twice ? (asked ? L('Точно меняем', 'Иә, айырбастау', 'Yes, trade') : L('Принять', 'Қабылдау', 'Accept')) : L('Обмен', 'Айырбас', 'Trade')}
    </button>
  );
}
