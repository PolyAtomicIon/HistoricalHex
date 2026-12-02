// Обмен: свой (с игроками и банком) и входящие предложения от активного игрока.
// Своя рука всегда видна сверху; условия — иконками, а не словами.

import { useMemo, useState } from 'react';
import { conn } from '../client/conn';
import { tableHarvest } from './income';
import type { Action, PrivateView, PublicState, Resource, ResourceMap } from '../engine';
import { RESOURCES, emptyResources, hasResources } from '../engine';
import { RESOURCE_NAME, namesFrom } from '../i18n/ru';
import { HandMini, ResChips, ResourcePicker, TradeGrid, sum } from './widgets';
import { ResIcon } from './ResIcon';
import { counterIdeas, incomingTradeHint } from './planner';
import { Icon } from './icons';
import { Sheet } from './Sheet';
import { PLAYER_HEX } from '../ui/theme';
import { L } from '../i18n/l';
import { setAutoTrade, useAutoTrade } from './prefs';

type Send = (a: Action) => Promise<void>;

export function TradeSheet({ pub, priv, me, send, busy, bans = [], need }: { pub: PublicState; priv: PrivateView; me: string; send: Send; busy: boolean; bans?: string[]; /** Чего не хватает — сразу в «хочу». */ need?: Partial<ResourceMap> }) {
  const [tab, setTab] = useState<'players' | 'bank'>(pub.trade ? 'players' : 'players');
  return (
    <div className="trade-sheet stack">
      <HandMini hand={priv.resources} />
      <div className="seg">
        <button aria-pressed={tab === 'players'} onClick={() => setTab('players')}>
          {L('С игроками', 'Ойыншылармен', 'With players')}
        </button>
        <button aria-pressed={tab === 'bank'} onClick={() => setTab('bank')}>
          {L('С банком', 'Банкпен', 'With bank')}
        </button>
      </div>
      {tab === 'players' ? <PlayersTrade pub={pub} priv={priv} me={me} send={send} busy={busy} bans={bans} need={need} /> : <BankTrade pub={pub} priv={priv} send={send} busy={busy} need={need} />}
    </div>
  );
}

