// Разбор одной партии по ходам: точность решений, переломные точки, ключевые моменты
// «что было → что лучше» с вариантами выбора и лента всех ходов со временем.

import { useEffect, useState } from 'react';
import { conn, useConn } from '../../client/conn';
import { L } from '../../i18n/l';
import type { Decision, Moment, ReviewGame, ReviewGameRow, TimelineTurn } from '../../review/types';
import { haptic } from '../../fx';
import { eraCoverMd } from '../era';
import { Icon } from '../icons';
import { PointsHex } from './Art';
import { actText, clock, momentText, optionLabel, resList, turningText, unitLabel, whyChip } from './momentText';
import { placeText } from './text';
import { MomentBoard, ReplayViewer } from './ReplayBoard';

export function GamePage({ row, onBack, onStories }: { row: ReviewGameRow; onBack: () => void; onStories: (g: ReviewGame) => void }) {
  const { status, reviews } = useConn();
  useEffect(() => {
    if (status === 'online' && !reviews?.[row.id]) conn.send({ t: 'review', ids: [row.id] });
  }, [status, row.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const g = reviews?.[row.id]?.games[0];
  const [openDec, setOpenDec] = useState<number | null>(null);
  const [allTurns, setAllTurns] = useState(false);
  const [replay, setReplay] = useState<{ step: number; d?: Decision } | null>(null);
  const play = g?.play;
  const stepsUpTo = (turn: number) => (play?.steps ?? []).filter((x) => x[0] <= turn).length;
  const decisions = g?.play?.decisions ?? [];
  const planTurns = new Set((g?.moments ?? []).filter((m) => m.kind === 'plan' && m.severity !== 'good').map((m) => m.turn));
  const moments = [...(g?.moments ?? [])].filter((m) => !(m.kind === 'option' && planTurns.has(m.turn))).sort((a, b) => sevRank(a) - sevRank(b) || a.turn - b.turn);
  const opp = row.opponents.map((o) => o.name).join(L(' и ', ' және ', ' and '));

  return (
    <div className="rv-page">
      <header className="rv-hero" style={{ backgroundImage: `url(${eraCoverMd(row.era)})` }}>
        <span className="rv-hero-shade" aria-hidden />
        <button className="rv-back" onClick={onBack} aria-label={L('Назад', 'Артқа', 'Back')}>
          <Icon name="next" size={20} style={{ transform: 'scaleX(-1)' }} />
        </button>
        <div className="rv-hero-in">
          <span className="rv-lbl">{L('Соперники: {o}', 'Қарсыластар: {o}', 'Opponents: {o}', { o: opp })}</span>
          <h1 className="display">{placeText(row.place)}</h1>
          <PointsHex vp={row.vp} top={row.top} won={row.won} />
          {g && (
            <div className="rv-hero-btns">
              <button className="btn primary" onClick={() => onStories(g)}>
                <Icon name="play" size={18} /> {L('Сторис партии', 'Ойын сторисі', 'Game stories')}
              </button>
              {play?.board && (
                <button className="btn" onClick={() => setReplay({ step: play.steps?.length ?? 0 })}>
                  <Icon name="map" size={18} /> {L('Поле', 'Алаң', 'Board')}
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {!g && <p className="rv-cap">{row.full ? L('Разбираем партию по ходам…', 'Ойынды жүрістер бойынша талдап жатырмыз…', 'Breaking the game down move by move…') : L('Для этой партии нет подробного лога — только итог.', 'Бұл ойынның толық журналы жоқ — тек нәтиже.', 'No detailed log for this game, only the result.')}</p>}

      {g?.accuracy && (
        <section className="rv-acc">
          <div className="rv-acc-num">
            <b>{g.accuracy.best}</b>
            <span>/ {g.accuracy.decisions}</span>
          </div>
          <p>
            {L('решений совпали с лучшим вариантом по оценке разбора.', 'шешім талдау бағасы бойынша ең жақсы нұсқамен сәйкес келді.', 'of your decisions matched the best option.')}
            {!g.accuracy.handExact && <small> {L('Рука после сброса известна приблизительно.', 'Тастаудан кейінгі қол шамамен белгілі.', 'Your hand after a discard is approximate.')}</small>}
          </p>
        </section>
      )}

      {g?.turning && g.turning.length > 0 && (
        <section className="rv-sec">
          <span className="rv-lbl">{L('Как шла партия', 'Ойын қалай өтті', 'How it went')}</span>
          <ul className="rv-turning">
            {g.turning.map((t, k) => (
              <li key={k}>{turningText(t)}</li>
            ))}
          </ul>
        </section>
      )}

      {moments.length > 0 && (
        <section className="rv-sec">
          <span className="rv-lbl">{L('Ключевые моменты', 'Негізгі сәттер', 'Key moments')}</span>
          {moments.map((m, k) => (
            <MomentCard
              key={k}
              m={m}
              decision={m.decision !== undefined ? decisions[m.decision] : undefined}
              open={openDec === m.decision && m.decision !== undefined}
              onToggle={() => setOpenDec(openDec === m.decision ? null : (m.decision ?? null))}
              board={play?.board && m.decision !== undefined ? <MomentBoard play={play} d={decisions[m.decision]} era={row.era} onOpen={(step, d) => setReplay({ step, d })} /> : null}
            />
          ))}
        </section>
      )}

      {g?.play && (
        <section className="rv-sec">
          <div className="rv-sec-row">
            <span className="rv-lbl">{L('Ход за ходом', 'Жүріс артынан жүріс', 'Move by move')}</span>
            <button className="rv-link" onClick={() => setAllTurns((x) => !x)}>
              {allTurns ? L('Только мои ходы', 'Тек менің жүрістерім', 'Only my turns') : L('Показать ходы соперников', 'Қарсылас жүрістерін көрсету', 'Show opponents’ turns')}
            </button>
          </div>
          <ol className="rv-timeline">
            {g.play.timeline
              .filter((t) => allTurns || t.me)
              .map((t, i) => (
                <TurnRow key={`${t.turn}-${t.who.seat}-${i}`} t={t} decisions={(t.decisions ?? []).map((i) => [i, decisions[i]] as const)} openDec={openDec} setOpenDec={setOpenDec} onBoard={play?.board ? () => setReplay({ step: stepsUpTo(t.turn) }) : undefined} />
              ))}
          </ol>
        </section>
      )}
      {replay && play && <ReplayViewer play={play} era={row.era} start={replay.step} focusDecision={replay.d} onClose={() => setReplay(null)} />}
    </div>
  );
}

const sevRank = (m: Moment) => (m.severity === 'mistake' ? 0 : m.severity === 'missed' ? 1 : 2);
const sevLabel = (m: Moment) => (m.severity === 'mistake' ? L('Ошибка', 'Қате', 'Mistake') : m.severity === 'missed' ? L('Упущено', 'Жіберілді', 'Missed') : L('Удачно', 'Сәтті', 'Good'));

function MomentCard({ m, decision, open, onToggle, board }: { m: Moment; decision?: Decision; open: boolean; onToggle: () => void; board?: React.ReactNode }) {
  const t = momentText(m);
  return (
    <article className={`rv-moment ${m.severity}`}>
      <div className="rv-moment-h">
        <span className="rv-sev">
          <i />
          {sevLabel(m)}
        </span>
        <small>
          {m.turn ? L('ход {t}', '{t}-жүріс', 'turn {t}', { t: m.turn }) : L('расстановка', 'орналастыру', 'setup')} · {clock(m.at)}
        </small>
      </div>
      <h3>{t.title}</h3>
      <p>{t.body}</p>
      {t.better && <p className="rv-better">{t.better}</p>}
      {board}
      {decision && (
        <>
          <button
            className="rv-link"
            onClick={() => {
              haptic('tap');
              onToggle();
            }}
          >
            {open ? L('Скрыть варианты', 'Нұсқаларды жасыру', 'Hide options') : L('Все варианты ({n})', 'Барлық нұсқа ({n})', 'All options ({n})', { n: decision.options.length })}
          </button>
          {open && <Options d={decision} />}
        </>
      )}
    </article>
  );
}

function Options({ d }: { d: Decision }) {
  const max = Math.max(1, ...d.options.map((o) => Math.abs(o.score)));
  return (
    <ol className="rv-options">
      {d.hand && (
        <li className="rv-options-hand">
          {L('На руке', 'Қолда', 'Hand')}: {resList(d.hand) || L('пусто', 'бос', 'empty')}
        </li>
      )}
      {d.options.map((o, k) => (
        <li key={k} className={`${k === d.chosenIndex ? 'chosen' : ''} ${k === d.bestIndex ? 'best' : ''}`}>
          <div className="rv-opt-h">
            <b>{optionLabel(o)}</b>
            <span>
              {k === d.chosenIndex && <em className="me">{L('твой выбор', 'таңдауың', 'your pick')}</em>}
              {k === d.bestIndex && <em className="top">{L('лучший', 'ең жақсы', 'best')}</em>}
            </span>
          </div>
          <span className="rv-opt-bar" aria-hidden>
            <i style={{ width: `${Math.max(4, (100 * Math.max(0, o.score)) / max)}%` }} className={o.score < 0 ? 'neg' : ''} />
          </span>
          {o.why.length > 0 && (
            <span className="rv-chips">
              {o.why.map((w, i) => (
                <i key={i} className={w.v < 0 ? 'neg' : ''}>
                  {whyChip(w)}
                </i>
              ))}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

function TurnRow({ t, decisions, openDec, setOpenDec, onBoard }: { t: TimelineTurn; decisions: (readonly [number, Decision])[]; openDec: number | null; setOpenDec: (n: number | null) => void; onBoard?: () => void }) {
  const flagged = decisions.find(([, d]) => d.gap >= 6 && !d.doneLater);
  return (
    <li className={`rv-turn ${t.me ? 'me' : ''} ${flagged ? 'flag' : ''}`}>
      <div className="rv-turn-h">
        <b>{t.turn ? L('Ход {t}', '{t}-жүріс', 'Turn {t}', { t: t.turn }) : L('Расстановка', 'Орналастыру', 'Setup')}</b>
        <small>
          {clock(t.at)}
          {t.me && t.dur > 0 ? ` · ${Math.round(t.dur)} ${L('с', 'с', 's')}` : ''}
          {!t.me ? ` · ${t.who.name}` : ''}
        </small>
        <span className="rv-turn-vp">
          {t.vp}:{t.lead}
        </span>
        {onBoard && (
          <button className="rv-turn-map" onClick={onBoard} aria-label={L('Поле на этот ход', 'Осы жүрістегі алаң', 'Board at this turn')}>
            <Icon name="map" size={16} />
          </button>
        )}
      </div>
      {t.plan && t.plan.length > 0 && (
        <div className={`rv-turn-plan ${t.planCode && t.planCode !== 'planOk' ? 'weak' : ''}`}>
          {L('План', 'Жоспар', 'Plan')}: {t.plan.map(unitLabel).join(' → ')}
        </div>
      )}
      <div className="rv-turn-body">
        {t.total !== undefined && <span className="rv-dice">{t.total}</span>}
        {t.gained && resList(t.gained) && <span className="rv-gain">+{resList(t.gained)}</span>}
        {t.acts.map((a, k) => (
          <span key={k} className="rv-act">
            {actText(a)}
          </span>
        ))}
        {t.away && <span className="rv-act dim">{L('за тебя ходил бот', 'сен үшін бот жүрді', 'a bot played for you')}</span>}
        {t.me && !t.acts.length && !t.away && <span className="rv-act dim">{L('ничего не построил', 'ештеңе салмады', 'built nothing')}</span>}
      </div>
      {decisions.map(([i, d]) => (
        <div key={i} className="rv-turn-dec">
          <button className="rv-link" onClick={() => setOpenDec(openDec === i ? null : i)}>
            {d.phase === 'robber' ? L('Куда поставить разбойника', 'Қарақшыны қайда қою', 'Where to put the robber') : d.phase === 'setup' ? L('Стартовое место', 'Бастапқы орын', 'Starting spot') : L('Что можно было сделать', 'Не істеуге болатын еді', 'What you could do')} ({d.options.length})
            {d.gap >= 6 && !d.doneLater ? ` · ${L('был вариант сильнее', 'күштірек нұсқа болды', 'stronger option existed')}` : ''}
          </button>
          {openDec === i && <Options d={d} />}
        </div>
      ))}
    </li>
  );
}
