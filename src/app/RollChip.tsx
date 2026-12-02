// Что выпало за этот ход: сумма и два кубика. Висит, пока не бросят снова; до броска нового хода — приглушено.

import { useEffect, useState } from 'react';
import type { PublicState } from '../engine';
import { rollDurationMs } from '../fx';
import { L } from '../i18n/l';

const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

/** Бросок, который уже можно показывать: не раньше, чем кубики докатились. fresh — бросок этого хода. */
export function useShownRoll(pub: PublicState): { dice: [number, number]; total: number; fresh: boolean; key: string } | null {
  const rolled = pub.phase !== 'roll' && pub.phase !== 'setup';
  const key = pub.dice ? `${pub.turn}-${pub.dice.join('-')}` : '';
  const [shown, setShown] = useState<{ dice: [number, number]; key: string } | null>(() => (pub.dice ? { dice: pub.dice, key } : null));
  useEffect(() => {
    if (!pub.dice || !rolled || shown?.key === key) return;
    const dice = pub.dice;
    const t = setTimeout(() => setShown({ dice, key }), rollDurationMs() + 100);
    return () => clearTimeout(t);
  }, [key, rolled]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!shown) return null;
  return { dice: shown.dice, total: shown.dice[0] + shown.dice[1], fresh: rolled && shown.key === key, key: shown.key };
}

export function RollChip({ roll, away, onClick }: { roll: NonNullable<ReturnType<typeof useShownRoll>>; /** Открыта карточка игрока: на телефоне числу там нет места. */ away?: boolean; onClick: () => void }) {
  const { dice, total, fresh } = roll;
  return (
    <button
      key={roll.key}
      className={`roll-chip glass ${fresh ? 'fresh' : ''} ${away ? 'away' : ''} ${total === 7 ? 'seven' : total === 6 || total === 8 ? 'red' : ''}`}
      onClick={onClick}
      aria-label={fresh ? L('Выпало {n}', '{n} түсті', 'Rolled {n}', { n: total }) : L('Прошлый бросок: {n}', 'Алдыңғы лақтыру: {n}', 'Last roll: {n}', { n: total })}
    >
      <b>{total}</b>
      <span className="rch-dice" aria-hidden>
        {dice.map((d, i) => (
          <i key={i}>
            {Array.from({ length: 9 }, (_, k) => (
              <u key={k} className={PIPS[d]?.includes(k) ? 'on' : ''} />
            ))}
          </i>
        ))}
      </span>
    </button>
  );
}
