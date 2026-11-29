// Поле партии на любой момент: собирается из доски и шагов (постройки, разбойник) разбора.
// Мини-поле у момента: «твой ход» — настоящая фишка с подсветкой, «лучше» — полупрозрачный призрак.
// Просмотрщик: ползунок по ходам, 2D или 3D. 3D — один холст на весь просмотрщик (без пересоздания на каждом шаге).

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { PlayerColor } from '../../engine';
import { PLAYER_COLORS } from '../../engine';
import { L } from '../../i18n/l';
import { LORE_PACKS } from '../../lore';
import type { Decision, DecisionOption, GamePlay, Moment, TimelineTurn } from '../../review/types';
import { Board2D } from '../../board2d/Board2D';
import type { BoardView, Ghost } from '../../board2d/Board2D';
import { Board3DWithLoader } from '../Loading3D';
import { haptic } from '../../fx';
import { Icon } from '../icons';
import { actText, clock, optionLabel } from './momentText';

const owner = (seat: number) => `seat-${seat}`;

/** Цвета игроков: я — красный, остальные по порядку мест. */
function seatColors(play: GamePlay): Record<string, PlayerColor> {
  const seats = play.seats ?? [];
  const me = seats.find((s) => s.me)?.seat ?? 0;
  const rest = PLAYER_COLORS.filter((c) => c !== 'red');
  const out: Record<string, PlayerColor> = { [owner(me)]: 'red' };
  let k = 0;
  for (const s of seats) if (s.seat !== me) out[owner(s.seat)] = rest[k++ % rest.length];
  return out;
}

/** Поле после первых `step` шагов. */
export function viewAt(play: GamePlay, step: number): BoardView {
  const b = play.board!;
  const buildings: Record<string, { owner: string; kind: 'settlement' | 'city' }> = {};
  const roads: Record<string, string> = {};
  let robber = b.robber ?? b.hexes.find((h) => h.terrain === 'desert')?.id ?? '';
  for (const [, seat, k, at] of (play.steps ?? []).slice(0, step)) {
    if (k === 'r') roads[at] = owner(seat);
    else if (k === 'x') robber = at;
    else buildings[at] = { owner: owner(seat), kind: k === 'c' ? 'city' : 'settlement' };
  }
  return { board: b as unknown as BoardView['board'], buildings, roads, robberHex: robber } as BoardView;
}

export interface Mark {
  /** Поле на этот шаг (выбор уже сделан: моя постройка или разбойник стоят). */
  step: number;
  ghosts: Ghost[];
  highlight: { vertices?: string[]; edges?: string[]; hexes?: string[] };
  recent: string[];
  selected?: string;
}

const kindOf = (o: DecisionOption): Ghost['kind'] | null => (o.code === 'city' ? 'city' : o.code === 'settlement' || o.code === 'spot' ? 'settlement' : o.code === 'road' ? 'road' : null);

/** Что показать на поле для точки выбора: моё — фишкой, лучшее — призраком. */
export function markFor(play: GamePlay, d: Decision): Mark {
  // «Лучше» — оранжевый призрак: заметен на любом гексе и не путается с моим красным
  const used = new Set(Object.values(seatColors(play)));
  const my: PlayerColor = (['orange', 'purple', 'green', 'white'] as PlayerColor[]).find((c) => !used.has(c)) ?? 'orange';
  const chosen = d.options[d.chosenIndex];
  const best = d.options[d.bestIndex];
  const step = d.step ?? 0;
  const next = play.steps?.[step];
  // Мой выбор лёг на поле следующим шагом — показываем поле уже с ним
  const placed = next && chosen.target && next[3] === chosen.target ? step + 1 : step;
  const ghosts: Ghost[] = [];
  const highlight: Mark['highlight'] = {};
  if (best && best !== chosen && best.target) {
    const k = kindOf(best);
    if (k) {
      ghosts.push(k === 'road' ? { edge: best.target, kind: k, color: my } : { vertex: best.target, kind: k, color: my });
      if (k === 'road') highlight.edges = [best.target];
      else highlight.vertices = [best.target];
    } else if (best.code === 'hex') highlight.hexes = [best.target];
  }
  return { step: placed, ghosts, highlight, recent: chosen.target && placed > step ? [chosen.target] : [], selected: chosen.code === 'hex' ? chosen.target : undefined };
}

