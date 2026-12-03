// Входящее предложение обмена — два вида на выбор игрока (меню → «Вид предложения обмена»):
//   swipe — карточка над доком: влево — мимо, вправо — согласен, вверх или тап — своё предложение;
//   table — список: видно ответ каждого игрока и чужие встречные.
// Ответил — карточка исчезает и больше не мешает.

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PointerEvent as RPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import type { Action, PlayerId, PrivateView, PublicState, Resource, ResourceMap } from '../engine';
import { RESOURCES, hasResources } from '../engine';
import type { LorePack } from '../lore';
import { haptic } from '../fx';
import { PLAYER_HEX } from '../ui/theme';
import { Icon } from './icons';
import { ResIcon } from './ResIcon';
import { tradeVerdict } from './planner';
import { AnswerRow } from './trade';
import { L } from '../i18n/l';

export type TradeUi = 'swipe' | 'table';
// Геттеры — подпись берётся на текущем языке в момент обращения
export const TRADE_UI_LABEL: Record<TradeUi, string> = {
  get swipe() {
    return L('Свайпы', 'Свайп', 'Swipes');
  },
  get table() {
    return L('Список', 'Тізім', 'List');
  },
};

const KEY = 'hh.tradeUi';
const subs = new Set<() => void>();
const read = (): TradeUi => {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'table' ? v : 'swipe';
  } catch {
    return 'swipe';
  }
};
export function setTradeUi(v: TradeUi) {
  try {
    localStorage.setItem(KEY, v);
  } catch {
    /* ok */
  }
  subs.forEach((f) => f());
}
export function useTradeUi(): TradeUi {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    read,
  );
}

interface Props {
  pub: PublicState;
  priv: PrivateView;
  me: PlayerId;
  pack: LorePack;
  busy: boolean;
  send: (a: Action) => Promise<void>;
  /** До какого момента ждут ответа (мс по часам устройства). */
  until?: number;
  /** Встречное предложение — шторка обмена. */
  counter: () => void;
}

const list = (m: ResourceMap) => RESOURCES.filter((r) => (m[r] ?? 0) > 0) as Resource[];

/** Высота карточки сделки → --deal-h: плашки над доком поднимаются над ней, а не ложатся сверху. */
function useDealHeight(dep: unknown) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    const root = document.documentElement;
    if (!el) return;
    const set = () => root.style.setProperty('--deal-h', `${Math.ceil(el.getBoundingClientRect().height) + 10}px`);
    set();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(set) : null;
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      root.style.removeProperty('--deal-h');
    };
  }, [dep]);
  return ref;
}


const total = (m: ResourceMap) => RESOURCES.reduce((n, r) => n + (m[r] ?? 0), 0);

function useOffer({ pub, priv, me }: Pick<Props, 'pub' | 'priv' | 'me'>) {
  const t = pub.trade!;
  const from = pub.players[pub.order[pub.current]];
  // с моей стороны: отдаю то, что он хочет (want), получаю то, что он даёт (give)
  return { t, from, v: tradeVerdict(t.want, t.give, priv.resources), answered: t.responses?.[me] };
}

const inkOn = (color: string) => (color === 'white' || color === 'yellow' ? '#11161d' : '#fff');

function Ava({ p, size = 32, children }: { p: { name: string; color: string }; size?: number; children?: React.ReactNode }) {
  return (
    <span className="tw-ava" style={{ width: size, height: size, background: PLAYER_HEX[p.color as keyof typeof PLAYER_HEX], color: inkOn(p.color) }}>
      {p.name.charAt(0).toUpperCase()}
      {children}
    </span>
  );
}

/** Карты одной стороны; пусто — «что угодно». */
function Side({ res, label, miss }: { res: ResourceMap; label?: string; miss?: boolean }) {
  const rs = list(res);
  return (
    <span className={`tw-side ${miss ? 'miss' : ''}`}>
      {label && <small>{label}</small>}
      <span className="tw-cards">
        {rs.length ? (
          rs.map((r) => (
            <span key={r} className="tw-card">
              <ResIcon r={r} size={26} />
              <b>{res[r]}</b>
            </span>
          ))
        ) : (
          <em>{L('что угодно', 'кез келген', 'anything')}</em>
        )}
      </span>
    </span>
  );
}

/** Полоска «сколько ещё ждут ответа»: убывает, в конце краснеет. */
function ReplyBar({ until }: { until?: number }) {
  const [left] = useState(() => (until ? Math.max(0, until - Date.now()) : 0));
  if (!until || !left) return null;
  return <span className="tw-bar" style={{ animationDuration: `${left}ms` }} aria-hidden />;
}

