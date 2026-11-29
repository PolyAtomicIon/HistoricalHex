// Хаб разбора с главного экрана: прогресс по неделям, период (эта неделя, прошлая, месяц, свой, выбрать партии),
// партии одной строкой. Дальше — сторис и полный разбор.

import { useEffect, useMemo, useState } from 'react';
import { conn, useConn } from '../../client/conn';
import { L } from '../../i18n/l';
import type { ReviewGame, ReviewGameRow } from '../../review/types';
import { haptic, sfx } from '../../fx';
import { Icon } from '../icons';
import { AskAi, GameCard, ReviewPage } from './ReviewPage';
import { GamePage } from './GamePage';
import { Stories } from './Stories';
import { fmtDay, gamesWord, winsWord } from './text';

type Preset = 'week' | 'last' | 'month' | 'custom' | 'pick';
const DAY = 86_400_000;

function weekStart(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  const dow = (d.getDay() + 6) % 7; // понедельник = 0
  return d.getTime() - dow * DAY;
}

const dateInput = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function ReviewHub({ onClose }: { onClose: () => void }) {
  const { status, reviewList, reviews } = useConn();
  const [preset, setPreset] = useState<Preset>('week');
  const now = Date.now();
  const [from, setFrom] = useState(dateInput(now - 13 * DAY));
  const [to, setTo] = useState(dateInput(now));
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [view, setView] = useState<'hub' | 'stories' | 'page' | 'game'>('hub');
  const [single, setSingle] = useState<ReviewGame | undefined>();
  /** Открытая партия (разбор по ходам) и откуда в неё пришли. */
  const [gameRow, setGameRow] = useState<ReviewGameRow | undefined>();
  const [gameFrom, setGameFrom] = useState<'hub' | 'page'>('hub');
  const openGame = (r: ReviewGameRow, from: 'hub' | 'page') => {
    setGameRow(r);
    setGameFrom(from);
    setView('game');
  };

  useEffect(() => {
    if (status === 'online') conn.send({ t: 'reviewList' });
  }, [status]);

  const rows = reviewList ?? [];
  const range = useMemo((): [number, number] => {
    const ws = weekStart(now);
    if (preset === 'week') return [ws, now];
    if (preset === 'last') return [ws - 7 * DAY, ws - 1];
    if (preset === 'month') return [now - 30 * DAY, now];
    if (preset === 'custom') return [new Date(from + 'T00:00').getTime(), new Date(to + 'T23:59:59').getTime()];
    return [0, now];
  }, [preset, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const chosen: ReviewGameRow[] = preset === 'pick' ? rows.filter((r) => picked.has(r.id)) : rows.filter((r) => r.finishedAt >= range[0] && r.finishedAt <= range[1]);
  const ids = chosen.slice(0, 100).map((r) => r.id);
  const key = ids.join(',');

  // Подробности по выбранным партиям (причины, советы) — сразу, чтобы список и сторис были готовы
  useEffect(() => {
    if (status !== 'online' || !ids.length) return;
    const t = setTimeout(() => conn.send({ t: 'review', ids }), 150);
    return () => clearTimeout(t);
  }, [key, status]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = reviews?.[key];
  const byId = new Map((data?.games ?? []).map((g) => [g.id, g]));

  const periodLabel =
    preset === 'week'
      ? L('Эта неделя', 'Осы апта', 'This week')
      : preset === 'last'
        ? L('Прошлая неделя', 'Өткен апта', 'Last week')
        : preset === 'month'
          ? L('30 дней', '30 күн', '30 days')
          : preset === 'custom'
            ? `${fmtDay(range[0])} – ${fmtDay(range[1])}`
            : L('Выбранные партии', 'Таңдалған ойындар', 'Picked games');

  if (view === 'game' && gameRow)
    return (
      <div className="rv-layer">
        <GamePage
          row={gameRow}
          onBack={() => setView(gameFrom)}
          onStories={(g) => {
            setSingle(g);
            setView('stories');
          }}
        />
      </div>
    );
  if (view === 'stories' && (data || single))
    return (
      <Stories
        data={single && reviews?.[single.id] ? reviews[single.id] : data!}
        single={single}
        period={single ? undefined : periodLabel}
        onClose={() => {
          setView(single && gameRow ? 'game' : 'hub');
          setSingle(undefined);
        }}
        onPage={() => {
          setView(single && gameRow ? 'game' : 'page');
          setSingle(undefined);
        }}
      />
    );
  if (view === 'page' && data)
    return (
      <div className="rv-layer">
        <ReviewPage
          data={data}
          ids={ids}
          period={periodLabel}
          onBack={() => setView('hub')}
          onStories={() => setView('stories')}
          onGame={(r) => openGame(r, 'page')}
        />
      </div>
    );

  const presets: [Preset, string][] = [
    ['week', L('Эта неделя', 'Осы апта', 'This week')],
    ['last', L('Прошлая', 'Өткен', 'Last week')],
    ['month', L('Месяц', 'Ай', 'Month')],
    ['custom', L('Период', 'Кезең', 'Dates')],
    ['pick', L('Выбрать', 'Таңдау', 'Pick')],
  ];
  const listRows = preset === 'pick' ? rows : chosen;

  return (
    <div className="rv-layer">
      <div className="rv-hub">
        <header className="rv-hub-h">
          <button className="rv-back" onClick={onClose} aria-label={L('Назад', 'Артқа', 'Back')}>
            <Icon name="next" size={20} style={{ transform: 'scaleX(-1)' }} />
          </button>
          <h1 className="display">{L('Разбор партий', 'Ойындарды талдау', 'Game review')}</h1>
        </header>

        <Progress rows={rows} />

        <div className="rv-presets" role="tablist">
          {presets.map(([p, label]) => (
            <button
              key={p}
              role="tab"
              aria-selected={preset === p}
              className={preset === p ? 'on' : ''}
              onClick={() => {
                sfx.play('tick');
                haptic('tap');
                setPreset(p);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {preset === 'custom' && (
          <div className="rv-dates">
            <label>
              <span>{L('С', 'Бастап', 'From')}</span>
              <input id="rv-from" type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
            </label>
            <label>
              <span>{L('По', 'Дейін', 'To')}</span>
              <input id="rv-to" type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
            </label>
          </div>
        )}

        <div className="rv-go glass">
          <div className="rv-go-t">
            <b>{chosen.length ? gamesWord(chosen.length) : preset === 'pick' ? L('Отметь партии ниже', 'Төменнен ойын белгіле', 'Pick games below') : L('Партий нет', 'Ойын жоқ', 'No games')}</b>
            {chosen.length > 0 && <small>{winsWord(chosen.filter((r) => r.won).length)}</small>}
          </div>
          <button className="btn primary big wide" disabled={!data || !chosen.length} onClick={() => setView('stories')}>
            <Icon name="play" size={20} /> {chosen.length && !data ? L('Считаем…', 'Есептеп жатырмыз…', 'Crunching…') : L('Смотреть разбор', 'Талдауды көру', 'Watch the review')}
          </button>
          {chosen.length > 0 && (
            <button className="btn wide" disabled={!data} onClick={() => setView('page')}>
              {L('Сразу полный разбор', 'Бірден толық талдау', 'Straight to the full review')}
            </button>
          )}
        </div>

        {data && data.games.length > 0 && <AskAi ids={ids} hasFull />}

        <section className="rv-sec">
          <span className="rv-lbl">{preset === 'pick' ? L('Все партии', 'Барлық ойын', 'All games') : L('Партии', 'Ойындар', 'Games')}</span>
          {!reviewList && <p className="rv-cap">{L('Загружаем…', 'Жүктелуде…', 'Loading…')}</p>}
          {reviewList && !listRows.length && <p className="rv-cap">{L('За этот период партий нет. Сыграй — и разбор появится здесь.', 'Бұл кезеңде ойын жоқ. Ойна — талдау осында шығады.', 'No games in this period. Play one and the review shows up here.')}</p>}
          <div className="rv-games">
            {listRows.map((r) => (
              <GameCard
                key={r.id}
                row={r}
                game={byId.get(r.id)}
                picked={preset === 'pick' ? picked.has(r.id) : undefined}
                onPick={
                  preset === 'pick'
                    ? () =>
                        setPicked((p) => {
                          const n = new Set(p);
                          if (n.has(r.id)) n.delete(r.id);
                          else if (n.size < 30) n.add(r.id);
                          return n;
                        })
                    : undefined
                }
                onOpen={(r) => openGame(r, 'hub')}
              />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}


/** Прогресс: недели с первой партии (до шести). Столбик — сколько сыграно, золото — победы, сверху — число побед. */
function Progress({ rows }: { rows: ReviewGameRow[] }) {
  if (!rows.length) return null;
  const ws = weekStart(Date.now());
  const first = weekStart(Math.min(...rows.map((r) => r.finishedAt)));
  const n = Math.max(1, Math.min(6, Math.round((ws - first) / (7 * DAY)) + 1));
  const weeks = Array.from({ length: n }, (_, k) => {
    const a = ws - (n - 1 - k) * 7 * DAY;
    const list = rows.filter((r) => r.finishedAt >= a && r.finishedAt < a + 7 * DAY);
    return { a, games: list.length, wins: list.filter((r) => r.won).length };
  });
  const max = Math.max(1, ...weeks.map((w) => w.games));
  const cur = weeks[n - 1];
  const prev = weeks[n - 2];
  const rate = (w?: { games: number; wins: number }) => (w && w.games ? w.wins / w.games : 0);
  const trend = cur.games && prev?.games ? rate(cur) - rate(prev) : 0;
  return (
    <section className="rv-progress glass">
      <div className="rv-progress-h">
        <b>{L('Победы по неделям', 'Апталық жеңістер', 'Wins by week')}</b>
      </div>
      <div className="rv-weeks">
        {weeks.map((w, k) => {
          const h = 10 + (100 * w.games) / max;
          return (
            <div key={w.a} className={`rv-wk ${k === n - 1 ? 'now' : ''}`}>
              <span className="rv-wk-n">
                <b className={w.wins ? 'has' : ''}>{w.wins}</b>
                <small>{L('из {n}', '{n}-ден', 'of {n}', { n: w.games })}</small>
              </span>
              <span className="rv-wk-bar" aria-hidden>
                <span style={{ height: `${h}%` }}>
                  <i style={{ height: `${w.games ? (100 * w.wins) / w.games : 0}%` }} />
                </span>
              </span>
              <small>{k === n - 1 ? L('эта неделя', 'осы апта', 'this week') : fmtDay(w.a)}</small>
            </div>
          );
        })}
      </div>
      <p>
        {!cur.games
          ? L('На этой неделе партий ещё нет.', 'Бұл аптада әлі ойын жоқ.', 'No games this week yet.')
          : trend > 0.05
            ? L('Побеждаешь чаще, чем на прошлой неделе.', 'Өткен аптадан жиі жеңесің.', 'You win more often than last week.')
            : trend < -0.05
              ? L('Побед меньше, чем на прошлой неделе. Разбор подскажет почему.', 'Жеңіс өткен аптадан аз. Талдау себебін айтады.', 'Fewer wins than last week. The review shows why.')
              : L('Цель — больше золота каждую неделю.', 'Мақсат — әр апта алтын көбірек.', 'Aim for more gold each week.')}
      </p>
    </section>
  );
}