/** Рисует поле только когда оно на экране (в длинной ленте их много). */
function WhenVisible({ children, height }: { children: ReactNode; height: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || on) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setOn(true), { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, [on]);
  return (
    <div ref={ref} style={{ minHeight: height }}>
      {on ? children : null}
    </div>
  );
}

/** Мини-поле момента: моё и лучшее, легенда и кнопка «Открыть поле». */
export function MomentBoard({ play, d, era, onOpen }: { play: GamePlay; d: Decision; era: string; onOpen?: (step: number, d: Decision) => void }) {
  const colors = useMemo(() => seatColors(play), [play]);
  const mark = useMemo(() => markFor(play, d), [play, d]);
  const view = useMemo(() => viewAt(play, mark.step), [play, mark.step]);
  const chosen = d.options[d.chosenIndex];
  const best = d.options[d.bestIndex];
  if (!play.board) return null;
  return (
    <div className="rv-mboard">
      <WhenVisible height={240}>
        <div className="rv-mboard-map">
          <Board2D view={view} era={era} colors={colors} highlight={mark.highlight} ghosts={mark.ghosts} recent={mark.recent} selected={mark.selected} static />
        </div>
      </WhenVisible>
      <div className="rv-mboard-legend">
        <span>
          <i className="me" /> {L('твой ход', 'сенің жүрісің', 'your move')}: {optionLabel(chosen)}
        </span>
        {best !== chosen && (
          <span>
            <i className="best" /> {L('лучше', 'жақсырақ', 'better')}: {optionLabel(best)}
          </span>
        )}
        {onOpen && (
          <button className="rv-link" onClick={() => onOpen(mark.step, d)}>
            {L('Открыть поле', 'Алаңды ашу', 'Open the board')}
          </button>
        )}
      </div>
    </div>
  );
}

type Pin = { at: string; text: string; tone: 'me' | 'best' | 'info' };

/** Поле на любой момент разбора: моё — подписью «ты», лучшее — оранжевым призраком «лучше»; план, награда и прочее — тоже. */
type HexMark = { hex: string; tone: 'me' | 'best' };
/** Гексы варианта: у места — соседние гексы (без пустыни), у разбойника — сам гекс. */
const hexesOf = (o?: DecisionOption): string[] => (o?.spot ? o.spot.hexes.filter((h) => h.res).map((h) => h.id) : o?.hex ? [o.hex.id] : []);
function hexMarksFor(chosen?: DecisionOption, best?: DecisionOption): HexMark[] {
  const me = hexesOf(chosen).map((hex) => ({ hex, tone: 'me' as const }));
  return chosen === best ? me : [...me, ...hexesOf(best).map((hex) => ({ hex, tone: 'best' as const }))];
}