function PlayersTrade({ pub, priv, me, send, busy, bans, need }: { pub: PublicState; priv: PrivateView; me: string; send: Send; busy: boolean; bans: string[]; need?: Partial<ResourceMap> }) {
  const opponents = pub.order.filter((id) => id !== me && !pub.players[id].kicked);
  // Кому предложить: по умолчанию всем, кроме тех, с кем ты не торгуешь
  const [to, setTo] = useState<string[]>(() => opponents.filter((id) => !bans.includes(id)));
  const [give, setGive] = useState<ResourceMap>(emptyResources());
  const [want, setWant] = useState<ResourceMap>(() => ({ ...emptyResources(), ...need }));
  const name = namesFrom(pub);
  const mine = pub.order[pub.current] === me ? (pub.trades ?? (pub.trade ? [pub.trade] : [])) : [];

  // Подсказка: кто добывает то, что ты хочешь, — им и стоит предлагать
  const wanted = RESOURCES.filter((r) => want[r] > 0);
  const producers = useMemo(() => {
    const m = new Map<string, Resource[]>();
    if (!wanted.length) return m;
    const { supply } = tableHarvest(pub);
    for (const r of wanted)
      for (const b of supply.find((x) => x.r === r)?.by ?? [])
        if (b.who !== me && opponents.includes(b.who) && !m.get(b.who)?.includes(r)) m.set(b.who, [...(m.get(b.who) ?? []), r]);
    return m;
  }, [wanted.join(','), pub.buildings, pub.robberHex]); // eslint-disable-line react-hooks/exhaustive-deps

  const free = !!pub.settings?.freeTrade;
  const auto = useAutoTrade();
  const anyGive = free && sum(give) === 0 && sum(want) > 0;
  const anyWant = free && sum(want) === 0 && sum(give) > 0;
  const valid = (anyGive || anyWant || (sum(give) > 0 && sum(want) > 0)) && to.length > 0;
  const all = to.length === opponents.length;
  return (
    <div className="stack">
      {mine.length > 0 && <MyOffers pub={pub} priv={priv} me={me} send={send} busy={busy} bans={bans} mine={mine} />}
      <TradeGrid
        give={give}
        want={want}
        hand={priv.resources}
        onChange={(g, w) => {
          setGive(g);
          setWant(w);
        }}
      />
      {/* Кому — аватарки игроков в одну строку (как в верхней панели): выбран — цветной, нет — приглушён.
          Значок ресурса — он добывает то, что ты хочешь. Перечёркнутый — ты с ним не торгуешь (нажми — снять). */}
      <div className="trade-to" role="group" aria-label={L('Кому предложить', 'Кімге ұсыну', 'Offer to')}>
        <span className="trade-to-l">{L('Кому', 'Кімге', 'To')}</span>
        {opponents.map((id) => {
          const on = to.includes(id);
          const banned = bans.includes(id);
          const has = producers.get(id) ?? [];
          const pl = pub.players[id];
          return (
            <button
              key={id}
              className={`trade-to-ava ${on ? 'on' : ''} ${banned ? 'banned' : ''}`}
              style={{ ['--pc' as string]: PLAYER_HEX[pl.color], ['--pt' as string]: pl.color === 'white' ? '#11161d' : '#fff' }}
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
              <span className="tta-c">
                {banned ? <Icon name="ban" size={16} /> : name(id).charAt(0).toUpperCase()}
                {has[0] && !banned && (
                  <span className="tta-r">
                    <ResIcon r={has[0]} size={16} />
                  </span>
                )}
              </span>
              <span className="tta-n">{name(id)}</span>
              <span className="tta-h"><Icon name="hand" size={11} /> {pl.resourceCount}</span>
            </button>
          );
        })}
      </div>
      {free && (
        <p className="faint small center">
          {anyWant
            ? L('Хочешь «что угодно» — игроки сами назовут цену', '«Кез келгенін» қалайсың — ойыншылар бағаны өзі айтады', 'You want "anything": players will name their price')
            : anyGive
              ? L('Отдаёшь «что угодно» — игроки сами скажут, что хотят', '«Кез келгенін» бересің — ойыншылар не қалайтынын айтады', 'You give "anything": players will say what they want')
              : L('Пустая сторона значит «что угодно»', 'Бос жақ «кез келген» дегенді білдіреді', 'An empty side means "anything"')}
        </p>
      )}
      <button className="item" onClick={() => setAutoTrade(!auto)} aria-pressed={auto}>
        <Icon name="check" />
        <span className="grow">
          <span className="t">{L('Менять сразу', 'Бірден айырбастау', 'Trade right away')}</span>
          <span className="s" style={{ display: 'block' }}>{L('Обмен пройдёт с первым, кто согласится, без подтверждения', 'Бірінші келіскен ойыншымен растаусыз айырбасталады', 'Trades with the first player who agrees, no confirming')}</span>
        </span>
        <span className={`switch ${auto ? 'on' : ''}`} aria-hidden />
      </button>
      <button
        className="btn primary big wide"
        disabled={!valid || busy}
        onClick={async () => {
          await send({ type: 'offerTrade', give, want, ...(all ? {} : { to }) });
          // предложение ушло в стопку — форма чистая для следующего
          setGive(emptyResources());
          setWant(emptyResources());
        }}
      >
        {to.length === 0 ? L('Выбери, кому', 'Кімге екенін таңда', 'Choose who') : all ? L('Предложить всем', 'Бәріне ұсыну', 'Offer to all') : L('Предложить', 'Ұсыну', 'Offer')}
      </button>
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

function BankTrade({ pub, priv, send, busy, need }: { pub: PublicState; priv: PrivateView; send: Send; busy: boolean; need?: Partial<ResourceMap> }) {
  const [give, setGive] = useState<Resource | null>(null);
  const [receive, setReceive] = useState<Resource | null>(() => RESOURCES.find((r) => (need?.[r] ?? 0) > 0 && pub.bank[r] > 0) ?? null);
  const ratio = (r: Resource) => priv.tradeRatios?.[r] ?? 4;
  const can = give && receive && give !== receive && priv.resources[give] >= ratio(give) && pub.bank[receive] > 0;
  return (
    <div className="stack">
      <div className="label">{L('Отдаю банку', 'Банкке беремін', 'Give to bank')}</div>
      <ResourcePicker
        selected={give}
        sub={(r) => `${ratio(r)}:1`}
        disabled={(r) => priv.resources[r] < ratio(r)}
        onPick={(r) => {
          setGive(r);
          if (receive === r) setReceive(null);
        }}
      />
      <div className="label">{L('Получаю', 'Аламын', 'Receive')}</div>
      <ResourcePicker selected={receive} disabled={(r) => r === give || pub.bank[r] <= 0} onPick={setReceive} />
      <button
        className="btn primary big wide"
        disabled={!can || busy}
        onClick={async () => {
          await send({ type: 'bankTrade', give: give!, receive: receive! });
          setReceive(null);
          if (give && priv.resources[give] - ratio(give) < ratio(give)) setGive(null);
        }}
      >
        {give && receive ? (
          <>
            {ratio(give)} <ResIcon r={give} size={24} /> → 1 <ResIcon r={receive} size={24} />
          </>
        ) : (
          L('Обменять', 'Айырбастау', 'Trade')
        )}
      </button>
      {canUndoBank(pub, priv) && <UndoBank pub={pub} busy={busy} send={send} className="btn wide" />}
      <p className="faint small">{L('Курс 4:1. Гавань даёт 3:1 или 2:1, если у неё стоит твоё поселение или город.', 'Бағам 4:1. Айлақта сенің елдімекенің немесе қалаң тұрса, 3:1 немесе 2:1 болады.', 'Rate is 4:1. A harbor gives 3:1 or 2:1 if your settlement or city stands on it.')}</p>
    </div>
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
        <HandMini hand={priv.resources} />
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

/** Свои предложения: одна тихая строка с главным (кто согласен — кнопка сразу), подробности — во вложенной шторке. */
function MyOffers({ pub, priv, me, send, busy, bans, mine }: { pub: PublicState; priv: PrivateView; me: string; send: Send; busy: boolean; bans: string[]; mine: Offer[] }) {
  const [open, setOpen] = useState(false);
  const name = namesFrom(pub);
  const rows = (t: Offer) => pub.order.filter((id) => id !== me && (!t.to || t.to.includes(id)) && !bans.includes(id));
  const ready = (t: Offer, id: string) => {
    const r = t.responses?.[id];
    const terms = r?.kind === 'counter' ? r : t;
    return (r?.kind === 'accept' || r?.kind === 'counter') && hasResources(priv.resources, terms.give);
  };
  // Первое готовое согласие — его можно принять прямо из строки
  let best: { t: Offer; id: string } | null = null;
  for (const t of [...mine].reverse()) {
    const id = rows(t).find((x) => ready(t, x));
    if (id) {
      best = { t, id };
      break;
    }
  }
  const waiting = mine.reduce((n, t) => n + rows(t).filter((id) => !t.responses?.[id]).length, 0);
  const sub = best
    ? `${name(best.id)} ${best.t.responses?.[best.id]?.kind === 'counter' ? L('предлагает встречное', 'қарсы ұсыныс жасайды', 'offers a counter') : L('согласен', 'келісті', 'agrees')}`
    : waiting > 0
      ? L('ждём ответа', 'жауап күтеміз', 'waiting for an answer')
      : L('все отказались', 'бәрі бас тартты', 'everyone declined');
  return (
    <>
      <div className="mo-row">
        <button className="mo-open" onClick={() => setOpen(true)} aria-label={L('Открыть твои предложения', 'Ұсыныстарыңды ашу', 'Open your offers')}>
          <span className="mo-count">{mine.length}</span>
          <span className="mo-t">
            <b>{mine.length === 1 ? L('Твоё предложение', 'Сенің ұсынысың', 'Your offer') : L('Твои предложения', 'Сенің ұсыныстарың', 'Your offers')}</b>
            <small className={best ? 'ok' : ''}>{sub}</small>
          </span>
          {!best && <span className="mo-chev" aria-hidden>›</span>}
        </button>
        {best && (
          <button className="btn primary small-act" disabled={busy} onClick={() => send({ type: 'confirmTrade', tradeId: best.t.id, with: best.id })}>
            {L('Обменяться', 'Айырбастау', 'Trade')}
          </button>
        )}
      </div>
      <Sheet open={open && mine.length > 0} onClose={() => setOpen(false)} title={L('Твои предложения', 'Сенің ұсыныстарың', 'Your offers')}>
        <div className="my-offers">
          {[...mine].reverse().map((trade) => (
            <div key={trade.id} className="offer-card">
              <div className="offer-head">
                <ResChips value={trade.give} empty={L('что угодно', 'кез келген', 'anything')} />
                <Icon name="trade" size={16} className="tc-arrow" />
                <ResChips value={trade.want} empty={L('что угодно', 'кез келген', 'anything')} />
                <button className="offer-x" disabled={busy} onClick={() => send({ type: 'cancelTrade', tradeId: trade.id })} aria-label={L('Отменить предложение', 'Ұсынысты болдырмау', 'Cancel offer')}>
                  <Icon name="close" size={16} />
                </button>
              </div>
              <ul className="offer-resp">
                {rows(trade).map((id) => {
                  const r = trade.responses?.[id];
                  return (
                    <li key={id} className={r?.kind ?? 'wait'}>
                      <span className="grow">
                        <b>{name(id)}</b>{' '}
                        <small>
                          {!r && L('думает…', 'ойланып жатыр…', 'thinking…')}
                          {r?.kind === 'accept' && L('согласен', 'келісті', 'agrees')}
                          {r?.kind === 'decline' && (r.late ? L('время вышло', 'уақыт бітті', 'no reply in time') : L('отказ', 'бас тартты', 'declined'))}
                          {r?.kind === 'counter' && (
                            <span className="counter-line">
                              {L('встречное:', 'қарсы ұсыныс:', 'counter:')} <ResChips value={r.give} /> → <ResChips value={r.want} />
                            </span>
                          )}
                        </small>
                      </span>
                      {ready(trade, id) && (
                        <button className="btn primary small-act" disabled={busy} onClick={() => send({ type: 'confirmTrade', tradeId: trade.id, with: id })}>
                          {L('Обменяться', 'Айырбастау', 'Trade')}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </Sheet>
    </>
  );
}
