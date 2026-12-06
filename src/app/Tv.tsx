// Экран для телевизора: большая живая карта, игроки, рассказчик, факты эпохи, реакции.

import { useEffect, useMemo, useState } from 'react';
import type { PlayerColor, PlayerId } from '../engine';
import type { RoomView } from '../proto';
import { REACTIONS } from '../proto';
import type { LorePack } from '../lore';
import { PLAYER_HEX } from '../ui/theme';
import { namesFrom } from '../i18n/ru';
import { Cinematic, DiceOverlay, Raid, ReactionBar, ReactionsLayer, sfx, Threat, useMuted } from '../fx';
import { GameBoard, MODE_LABEL, chose3d, useBoardMode } from './GameBoard';
import { threatInfo, useGameFx } from './useGameFx';
import { Fact, useRotatingFact } from './Facts';
import { joinLink, Qr } from './Lobby';
import { conn, urlTv } from '../client/conn';
import { ArtIcon, Icon } from './icons';
import { eraIcon } from './era';
import { useLite } from './lite';
import { Sheet } from './Sheet';
import { savedName, saveName } from './Home';
import { ResIcon } from './ResIcon';
import { tvFeed, tvPhase, type FeedRes } from './tvFeed';
import { tableHarvest } from './income';
import type { PublicState, Resource } from '../engine';
import { L } from '../i18n/l';
import { TableResults } from './TableResults';
import { TvInfo } from './TvInfo';


