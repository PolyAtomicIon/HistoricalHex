// Хаб разбора с главного экрана: прогресс по неделям, период (эта неделя, прошлая, месяц, свой, выбрать партии),
// партии одной строкой. Дальше — сторис и полный разбор.

import { useEffect, useMemo, useState } from 'react';
import { conn, useConn } from '../../client/conn';
import { L } from '../../i18n/l';
import type { ReviewGame, ReviewGameRow } from '../../review/types';
import { haptic, sfx } from '../../fx';
import { Icon } from '../icons';
import { GameCard, ReviewPage } from './ReviewPage';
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
  const { status, reviewList, review } = useConn();
  const [preset, setPreset] = useState<Preset>('week');
  const now = Date.now();
  const [from, setFrom] = useState(dateInput(now - 13 * DAY));
  const [to, setTo] = useState(dateInput(now));
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [view, setView] = useState<'hub' | 'stories' | 'page'>('hub');
  const [single, setSingle] = useState<ReviewGame | undefined>();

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
  const data = review && review.ids.join(',') === key ? review.data : undefined;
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

  if (view === 'stories' && data)
    return (
      <Stories
        data={data}
        single={single}
        period={single ? undefined : periodLabel}
        onClose={() => {
          setSingle(undefined);
          setView('hub');
        }}
        onPage={() => {
          setSingle(undefined);
          setView('page');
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
          onGame={(g) => {
            setSingle(g);
            setView('stories');
          }}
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
                onOpen={(g) => {
                  setSingle(g);
                  setView('stories');
                }}
              />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}


/** Прогресс: шесть последних недель, в каждой — гексы партий (золотые — победы). */
function Progress({ rows }: { rows: ReviewGameRow[] }) {
  const ws = weekStart(Date.now());
  const weeks = Array.from({ length: 6 }, (_, k) => {
    const a = ws - (5 - k) * 7 * DAY;
    const list = rows.filter((r) => r.finishedAt >= a && r.finishedAt < a + 7 * DAY).sort((x, y) => x.finishedAt - y.finishedAt);
    return { a, list };
  });
  if (!rows.length) return null;
  const cur = weeks[5].list;
  const prev = weeks[4].list;
  const rate = (l: ReviewGameRow[]) => (l.length ? l.filter((r) => r.won).length / l.length : 0);
  const trend = cur.length && prev.length ? rate(cur) - rate(prev) : 0;
  return (
    <section className="rv-progress glass">
      <div className="rv-weeks">
        {weeks.map((w, k) => (
          <div key={w.a} className={k === 5 ? 'now' : ''}>
            <span className="col">
              {w.list.slice(-12).map((r) => (
                <i key={r.id} className={r.won ? 'w' : ''} />
              ))}
            </span>
            <small>{k === 5 ? L('сейчас', 'қазір', 'now') : fmtDay(w.a)}</small>
          </div>
        ))}
      </div>
      <p>
        {!cur.length
          ? L('На этой неделе партий ещё нет.', 'Бұл аптада әлі ойын жоқ.', 'No games this week yet.')
          : trend > 0.05
            ? L('Побеждаешь чаще, чем на прошлой неделе.', 'Өткен аптадан жиі жеңесің.', 'You win more often than last week.')
            : trend < -0.05
              ? L('Побед меньше, чем на прошлой неделе. Разбор подскажет почему.', 'Жеңіс өткен аптадан аз. Талдау себебін айтады.', 'Fewer wins than last week. The review shows why.')
              : L('Золотые гексы — победы. Цель — больше золота каждую неделю.', 'Алтын гекстер — жеңістер. Мақсат — әр апта алтын көбірек.', 'Golden hexes are wins. Aim for more gold each week.')}
      </p>
    </section>
  );
}
