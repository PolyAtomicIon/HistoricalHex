// Вход в разбор с главной: последние партии гексами и одна строка-приглашение.
import './review.css';

import { useEffect } from 'react';
import { conn, useConn } from '../../client/conn';
import { L } from '../../i18n/l';
import { Icon } from '../icons';
import { HexStrip } from './Art';

export function ReviewEntry({ onOpen }: { onOpen: () => void }) {
  const { status, reviewList } = useConn();
  useEffect(() => {
    if (status === 'online') conn.send({ t: 'reviewList' });
  }, [status]);
  const last = (reviewList ?? []).slice(0, 12).reverse();
  return (
    <button className="rv-entry glass" onClick={onOpen}>
      <span className="rv-entry-ic" aria-hidden>
        <Icon name="stats" size={22} />
      </span>
      <span className="rv-entry-tx">
        <b>{L('Разбор партий', 'Ойындарды талдау', 'Game review')}</b>
        <small>{L('Что помогает выигрывать и что мешает', 'Жеңуге не көмектеседі, не кедергі', 'What helps you win and what holds you back')}</small>
        {last.length > 0 && <HexStrip rows={last} size={13} />}
      </span>
      <Icon name="next" size={18} />
    </button>
  );
}