/** Урожай стола: что в достатке / в дефиците и кто что получит на каждом числе. */
function Harvest({ pub }: { pub: PublicState }) {
  const { rows, supply } = useMemo(() => tableHarvest(pub), [pub.buildings, pub.robberHex, pub.bank]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!rows.length) return null;
  const scarce = supply.filter((x) => x.tag === 'scarce' || x.tag === 'none');
  const plenty = supply.filter((x) => x.tag === 'plenty');
  const empty = supply.filter((x) => x.bank < 4);
  const hit = pub.dice && pub.phase !== 'setup' && pub.phase !== 'roll' ? pub.dice[0] + pub.dice[1] : 0;
  return (
    <div className="tv-harvest glass">
      <div className="th-market">
        {scarce.length > 0 && (
          <span className="bad">
            {L('дефицит', 'тапшылық', 'scarce')} {scarce.map((x) => <ResIcon key={x.r} r={x.r} size={20} />)}
          </span>
        )}
        {plenty.length > 0 && (
          <span className="good">
            {L('много', 'көп', 'plenty')} {plenty.map((x) => <ResIcon key={x.r} r={x.r} size={20} />)}
          </span>
        )}
        {empty.length > 0 && (
          <span className="faint">
            {L('банк пуст', 'банк бос', 'bank empty')} {empty.map((x) => <ResIcon key={x.r} r={x.r} size={20} />)}
          </span>
        )}
      </div>
      <div className="th-rows">
        {rows.map((r) => (
          <div key={r.n} className={`th-row ${r.n === hit ? 'hit' : ''}`}>
            <span className={`th-n ${r.ways === 5 ? 'hot' : ''}`}>
              {r.n}
              <i>{'•'.repeat(r.ways)}</i>
            </span>
            <span className="th-gets">
              {r.gets.map((g) => (
                <span key={g.who} className="th-g" style={{ ['--pc' as string]: PLAYER_HEX[pub.players[g.who]?.color] }}>
                  {(Object.entries(g.res) as [Resource, number][]).map(([res, c]) => (
                    <span key={res} className="tf-r">
                      <ResIcon r={res} size={16} />
                      {c > 1 && <small>{c}</small>}
                    </span>
                  ))}
                </span>
              ))}
              {r.blocked && <Icon name="ban" size={14} />}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Факт на ТВ — коротко: только первое предложение. */
function firstSentence(t: string): string {
  const m = t.match(/^.+?[.!?](?=\s+[А-ЯЁA-Z«]|$)/);
  return (m ? m[0] : t).trim();
}

const PIPS: Record<number, [number, number][]> = {
  1: [[2, 2]],
  2: [[1, 1], [3, 3]],
  3: [[1, 1], [2, 2], [3, 3]],
  4: [[1, 1], [3, 1], [1, 3], [3, 3]],
  5: [[1, 1], [3, 1], [2, 2], [1, 3], [3, 3]],
  6: [[1, 1], [3, 1], [1, 2], [3, 2], [1, 3], [3, 3]],
};

function DieFace({ n }: { n: number }) {
  return (
    <svg className="die" viewBox="0 0 4 4" aria-hidden="true">
      <rect x="0.15" y="0.15" width="3.7" height="3.7" rx="0.9" />
      {(PIPS[n] ?? []).map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="0.38" />
      ))}
    </svg>
  );
}

function Res({ list }: { list: FeedRes[] }) {
  return (
    <>
      {list.map((x) => (
        <span key={x.r} className="tf-r">
          <ResIcon r={x.r} size={20} />
          {x.n > 1 && <small>{x.n}</small>}
        </span>
      ))}
    </>
  );
}

export function Tv({ room, pack, screen = true }: { room: RoomView; pack: LorePack; screen?: boolean }) {
  const [panel, setPanel] = useState<null | 'host' | 'claim' | 'react' | 'info'>(null);
  // Итоги стола на весь экран, когда партия окончена; можно убрать и посмотреть на карту
  const [finalShut, setFinalShut] = useState(false);
  // Зритель реагирует не чаще раза в 4 секунды (сервер тоже следит)
  const [coolUntil, setCoolUntil] = useState(0);
  const [, tick] = useState(0);
  useEffect(() => {
    if (coolUntil <= Date.now()) return;
    const t = setTimeout(() => tick((x) => x + 1), coolUntil - Date.now() + 30);
    return () => clearTimeout(t);
  }, [coolUntil]);
  const cooling = coolUntil > Date.now();
  // Тап по игроку — подсветить его постройки на 4 секунды
  const [spot, setSpot] = useState<{ id: string; key: number } | null>(null);
  useEffect(() => {
    if (!spot) return;
    const t = setTimeout(() => setSpot(null), 4200);
    return () => clearTimeout(t);
  }, [spot]);
  const { lite } = useLite();
  const [claimName, setNameState] = useState(savedName());
  const pub = room.public!;
  const fx = useGameFx(pub, pack);
  const [mode, setMode] = useBoardMode('3d');
  const [muted, setMuted] = useMuted();
  const fact = useRotatingFact(pack, 30000);
  const name = namesFrom(pub);
  const current = pub.order[pub.current];
  const colors = useMemo(
    () => Object.fromEntries(pub.order.map((id) => [id, pub.players[id].color])) as Record<PlayerId, PlayerColor>,
    [pub],
  );
  const feed = tvFeed(pub, pack, name);
  const phase = tvPhase(pub, name);

  // Клавиши: 1/2/3 — вид карты, M — звук
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '1') setMode('2d');
      
      if (e.key === '3') setMode('3d');
      if (e.key === 'm') setMuted(!muted);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [muted, setMode, setMuted]);

  const [narr, setNarr] = useState(fx.narration);
  useEffect(() => {
    if (!fx.narration) return;
    setNarr(fx.narration);
    const t = setTimeout(() => setNarr(null), 6000);
    return () => clearTimeout(t);
  }, [fx.narration]);

  return (
    <main className="screen tv">
      <div className="stage">
        <GameBoard pub={pub} era={pack.id} boardStatic colors={colors} mode={mode} palette={pack.palette} fx={fx} spotlight={spot} hifi={!lite} />
      </div>

      <aside className="tv-left">
        <div className="tv-era glass">
          <ArtIcon src={eraIcon(pack.id, 'emblem')} size={40} />
          <div>
            <b>{pack.title}</b>
            <div className="faint small">
              {pack.years} · PIN {room.pin}
            </div>
          </div>
          {/* На телефоне правой колонки нет — ход и кубики здесь, одной строкой */}
          <div className="tv-era-now" style={{ ['--pc' as string]: PLAYER_HEX[pub.players[current].color] }}>
            <small className="faint">{pub.phase === 'finished' ? L('Конец', 'Соңы', 'End') : pub.turn ? L('Ход {n}', '{n}-жүріс', 'Turn {n}', { n: pub.turn }) : L('Расстановка', 'Орналастыру', 'Setup')}</small>
            {pub.dice && pub.phase !== 'setup' && (
              <b className={`display ${pub.dice[0] + pub.dice[1] === 7 ? 'seven' : ''} ${pub.phase === 'roll' ? 'old' : ''}`} aria-label={L('Кубики: {n}', 'Сүйектер: {n}', 'Dice: {n}', { n: pub.dice[0] + pub.dice[1] })}>
                <Icon name="dice" size={15} />
                {pub.dice[0] + pub.dice[1]}
              </b>
            )}
          </div>
        </div>
        <div className="tv-players" style={{ ['--n' as string]: pub.order.length > 4 ? 3 : 2 }}>
          {pub.order.map((id) => {
            const p = pub.players[id];
            return (
              <div
                key={id}
                className={`tv-player glass ${id === current ? 'turn' : ''} ${spot?.id === id ? 'spot' : ''}`}
                style={{ ['--pc' as string]: PLAYER_HEX[p.color] }}
                onClick={() => setSpot((f) => (f?.id === id ? null : { id, key: Date.now() }))}
              >
                <span className="dot" style={{ background: PLAYER_HEX[p.color] }} />
                <div className="grow">
                  <div className="t">
                    {p.name}
                    {!room.online[id] && !p.bot && <span className="faint small"> · {L('не в сети', 'желіде емес', 'offline')}</span>}
                  </div>
                  <div className="faint small tvp-stats">
                    <span className="stat"><Icon name="hand" size={14} />{p.resourceCount}</span>
                    <span className="stat"><Icon name="cards" size={14} />{p.devCardCount}</span>
                    <span className="stat"><Icon name="road" size={14} />{p.roadLength}</span>
                    <span className="stat"><Icon name="army" size={14} />{p.knightsPlayed}</span>
                  </div>
                </div>
                {(pub.longestRoad === id || pub.largestArmy === id) && (
                  <span className="tv-aw">
                    {pub.longestRoad === id && (
                      <span role="img" aria-label={pack.bonuses.longestRoad} title={pack.bonuses.longestRoad}>
                        <Icon name="road" size={16} />
                      </span>
                    )}
                    {pub.largestArmy === id && (
                      <span role="img" aria-label={pack.bonuses.largestArmy} title={pack.bonuses.largestArmy}>
                        <Icon name="army" size={16} />
                      </span>
                    )}
                  </span>
                )}
                <b className="tv-vp display">{p.points}</b>
              </div>
            );
          })}
        </div>
        <Harvest pub={pub} />
      </aside>

      <aside className="tv-right">
        <div className="tv-turn glass" style={{ ['--pc' as string]: PLAYER_HEX[pub.players[current].color] }}>
          <span className="tt-ava display">{pub.players[current].name.slice(0, 1)}</span>
          <div className="grow">
            <small className="faint">{pub.phase === 'finished' ? L('Партия окончена', 'Ойын аяқталды', 'Game over') : pub.turn ? L('Ход {n}', '{n}-жүріс', 'Turn {n}', { n: pub.turn }) : L('Расстановка', 'Орналастыру', 'Setup')}</small>
            <b className="display">{pub.phase === 'finished' ? name(pub.winner) : pub.players[current].name}</b>
            <span className="tt-phase">
              <Icon name={phase.icon} size={15} />
              <span>{phase.text}</span>
            </span>
          </div>
          {pub.dice && pub.phase !== 'setup' && (
            <div className={`tt-dice ${pub.phase === 'roll' ? 'old' : ''}`} aria-label={L('Кубики: {n}', 'Сүйектер: {n}', 'Dice: {n}', { n: pub.dice[0] + pub.dice[1] })}>
              <span className="pair">
                <DieFace n={pub.dice[0]} />
                <DieFace n={pub.dice[1]} />
              </span>
              <b className={`display ${pub.dice[0] + pub.dice[1] === 7 ? 'seven' : ''}`}>{pub.dice[0] + pub.dice[1]}</b>
            </div>
          )}
        </div>
        {feed.length > 0 && (
          <div className="tv-feed glass">
            {feed.map((f, i) => (
              <div key={f.key} className={`tf-row ${i === 0 ? 'fresh' : ''} ${f.gold ? 'gold' : ''}`}>
                <span className="tf-ico" style={f.who ? { ['--pc' as string]: PLAYER_HEX[pub.players[f.who]?.color] } : undefined}>
                  <Icon name={f.icon} size={16} />
                </span>
                {f.gains ? (
                  <span className="tf-gains">
                    {f.gains.map((g) => (
                      <span key={g.who} className="tf-gain">
                        <span className="dot" style={{ background: PLAYER_HEX[pub.players[g.who]?.color] }} />
                        <Res list={g.res} />
                      </span>
                    ))}
                  </span>
                ) : (
                  <span className="tf-text">
                    {f.who && <b style={{ ['--pc' as string]: PLAYER_HEX[pub.players[f.who]?.color] }}>{name(f.who)}</b>} <span className="faint">{f.text}</span>
                  </span>
                )}
                {f.res && (
                  <span className="tf-res">
                    <Res list={f.res} />
                    {f.get && (
                      <>
                        <Icon name="next" size={13} />
                        <Res list={f.get} />
                      </>
                    )}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
        <div className="tv-fact glass">
          <Fact f={{ ...fact, text: firstSentence(fact.text) }} noSource />
        </div>
        <div className="tv-join glass">
          <Qr text={joinLink(room.pin)} size={72} />
          <div>
            <small className="faint">{L('Войти в игру', 'Ойынға кіру', 'Join the game')}</small>
            <b className="display">{room.pin}</b>
          </div>
        </div>
      </aside>

      {/* Вид карты, звук, ведущий и кнопки зрителя — в одной строке, ничего не накладывается */}
      <div className="tv-bar">
      <div className="tv-modes glass">
        {(['2d', '3d'] as const).map((m) => (
          <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
            {MODE_LABEL[m]}
          </button>
        ))}
        <button
          onClick={() => {
            setMuted(!muted);
            sfx.play('tick');
          }}
        >
          <Icon name={muted ? 'mute' : 'sound'} size={18} />
        </button>
        {(screen || room.seated) && (
          <button onClick={() => setPanel('info')} aria-label={L('Сводка стола', 'Үстел жиынтығы', 'Table summary')} title={L('Сводка стола', 'Үстел жиынтығы', 'Table summary')}>
            <Icon name="stats" size={18} />
          </button>
        )}
        {room.isHost && (
          <button onClick={() => setPanel('host')} aria-label={L('Ведущий', 'Жүргізуші', 'Host')} title={L('Ведущий', 'Жүргізуші', 'Host')}>
            <Icon name="crown" size={18} />
          </button>
        )}
      </div>

      {screen && !urlTv && (
        <div className="tv-watch glass">
          <button className="btn small-act" onClick={() => conn.setScreen(room.pin, false)}>
            <Icon name="hand" size={16} /> {L('Играть здесь', 'Осында ойнау', 'Play here')}
          </button>
          <button className="tw-home" onClick={() => conn.forget()} aria-label={L('На главную', 'Басты бетке', 'Home')}>
            <Icon name="close" size={18} />
          </button>
        </div>
      )}
      {!screen && !room.seated ? (
        <div className="tv-watch glass">
          <span className="tw-eyes" title={L('Зрители', 'Көрермендер', 'Viewers')}>
            <Icon name="eye" size={16} />
            {room.watchers ?? 1}
          </span>
          <button className={`tw-react ${cooling ? 'cool' : ''}`} disabled={cooling} onClick={() => setPanel('react')} aria-label={L('Реакция', 'Реакция', 'Reaction')}>
            <Icon name="smile" size={20} />
            {cooling && <i key={coolUntil} className="tw-ring" />}
          </button>
          <button className="tw-info" onClick={() => setPanel('info')} aria-label={L('Сводка стола', 'Үстел жиынтығы', 'Table summary')}>
            <Icon name="stats" size={18} />
            <span>{L('Стол', 'Үстел', 'Table')}</span>
          </button>
          {pub.phase !== 'finished' && (
            <button className="btn small-act" onClick={() => setPanel('claim')}>
              {L('Я играю', 'Мен ойнаймын', 'I’m playing')}
            </button>
          )}
          <button className="tw-home" onClick={() => conn.forget()} aria-label={L('На главную', 'Басты бетке', 'Home')}>
            <Icon name="close" size={18} />
          </button>
        </div>
      ) : (
        !screen && (
          <div className="tv-actions">
            <button className="btn glass" onClick={() => conn.forget()}>
              {L('На главную', 'Басты бетке', 'Home')}
            </button>
          </div>
        )
      )}
      </div>

      {pub.phase === 'finished' && !finalShut && (
        <div className="tv-final" role="dialog" aria-label={L('Итоги стола', 'Үстел қорытындысы', 'Table results')}>
          <div className="tv-final-in glass strong">
            <button className="tv-final-x" onClick={() => setFinalShut(true)} aria-label={L('Показать карту', 'Картаны көрсету', 'Show the map')}>
              <Icon name="map" size={22} />
            </button>
            <small className="faint">{L('Партия окончена', 'Ойын аяқталды', 'Game over')}</small>
            <h2 className="display">{L('Победил {n}', '{n} жеңді', '{n} won', { n: pub.winner ? pub.players[pub.winner].name : '' })}</h2>
            <TableResults pub={pub} big />
          </div>
        </div>
      )}

      <Sheet open={panel === 'react'} onClose={() => setPanel(null)} title={L('Реакция', 'Реакция', 'Reaction')} description={L('Её увидят игроки и зрители · раз в 4 секунды', 'Оны ойыншылар мен көрермендер көреді · 4 секундта бір рет', 'Players and viewers will see it · once every 4 seconds')}>
        <ReactionBar
          emojis={REACTIONS}
          onReact={(e) => {
            conn.send({ t: 'react', emoji: e });
            setCoolUntil(Date.now() + 4000);
            setPanel(null);
          }}
        />
      </Sheet>

      <Sheet open={panel === 'info'} onClose={() => setPanel(null)} title={L('Сводка стола', 'Үстел жиынтығы', 'Table summary')} description={L('Открытая статистика — скрытые карты не видны', 'Ашық статистика — жасырын карталар көрінбейді', 'Public stats — hidden cards stay hidden')}>
        <TvInfo pub={pub} pack={pack} log={fx.log} />
      </Sheet>

      <Sheet open={panel === 'host'} onClose={() => setPanel(null)} title={L('Ведущий', 'Жүргізуші', 'Host')}>
        <div className="stack">
          {pub.phase !== 'finished' && (
            <button className="btn wide" onClick={() => void conn.host({ type: 'skipTurn' })}>
              <Icon name="skip" /> {L('Пропустить ход', 'Жүрісті өткізу', 'Skip turn')}: {pub.players[current].name}
            </button>
          )}
          {pub.order
            .filter((id) => !pub.players[id].kicked && !pub.players[id].bot)
            .map((id) => (
              <button key={id} className="btn danger wide" onClick={() => conn.send({ t: 'kick', player: id, level: 'medium' })}>
                <Icon name="ban" /> {L('Заменить ботом', 'Ботқа ауыстыру', 'Replace with bot')}: {pub.players[id].name}
              </button>
            ))}
          <button className="btn ghost wide" onClick={() => conn.send({ t: 'close' })}>
            {L('Закрыть комнату', 'Бөлмені жабу', 'Close room')}
          </button>
        </div>
      </Sheet>

      <Sheet open={panel === 'claim'} onClose={() => setPanel(null)} title={L('Сесть за стол', 'Үстелге отыру', 'Take a seat')} description={L('Своё место или место бота', 'Өз орның немесе боттың орны', 'Your own seat or a bot’s seat')}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (!claimName.trim()) return;
            saveName(claimName.trim());
            conn.join(room.pin, claimName.trim());
            setPanel(null);
          }}
        >
          <input className="field" value={claimName} maxLength={20} onChange={(e) => setNameState(e.target.value)} placeholder={L('Имя', 'Аты', 'Name')} />
          <button className="btn primary wide" disabled={!claimName.trim()}>
            {L('Занять место', 'Орынды алу', 'Take seat')}
          </button>
          <p className="faint small">{L('Вернуться на своё место: введи имя, под которым играешь (старое устройство должно быть не в сети).', 'Өз орныңа оралу: ойнап жүрген атыңды енгіз (ескі құрылғы желіде болмауы керек).', 'To return to your seat, enter the name you play under (the old device must be offline).')}</p>
          {room.lobby.some((x) => x.bot) && (room.settings.seatTakeover ?? 'off') !== 'off' && (
            <>
              <div className="label">{room.settings.seatTakeover === 'friends' ? L('Ты друг ведущего? Замени бота — его постройки и карты станут твоими', 'Жүргізушінің досысың ба? Ботты ауыстыр — оның құрылыстары мен карталары сенікі болады', 'Friend of the host? Replace a bot — its buildings and cards become yours') : L('Или замени бота — его постройки и карты станут твоими', 'Немесе ботты ауыстыр — оның құрылыстары мен карталары сенікі болады', 'Or replace a bot — its buildings and cards become yours')}</div>
              <div className="list">
                {room.lobby
                  .filter((x) => x.bot)
                  .map((x) => (
                    <button
                      key={x.id}
                      type="button"
                      className="item"
                      disabled={!claimName.trim()}
                      onClick={() => {
                        saveName(claimName.trim());
                        conn.send({ t: 'takeSeat', pid: x.id, name: claimName.trim() });
                        setPanel(null);
                      }}
                    >
                      <span className="seat-dot" style={{ background: x.color ? PLAYER_HEX[x.color] : '#666' }} />
                      <span className="grow">
                        <span className="t">{x.name}</span>
                        <span className="s" style={{ display: 'block' }}>
                          {L('ИИ', 'ЖИ', 'AI')} · {x.bot === 'easy' ? L('лёгкий', 'жеңіл', 'easy') : x.bot === 'medium' ? L('средний', 'орташа', 'medium') : L('сложный', 'қиын', 'hard')} · {L('очков', 'ұпай', 'points')} {pub.players[x.id]?.points ?? 0}
                        </span>
                      </span>
                      <span className="faint small">{L('Занять', 'Алу', 'Take')}</span>
                    </button>
                  ))}
              </div>
            </>
          )}
        </form>
      </Sheet>

      {narr && !fx.threat && (
        <div key={narr.key} className="narration tv glass" style={{ ['--pc' as string]: narr.color ?? 'var(--accent)' }}>
          {narr.text}
        </div>
      )}
      <DiceOverlay roll={fx.roll} big />
      <Threat t={threatInfo(fx, pub, pack)} tv />
      <Raid event={fx.raid} skipBomber={mode === '3d' && (!lite || chose3d())} />
      <Cinematic event={fx.cinematic} tv />
      <ReactionsLayer items={fx.reactions} />
    </main>
  );
}