export function momentMark(play: GamePlay, m: Moment): (Mark & { pins: Pin[]; hexMarks: HexMark[] }) | null {
  if (!play.board) return null;
  const meSeat = play.seats?.find((s) => s.me)?.seat;
  const you = L('ты', 'сен', 'you');
  const better = L('лучше', 'жақсырақ', 'better');
  const dec = m.decision !== undefined ? play.decisions[m.decision] : play.decisions.find((d) => d.turn === m.turn && d.phase === 'main') ?? play.decisions.find((d) => d.turn === m.turn);
  // шаг поля по номеру хода: всё, что построено до конца этого хода
  const stepAt = (turn: number) => (play.steps ?? []).filter((s) => s[0] <= turn).length;
  if (m.kind === 'plan') {
    const step = dec?.step ?? stepAt(m.turn - 1);
    const mark = dec ? markFor(play, { ...dec, chosenIndex: dec.bestIndex }) : { step, ghosts: [], highlight: {}, recent: [] };
    const pins: Pin[] = [];
    // План целиком: первая дорога и сама цель (поселение или город); подпись — на цели
    const broken = m.code === 'planBlocked';
    const goal = m.planned.target;
    const goalKind = m.planned.code === 'city' ? 'city' : m.planned.code === 'settlement' ? 'settlement' : m.planned.code === 'road' ? 'road' : null;
    if (m.planned.first?.target && m.planned.first.target !== goal) mark.ghosts = [...mark.ghosts, { edge: m.planned.first.target, kind: 'road', color: 'red', broken }];
    if (goal && goalKind) mark.ghosts = [...mark.ghosts, goalKind === 'road' ? { edge: goal, kind: 'road', color: 'red', broken } : { vertex: goal, kind: goalKind, color: 'red', broken }];
    const planAt = goal ?? m.planned.first?.target;
    if (planAt) pins.push({ at: planAt, text: L('твой план', 'жоспарың', 'your plan'), tone: 'me' });
    if (m.best.target && m.best.target !== planAt) {
      const k = kindOf(m.best);
      if (k && !mark.ghosts.some((g) => g.edge === m.best.target || g.vertex === m.best.target)) mark.ghosts = [...mark.ghosts, k === 'road' ? { edge: m.best.target, kind: 'road', color: 'orange' } : { vertex: m.best.target, kind: k, color: 'orange' }];
      pins.push({ at: m.best.target, text: better, tone: 'best' });
    }
    return { ...mark, step: Math.min(mark.step, step), recent: [], pins, hexMarks: hexMarksFor(undefined, m.best) };
  }
  if (m.kind === 'award') {
    const step = stepAt(m.turn);
    const mine = (play.steps ?? []).slice(0, step).filter((s) => s[2] === 'r' && (m.gained ? s[1] === meSeat : s[1] !== meSeat));
    const last = mine[mine.length - 1]?.[3];
    return { step, ghosts: [], highlight: {}, recent: last ? [last] : [], hexMarks: [], pins: last ? [{ at: last, text: m.gained ? L('+2 очка', '+2 ұпай', '+2 points') : L('−2 очка', '−2 ұпай', '−2 points'), tone: m.gained ? 'best' : 'me' }] : [] };
  }
  if (dec) {
    const mark = markFor(play, dec);
    const chosen = dec.options[dec.chosenIndex];
    const best = dec.options[dec.bestIndex];
    const pins: Pin[] = [];
    if (chosen?.target && chosen !== best) pins.push({ at: chosen.target, text: you, tone: 'me' });
    if (best?.target) pins.push({ at: best.target, text: chosen === best ? you : better, tone: chosen === best ? 'me' : 'best' });
    return { ...mark, pins, hexMarks: hexMarksFor(chosen, best) };
  }
  return { step: stepAt(m.turn), ghosts: [], highlight: {}, recent: [], pins: [], hexMarks: [] };
}

/** Поле момента для сторис: с подписями на месте. */
export function MomentStoryBoard({ play, m, era }: { play: GamePlay; m: Moment; era: string }) {
  const colors = useMemo(() => seatColors(play), [play]);
  const mark = useMemo(() => momentMark(play, m), [play, m]);
  const view = useMemo(() => (mark ? viewAt(play, mark.step) : null), [play, mark]);
  if (!mark || !view) return null;
  return <Board2D view={view} era={era} colors={colors} highlight={mark.highlight} ghosts={mark.ghosts} recent={mark.recent} selected={mark.selected} pins={mark.pins} hexMarks={mark.hexMarks} static className="rv-st-board" />;
}

/** Поле для сторис (вместо картины): без легенды и жестов. */
export function StoryBoard({ play, d, era }: { play: GamePlay; d: Decision; era: string }) {
  const colors = useMemo(() => seatColors(play), [play]);
  const mark = useMemo(() => markFor(play, d), [play, d]);
  const view = useMemo(() => viewAt(play, mark.step), [play, mark.step]);
  if (!play.board) return null;
  return <Board2D view={view} era={era} colors={colors} highlight={mark.highlight} ghosts={mark.ghosts} recent={mark.recent} selected={mark.selected} static className="rv-st-board" />;
}

const has3d = (() => {
  let v: boolean | null = null;
  return () => {
    if (v !== null) return v;
    try {
      const c = document.createElement('canvas');
      v = !!(c.getContext('webgl2') || c.getContext('webgl'));
    } catch {
      v = false;
    }
    return v;
  };
})();

