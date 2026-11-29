// Вход в разбор с главной: наставник выходит за край карточки, рядом — итог недели и последние партии гексами.
import './review.css';

import { useEffect } from 'react';
import { conn, useConn } from '../../client/conn';
import { L } from '../../i18n/l';
import { HexStrip } from './Art';
import { gamesWord, winsWord } from './text';

const MENTOR = `${import.meta.env.BASE_URL}review/mentor.webp`;
const DAY = 86_400_000;

function weekStart(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime() - ((d.getDay() + 6) % 7) * DAY;
}

export function ReviewEntry({ onOpen }: { onOpen: () => void }) {
  const { status, reviewList } = useConn();
  useEffect(() => {
    if (status === 'online') conn.send({ t: 'reviewList' });
  }, [status]);
  const rows = reviewList ?? [];
  const last = rows.slice(0, 10).reverse();
  const week = rows.filter((r) => r.finishedAt >= weekStart(Date.now()));
  const wins = week.filter((r) => r.won).length;
  return (
    <button className="rv-entry" onClick={onOpen}>
      <span className="rv-entry-glow" aria-hidden />
      <img className="rv-entry-mentor" src={MENTOR} alt="" />
      <span className="rv-entry-tx">
        <small className="rv-entry-lbl">{L('Разбор партий', 'Ойындарды талдау', 'Game review')}</small>
        <b>
          {week.length
            ? L('Наставник разобрал твою неделю', 'Ұстаз аптаңды талдады', 'Your mentor reviewed your week')
            : L('Наставник ждёт твою партию', 'Ұстаз ойыныңды күтіп тұр', 'Your mentor is waiting for a game')}
        </b>
        <span className="rv-entry-chips">
          {week.length > 0 ? (
            <>
              <i className="gold">{winsWord(wins)}</i>
              <i>{gamesWord(week.length)}</i>
            </>
          ) : (
            <i>{L('Советы после каждой партии', 'Әр ойыннан кейін кеңес', 'Tips after every game')}</i>
          )}
        </span>
        {last.length > 0 && <HexStrip rows={last} size={12} />}
      </span>
    </button>
  );
}
