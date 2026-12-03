// Мелкие детали экрана игрока: рука, чипы ресурсов, сетка «отдаю/хочу», выбор ресурса.

import type { Resource, ResourceMap } from '../engine';
import { RESOURCES, totalResources, emptyResources } from '../engine';
import { RESOURCE_NAME } from '../i18n/ru';
import { ResIcon } from './ResIcon';
import { sfx } from '../fx';
import { L } from '../i18n/l';

export const RES_COLOR: Record<Resource, string> = {
  brick: '#c8643c',
  wood: '#3f8c4a',
  sheep: '#9fd06a',
  wheat: '#e8c14d',
  ore: '#8d98ad',
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Ресурсы иконками: [иконка]×2 [иконка]×1. */
export function ResChips({ value, empty = '—' }: { value: Partial<ResourceMap>; empty?: string }) {
  const items = RESOURCES.filter((r) => (value[r] ?? 0) > 0);
  if (!items.length) return <span className="faint">{empty}</span>;
  return (
    <span className="res-chips">
      {items.map((r) => (
        <span key={r} className="res-chip" title={RESOURCE_NAME[r]}>
          <ResIcon r={r} size={26} />
          <b>×{value[r]}</b>
        </span>
      ))}
    </span>
  );
}

/** Своя рука одной строкой — видна внутри шторок (обмен, сброс, план). */
export function HandMini({ hand, label = L('У тебя', 'Сенде', 'You have') }: { hand: ResourceMap; label?: string }) {
  return (
    <div className="hand-mini">
      <span className="hm-label">{label}</span>
      {RESOURCES.map((r) => (
        <span key={r} className={`hm-item ${hand[r] ? '' : 'zero'}`} title={RESOURCE_NAME[r]}>
          <ResIcon r={r} size={24} />
          <b>{hand[r]}</b>
        </span>
      ))}
    </div>
  );
}

function Step({ n, onChange, max, tone }: { n: number; onChange: (n: number) => void; max: number; tone: 'give' | 'want' }) {
  return (
    <div className={`step ${tone} ${n > 0 ? 'on' : ''}`}>
      <button
        type="button"
        aria-label={L('Меньше', 'Азырақ', 'Less')}
        disabled={n <= 0}
        onClick={() => {
          sfx.play('tick');
          onChange(n - 1);
        }}
      >
        −
      </button>
      <span className="step-n">{n}</span>
      <button
        type="button"
        aria-label={L('Больше', 'Көбірек', 'More')}
        disabled={n >= max}
        onClick={() => {
          sfx.play('tick');
          onChange(n + 1);
        }}
      >
        +
      </button>
    </div>
  );
}

/**
 * Выбор карт для обмена: два ряда плиток. Нажал на карту — плюс одна, «−» под ней — минус одна.
 * Один и тот же ресурс нельзя и отдавать, и просить: выбор в одном ряду снимает его в другом.
 */
export function TradeGrid({
  give,
  want,
  onChange,
  hand,
  giveLabel = L('Отдаю', 'Беремін', 'I give'),
  wantLabel = L('Хочу', 'Қалаймын', 'I want'),
  free,
  ratios,
  flip,
}: {
  give: ResourceMap;
  want: ResourceMap;
  onChange: (give: ResourceMap, want: ResourceMap) => void;
  hand: ResourceMap;
  giveLabel?: string;
  wantLabel?: string;
  /** Можно указать больше, чем есть на руке. */
  free?: boolean;
  /** Курс банка — подписью под картой. */
  ratios?: Record<Resource, number>;
  /** «Хочу» сверху, «отдаю» снизу. */
  flip?: boolean;
}) {
  const row = (side: 'give' | 'want', label: string, map: ResourceMap) => (
    <div className={`tp-side ${side}`} role="group" aria-label={label}>
      <div className="tp-head">
        <b>{label}</b>
        {sum(map) > 0 && (
          <button type="button" onClick={() => (side === 'give' ? onChange(emptyResources(), want) : onChange(give, emptyResources()))}>
            {L('Сбросить', 'Тазалау', 'Clear')}
          </button>
        )}
      </div>
      <div className="tp-row">
        {RESOURCES.map((r) => {
          const n = map[r];
          const max = side === 'give' && !free ? hand[r] : 19;
          const set = (k: number) => {
            sfx.play('tick');
            if (side === 'give') onChange({ ...give, [r]: k }, k > 0 ? { ...want, [r]: 0 } : want);
            else onChange(k > 0 ? { ...give, [r]: 0 } : give, { ...want, [r]: k });
          };
          return (
            <div key={r} className={`tp-tile ${n > 0 ? 'on' : ''} ${max === 0 ? 'none' : ''}`} style={{ ['--rc' as string]: RES_COLOR[r] }}>
              <button type="button" className="tp-add" disabled={n >= max} onClick={() => set(n + 1)} aria-label={`${label}: ${RESOURCE_NAME[r]}, ${n}. ${L('Ещё одну', 'Тағы біреу', 'One more')}`}>
                <ResIcon r={r} size={34} />
                {n > 0 && <span className="tp-n">{n}</span>}
              </button>
              {n > 0 ? (
                <button type="button" className="tp-less" onClick={() => set(n - 1)} aria-label={`${label}: ${RESOURCE_NAME[r]}. ${L('Убрать одну', 'Біреуін алу', 'One less')}`}>
                  −
                </button>
              ) : (
                <span className="tp-sub">{side === 'give' ? `${L('есть', 'бар', 'have')} ${hand[r]}` : RESOURCE_NAME[r]}</span>
              )}
              {side === 'give' && ratios && n === 0 && hand[r] >= ratios[r] && <span className="tp-ratio">{ratios[r]}:1</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
  return (
    <div className="tp">
      {!flip && row('give', giveLabel, give)}
      {row('want', wantLabel, want)}
      {flip && row('give', giveLabel, give)}
    </div>
  );
}

/** Количество каждого ресурса одним столбцом (сброс на 7, планы). */
export function ResourceStepper({ value, onChange, max }: { value: ResourceMap; onChange: (m: ResourceMap) => void; max?: Partial<ResourceMap> }) {
  return (
    <div className="trade-grid single">
      {RESOURCES.map((r) => (
        <div key={r} className="tg-row" style={{ ['--rc' as string]: RES_COLOR[r] }}>
          <div className="tg-res">
            <ResIcon r={r} size={34} />
            <div className="tg-txt">
              <b>{cap(RESOURCE_NAME[r])}</b>
              {max && <small className={max[r] ? '' : 'none'}>{L('есть {n}', '{n} бар', 'have {n}', { n: max[r] ?? 0 })}</small>}
            </div>
          </div>
          <Step tone="give" n={value[r]} max={max?.[r] ?? 19} onChange={(n) => onChange({ ...value, [r]: n })} />
        </div>
      ))}
    </div>
  );
}

/** Выбор одного ресурса плиткой. sub — подпись под названием (например, «4:1 · есть 5»). */
export function ResourcePicker({
  onPick,
  disabled,
  selected,
  sub,
}: {
  onPick: (r: Resource) => void;
  disabled?: (r: Resource) => boolean;
  selected?: Resource | null;
  sub?: (r: Resource) => string;
}) {
  return (
    <div className="res-picker">
      {RESOURCES.map((r) => (
        <button
          key={r}
          type="button"
          className={selected === r ? 'on' : ''}
          style={{ ['--rc' as string]: RES_COLOR[r] }}
          onClick={() => {
            sfx.play('tick');
            onPick(r);
          }}
          disabled={disabled?.(r)}
          aria-label={cap(RESOURCE_NAME[r])}
          title={cap(RESOURCE_NAME[r])}
        >
          <ResIcon r={r} size={42} />
          {sub && <small className="pick-sub">{sub(r)}</small>}
        </button>
      ))}
    </div>
  );
}

export const sum = totalResources;
