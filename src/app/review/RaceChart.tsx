// Гонка очков: линия на каждого игрока, по горизонтали круги, по вертикали очки; подписи — в легенде с итоговыми очками.
// Одна и та же картинка в сторис разбора, на экране итогов партии и на телевизоре.

import { L } from '../../i18n/l';
import { Icon } from '../icons';
import './race.css';

export interface RaceLine {
  name: string;
  color: string;
  curve: number[];
  me?: boolean;
  winner?: boolean;
}

/** Цвета линий, когда настоящих цветов игроков нет (разбор по логу): я — золото, соперники — различимые. */
export const RACE_COLORS = ['#6f9bff', '#ef6b6b', '#5cc98b', '#c58cff', '#4fd1d9'];

export function RaceChart({ lines, goal = 10, h = 190, big }: { lines: RaceLine[]; goal?: number; h?: number; big?: boolean }) {
  const W = 340;
  const left = 26;
  const right = 10;
  const top = 10;
  const bottom = 26;
  const last = Math.max(1, ...lines.map((l) => l.curve.length - 1));
  const mx = Math.max(goal, ...lines.flatMap((l) => l.curve));
  const x = (r: number) => left + ((W - left - right) * r) / last;
  const y = (v: number) => top + (h - top - bottom) * (1 - v / mx);
  const path = (c: number[]) => c.map((v, r) => `${r ? 'L' : 'M'}${x(r).toFixed(1)},${y(v).toFixed(1)}`).join('');
  // своя линия — поверх остальных
  const drawn = [...lines].sort((a, b) => Number(!!a.me) - Number(!!b.me));
  const legend = [...lines].sort((a, b) => (b.curve[b.curve.length - 1] ?? 0) - (a.curve[a.curve.length - 1] ?? 0));
  const mid = Math.round(last / 2);
  return (
    <figure className={`race ${big ? 'big' : ''}`}>
      <svg viewBox={`0 0 ${W} ${h}`} role="img" aria-label={L('Очки игроков по кругам', 'Ойыншылардың айналым бойынша ұпайы', 'Players’ points by round')}>
        {[0, Math.round(goal / 2), goal].map((v) => (
          <g key={v}>
            <line x1={left} x2={W - right} y1={y(v)} y2={y(v)} className={v === goal ? 'grid goal' : 'grid'} />
            <text x={left - 6} y={y(v) + 4} textAnchor="end">
              {v}
            </text>
          </g>
        ))}
        {[1, mid, last]
          .filter((r, i, a) => r > 0 && a.indexOf(r) === i)
          .map((r) => (
            <text key={r} x={x(r)} y={h - 8} textAnchor={r === last ? 'end' : 'middle'}>
              {r === last ? L('круг {r}', '{r}-айналым', 'round {r}', { r }) : r}
            </text>
          ))}
        {drawn.map((l, k) => (
          <g key={l.name + k} style={{ ['--c' as string]: l.color }}>
            <path d={path(l.curve)} className={l.me ? 'me' : ''} pathLength={1} style={{ animationDelay: `${k * 180}ms` }} />
            <circle cx={x(l.curve.length - 1)} cy={y(l.curve[l.curve.length - 1] ?? 0)} r={l.me ? 4.5 : 3.5} />
          </g>
        ))}
      </svg>
      <figcaption>
        {legend.map((l, k) => (
          <span key={l.name + k} className={l.me ? 'me' : ''}>
            <i style={{ background: l.color }} />
            <b>{l.me ? L('Ты', 'Сен', 'You') : l.name}</b>
            <em>{l.curve[l.curve.length - 1] ?? 0}</em>
            {l.winner && <Icon name="crown" size={14} />}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
