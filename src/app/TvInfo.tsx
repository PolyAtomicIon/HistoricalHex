// Лист «Стол» для зрителя: всё, что игрок видит в своей сводке, плюс открытая статистика каждого игрока.
import { useMemo, useState } from 'react';
import type { PlayerId, PublicState } from '../engine';
import type { LorePack } from '../lore';
import { PLAYER_HEX } from '../ui/theme';
import { L } from '../i18n/l';
import { Icon, type IconName } from './icons';
import { ArmyRace, MarketTab, NumbersTab } from './TableInfo';
import { GameLogList } from './GameLogList';
import type { LogEntry } from './gameLog';

type Tab = 'players' | 'dice' | 'market' | 'log';

interface Stat {
  bought: number;
  knight: number;
  road: number;
  plenty: number;
  mono: number;
  trades: number;
  bank: number;
  stoleFrom: number;
  robbed: number;
  lost: number;
  rolls7: number;
}

const ZERO: Stat = { bought: 0, knight: 0, road: 0, plenty: 0, mono: 0, trades: 0, bank: 0, stoleFrom: 0, robbed: 0, lost: 0, rolls7: 0 };
// Сколько раз выпадает каждая сумма на 36 бросков
const WAYS = [0, 0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1];

/** Открытая статистика партии из публичного лога (никаких секретов: скрытые карты не раскрываются). */
function tableStats(pub: PublicState) {
  const by: Record<PlayerId, Stat> = Object.fromEntries(pub.order.map((id) => [id, { ...ZERO }]));
  const dice = Array(13).fill(0) as number[];
  let rolls = 0;
  for (const e of pub.log) {
    switch (e.type) {
      case 'diceRolled':
        dice[e.total]++;
        rolls++;
        if (e.total === 7 && by[e.player]) by[e.player].rolls7++;
        break;
      case 'devCardBought':
        if (by[e.player]) by[e.player].bought++;
        break;
      case 'devCardPlayed': {
        const s = by[e.player];
        if (!s) break;
        if (e.card === 'knight') s.knight++;
        else if (e.card === 'roadBuilding') s.road++;
        else if (e.card === 'yearOfPlenty') s.plenty++;
        else if (e.card === 'monopoly') s.mono++;
        break;
      }
      case 'tradeCompleted':
        if (by[e.from]) by[e.from].trades++;
        if (by[e.to]) by[e.to].trades++;
        break;
      case 'bankTrade':
        if (by[e.player]) by[e.player].bank++;
        break;
      case 'bankTradeUndone':
        if (by[e.player]) by[e.player].bank--;
        break;
      case 'stole':
        if (by[e.thief]) by[e.thief].stoleFrom++;
        if (by[e.victim]) by[e.victim].robbed++;
        break;
      case 'discarded':
        if (by[e.player]) by[e.player].lost += e.count;
        break;
    }
  }
  return { by, dice, rolls };
}

function Num({ icon, n, label }: { icon: IconName; n: number | string; label: string }) {
  return (
    <span className="tvi-num" title={label} aria-label={`${label}: ${n}`}>
      <Icon name={icon} size={15} />
      <b>{n}</b>
      <small>{label}</small>
    </span>
  );
}

