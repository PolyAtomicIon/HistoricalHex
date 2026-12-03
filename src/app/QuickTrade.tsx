// Быстрый обмен с карты на руке: нажал свою — «что взять взамен», нажал недостающую — «что отдать».

import { useState } from 'react';
import type { Action, PrivateView, PublicState, Resource, ResourceMap } from '../engine';
import { RESOURCES, emptyResources } from '../engine';
import { haptic, sfx } from '../fx';
import { L } from '../i18n/l';
import { RESOURCE_NAME } from '../i18n/ru';
import { Icon } from './icons';
import { STEP_ICON, quickTrades } from './planner';
import { ResIcon } from './ResIcon';
import { RES_COLOR } from './widgets';

export function QuickTrade({ pub, priv, me, r, bans, canAct, busy, send, onMore, onClose }: { pub: PublicState; priv: PrivateView; me: string; r: Resource; bans: string[]; /** Мой ход, можно меняться. */ canAct: boolean; busy: boolean; send: (a: Action) => Promise<boolean>; onMore: (give: ResourceMap, want: ResourceMap) => void; onClose: () => void }) {
  const hand = priv.resources;
  const ratios = priv.tradeRatios;
  const [mode, setMode] = useState<'give' | 'take'>(hand[r] > 0 ? 'give' : 'take');
  const [other, setOther] = useState<Resource>();
  const [n, setN] = useState(1); // сколько моих карт отдаю
  const [k, setK] = useState(1); // сколько получаю
  const giveR = mode === 'give' ? r : other;
  const wantR = mode === 'give' ? other : r;
  const ready = !!giveR && !!wantR && hand[giveR] >= n;
  const map = (x: Resource | undefined, c: number) => ({ ...emptyResources(), ...(x ? { [x]: c } : {}) }) as ResourceMap;
  const quick = quickTrades(hand);
  const opponents = pub.order.filter((id) => id !== me && !pub.players[id].kicked);
  const to = opponents.filter((id) => !bans.includes(id));
  const bank = !!giveR && !!wantR && hand[giveR] >= ratios[giveR] && pub.bank[wantR] > 0;

  const flip = (m: 'give' | 'take') => {
    setMode(m);
    setOther(undefined);
    setN(1);
    setK(1);
  };
  const go = async (a: Action) => {
    haptic('success');
    if (await send(a)) onClose();
  };
  const step = (v: number, set: (x: number) => void, max: number, label: string) => (
    <span className="qt-step">
      <button disabled={v <= 1} onClick={() => set(v - 1)} aria-label={`${label}: ${L('меньше', 'азырақ', 'less')}`}>−</button>
      <b>{v}</b>
      <button disabled={v >= max} onClick={() => set(v + 1)} aria-label={`${label}: ${L('больше', 'көбірек', 'more')}`}>+</button>
    </span>
  );

  return (
    <section className="spot-card qt glass strong" aria-label={L('Быстрый обмен', 'Жылдам айырбас', 'Quick trade')}>
      <div className="qt-head">
        <ResIcon r={r} size={30} />
        <b>{mode === 'give' ? L('Отдаю. Что взять?', 'Беремін. Не алам?', 'I give it. Get what?') : L('Хочу. Что отдать?', 'Қалаймын. Не берем?', 'I want it. Give what?')}</b>
      </div>
      {hand[r] > 0 && (
        <div className="seg" role="group">
          <button aria-pressed={mode === 'give'} onClick={() => flip('give')}>{L('Отдать', 'Беру', 'Give')}</button>
          <button aria-pressed={mode === 'take'} onClick={() => flip('take')}>{L('Взять ещё', 'Тағы алу', 'Get more')}</button>
        </div>
      )}
      <div className="qt-row">
        {RESOURCES.filter((x) => x !== r).map((x) => {
          const goal = quick.find((q) => (mode === 'give' ? q.give === r && q.want === x : q.want === r && q.give === x))?.goal;
          const off = mode === 'take' && hand[x] === 0;
          return (
            <button
              key={x}
              className="qt-tile"
              style={{ ['--rc' as string]: RES_COLOR[x] }}
              disabled={off}
              aria-pressed={other === x}
              onClick={() => {
                sfx.play('tick');
                haptic('tap');
                setOther(x);
                if (mode === 'take') setN(1);
              }}
            >
              <ResIcon r={x} size={34} />
              <small>{mode === 'take' ? `${L('есть', 'бар', 'have')} ${hand[x]}` : RESOURCE_NAME[x]}</small>
              {goal && (
                <i aria-label={L('хватит на постройку', 'құрылысқа жетеді', 'enough to build')}>
                  <Icon name={STEP_ICON[goal]} size={13} />
                </i>
              )}
            </button>
          );
        })}
      </div>
      {/* Строка есть всегда: карточка не прыгает */}
      <div className="qt-sum">
        {giveR && wantR ? (
          <>
            {step(n, setN, hand[giveR], L('Отдаю', 'Беремін', 'I give'))}
            <ResIcon r={giveR} size={26} />
            <Icon name="next" size={16} />
            {step(k, setK, 9, L('Получаю', 'Аламын', 'I get'))}
            <ResIcon r={wantR} size={26} />
          </>
        ) : (
          <small>{canAct ? L('Выбери ресурс', 'Ресурсты таңда', 'Pick a resource') : L('Меняться можно в свой ход', 'Өз жүрісіңде айырбастай аласың', 'You can trade on your turn')}</small>
        )}
      </div>
      <div className="qt-go">
        <button className="btn primary" disabled={!canAct || !ready || busy || !to.length} onClick={() => void go({ type: 'offerTrade', give: map(giveR, n), want: map(wantR, k), ...(to.length === opponents.length ? {} : { to }) })}>
          <Icon name="users" size={18} /> {L('Игрокам', 'Ойыншыларға', 'To players')}
        </button>
        <button className="btn" disabled={!canAct || !bank || busy} onClick={() => void go({ type: 'bankTrade', give: giveR!, receive: wantR! })}>
          <Icon name="bank" size={18} />
          {giveR && wantR ? (
            <>
              {ratios[giveR]} <ResIcon r={giveR} size={18} /> → 1 <ResIcon r={wantR} size={18} />
            </>
          ) : (
            L('Банк', 'Банк', 'Bank')
          )}
        </button>
        <button className="btn qt-more" disabled={!canAct} onClick={() => onMore(map(giveR, n), map(wantR, k))} aria-label={L('Полное окно обмена', 'Толық айырбас терезесі', 'Full trade window')}>
          <Icon name="trade" size={18} />
        </button>
      </div>
      <button className="spot-x" onClick={onClose} aria-label={L('Закрыть', 'Жабу', 'Close')}>
        <Icon name="close" size={16} />
      </button>
    </section>
  );
}