/** Просмотрщик партии: ползунок по шагам, ходы, 2D/3D. */
export function ReplayViewer({ play, era, start, focusDecision, onClose }: { play: GamePlay; era: string; start: number; focusDecision?: Decision; onClose: () => void }) {
  const total = play.steps?.length ?? 0;
  const [step, setStep] = useState(Math.min(start, total));
  const [mode, setMode] = useState<'2d' | '3d'>('2d');
  const colors = useMemo(() => seatColors(play), [play]);
  const view = useMemo(() => viewAt(play, step), [play, step]);
  const pack = LORE_PACKS.find((p) => p.id === era) ?? LORE_PACKS[0];
  const mark = focusDecision ? markFor(play, focusDecision) : null;
  const showMark = !!mark && step === mark.step;
  const cur = play.steps?.[step - 1];
  const turn = cur?.[0] ?? 0;
  const tl: TimelineTurn | undefined = play.timeline.filter((t) => t.turn === turn).pop();
  const seat = cur ? play.seats?.find((s) => s.seat === cur[1]) : undefined;

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setStep((s) => Math.min(total, s + 1));
      else if (e.key === 'ArrowLeft') setStep((s) => Math.max(0, s - 1));
      else if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [total, onClose]);

  const props = { view, colors, highlight: showMark ? mark!.highlight : undefined, recent: showMark ? mark!.recent : cur ? [cur[3]] : [], selected: showMark ? mark!.selected : undefined };
  return (
    <div className="rv-replay" role="dialog" aria-modal="true" aria-label={L('Поле партии', 'Ойын алаңы', 'Game board')}>
      <div className="rv-replay-top">
        <button className="rv-back" onClick={onClose} aria-label={L('Закрыть', 'Жабу', 'Close')}>
          <Icon name="close" size={20} />
        </button>
        <div className="rv-replay-t">
          <b>{turn ? L('Ход {t}', '{t}-жүріс', 'Turn {t}', { t: turn }) : L('Расстановка', 'Орналастыру', 'Setup')}</b>
          <small>
            {seat ? (seat.me ? L('ты', 'сен', 'you') : seat.name) : ''}
            {tl ? ` · ${clock(tl.at)}` : ''}
            {tl ? ` · ${L('очки', 'ұпай', 'points')} ${tl.vp}:${tl.lead}` : ''}
          </small>
        </div>
        {has3d() && (
          <div className="rv-replay-mode" role="group" aria-label="2D / 3D">
            <button className={mode === '2d' ? 'on' : ''} onClick={() => setMode('2d')}>
              2D
            </button>
            <button className={mode === '3d' ? 'on' : ''} onClick={() => setMode('3d')}>
              3D
            </button>
          </div>
        )}
      </div>
      <div className="rv-replay-map">
        {mode === '3d' ? (
          <Board3DWithLoader {...props} ghosts={showMark ? mark!.ghosts : []} mode="3d" era={era} palette={pack.palette} lowPower onFlat={() => setMode('2d')} />
        ) : (
          <Board2D {...props} era={era} ghosts={showMark ? mark!.ghosts : []} />
        )}
      </div>
      <div className="rv-replay-ctl">
        {showMark && focusDecision && (
          <p className="rv-replay-mark">
            <span>
              <i className="me" /> {L('твой ход', 'сенің жүрісің', 'your move')}: {optionLabel(focusDecision.options[focusDecision.chosenIndex])}
            </span>
            {focusDecision.bestIndex !== focusDecision.chosenIndex && (
              <span>
                <i className="best" /> {L('лучше', 'жақсырақ', 'better')}: {optionLabel(focusDecision.options[focusDecision.bestIndex])}
              </span>
            )}
          </p>
        )}
        {tl && tl.acts.length > 0 && <p className="rv-replay-acts">{tl.acts.map(actText).join(' · ')}</p>}
        <div className="rv-replay-row">
          <button
            className="btn"
            onClick={() => {
              haptic('tap');
              setStep((s) => Math.max(0, s - 1));
            }}
            aria-label={L('Назад', 'Артқа', 'Back')}
          >
            <Icon name="next" size={18} style={{ transform: 'scaleX(-1)' }} />
          </button>
          <input
            id="rv-replay-step"
            type="range"
            min={0}
            max={total}
            value={step}
            onChange={(e) => setStep(Number(e.target.value))}
            aria-label={L('Шаг партии', 'Ойын қадамы', 'Game step')}
          />
          <button
            className="btn"
            onClick={() => {
              haptic('tap');
              setStep((s) => Math.min(total, s + 1));
            }}
            aria-label={L('Вперёд', 'Алға', 'Forward')}
          >
            <Icon name="next" size={18} />
          </button>
        </div>
        {mark && step !== mark.step && (
          <button className="rv-link" onClick={() => setStep(mark.step)}>
            {L('К моменту разбора', 'Талдау сәтіне', 'Back to the moment')}
          </button>
        )}
      </div>
    </div>
  );
}
