// Карточка места на карте: построить одним нажатием, а если не хватает — обменять или отложить в план.

import type { PrivateView, Resource, ResourceMap } from '../engine';
import { RESOURCES } from '../engine';
import { L } from '../i18n/l';
import { RESOURCE_NAME } from '../i18n/ru';
import { Icon } from './icons';
import { STEP_ICON, STEP_LABEL } from './planner';
import { ResIcon } from './ResIcon';
import type { SpotOption } from './spot';

export function SpotCard({
  options,
  note,
  priv,
  canAct,
  busy,
  onBuild,
  onTrade,
  onPlan,
  onClose,
}: {
  options: SpotOption[];
  note?: string;
  priv: PrivateView;
  /** Мой ход и можно строить. */
  canAct: boolean;
  busy: boolean;
  onBuild: (o: SpotOption) => void;
  onTrade: (need: Partial<ResourceMap>) => void;
  onPlan: (o: SpotOption) => void;
  onClose: () => void;
}) {
  return (
    <section className="spot-card glass strong" aria-label={L('Что построить здесь', 'Мұнда не салуға болады', 'What to build here')}>
      {options.map((o) => {
        const ready = o.affordable && !o.roads.length;
        const miss = RESOURCES.filter((r) => (o.missing[r] ?? 0) > 0);
        return (
          <div key={o.kind} className="spot-row">
            <span className="spot-ic">
              <Icon name={STEP_ICON[o.kind]} size={22} />
            </span>
            <span className="spot-t">
              <b>{STEP_LABEL[o.kind]}</b>
              <small>
                {o.roads.length
                  ? L('сначала дорог: {n}', 'алдымен жол: {n}', 'roads needed first: {n}', { n: o.roads.length })
                  : miss.length
                    ? L('Не хватает: {x}', 'Жетпейді: {x}', 'Missing: {x}', { x: miss.map((r) => `${RESOURCE_NAME[r]} ${o.missing[r]}`).join(', ') })
                    : canAct
                      ? L('хватает всего', 'бәрі жетеді', 'you have everything')
                      : L('хватает — построишь в свой ход', 'жетеді — өз жүрісіңде саласың', 'affordable on your turn')}
              </small>
              <span className="spot-cost">
                {RESOURCES.filter((r) => o.cost[r] > 0).flatMap((r: Resource) =>
                  Array.from({ length: o.cost[r] }, (_, i) => (
                    <span key={`${r}${i}`} className={i < priv.resources[r] ? '' : 'no'}>
                      <ResIcon r={r} size={22} />
                    </span>
                  )),
                )}
              </span>
            </span>
            <span className="spot-b">
              {canAct && ready ? (
                <button className="btn primary" disabled={busy} onClick={() => onBuild(o)}>
                  {L('Построить', 'Салу', 'Build')}
                </button>
              ) : (
                <>
                  {canAct && !o.roads.length && (
                    <button className="btn primary" onClick={() => onTrade(o.missing)}>
                      {L('Обмен', 'Алмасу', 'Trade')}
                    </button>
                  )}
                  <button className="btn" onClick={() => onPlan(o)}>
                    {L('В план', 'Жоспарға', 'Plan it')}
                  </button>
                </>
              )}
            </span>
          </div>
        );
      })}
      {note && <p className="spot-note">{note}</p>}
      <button className="spot-x" onClick={onClose} aria-label={L('Закрыть', 'Жабу', 'Close')}>
        <Icon name="close" size={16} />
      </button>
    </section>
  );
}
