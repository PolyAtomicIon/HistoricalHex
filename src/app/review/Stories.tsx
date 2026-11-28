// Разбор как сторис: полоски сверху, тап справа — дальше, слева — назад, удержание — пауза.
// Каждый слайд — одна мысль и одна картинка. В конце — чек-лист и кнопка полного разбора.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { L } from '../../i18n/l';
import type { ReviewData, ReviewGame } from '../../review/types';
import { haptic, sfx } from '../../fx';
import { eraCoverMd } from '../era';
import { Icon } from '../icons';
import { EraPic, HexStrip, PointsHex, TipArt } from './Art';
import { gamesWord, placeText, pointsWord, strengthText, tipForGame, tipText, whyText, winsWord } from './text';

interface Slide {
  key: string;
  bg?: string;
  body: ReactNode;
}

const DURATION = 7000;

export function Stories({ data, single, period, onClose, onPage }: { data: ReviewData; single?: ReviewGame; period?: string; onClose: () => void; onPage: () => void }) {
  const slides = useMemo(() => (single ? singleSlides(single, onPage, onClose) : setSlides(data, period, onPage, onClose)), [data, single, period]); // eslint-disable-line react-hooks/exhaustive-deps
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const last = i === slides.length - 1;
  const down = useRef<{ t: number; x: number; y: number } | null>(null);

  // таймер слайда (последний слайд не листается сам)
  useEffect(() => {
    setElapsed(0);
  }, [i]);
  useEffect(() => {
    if (paused || last) return;
    let raf = 0;
    let prev = performance.now();
    const tick = (now: number) => {
      setElapsed((e) => {
        const n = e + (now - prev);
        if (n >= DURATION) {
          setI((x) => Math.min(slides.length - 1, x + 1));
          return 0;
        }
        return n;
      });
      prev = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [paused, last, i, slides.length]);

  const go = (d: number) => {
    const n = Math.max(0, Math.min(slides.length - 1, i + d));
    if (n !== i) {
      sfx.play('tick');
      haptic('tap');
    }
    setI(n);
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  const s = slides[i];
  // Слайд без своей картины — та же эпоха, но приглушённо, чтобы фон был «игровым», а не пустым
  const fallback = useMemo(() => eraCoverMd(single?.era ?? mostEra([...data.games, ...data.short].map((g) => g.era))), [data, single]);
  const bg = s.bg ?? fallback;
  return (
    <div className="rv-stories" role="dialog" aria-modal="true" aria-label={L('Разбор партий', 'Ойындарды талдау', 'Game review')}>
      <span key={bg + (s.bg ? '' : 'dim')} className={`rv-st-bg ${s.bg ? '' : 'dim'}`} style={{ backgroundImage: `url(${bg})` }} aria-hidden />
      <span className="rv-st-shade" aria-hidden />
      <div className="rv-st-bars" aria-hidden>
        {slides.map((x, k) => (
          <i key={x.key}>
            <b style={{ transform: `scaleX(${k < i ? 1 : k > i ? 0 : last ? 1 : elapsed / DURATION})` }} />
          </i>
        ))}
      </div>
      <button className="rv-st-close" onClick={onClose} aria-label={L('Закрыть', 'Жабу', 'Close')}>
        <Icon name="close" size={22} />
      </button>
      <div
        className="rv-st-tap"
        onPointerDown={(e) => {
          down.current = { t: performance.now(), x: e.clientX, y: e.clientY };
          setPaused(true);
        }}
        onPointerUp={(e) => {
          const d = down.current;
          down.current = null;
          setPaused(false);
          if (!d) return;
          const dy = e.clientY - d.y;
          if (dy > 90 && Math.abs(dy) > Math.abs(e.clientX - d.x)) return onClose(); // смахнуть вниз — закрыть
          if (performance.now() - d.t > 350) return; // удержание — только пауза
          const w = (e.currentTarget as HTMLElement).clientWidth;
          go(e.clientX < w * 0.3 ? -1 : 1);
        }}
        onPointerCancel={() => {
          down.current = null;
          setPaused(false);
        }}
      />
      <div key={s.key} className={`rv-st-body ${last ? 'final' : ''}`}>
        {s.body}
      </div>
    </div>
  );
}

function setSlides(data: ReviewData, period: string | undefined, onPage: () => void, onClose: () => void): Slide[] {
  const s = data.summary;
  const all = [...data.games, ...data.short].sort((a, b) => a.finishedAt - b.finishedAt);
  const era = mostEra(all.map((g) => g.era));
  const out: Slide[] = [];
  out.push({
    key: 'intro',
    bg: eraCoverMd(era),
    body: (
      <>
        <span className="rv-st-lbl">{period ?? L('Твой разбор', 'Сенің талдауың', 'Your review')}</span>
        <h2 className="rv-st-big">{gamesWord(s.n)}</h2>
        <HexStrip rows={all.slice(-40)} size={26} animate />
        <p className="rv-st-text">
          {s.wins
            ? L('{w} — золотые гексы. Посмотрим, что помогает выигрывать и что мешает.', '{w} — алтын гекстер. Жеңуге не көмектесетінін және не кедергі екенін көрейік.', '{w}: the golden hexes. Let’s see what helps you win and what gets in the way.', { w: winsWord(s.wins) })
            : L('Побед пока нет. Посмотрим, что мешает.', 'Әзірге жеңіс жоқ. Не кедергі екенін көрейік.', 'No wins yet. Let’s see what gets in the way.')}
        </p>
      </>
    ),
  });
  if (s.strengths.length) {
    out.push({
      key: 'strength',
      body: (
        <>
          <span className="rv-st-lbl">{L('Что у тебя получается', 'Саған не жақсы шығады', 'What you do well')}</span>
          <div className="rv-st-crown">
            <Icon name="crown" size={56} />
          </div>
          {s.strengths.map((c) => (
            <h2 key={c} className="rv-st-title">
              {strengthText(c)}
            </h2>
          ))}
        </>
      ),
    });
  }
  const nums = data.games.flatMap((g) => g.setupNumbers ?? []);
  const lowNums = mostCommon(nums.filter((n) => n !== 6 && n !== 8 && n !== 5 && n !== 9), 3);
  s.tips.forEach((c, k) => {
    const t = tipText(c, s);
    out.push({
      key: `tip-${c}`,
      body: (
        <>
          <span className="rv-st-lbl">{L('Совет {k} из {n}', '{n} кеңестің {k}-сі', 'Tip {k} of {n}', { k: k + 1, n: s.tips.length })}</span>
          <TipArt code={c} era={era} numbers={lowNums} />
          <h2 className="rv-st-title">{t.title}</h2>
          <p className="rv-st-text">{t.text}</p>
        </>
      ),
    });
  });
  // Лучший момент: последняя победа; иначе — самое близкое поражение
  const wins = data.games.filter((g) => g.won);
  const moment = wins[0] ?? [...data.games].sort((a, b) => a.top - a.vp - (b.top - b.vp) || b.finishedAt - a.finishedAt)[0];
  if (moment) {
    out.push({
      key: 'moment',
      bg: eraCoverMd(moment.era),
      body: (
        <>
          <span className="rv-st-lbl">{moment.won ? L('Лучшая партия', 'Ең жақсы ойын', 'Best game') : L('Ближе всего к победе', 'Жеңіске ең жақын', 'Closest to a win')}</span>
          <EraPic era={moment.era} place={moment.place} size={96} />
          <h2 className="rv-st-title">{whyText(moment.why[0] ?? (moment.won ? 'win' : 'close'), moment)}</h2>
          <PointsHex vp={moment.vp} top={moment.top} won={moment.won} />
          <p className="rv-st-text">{L('против {o}', '{o} қарсы', 'against {o}', { o: moment.opponents.map((o) => o.name).join(L(' и ', ' және ', ' and ')) })}</p>
        </>
      ),
    });
  }
  out.push({ key: 'final', body: <Final rules={s.tips.map((c) => tipText(c, s).rule)} onPage={onPage} onClose={onClose} /> });
  return out;
}

function singleSlides(g: ReviewGame, onPage: () => void, onClose: () => void): Slide[] {
  const out: Slide[] = [];
  const opp = g.opponents.map((o) => o.name).join(L(' и ', ' және ', ' and '));
  out.push({
    key: 'intro',
    bg: eraCoverMd(g.era),
    body: (
      <>
        <span className="rv-st-lbl">{L('Против {o}', '{o} қарсы', 'Against {o}', { o: opp })}</span>
        <h2 className="rv-st-big">{placeText(g.place)}</h2>
        <PointsHex vp={g.vp} top={g.top} won={g.won} />
        <p className="rv-st-text">
          {g.won
            ? L('Ты дошёл до победы первым. Смотрим, как это вышло.', 'Жеңіске бірінші жеттің. Қалай болғанын көрейік.', 'You reached victory first. Let’s see how.')
            : L('Не хватило {n}. Смотрим, где партия решилась.', '{n} жетпеді. Ойын қай жерде шешілгенін көрейік.', '{n} short. Let’s see where it was decided.', { n: pointsWord(g.top - g.vp) })}
        </p>
      </>
    ),
  });
  if (g.curve.length > 2) {
    out.push({
      key: 'race',
      body: (
        <>
          <span className="rv-st-lbl">{L('Гонка за очками', 'Ұпай жарысы', 'The race for points')}</span>
          <Race g={g} />
          <p className="rv-st-text">
            {g.won
              ? L('Твоя линия — золотая. Ты шёл к победе с этого круга.', 'Сенің сызығың — алтын.', 'Your line is gold.')
              : L('Твоя линия белая, победителя — синяя. Посмотри, где он ушёл вперёд.', 'Сенің сызығың — ақ, жеңімпаздікі — көк. Ол қай жерде озғанын қара.', 'Your line is white, the winner’s is blue. See where they pulled ahead.')}
          </p>
        </>
      ),
    });
  }
  const why = g.why.filter((w) => w !== 'win' && w !== 'winCities');
  if (why.length) {
    out.push({
      key: 'why',
      body: (
        <>
          <span className="rv-st-lbl">{L('Что решило партию', 'Ойынды не шешті', 'What decided it')}</span>
          <ul className="rv-st-why">
            {why.slice(0, 3).map((w) => (
              <li key={w}>{whyText(w, g)}</li>
            ))}
          </ul>
        </>
      ),
    });
  }
  const tip = tipForGame(g);
  const t = tipText(tip);
  out.push({
    key: 'tip',
    body: (
      <>
        <span className="rv-st-lbl">{L('Совет на следующую', 'Келесіге кеңес', 'Tip for next time')}</span>
        <TipArt code={tip} era={g.era} numbers={g.setupNumbers} />
        <h2 className="rv-st-title">{t.title}</h2>
        <p className="rv-st-text">{t.text}</p>
      </>
    ),
  });
  out.push({ key: 'final', body: <Final rules={[t.rule]} onPage={onPage} onClose={onClose} /> });
  return out;
}

function Final({ rules, onPage, onClose }: { rules: string[]; onPage: () => void; onClose: () => void }) {
  return (
    <>
      <span className="rv-st-lbl">{L('Перед следующей партией', 'Келесі ойын алдында', 'Before your next game')}</span>
      <ul className="rv-st-rules">
        {rules.map((r) => (
          <li key={r}>
            <i />
            {r}
          </li>
        ))}
      </ul>
      <div className="rv-st-actions">
        <button className="btn primary big wide" onClick={onPage}>
          {L('Полный разбор', 'Толық талдау', 'Full review')}
        </button>
        <button className="btn big wide" onClick={onClose}>
          {L('Закрыть', 'Жабу', 'Close')}
        </button>
      </div>
    </>
  );
}

/** Кривая очков по кругам: рисуется слева направо. */
export function Race({ g, h = 180 }: { g: ReviewGame; h?: number }) {
  const W = 320;
  const pad = 22;
  const last = g.curve[g.curve.length - 1]?.[0] || 1;
  const mx = Math.max(10, g.top, ...g.curve.map((c) => Math.max(c[1], c[2])));
  const x = (r: number) => pad + ((W - pad - 6) * r) / last;
  const y = (v: number) => 8 + (h - 30) * (1 - v / mx);
  const path = (k: 1 | 2) => g.curve.map((c, j) => `${j ? 'L' : 'M'}${x(c[0]).toFixed(1)},${y(c[k]).toFixed(1)}`).join('');
  return (
    <svg className="rv-race" viewBox={`0 0 ${W} ${h}`} role="img" aria-label={L('Очки по кругам', 'Айналым бойынша ұпай', 'Points by round')}>
      {[0, 5, 10].map((v) => (
        <g key={v}>
          <line x1={pad} x2={W - 6} y1={y(v)} y2={y(v)} className="grid" />
          <text x={pad - 6} y={y(v) + 4} textAnchor="end">
            {v}
          </text>
        </g>
      ))}
      {!g.won && <path d={path(2)} className="win" pathLength={1} />}
      <path d={path(1)} className={g.won ? 'me gold' : 'me'} pathLength={1} />
    </svg>
  );
}

function mostEra(eras: string[]): string {
  return mostCommon(eras, 1)[0] ?? 'genghis';
}

function mostCommon<T>(a: T[], k: number): T[] {
  const m = new Map<T, number>();
  for (const x of a) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].sort((p, q) => q[1] - p[1]).slice(0, k).map(([x]) => x);
}