const SWIPE = 90;

/** Карточка со свайпами. Кнопки по краям делают то же самое — для мыши, клавиатуры и тех, кому так удобнее. */
export function TradeSwipe(p: Props & { left: number }) {
  const { t, answered } = useOffer(p);
  // ответил — карточки больше нет
  if (answered) return null;
  return <SwipeCard key={t.id} {...p} />;
}

function SwipeCard(p: Props & { left: number }) {
  const { t, from, v } = useOffer(p);
  const ref = useDealHeight(t.id);
  const card = useRef<HTMLDivElement>(null);
  const g = useRef<{ x: number; y: number; dx: number; dy: number; t: number; moved: boolean; id: number } | null>(null);
  const [lean, setLean] = useState<'' | 'no' | 'yes' | 'edit'>('');
  const [gone, setGone] = useState(false);
  const [note, setNote] = useState(false);
  const noted = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(noted.current), []);

  const place = (x: number, y: number, ms: number) => {
    const el = card.current;
    if (!el) return;
    el.style.transition = ms ? `transform ${ms}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${ms}ms` : 'none';
    el.style.transform = `translate3d(${x}px, ${y}px, 0) rotate(${x * 0.03}deg)`;
  };
  const back = () => {
    setLean('');
    place(0, 0, 320);
  };
  const cant = () => {
    haptic('error');
    setNote(true);
    clearTimeout(noted.current);
    noted.current = setTimeout(() => setNote(false), 2200);
    back();
  };
  const answer = async (kind: 'accept' | 'decline') => {
    if (gone || p.busy) return back();
    if (kind === 'accept' && !v.canAccept) return cant();
    haptic(kind === 'accept' ? 'success' : 'tap');
    setGone(true);
    place(kind === 'accept' ? 480 : -480, 0, 260);
    if (card.current) card.current.style.opacity = '0';
    await p.send({ type: 'respondTrade', tradeId: t.id, kind });
    // не дошло (нет связи) — карточка возвращается (если дошло, её уже убрало новое состояние)
    await new Promise((r) => setTimeout(r, 400));
    if (card.current) {
      card.current.style.opacity = '1';
      setGone(false);
      back();
    }
  };
  const edit = () => {
    back();
    p.counter();
  };

  const down = (e: RPointerEvent) => {
    if (gone || (e.target as Element).closest('button')) return;
    g.current = { x: e.clientX, y: e.clientY, dx: 0, dy: 0, t: performance.now(), moved: false, id: e.pointerId };
    try {
      card.current?.setPointerCapture(e.pointerId);
    } catch {
      /* ok */
    }
  };
  const move = (e: RPointerEvent) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    s.dx = e.clientX - s.x;
    s.dy = e.clientY - s.y;
    if (!s.moved && Math.hypot(s.dx, s.dy) < 8) return;
    s.moved = true;
    const side = Math.abs(s.dx) >= Math.abs(s.dy);
    // вправо без нужных карт и вниз — тянется туго
    const x = side ? (s.dx > 0 && !v.canAccept ? s.dx * 0.25 : s.dx) : s.dx * 0.15;
    const y = side ? 0 : s.dy > 0 ? s.dy * 0.15 : s.dy;
    place(x, y, 0);
    setLean(side ? (s.dx > 24 ? 'yes' : s.dx < -24 ? 'no' : '') : s.dy < -18 ? 'edit' : '');
  };
  const up = (e: RPointerEvent) => {
    const s = g.current;
    g.current = null;
    if (!s || s.id !== e.pointerId) return;
    if (e.type === 'pointercancel') return back();
    if (!s.moved) return edit(); // тап — своё предложение
    const ms = Math.max(1, performance.now() - s.t);
    // быстрый взмах засчитывается раньше, чем полный путь
    const far = (d: number) => Math.abs(d) > SWIPE || (Math.abs(d) > 36 && Math.abs(d) / ms > 0.5);
    if (Math.abs(s.dx) >= Math.abs(s.dy)) {
      if (far(s.dx)) return void answer(s.dx > 0 ? 'accept' : 'decline');
    } else if (s.dy < 0 && far(s.dy * 1.5)) return edit();
    back();
  };

  return (
    <section ref={ref} className={`tw ${lean}`} aria-label={L('Предложение от {name}', '{name} ұсынысы', 'Offer from {name}', { name: from.name })}>
      <button className="tw-btn no" disabled={p.busy || gone} onClick={() => void answer('decline')} aria-label={L('Мимо', 'Өткізу', 'Ignore')}>
        <Icon name="close" size={20} />
      </button>
      <div className="tw-slot">
        {p.left > 1 && <span className="tw-more" aria-hidden />}
        <div ref={card} className="tw-face glass strong" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <button className="tw-edit" disabled={gone} onClick={edit} aria-label={L('Предложить своё', 'Өзімше ұсыну', 'Suggest your own')}>
            <Icon name="feather" size={16} />
          </button>
          <span className="tw-who">
            <Ava p={from} size={24} />
            <b>{from.name}</b>
            {p.left > 1 && <small>{L('ещё {n}', 'тағы {n}', '{n} more', { n: p.left - 1 })}</small>}
          </span>
          <span className="tw-terms">
            <Side res={t.want} label={L('Отдаёшь', 'Бересің', 'You give')} miss={total(t.want) > 0 && !hasResources(p.priv.resources, t.want)} />
            <Icon name="next" size={16} className="tw-arr" />
            <Side res={t.give} label={L('Получаешь', 'Аласың', 'You get')} />
          </span>
          <ReplyBar key={p.until ? 1 : 0} until={p.until} />
          {note && <span className="tw-note">{v.text}</span>}
          {lean && <span className={`tw-stamp ${lean}`}>{lean === 'yes' ? L('Согласен', 'Келісемін', 'Accept') : lean === 'no' ? L('Мимо', 'Өткізу', 'Ignore') : L('Своё', 'Өзімше', 'My offer')}</span>}
        </div>
      </div>
      <button className={`tw-btn yes ${v.canAccept ? '' : 'off'}`} disabled={p.busy || gone} onClick={() => void answer('accept')} aria-label={L('Согласен', 'Келісемін', 'Accept')}>
        <Icon name="check" size={22} />
      </button>
    </section>
  );
}