function Players({ pub, pack }: { pub: PublicState; pack: LorePack }) {
  const { by } = useMemo(() => tableStats(pub), [pub.log.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = pub.order[pub.current];
  const list = [...pub.order].sort((a, b) => pub.players[b].points - pub.players[a].points);
  return (
    <ul className="tvi-players">
      {list.map((id) => {
        const p = pub.players[id];
        const s = by[id] ?? ZERO;
        const played = [
          s.knight && L('рыцарь ×{n}', 'рыцарь ×{n}', 'knight ×{n}', { n: s.knight }),
          s.road && L('дороги ×{n}', 'жолдар ×{n}', 'roads ×{n}', { n: s.road }),
          s.plenty && L('изобилие ×{n}', 'молшылық ×{n}', 'plenty ×{n}', { n: s.plenty }),
          s.mono && L('монополия ×{n}', 'монополия ×{n}', 'monopoly ×{n}', { n: s.mono }),
        ].filter(Boolean);
        return (
          <li key={id} className={id === current ? 'turn' : ''} style={{ ['--pc' as string]: PLAYER_HEX[p.color] }}>
            <div className="tvi-head">
              <span className="dot" />
              <b className="grow">{p.name}</b>
              {pub.longestRoad === id && (
                <span className="tvi-aw" title={pack.bonuses.longestRoad}>
                  <Icon name="road" size={14} />
                </span>
              )}
              {pub.largestArmy === id && (
                <span className="tvi-aw" title={pack.bonuses.largestArmy}>
                  <Icon name="army" size={14} />
                </span>
              )}
              <b className="tvi-vp display">{p.points}</b>
            </div>
            <div className="tvi-nums">
              <Num icon="hand" n={p.resourceCount} label={L('ресурсов', 'ресурс', 'resources')} />
              <Num icon="cards" n={p.devCardCount} label={L('карт в руке', 'қолдағы карта', 'cards in hand')} />
              <Num icon="road" n={p.roadLength} label={L('дорога', 'жол', 'road')} />
              <Num icon="army" n={p.knightsPlayed} label={L('рыцарей', 'рыцарь', 'knights')} />
            </div>
            <p className="tvi-line faint small">
              {L('Куплено карт: {n}', 'Сатып алған карта: {n}', 'Cards bought: {n}', { n: s.bought })}
              {played.length > 0 && <> · {L('сыграл: {l}', 'ойнады: {l}', 'played: {l}', { l: played.join(', ') })}</>}
            </p>
            <p className="tvi-line faint small">
              {L('Обмены: {t} с игроками, {b} с банком', 'Айырбас: ойыншылармен {t}, банкпен {b}', 'Trades: {t} with players, {b} with bank', { t: s.trades, b: s.bank })}
              {s.stoleFrom + s.robbed > 0 && <> · {L('украл {a}, обокрали {b}', 'ұрлады {a}, ұрланды {b}', 'stole {a}, robbed {b}', { a: s.stoleFrom, b: s.robbed })}</>}
              {s.lost > 0 && <> · {L('сбросил {n}', 'тастады {n}', 'discarded {n}', { n: s.lost })}</>}
            </p>
            <p className="tvi-line faint small">
              {L('В запасе: дорог {r}, поселений {s}, городов {c}', 'Қорда: жол {r}, қоныс {s}, қала {c}', 'Left: {r} roads, {s} settlements, {c} cities', { r: p.pieces.roads, s: p.pieces.settlements, c: p.pieces.cities })}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

function Dice({ pub }: { pub: PublicState }) {
  const { dice, rolls } = useMemo(() => tableStats(pub), [pub.log.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const max = Math.max(1, ...dice, ...WAYS.map((w) => (w * rolls) / 36));
  const last = pub.dice ? pub.dice[0] + pub.dice[1] : 0;
  return (
    <>
      <p className="faint small tvi-sub">
        {rolls
          ? L('Бросков: {n}. Столбик — сколько выпало, черта — сколько ждали по вероятности.', 'Лақтыру: {n}. Баған — қанша түсті, сызық — ықтималдық бойынша күтілгені.', 'Rolls: {n}. Bar — how often it came up, line — what odds predict.', { n: rolls })
          : L('Кубики ещё не бросали.', 'Сүйек әлі лақтырылмады.', 'No rolls yet.')}
      </p>
      {rolls > 0 && (
        <div className="tvi-dice" role="img" aria-label={L('Сколько раз выпало каждое число', 'Әр сан қанша рет түсті', 'How often each number came up')}>
          {dice.slice(2).map((n, i) => {
            const t = i + 2;
            return (
              <div key={t} className={`tvi-col ${t === 7 ? 'seven' : ''} ${t === last ? 'last' : ''}`}>
                <small>{n || ''}</small>
                <div className="tvi-bar-box">
                  <i className="tvi-bar" style={{ height: `${(n / max) * 100}%` }} />
                  <i className="tvi-exp" style={{ bottom: `${((WAYS[t] * rolls) / 36 / max) * 100}%` }} />
                </div>
                <b>{t}</b>
              </div>
            );
          })}
        </div>
      )}
      <p className="faint small tvi-sub">{L('Кто что получит на каждом числе', 'Әр санда кім не алады', 'Who gets what on each number')}</p>
      <NumbersTab pub={pub} />
    </>
  );
}

export function TvInfo({ pub, pack, log }: { pub: PublicState; pack: LorePack; log: LogEntry[] }) {
  const [tab, setTab] = useState<Tab>('players');
  const tabs: [Tab, string, IconName][] = [
    ['players', L('Игроки', 'Ойыншылар', 'Players'), 'cards'],
    ['dice', L('Кубики', 'Сүйектер', 'Dice'), 'dice'],
    ['market', L('Рынок', 'Нарық', 'Market'), 'bank'],
    ['log', L('Журнал', 'Журнал', 'Log'), 'book'],
  ];
  return (
    <>
      <div className="seg ti-tabs" role="tablist">
        {tabs.map(([id, label, icon]) => (
          <button key={id} role="tab" aria-label={label} aria-pressed={tab === id} aria-selected={tab === id} onClick={() => setTab(id)}>
            <Icon name={icon} size={18} />
            <span className="ti-tab-l">{label}</span>
          </button>
        ))}
      </div>
      {tab === 'players' && <Players pub={pub} pack={pack} />}
      {tab === 'dice' && <Dice pub={pub} />}
      {tab === 'market' && (
        <>
          <ArmyRace pub={pub} title={pack.bonuses.largestArmy} />
          <MarketTab pub={pub} />
        </>
      )}
      {tab === 'log' && <GameLogList log={log} pub={pub} />}
    </>
  );
}
