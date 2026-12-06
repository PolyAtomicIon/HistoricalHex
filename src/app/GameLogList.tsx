import type { PublicState } from '../engine';
import { PLAYER_HEX } from '../ui/theme';
import { L } from '../i18n/l';
import type { LogEntry } from './gameLog';

/** Журнал партии — новые события сверху. Общий для игрока и зрителя. */
export function GameLogList({ log, pub }: { log: LogEntry[]; pub: PublicState }) {
  if (log.length === 0) return <p className="muted small">{L('Пока пусто — события появятся по ходу партии.', 'Әзірге бос — оқиғалар ойын барысында пайда болады.', 'Empty for now — events will appear as the game goes on.')}</p>;
  const rows = [...log].reverse();
  return (
    <ol className="glog">
      {rows.map((l) => {
        const c = l.who ? pub.players[l.who]?.color : undefined;
        return (
          <li key={l.key} className={l.turn ? 'turn' : ''} style={{ ['--pc' as string]: c ? PLAYER_HEX[c] : 'rgba(255,255,255,.35)' }}>
            {!l.turn && <i />}
            <span>{l.text}</span>
          </li>
        );
      })}
    </ol>
  );
}