/** Список: условия, ответы всех за столом и чужие встречные (к ним можно присоединиться). */
export function TradeTable(p: Props) {
  const { t, from, v, answered } = useOffer(p);
  const ref = useDealHeight(`${t.id}-${answered?.kind ?? ''}`);
  if (answered) return null;
  const { pub, priv, me, busy } = p;
  const free = !!pub.settings?.freeTrade;
  const others = pub.order.filter((id) => id !== pub.order[pub.current] && id !== me && (!t.to || t.to.includes(id)));
  return (
    <section ref={ref} key={t.id} className="tt glass strong" aria-label={L('Предложение от {name}', '{name} ұсынысы', 'Offer from {name}', { name: from.name })}>
      <ReplyBar key={p.until ? 1 : 0} until={p.until} />
      <div className="tt-row">
        <Ava p={from} />
        <span className="tw-terms">
          <Side res={t.want} label={L('Отдаёшь', 'Бересің', 'You give')} miss={total(t.want) > 0 && !hasResources(priv.resources, t.want)} />
          <Icon name="next" size={16} className="tw-arr" />
          <Side res={t.give} label={L('Получаешь', 'Аласың', 'You get')} />
        </span>
        <span className="tt-others">
          {others.map((id) => (
            <Ava key={id} p={pub.players[id]} size={26}>
              <Mark kind={t.responses?.[id]?.kind} />
            </Ava>
          ))}
        </span>
      </div>
      {free &&
        others.map((id) => {
          const r = t.responses?.[id];
          if (r?.kind !== 'counter') return null;
          return (
            <div key={id} className="tt-row tt-counter">
              <Ava p={pub.players[id]} size={26} />
              <span className="tw-terms">
                <Side res={r.want} />
                <Icon name="next" size={14} className="tw-arr" />
                <Side res={r.give} />
              </span>
              <button className="btn small-act" disabled={busy || !hasResources(priv.resources, r.want)} onClick={() => void p.send({ type: 'respondTrade', tradeId: t.id, kind: 'counter', give: r.give, want: r.want })}>
                {L('И я так', 'Мен де', 'Me too')}
              </button>
            </div>
          );
        })}
      <div className="tt-btns">
        <button className="btn" disabled={busy} onClick={() => void p.send({ type: 'respondTrade', tradeId: t.id, kind: 'decline' })}>
          <Icon name="close" size={18} /> {L('Нет', 'Жоқ', 'No')}
        </button>
        <button className="btn" onClick={p.counter}>
          <Icon name="feather" size={18} /> {L('Своё', 'Өзімше', 'Edit')}
        </button>
        <button className="btn primary" disabled={busy || !v.canAccept} onClick={() => void p.send({ type: 'respondTrade', tradeId: t.id, kind: 'accept' })}>
          <Icon name="check" size={18} /> {L('Да', 'Иә', 'Yes')}
        </button>
      </div>
    </section>
  );
}

