// Нажал на разбойника: кто его поставил и почему, у кого забрал карту, кто из-за него без дохода.

import type { PlayerId, PrivateView, PublicState } from '../engine';
import { TERRAIN_RESOURCE, topologyFor } from '../engine';
import { L } from '../i18n/l';
import { RESOURCE_NAME, namesFrom } from '../i18n/ru';
import type { LorePack } from '../lore';
import { PLAYER_HEX } from '../ui/theme';
import { Icon } from './icons';
import { ResIcon } from './ResIcon';

export interface RobberStory {
  by?: PlayerId;
  via?: 'seven' | 'knight';
  turn?: number;
  victim?: PlayerId;
  /** Какая карта — знают только вор и жертва. */
  resource?: keyof typeof RESOURCE_NAME;
  /** Кто теряет доход: сколько карт за бросок этого числа. */
  blocked: { id: PlayerId; loss: number }[];
}

export function robberStory(pub: PublicState, priv: PrivateView): RobberStory {
  const corners = topologyFor(pub.board.layout).hexes.get(pub.robberHex)?.vertices ?? [];
  const loss = new Map<PlayerId, number>();
  const hex = pub.board.hexes.find((h) => h.id === pub.robberHex);
  if (hex && hex.terrain !== 'desert')
    for (const v of corners) {
      const b = pub.buildings[v];
      if (b) loss.set(b.owner, (loss.get(b.owner) ?? 0) + (b.kind === 'city' ? 2 : 1));
    }
  const blocked = [...loss].map(([id, n]) => ({ id, loss: n })).sort((a, b) => b.loss - a.loss);
  const r = pub.robber;
  if (r) return { by: r.by, via: r.via, turn: r.turn, victim: r.victim, resource: priv.robberTake, blocked };
  // Партия началась до обновления — берём из журнала, если он ещё помнит
  for (let i = pub.log.length - 1; i >= 0; i--) {
    const e = pub.log[i];
    if (e.type !== 'robberMoved') continue;
    const next = pub.log[i + 1];
    const stole = next?.type === 'stole' ? next : undefined;
    const mine = stole && priv.steals.find((x) => x.seq === stole.seq);
    return { by: e.player, victim: stole?.victim, ...(mine?.type === 'stole' ? { resource: mine.resource } : {}), blocked };
  }
  return { blocked };
}

export function RobberCard({ pub, priv, me, pack, onClose }: { pub: PublicState; priv: PrivateView; me: PlayerId; pack: LorePack; onClose: () => void }) {
  const s = robberStory(pub, priv);
  const name = namesFrom(pub);
  const who = (id: PlayerId) => (id === me ? L('Ты', 'Сен', 'You') : name(id));
  const hex = pub.board.hexes.find((h) => h.id === pub.robberHex);
  const res = hex && hex.terrain !== 'desert' ? TERRAIN_RESOURCE[hex.terrain] : undefined;
  const ava = (id: PlayerId, size = 32) => {
    const c = pub.players[id]?.color;
    return (
      <span className="tw-ava" style={{ width: size, height: size, background: PLAYER_HEX[c], color: c === 'white' ? '#11161d' : '#fff' }}>
        {name(id).charAt(0).toUpperCase()}
      </span>
    );
  };
  return (
    <section className="spot-card robber-card glass strong" aria-label={pack.robber.name}>
      <div className="rbc-head">
        <b>{pack.robber.name}</b>
        {res && (
          <small>
            <ResIcon r={res} size={18} /> {RESOURCE_NAME[res]} {hex?.number}
          </small>
        )}
      </div>
      {s.by ? (
        <div className="spot-row">
          {ava(s.by)}
          <span className="spot-t">
            <small>{L('Поставил', 'Қойған', 'Placed by')}</small>
            <b>{who(s.by)}</b>
            {s.via && (
              <small>
                {s.via === 'knight' ? L('картой «{n}»', '«{n}» картасымен', 'with the "{n}" card', { n: pack.devCards.knight.name }) : L('выпала семёрка', 'жеті түсті', 'rolled a seven')}
                {s.turn !== undefined ? L(', ход {n}', ', {n}-жүріс', ', turn {n}', { n: s.turn }) : ''}
              </small>
            )}
          </span>
        </div>
      ) : (
        <p className="spot-note">{L('Стоит с начала партии или журнал уже не помнит, кто поставил', 'Ойын басынан тұр немесе кім қойғаны журналда қалмаған', 'Here since the start, or the log no longer has who placed it')}</p>
      )}
      {s.by && (
        <div className="spot-row">
          {s.victim ? ava(s.victim) : <span className="spot-ic"><Icon name="hand" size={18} /></span>}
          <span className="spot-t">
            <small>{L('Забрал карту', 'Карта алған', 'Card taken from')}</small>
            {s.victim ? (
              <>
                <b>{s.victim === me ? L('у тебя', 'сенен', 'you') : L('у игрока {n}', '{n} ойыншысынан', '{n}', { n: name(s.victim) })}</b>
                {s.resource ? (
                  <small className="rbc-res">
                    <ResIcon r={s.resource} size={20} /> {RESOURCE_NAME[s.resource]}
                  </small>
                ) : (
                  <small>{L('какую — знают только они двое', 'қайсысын — тек екеуі біледі', 'only the two of them know which')}</small>
                )}
              </>
            ) : (
              <b>{L('ни у кого', 'ешкімнен', 'nobody')}</b>
            )}
          </span>
        </div>
      )}
      {s.blocked.length > 0 && (
        <div className="rbc-blocked">
          <small>{L('Без дохода с этого гекса', 'Осы гекстен табыссыз', 'No income from this hex')}</small>
          <span>
            {s.blocked.map((b) => (
              <span key={b.id} className="rbc-p">
                {ava(b.id, 24)} {who(b.id)} <b>−{b.loss}</b>
              </span>
            ))}
          </span>
        </div>
      )}
      <button className="spot-x" onClick={onClose} aria-label={L('Закрыть', 'Жабу', 'Close')}>
        <Icon name="close" size={16} />
      </button>
    </section>
  );
}
