// Разбор как сторис: полоски сверху, тап справа — дальше, слева — назад, удержание — пауза, смахнуть вниз — закрыть.
// У каждого слайда своя картина (сгенерирована в стиле игры), ведущий-наставник, счётчики, конфетти, звук и вибрация.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { L } from '../../i18n/l';
import type { Moment, MomentKind, ReviewData, ReviewGame, TipCode, WhyCode } from '../../review/types';
import { momentText } from './momentText';
import { MomentStoryBoard, momentMark, viewAt } from './ReplayBoard';
import { MomentCard, hasCard } from './MomentCard';
import { RACE_COLORS, RaceChart, type RaceLine } from './RaceChart';
import { haptic, sfx } from '../../fx';
import { eraCoverMd } from '../era';
import { Icon, type IconName } from '../icons';
import { EraPic, HexStrip, PointsHex, TipArt } from './Art';
import { gamesWord, highlightText, placeText, pointsOf, pointsWord, stallFact, strengthText, tipFact, tipForGame, tipText, whyFact, whyText, winsWord } from './text';

interface Slide {
  key: string;
  /** Картина слайда (верхняя часть экрана). */
  art: string;
  /** Вместо картины — поле партии в этот момент. */
  board?: ReactNode;
  body: ReactNode;
  /** Звук и вибрация при появлении. */
  enter?: () => void;
}

const DURATION = 7500;
const BASE = import.meta.env.BASE_URL;
const ART = (k: string) => `${BASE}review/st-${k}.webp`;
const MENTOR = `${BASE}review/mentor.webp`;
const TIP_ART: Record<TipCode, string> = { start: 'start', city: 'city', roads: 'roads', trade: 'trade', discard: 'discard', robber: 'robber', army: 'army', keep: 'keep', plan: 'city', leader: 'trade', longest: 'roads', robberUse: 'robber' };
const MOMENT_ART: Partial<Record<MomentKind, string>> = { setup: 'start', option: 'city', goodOption: 'best', robber: 'robber', knightHeld: 'army', discard: 'discard', monopoly: 'trade', fedLeader: 'trade', roadSpree: 'roads', award: 'strength' };
const WHY_ART: Partial<Record<WhyCode, string>> = { weakStart: 'start', noCity: 'city', lateCity: 'city', roads: 'roads', lowProd: 'trade', robbed: 'robber', discards: 'discard', close: 'keep', offline: 'keep' };