/** Значок ответа игрока: согласен, отказ, встречное, думает. */
function Mark({ kind, late }: { kind?: 'accept' | 'decline' | 'counter'; late?: boolean }) {
  return (
    <span className={`tw-mark ${kind ?? 'wait'}`}>
      {kind ? <Icon name={kind === 'accept' ? 'check' : kind === 'decline' ? (late ? 'timer' : 'close') : 'trade'} size={10} /> : <i />}
    </span>
  );
}

/** Мои предложения над доком: кто думает и отказал — значками, кто ответил — строкой с именем и кнопкой. */
export function MyOffersStrip({ pub, priv, me, bans, busy, send, open, ends }: { pub: PublicState; priv: PrivateView; me: PlayerId; bans: string[]; busy: boolean; send: (a: Action) => Promise<void>; open: () => void; ends?: Record<number, number> }) {
  const ref = useDealHeight('mine');
  const trades = pub.trades ?? [];
  // ответы важнее: сначала предложения, на которые уже ответили
  const answered = (t: (typeof trades)[number]) => Object.values(t.responses ?? {}).some((r) => r.kind !== 'decline');
  const shown = [...trades].sort((a, b) => Number(answered(a)) - Number(answered(b)) || a.id - b.id).slice(-2);
  return (
    <section ref={ref} className="ms" aria-label={L('Твои предложения', 'Сенің ұсыныстарың', 'Your offers')}>
      {shown.map((t) => {
        const asked = pub.order.filter((id) => id !== me && (!t.to || t.to.includes(id)) && !bans.includes(id));
        const yes = asked.filter((id) => t.responses?.[id] && t.responses[id].kind !== 'decline');
        return (
          <div key={t.id} className="ms-row glass strong">
            <div className="ms-head">
              <button className="ms-terms" onClick={open}>
                <Side res={t.give} />
                <Icon name="next" size={14} className="tw-arr" />
                <Side res={t.want} />
              </button>
              <span className="ms-who">
                {asked
                  .filter((id) => !yes.includes(id))
                  .map((id) => {
                    const r = t.responses?.[id];
                    const say = r ? (r.kind === 'decline' && r.late ? L('не ответил вовремя', 'уақытында жауап бермеді', 'no reply in time') : L('отказ', 'бас тартты', 'declined')) : L('думает', 'ойланып жатыр', 'thinking');
                    return (
                      <span key={id} className={`ms-p ${r?.kind ?? 'wait'}`} role="img" aria-label={`${pub.players[id].name}: ${say}`} title={`${pub.players[id].name}: ${say}`}>
                        <Ava p={pub.players[id]} size={26}>
                          <Mark kind={r?.kind} late={r?.kind === 'decline' && r.late} />
                        </Ava>
                      </span>
                    );
                  })}
              </span>
              <button className="ms-x" disabled={busy} onClick={() => void send({ type: 'cancelTrade', tradeId: t.id })} aria-label={L('Отменить предложение', 'Ұсынысты болдырмау', 'Cancel offer')}>
                <Icon name="close" size={16} />
              </button>
            </div>
            {yes.slice(0, 3).map((id) => (
              <AnswerRow key={id} pub={pub} priv={priv} t={t} id={id} busy={busy} send={send} />
            ))}
            {asked.some((id) => !t.responses?.[id] && !pub.players[id].bot) && <ReplyBar until={ends?.[t.id]} />}
          </div>
        );
      })}
    </section>
  );
}

/** Открыто окно (план, меню, карты) — предложение всё равно видно: плашка сверху поверх всего. Тап закрывает окно. */
export function OfferAlert({ name, give, get, until, onOpen }: { name: string; give: ResourceMap; get: ResourceMap; until?: number; onOpen: () => void }) {
  return createPortal(
    <button className="offer-alert" onPointerDown={(e) => e.stopPropagation()} onClick={onOpen}>
      <Icon name="trade" size={18} />
      <b>{L('{n}: обмен', '{n}: айырбас', '{n}: trade', { n: name })}</b>
      <Side res={give} />
      <Icon name="next" size={14} className="tw-arr" />
      <Side res={get} />
      <ReplyBar until={until} />
    </button>,
    document.body,
  );
}
