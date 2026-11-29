// Итоги стола после партии: гонка очков всех игроков и «кто чем отличился».
// На телефоне — в окне конца партии, на телевизоре — крупно для всей компании.

import { useEffect } from 'react';
import type { PlayerId, PublicState } from '../engine';
import { conn, useConn } from '../client/conn';
import { L, en } from '../i18n/l';
import type { TableAward, TableAwardCode } from '../review/table';
import { PLAYER_HEX } from '../ui/theme';
import { Icon, type IconName } from './icons';
import { RaceChart, type RaceLine } from './review/RaceChart';
import './table.css';

const ru3 = (n: number, one: string, few: string, many: string) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many}`;
const cards = (n: number) => L(ru3(n, 'карта', 'карты', 'карт'), `${n} карта`, en(n, 'card', 'cards'));

/** Тёмный значок на светлом цвете игрока (белый, жёлтый), светлый — на тёмном. */
const inkOn = (hex: string) => {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? '#1b2230' : '#fff';
};

const AWARD: Record<TableAwardCode, { icon: IconName; title: () => string; fact: (v: number) => string }> = {
  harvest: { icon: 'cards', title: () => L('Богатый урожай', 'Мол өнім', 'Big harvest'), fact: (v) => L('{c} с бросков', 'лақтырыстан {c}', '{c} from rolls', { c: cards(v) }) },
  builder: { icon: 'house', title: () => L('Строитель', 'Құрылысшы', 'Builder'), fact: (v) => L('{n} и городов построено', '{v} үй мен қала', '{v} houses and cities', { n: ru3(v, 'дом', 'дома', 'домов'), v }) },
  roads: { icon: 'road', title: () => L('Дорожник', 'Жол салушы', 'Road maker'), fact: (v) => L(ru3(v, 'дорога', 'дороги', 'дорог'), `${v} жол`, en(v, 'road', 'roads')) },
  trader: { icon: 'trade', title: () => L('Душа сделки', 'Келісім шебері', 'Deal maker'), fact: (v) => L('{n} с игроками', 'ойыншылармен {v} айырбас', '{v} trades with players', { n: ru3(v, 'обмен', 'обмена', 'обменов'), v }) },
  merchant: { icon: 'bank', title: () => L('Купец', 'Саудагер', 'Merchant'), fact: (v) => L('{n} в банке и гаванях', 'банк пен айлақта {v} айырбас', '{v} bank and harbor trades', { n: ru3(v, 'обмен', 'обмена', 'обменов'), v }) },
  knights: { icon: 'army', title: () => L('Полководец', 'Қолбасшы', 'Warlord'), fact: (v) => L('{n} в бою', '{v} жауынгер шайқаста', '{v} warriors played', { n: ru3(v, 'воин', 'воина', 'воинов'), v }) },
  thief: { icon: 'hand', title: () => L('Ловкие руки', 'Епті қол', 'Quick hands'), fact: (v) => L('украл {c}', '{c} ұрлады', 'stole {c}', { c: cards(v).replace('карта', 'карту') }) },
  victim: { icon: 'ban', title: () => L('Главная мишень', 'Басты нысана', 'Main target'), fact: (v) => L('обокрали {n}', '{v} рет тоналды', 'robbed {v} times', { n: ru3(v, 'раз', 'раза', 'раз'), v }) },
  sprint: { icon: 'up', title: () => L('Рывок', 'Серпіліс', 'Sprint'), fact: (v) => L('+{n} за два круга', 'екі айналымда +{v}', '+{v} points in two rounds', { n: ru3(v, 'очко', 'очка', 'очков'), v }) },
  sevens: { icon: 'dice', title: () => L('Хозяин семёрок', 'Жетінің иесі', 'Lord of sevens'), fact: (v) => L('выбросил 7 — {n}', '7 саны {v} рет', 'rolled 7 {v} times', { n: ru3(v, 'раз', 'раза', 'раз'), v }) },
  burned: { icon: 'less', title: () => L('Сгоревшая рука', 'Күйген қол', 'Burned hand'), fact: (v) => L('сбросил {c} на семёрках', 'жетіде {c} тастады', 'discarded {c} on sevens', { c: cards(v).replace('карта', 'карту') }) },
};

export function TableResults({ pub, me, big }: { pub: PublicState; me?: PlayerId; big?: boolean }) {
  const { table, room } = useConn();
  useEffect(() => {
    conn.send({ t: 'tableReview' });
  }, []);
  const data = table && table.pin === room?.pin ? table.data : undefined;
  if (table && table.pin === room?.pin && !data) return null;
  const name = (pid: string) => pub.players[pid]?.name ?? '?';
  // белый игрок на белой панели не виден — серо-бежевый, заметный в обеих темах
  const color = (pid: string) => (pub.players[pid]?.color === 'white' ? '#a39b8b' : PLAYER_HEX[pub.players[pid]?.color] ?? '#888');
  const lines: RaceLine[] = (data?.players ?? [])
    .filter((p) => pub.players[p.pid])
    .map((p) => {
      // последняя точка — итоговые очки стола (с открытыми картами очков)
      const curve = [...p.curve];
      curve[curve.length - 1] = pub.players[p.pid].points;
      return { name: name(p.pid), color: color(p.pid), curve, me: p.pid === me, winner: p.pid === pub.winner };
    });
  const awards = (data?.awards ?? []).filter((a) => pub.players[a.pid]);
  return (
    <section className={`table-res ${big ? 'big' : ''}`} aria-label={L('Итоги стола', 'Үстел қорытындысы', 'Table results')}>
      {!data ? (
        <p className="muted">{L('Считаем итоги…', 'Қорытынды есептелуде…', 'Counting…')}</p>
      ) : (
        <>
          <h3>{L('Гонка очков', 'Ұпай жарысы', 'The race')}</h3>
          <p className="table-hint">{L('Линия — игрок, по горизонтали — круги. Пунктир — цель.', 'Сызық — ойыншы, көлденеңінен — айналымдар. Пунктир — мақсат.', 'Each line is a player, rounds left to right. Dashed line: the goal.')}</p>
          <RaceChart lines={lines} goal={Math.max(10, ...lines.map((l) => l.curve[l.curve.length - 1] ?? 0))} big={big} h={big ? 170 : 190} />
          {awards.length > 0 && (
            <>
              <h3>{L('Кто чем отличился', 'Кім немен ерекшеленді', 'Who stood out')}</h3>
              <ul className="table-awards">
                {awards.map((a: TableAward, k) => {
                  const A = AWARD[a.code];
                  return (
                    <li key={a.code} style={{ animationDelay: `${150 + k * 110}ms` }}>
                      <span className="ta-ic" style={{ background: color(a.pid), color: inkOn(color(a.pid)) }}>
                        <Icon name={A.icon} size={big ? 26 : 20} />
                      </span>
                      <span className="ta-tx">
                        <small>{A.title()}</small>
                        <b>{a.pid === me ? L('Ты', 'Сен', 'You') : name(a.pid)}</b>
                        <em>{A.fact(a.value)}</em>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