export function Stories({ data, single, period, onClose, onPage }: { data: ReviewData; single?: ReviewGame; period?: string; onClose: () => void; onPage: () => void }) {
  const slides = useMemo(() => (single ? singleSlides(single, onPage, onClose) : setSlides(data, period, onPage, onClose)), [data, single, period]); // eslint-disable-line react-hooks/exhaustive-deps
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const last = i === slides.length - 1;
  const down = useRef<{ t: number; x: number; y: number } | null>(null);

  // картины грузим заранее, чтобы слайды не мигали пустотой
  useEffect(() => {
    for (const s of slides) new Image().src = s.art;
  }, [slides]);

  useEffect(() => {
    setElapsed(0);
    slides[i]?.enter?.();
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps

  // таймер слайда (последний слайд не листается сам)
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
    if (n !== i) haptic('tap');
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
  // Поле занимает всё место над текстом: меряем, сколько занял текст слайда, и отдаём полю остальное
  const bodyRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [boardH, setBoardH] = useState<number | undefined>();
  useLayoutEffect(() => {
    const body = bodyRef.current;
    const root = rootRef.current;
    if (!s.board || !body || !root) return setBoardH(undefined);
    const measure = () => {
      const kids = [...body.children] as HTMLElement[];
      if (!kids.length) return;
      const first = kids[0];
      const last = kids[kids.length - 1];
      const contentH = last.offsetTop + last.offsetHeight - first.offsetTop;
      const H = root.clientHeight;
      const bottom = body.offsetTop + body.clientHeight;
      // море с картой — до самого текста, без пустой полосы между ними
      setBoardH(Math.max(H * 0.34, bottom - contentH - 10));
    };
    measure();
    // поле дорисовывается чуть позже текста — перемеряем
    const t = window.setTimeout(measure, 150);
    const ro = new ResizeObserver(measure);
    ro.observe(body);
    return () => {
      ro.disconnect();
      window.clearTimeout(t);
    };
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={rootRef} className={`rv-stories ${paused ? 'paused' : ''}`} role="dialog" aria-modal="true" aria-label={L('Разбор партий', 'Ойындарды талдау', 'Game review')}>
      <div key={s.key + '-art'} className={`rv-st-art ${s.board ? 'board' : ''}`} style={s.board && boardH ? { height: boardH } : undefined} aria-hidden>
        {s.board ?? <img src={s.art} alt="" onError={(e) => ((e.currentTarget as HTMLImageElement).style.opacity = '0')} />}
      </div>
      <span className="rv-st-shade" aria-hidden />
      <Sparkles key={s.key + '-sp'} />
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
      <div key={s.key} ref={bodyRef} className={`rv-st-body ${last ? 'final' : ''}`}>
        {s.body}
      </div>
    </div>
  );
}

// ───────────────────────── слайды разбора за период ─────────────────────────

function setSlides(data: ReviewData, period: string | undefined, onPage: () => void, onClose: () => void): Slide[] {
  // Несколько выбранных партий — разбор по каждой с цифрами, а не общий обзор периода
  if (!data.short.length && data.games.length === 1) return singleSlides(data.games[0], onPage, onClose);
  if (!data.short.length && data.games.length >= 2 && data.games.length <= 3) return fewSlides(data, onPage, onClose);
  const s = data.summary;
  const all = [...data.games, ...data.short].sort((a, b) => a.finishedAt - b.finishedAt);
  const era = mostEra(all.map((g) => g.era));
  const shown = all.slice(-100);
  // гексов много — мельче, чтобы все партии поместились и золото совпало с числом побед
  const hex = shown.length > 60 ? 15 : shown.length > 36 ? 19 : 24;
  const out: Slide[] = [];
  out.push({
    key: 'intro',
    art: ART('intro'),
    enter: () => {
      sfx.play('whoosh');
      // монетка на каждую победу — по мере того как вспыхивают золотые гексы
      shown.forEach((g, k) => g.won && sfx.play('coin', { delay: 0.5 + Math.min(k * 0.03, 1.8), count: k }));
    },
    body: (
      <>
        <span className="rv-st-lbl">{period ?? L('Твой разбор', 'Сенің талдауың', 'Your review')}</span>
        <h2 className="rv-st-huge">
          <CountUp to={s.n} />
          <small>{gamesWord(s.n).replace(/^\d+\s*/, '')}</small>
        </h2>
        <HexStrip rows={shown} size={hex} animate />
        <Mentor
          text={
            s.wins
              ? L('{w} — это золото. Давай посмотрим, что помогает побеждать.', '{w} — бұл алтын. Жеңуге не көмектесетінін көрейік.', '{w}: that’s the gold. Let’s see what helps you win.', { w: winsWord(s.wins) })
              : L('Побед пока нет. Разберёмся, что мешает.', 'Әзірге жеңіс жоқ. Не кедергі екенін анықтайық.', 'No wins yet. Let’s find what’s in the way.')
          }
        />
      </>
    ),
  });
  if (s.strengths.length) {
    out.push({
      key: 'strength',
      art: ART('strength'),
      enter: () => {
        sfx.play('chime');
        haptic('success');
      },
      body: (
        <>
          <span className="rv-st-lbl gold">{L('Что у тебя получается', 'Саған не жақсы шығады', 'What you do well')}</span>
          {s.strengths.map((c, k) => (
            <div key={c} className="rv-st-badge" style={{ animationDelay: `${300 + k * 220}ms` }}>
              <Icon name="crown" size={22} />
              <span>{strengthText(c)}</span>
            </div>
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
      art: ART(TIP_ART[c]),
      enter: () => sfx.play('pop'),
      body: (
        <>
          <span className="rv-st-lbl">{L('Совет {k} из {n}', '{n} кеңестің {k}-сі', 'Tip {k} of {n}', { k: k + 1, n: s.tips.length })}</span>
          <Words text={t.title} />
          <TipArt code={c} era={era} numbers={lowNums} />
          <p className="rv-st-text">{t.text}</p>
        </>
      ),
    });
  });
  // Лучший момент: последняя победа; иначе — самое близкое поражение
  const wins = data.games.filter((g) => g.won).sort((a, b) => b.finishedAt - a.finishedAt);
  const moment = wins[0] ?? [...data.games].sort((a, b) => a.top - a.vp - (b.top - b.vp) || b.finishedAt - a.finishedAt)[0];
  if (moment) {
    out.push({
      key: 'moment',
      art: moment.won ? ART('best') : eraCoverMd(moment.era),
      enter: () => {
        if (moment.won) {
          sfx.play('fanfare');
          haptic('success');
        } else sfx.play('tudum');
      },
      body: (
        <>
          {moment.won && <Confetti />}
          <span className="rv-st-lbl gold">{moment.won ? L('Лучшая партия', 'Ең жақсы ойын', 'Best game') : L('Ближе всего к победе', 'Жеңіске ең жақын', 'Closest to a win')}</span>
          <div className="rv-st-medal">
            <EraPic era={moment.era} place={moment.place} size={104} />
          </div>
          <Words text={whyText(moment.why[0] ?? (moment.won ? 'win' : 'close'), moment)} />
          <PointsHex vp={moment.vp} top={moment.top} won={moment.won} />
          <p className="rv-st-text">{L('соперники: {o}', 'қарсыластар: {o}', 'opponents: {o}', { o: moment.opponents.map((o) => o.name).join(L(' и ', ' және ', ' and ')) })}</p>
        </>
      ),
    });
  }
  out.push({
    key: 'final',
    art: ART('final'),
    enter: () => sfx.play('chime'),
    body: <Final rules={s.tips.map((c) => tipText(c, s).rule)} onPage={onPage} onClose={onClose} />,
  });
  return out;
}

// ───────────────────────── слайды одной партии ─────────────────────────

function singleSlides(g: ReviewGame, onPage: () => void, onClose: () => void): Slide[] {
  const out: Slide[] = [];
  const opp = g.opponents.map((o) => o.name).join(L(' и ', ' және ', ' and '));
  out.push({
    key: 'intro',
    art: g.won ? ART('best') : eraCoverMd(g.era),
    enter: () => {
      if (g.won) {
        sfx.play('fanfare');
        haptic('success');
      } else sfx.play('whoosh');
    },
    body: (
      <>
        {g.won && <Confetti />}
        <span className="rv-st-lbl">{L('Соперники: {o}', 'Қарсыластар: {o}', 'Opponents: {o}', { o: opp })}</span>
        <div className="rv-st-medal">
          <EraPic era={g.era} place={g.place} size={96} />
        </div>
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
      art: ART('intro'),
      enter: () => sfx.play('whoosh'),
      body: (
        <>
          <span className="rv-st-lbl">{L('Гонка за очками', 'Ұпай жарысы', 'The race for points')}</span>
          <Race g={g} />
          <p className="rv-st-text">{raceText(g)}</p>
        </>
      ),
    });
  }
  // Что нового по сравнению с прошлыми партиями: рекорды, «впервые», серия
  if (g.highlights?.length) {
    out.push({
      key: 'news',
      art: ART(g.won ? 'best' : 'strength'),
      enter: () => (sfx.play('chime'), haptic('success')),
      body: (
        <>
          <span className="rv-st-lbl gold">{L('Новое в этой партии', 'Осы ойындағы жаңалық', 'New this game')}</span>
          {g.highlights.map((h, k) => {
            const t = highlightText(h);
            return (
              <div key={h.code} className="rv-st-badge" style={{ animationDelay: `${300 + k * 220}ms` }}>
                <Icon name={h.code === 'incomeDown' || h.code === 'robbedRecord' ? 'down' : h.code === 'streak' || h.code === 'firstHardWin' ? 'crown' : 'up'} size={22} />
                <span>
                  {t.title}
                  {t.text && <small className="rv-st-badge-s">{t.text}</small>}
                </span>
              </div>
            );
          })}
        </>
      ),
    });
  }
  // Как сложилась победа: из чего очки
  if (g.won) {
    const p = pointsOf(g);
    const parts: { icon: IconName; n: string; label: string }[] = [
      { icon: 'house', n: `×${p.houses}`, label: L('дома', 'үйлер', 'houses') },
      ...(p.cities ? [{ icon: 'castle' as IconName, n: `×${p.cities}`, label: L('города · по 2', 'қалалар · 2-ден', 'cities · 2 each') }] : []),
      ...(p.road ? [{ icon: 'road' as IconName, n: '+2', label: L('самая длинная дорога', 'ең ұзын жол', 'longest road') }] : []),
      ...(p.army ? [{ icon: 'army' as IconName, n: '+2', label: L('самое большое войско', 'ең үлкен әскер', 'largest army') }] : []),
      ...(p.cards ? [{ icon: 'star' as IconName, n: `+${p.cards}`, label: L('карты очков', 'ұпай карталары', 'point cards') }] : []),
    ];
    out.push({
      key: 'winhow',
      art: ART('best'),
      enter: () => sfx.play('pop'),
      body: (
        <>
          <span className="rv-st-lbl gold">{L('Из чего твои {n} очков', 'Сенің {n} ұпайың неден', 'Where your {n} points came from', { n: g.vp })}</span>
          <div className="rv-st-points">
            {parts.map((x, k) => (
              <div key={x.label} style={{ animationDelay: `${250 + k * 160}ms` }}>
                <Icon name={x.icon} size={24} />
                <b>{x.n}</b>
                <span>{x.label}</span>
              </div>
            ))}
          </div>
          <p className="rv-st-text">{raceWinText(g)}</p>
        </>
      ),
    });
  }
  const why = g.why.filter((w) => w !== 'win' && w !== 'winCities');
  if (why.length) {
    out.push({
      key: 'why',
      art: ART(WHY_ART[why[0]] ?? 'keep'),
      enter: () => sfx.play('tudum'),
      body: (
        <>
          <span className="rv-st-lbl">{L('Что решило партию', 'Ойынды не шешті', 'What decided it')}</span>
          <WhyList g={g} why={why} />
        </>
      ),
    });
  }
  // Разбор по ходам: главная ошибка и лучший ход — «ход N: было так → лучше так»
  const key = keyMoments(g);
  key.forEach((m, k) => out.push(momentSlide(g, m, key.length > 1 ? L('Момент {k} из {n}', '{n} сәттің {k}-сі', 'Moment {k} of {n}', { k: k + 1, n: key.length }) : undefined)));
  const tip = tipForGame(g);
  const t = tipText(tip);
  out.push({
    key: 'tip',
    art: ART(TIP_ART[tip]),
    enter: () => sfx.play('pop'),
    body: (
      <>
        <span className="rv-st-lbl">{L('Совет на следующую', 'Келесіге кеңес', 'Tip for next time')}</span>
        <Words text={t.title} />
        <TipArt code={tip} era={g.era} numbers={g.setupNumbers} />
        {tipFact(tip, g) && <p className="rv-st-fact">{L('В этой партии: {f}', 'Бұл ойында: {f}', 'This game: {f}', { f: tipFact(tip, g)! })}</p>}
        <p className="rv-st-text">{t.text}</p>
      </>
    ),
  });
  out.push({ key: 'final', art: ART('final'), enter: () => sfx.play('chime'), body: <Final rules={[t.rule]} onPage={onPage} onClose={onClose} /> });
  return out;
}

// ───────────────────────── 2–3 выбранные партии ─────────────────────────

const winnerOf = (g: ReviewGame) => g.turning?.find((t) => t.code === 'ahead' || t.code === 'sprint')?.by?.name;
const sevRank = (m: Moment) => (m.severity === 'mistake' ? 0 : m.severity === 'missed' ? 1 : 2);

/** Ключевые моменты для сторис: до `bad` ошибок (разные ходы, сначала самые дорогие и те, что видно на карте) и один сильный ход — по порядку партии. */
function keyMoments(g: ReviewGame, bad = 3): Moment[] {
  const ms = g.moments ?? [];
  const gap = (m: Moment) => ('gap' in m && typeof m.gap === 'number' ? m.gap : 0);
  const onBoard = (m: Moment) => (m.decision !== undefined && g.play?.board ? 0 : 1);
  const turns = new Set<number>();
  // одна и та же ошибка дважды («упустил дорогу» на 18-м и 24-м ходу) — показываем первую
  const seen = new Set<string>();
  const sig = (m: Moment) => ('best' in m && m.best ? `${m.kind === 'plan' ? 'option' : m.kind}:${m.best.code}:${[...m.best.why].sort((a, b) => b.v - a.v)[0]?.k ?? ''}` : `${m.kind}:${m.turn}`);
  // из одинаковых ошибок — самая ранняя: с неё всё и началось
  const first = new Map<string, number>();
  for (const m of ms) if (m.severity !== 'good' && !first.has(sig(m))) first.set(sig(m), m.turn);
  const worst = ms
    .filter((m) => m.severity !== 'good' && first.get(sig(m)) === m.turn)
    .sort((a, b) => sevRank(a) - sevRank(b) || onBoard(a) - onBoard(b) || gap(b) - gap(a))
    .filter((m) => (turns.has(m.turn) || seen.has(sig(m)) ? false : (turns.add(m.turn), seen.add(sig(m)), true)))
    .slice(0, bad);
  const good = ms.find((m) => m.severity === 'good' && m.kind !== 'setup' && !turns.has(m.turn)) ?? ms.find((m) => m.severity === 'good' && !turns.has(m.turn));
  return [...worst, ...(good ? [good] : [])].sort((a, b) => a.turn - b.turn);
}

/** Где стоял разбойник в этот момент (для жетонов в карточке). */
function robberAt(g: ReviewGame, m: Moment): string | undefined {
  if (!g.play?.board) return undefined;
  const mk = momentMark(g.play, m);
  return mk ? viewAt(g.play, mk.step).robberHex : undefined;
}

/** С какого хода в партии стоял план с той же целью. */
function planSince(g: ReviewGame, m: Moment): number | undefined {
  if (m.kind !== 'plan') return undefined;
  const same = (g.moments ?? []).filter((x) => x.kind === 'plan' && x.planned.target === m.planned.target);
  return same.length ? Math.min(...same.map((x) => x.turn)) : undefined;
}

function momentSlide(g: ReviewGame, m: Moment, tag?: string): Slide {
  const mt = momentText(m);
  const card = hasCard(m);
  return {
    key: `moment-${g.id}-${m.kind}-${m.turn}`,
    art: ART(MOMENT_ART[m.kind] ?? 'keep'),
    ...(g.play?.board ? { board: <MomentStoryBoard play={g.play} m={m} era={g.era} /> } : {}),
    enter: () => (m.severity === 'good' ? (sfx.play('chime'), haptic('success')) : sfx.play('tudum')),
    body: (
      <>
        <span className={`rv-st-lbl ${m.severity === 'good' ? 'gold' : ''}`}>
          {tag ?? (m.severity === 'good' ? L('Сильный ход', 'Күшті жүріс', 'Strong move') : L('Ключевой момент', 'Шешуші сәт', 'Key moment'))} · {m.turn ? L('ход {t}', '{t}-жүріс', 'turn {t}', { t: m.turn }) : L('расстановка', 'орналастыру', 'setup')}
        </span>
        <Words text={mt.title} small />
        {card ? (
          <MomentCard m={m} since={m.kind === 'plan' ? planSince(g, m) : undefined} robber={robberAt(g, m)} />
        ) : (
          <>
            <p className="rv-st-text">{mt.body}</p>
            {mt.better && <p className="rv-st-better">{mt.better}</p>}
          </>
        )}
      </>
    ),
  };
}

/** Причины партии: коротко и под ней — цифры из этой партии. */
function WhyList({ g, why }: { g: ReviewGame; why: ReviewGame['why'] }) {
  const items = why.slice(0, 3).map((w) => ({ k: w as string, title: whyText(w, g), fact: whyFact(w, g) }));
  const st = stallFact(g);
  if (items.length > 2) items.length = 2;
  if (st) items.push({ k: 'stall', title: L('Застой', 'Тоқырау', 'Stall'), fact: st });
  return (
    <ul className="rv-st-why">
      {items.map((x, k) => (
        <li key={x.k} style={{ animationDelay: `${250 + k * 180}ms` }}>
          {x.title}
          {x.fact && <small>{x.fact}</small>}
        </li>
      ))}
    </ul>
  );
}

function fewSlides(data: ReviewData, onPage: () => void, onClose: () => void): Slide[] {
  const gs = [...data.games].sort((a, b) => a.finishedAt - b.finishedAt);
  const s = data.summary;
  const n = gs.length;
  const out: Slide[] = [];
  const losses = gs.filter((g) => !g.won).map((g) => g.top - g.vp);
  const lossText = losses.length ? losses.slice(0, -1).join(', ') + (losses.length > 1 ? L(' и ', ' және ', ' and ') : '') + pointsWord(losses[losses.length - 1]) : '';
  const tag = (k: number) => L('Партия {k} из {n}', '{n} ойынның {k}-сі', 'Game {k} of {n}', { k: k + 1, n });
  out.push({
    key: 'intro',
    art: ART('intro'),
    enter: () => sfx.play('whoosh'),
    body: (
      <>
        <span className="rv-st-lbl">{L('Разбор: {n}', 'Талдау: {n}', 'Review: {n}', { n: gamesWord(n) })}</span>
        <ul className="rv-st-games">
          {gs.map((g, k) => (
            <li key={g.id} style={{ animationDelay: `${200 + k * 160}ms` }}>
              <EraPic era={g.era} place={g.place} size={52} />
              <div>
                <b>
                  {placeText(g.place)} · {g.vp} {L('из', '/', 'of')} {g.top}
                </b>
                <small>{g.won ? L('ты дошёл первым', 'сен бірінші жеттің', 'you got there first') : L('победил {p}', '{p} жеңді', '{p} won', { p: winnerOf(g) ?? g.opponents.map((o) => o.name).join(', ') })}</small>
              </div>
            </li>
          ))}
        </ul>
        <Mentor
          text={
            losses.length
              ? L('До победы не хватило {l}. Покажу по каждой партии, где ушли очки.', 'Жеңіске {l} жетпеді. Әр ойында ұпай қай жерде кеткенін көрсетемін.', 'You fell {l} short. I’ll show where the points went in each game.', { l: lossText })
              : L('Все партии — победы. Посмотрим, что сработало.', 'Барлығы — жеңіс. Не жұмыс істегенін көрейік.', 'All wins. Let’s see what worked.')
          }
        />
      </>
    ),
  });
  gs.forEach((g, k) => {
    const why = g.why.filter((w) => w !== 'win' && w !== 'winCities');
    if (why.length || stallFact(g))
      out.push({
        key: `why-${g.id}`,
        art: why[0] ? ART(WHY_ART[why[0]] ?? 'keep') : eraCoverMd(g.era),
        enter: () => sfx.play('tudum'),
        body: (
          <>
            <span className="rv-st-lbl">
              {tag(k)} · {placeText(g.place)}
            </span>
            <Words text={L('Где ушли очки', 'Ұпай қайда кетті', 'Where the points went')} />
            <WhyList g={g} why={why} />
          </>
        ),
      });
    for (const m of keyMoments(g, 2).filter((x) => x.severity !== 'good').slice(0, 2)) out.push(momentSlide(g, m, tag(k)));
  });
  s.tips
    .filter((c) => c !== 'keep')
    .slice(0, 2)
    .forEach((c, k, arr) => {
      const t = tipText(c, s);
      const facts = gs.map((g, i) => ({ i, f: tipFact(c, g) })).filter((x): x is { i: number; f: string } => !!x.f);
      out.push({
        key: `tip-${c}`,
        art: ART(TIP_ART[c]),
        enter: () => sfx.play('pop'),
        body: (
          <>
            <span className="rv-st-lbl">{L('Совет {k} из {n}', '{n} кеңестің {k}-сі', 'Tip {k} of {n}', { k: k + 1, n: arr.length })}</span>
            <Words text={t.title} />
            {facts.length > 0 && (
              <ul className="rv-st-facts">
                {facts.map((x) => (
                  <li key={x.i}>
                    <b>{L('Партия {k}', '{k}-ойын', 'Game {k}', { k: x.i + 1 })}</b> {x.f}
                  </li>
                ))}
              </ul>
            )}
            <p className="rv-st-text">{t.rule}</p>
          </>
        ),
      });
    });
  const rules = s.tips.filter((c) => c !== 'keep').map((c) => tipText(c, s).rule);
  out.push({ key: 'final', art: ART('final'), enter: () => sfx.play('chime'), body: <Final rules={rules.length ? rules : [tipText('keep').rule]} onPage={onPage} onClose={onClose} /> });
  return out;
}

// ───────────────────────── детали ─────────────────────────

function Final({ rules, onPage, onClose }: { rules: string[]; onPage: () => void; onClose: () => void }) {
  const [done, setDone] = useState<Set<number>>(new Set());
  return (
    <>
      <Mentor text={L('Три правила на следующую партию. Отметь, что запомнил.', 'Келесі ойынға ережелер. Есіңе сақтағанын белгіле.', 'Rules for your next game. Tick what you’ll remember.')} />
      <ul className="rv-st-rules">
        {rules.map((r, k) => (
          <li key={r} style={{ animationDelay: `${350 + k * 160}ms` }}>
            <button
              className={done.has(k) ? 'on' : ''}
              onClick={() => {
                haptic('tap');
                sfx.play(done.has(k) ? 'tick' : 'coin', { count: done.size });
                setDone((d) => {
                  const n = new Set(d);
                  if (n.has(k)) n.delete(k);
                  else n.add(k);
                  return n;
                });
              }}
            >
              <i />
              {r}
            </button>
          </li>
        ))}
      </ul>
      <div className="rv-st-actions">
        <button className="btn primary big wide rv-gold-btn" onClick={onPage}>
          {L('Полный разбор', 'Толық талдау', 'Full review')}
        </button>
        <div className="rv-row2">
          <button className="btn big wide" onClick={onPage}>
            {L('Разобрать с ИИ', 'ЖИ-мен талдау', 'Review with AI')}
          </button>
          <button className="btn big wide" onClick={onClose}>
            {L('Закрыть', 'Жабу', 'Close')}
          </button>
        </div>
      </div>
    </>
  );
}

/** Ведущий: наставник выезжает снизу и говорит одну фразу. */
function Mentor({ text }: { text: string }) {
  return (
    <div className="rv-mentor">
      <img src={MENTOR} alt="" />
      <p>{text}</p>
    </div>
  );
}

/** Заголовок появляется по словам. */
function Words({ text, small }: { text: string; small?: boolean }) {
  return (
    <h2 className={`rv-st-title rv-words ${small ? 'sm' : ''}`} aria-label={text}>
      {text.split(' ').map((w, k) => (
        <span key={k} aria-hidden style={{ animationDelay: `${120 + k * 70}ms` }}>
          {w}{' '}
        </span>
      ))}
    </h2>
  );
}

/** Число набегает от нуля. */
function CountUp({ to, ms = 1100 }: { to: number; ms?: number }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setV(to);
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      setV(Math.round(to * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, ms]);
  return <span>{v}</span>;
}

// Детерминированный «случай» для частиц: одинаковая картинка при перерисовке
const rnd = (k: number) => {
  const x = Math.sin(k * 999.13) * 43758.5453;
  return x - Math.floor(x);
};

/** Золотые искры, медленно всплывающие над картиной. */
function Sparkles({ n = 18 }: { n?: number }) {
  return (
    <div className="rv-sparks" aria-hidden>
      {Array.from({ length: n }, (_, k) => (
        <i
          key={k}
          style={
            {
              left: `${rnd(k) * 100}%`,
              top: `${10 + rnd(k + 50) * 55}%`,
              width: `${3 + rnd(k + 9) * 5}px`,
              height: `${3 + rnd(k + 9) * 5}px`,
              animationDelay: `${rnd(k + 3) * 4}s`,
              animationDuration: `${4 + rnd(k + 7) * 4}s`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

/** Конфетти из центра: золото, красный, белый, зелёный. */
function Confetti({ n = 56 }: { n?: number }) {
  const colors = ['#f2b544', '#f2b544', '#d94841', '#f6f3ec', '#58b46b', '#6f9bff'];
  return (
    <div className="rv-confetti" aria-hidden>
      {Array.from({ length: n }, (_, k) => (
        <i
          key={k}
          style={
            {
              background: colors[k % colors.length],
              ['--x' as string]: `${(rnd(k) - 0.5) * 420}px`,
              ['--y' as string]: `${-220 - rnd(k + 1) * 260}px`,
              ['--r' as string]: `${(rnd(k + 2) - 0.5) * 1080}deg`,
              animationDelay: `${rnd(k + 3) * 0.25}s`,
              width: `${6 + rnd(k + 4) * 6}px`,
              height: `${10 + rnd(k + 5) * 8}px`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

/** Кривая очков по кругам: рисуется слева направо. */
/** Гонка очков партии: все игроки, если в разборе есть race; иначе (старый ответ сервера) — я и победитель. */
export function Race({ g, h = 190 }: { g: ReviewGame; h?: number }) {
  let opp = 0;
  const lines: RaceLine[] = g.race?.length
    ? g.race.map((p) => ({ ...p, color: p.me ? '#f2b544' : RACE_COLORS[opp++ % RACE_COLORS.length] }))
    : [
        { name: L('Ты', 'Сен', 'You'), me: true, winner: g.won, color: '#f2b544', curve: g.curve.map((c) => c[1]) },
        ...(g.won ? [] : [{ name: L('Победитель', 'Жеңімпаз', 'Winner'), winner: true, color: RACE_COLORS[0], curve: g.curve.map((c) => c[2]) }]),
      ];
  return <RaceChart lines={lines} goal={Math.max(10, g.top)} h={h} />;
}

/** Одна фраза про победу: когда вышел вперёд и с каким отрывом закончил. */
function raceWinText(g: ReviewGame): string {
  const me = g.race?.find((p) => p.me);
  const others = (g.race ?? []).filter((p) => !p.me);
  if (!me || !others.length) return L('Ты первым дошёл до цели.', 'Мақсатқа бірінші жеттің.', 'You reached the goal first.');
  // последний круг, когда кто-то был не позади меня
  let lead = 0;
  for (let r = 0; r < me.curve.length; r++) if (others.some((o) => (o.curve[r] ?? 0) >= (me.curve[r] ?? 0))) lead = r + 1;
  const second = Math.max(...others.map((o) => o.curve[o.curve.length - 1] ?? 0));
  const gap = (me.curve[me.curve.length - 1] ?? 0) - second;
  return lead >= me.curve.length - 1
    ? L('Ты вырвался вперёд только на последнем круге — финиш на рывке.', 'Тек соңғы айналымда алға шықтың — серпіліспен мәре.', 'You took the lead only in the last round: a finishing sprint.')
    : L('Ты один впереди с {r}-го круга и закончил с отрывом {g}.', '{r}-айналымнан бастап жалғыз алдасың, {g} ұпай айырмамен аяқтадың.', 'Alone in front from round {r}, you finished {g} ahead.', { r: lead + 1, g: L(`в ${gap} ${gap % 10 === 1 && gap % 100 !== 11 ? 'очко' : gap % 10 >= 2 && gap % 10 <= 4 && (gap % 100 < 12 || gap % 100 > 14) ? 'очка' : 'очков'}`, String(gap), `by ${gap}`) });
}

/** Подпись к гонке: где победитель ушёл вперёд и где я стоял. */
function raceText(g: ReviewGame): string {
  const ahead = g.turning?.find((t) => t.code === 'ahead');
  const stall = g.turning?.find((t) => t.code === 'stall');
  const parts: string[] = [];
  if (g.won) parts.push(L('Твоя линия — золотая, ты первым дошёл до {n}.', 'Сенің сызығың — алтын, {n} ұпайға бірінші жеттің.', 'Your line is gold: you reached {n} first.', { n: g.top }));
  else if (ahead && ahead.code === 'ahead') parts.push(L('Твоя линия — золотая. {p} ушёл вперёд на {r}-м круге и больше не отдал лидерство.', 'Сенің сызығың — алтын. {p} {r}-айналымда озып, көшбасшылықты бермеді.', 'Your line is gold. {p} took the lead in round {r} and never gave it back.', { p: ahead.by.name, r: ahead.round }));
  else parts.push(L('Твоя линия — золотая. Пунктир — цель партии.', 'Сенің сызығың — алтын. Пунктир — ойын мақсаты.', 'Your line is gold. The dashed line is the goal.'));
  if (stall && stall.code === 'stall' && stall.rounds >= 4 && !g.won) parts.push(L('Ровный участок — {r} без новых очков.', 'Түзу бөлік — {r} жаңа ұпайсыз.', 'The flat stretch: {r} with no new points.', { r: L(`${stall.rounds} ${stall.rounds % 10 === 1 && stall.rounds % 100 !== 11 ? 'круг' : stall.rounds % 10 >= 2 && stall.rounds % 10 <= 4 && (stall.rounds % 100 < 12 || stall.rounds % 100 > 14) ? 'круга' : 'кругов'}`, `${stall.rounds} айналым`, `${stall.rounds} rounds`) }));
  return parts.join(' ');
}

function mostEra(eras: string[]): string {
  return mostCommon(eras, 1)[0] ?? 'genghis';
}

function mostCommon<T>(a: T[], k: number): T[] {
  const m = new Map<T, number>();
  for (const x of a) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].sort((p, q) => q[1] - p[1]).slice(0, k).map(([x]) => x);
}
