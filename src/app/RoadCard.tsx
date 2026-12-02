// Нажал на дорогу: чья она и какой длины цепочка — так же, как считается «Самая длинная дорога».

import type { EdgeId, PlayerId, PublicState } from '../engine';
import { LONGEST_ROAD_MIN, longestRoadLength, longestRoadPath, topologyFor } from '../engine';
import { en, L } from '../i18n/l';
import { namesFrom } from '../i18n/ru';
import type { LorePack } from '../lore';
import { PLAYER_HEX } from '../ui/theme';
import { Icon } from './icons';

export interface RoadChain {
  owner: PlayerId;
  /** Самый длинный путь в этой цепочке. */
  path: EdgeId[];
  /** Всего дорог в цепочке, вместе с ответвлениями. */
  total: number;
}

type View = Pick<PublicState, 'board' | 'buildings' | 'roads'>;

/** Цепочка, в которую входит дорога. Через чужую постройку цепочка не продолжается. */
export function roadChain(s: View, edge: EdgeId): RoadChain | null {
  const owner = s.roads[edge];
  if (!owner) return null;
  const topo = topologyFor(s.board.layout);
  const seen = new Set<EdgeId>([edge]);
  const queue = [edge];
  while (queue.length) {
    for (const v of topo.edges.get(queue.pop()!)!.vertices) {
      const b = s.buildings[v];
      if (b && b.owner !== owner) continue;
      for (const e of topo.vertices.get(v)!.edges) {
        if (s.roads[e] !== owner || seen.has(e)) continue;
        seen.add(e);
        queue.push(e);
      }
    }
  }
  const roads = Object.fromEntries([...seen].map((e) => [e, owner]));
  return { owner, path: longestRoadPath({ ...s, roads }, owner), total: seen.size };
}

export function RoadCard({ pub, chain, me, pack, onClose }: { pub: PublicState; chain: RoadChain; me: PlayerId; pack: LorePack; onClose: () => void }) {
  const n = chain.path.length;
  const p = pub.players[chain.owner];
  const holder = pub.longestRoad;
  const bonus = pack.bonuses.longestRoad;
  const best = longestRoadLength(pub, chain.owner);
  const target = holder ? longestRoadLength(pub, holder) + 1 : LONGEST_ROAD_MIN;
  const branch = chain.total - n;
  const roads = (k: number) => L(k % 10 === 1 && k % 100 !== 11 ? `${k} дорога` : k % 10 >= 2 && k % 10 <= 4 && (k % 100 < 12 || k % 100 > 14) ? `${k} дороги` : `${k} дорог`, `${k} жол`, en(k, 'road', 'roads'));
  return (
    <section className="spot-card road-card glass strong" aria-label={L('Длина дороги', 'Жол ұзындығы', 'Road length')}>
      <div className="spot-row">
        <span className="rdc-n" style={{ background: PLAYER_HEX[p.color], color: p.color === 'white' ? '#11161d' : '#fff' }}>
          {n}
        </span>
        <span className="spot-t">
          <b>{chain.owner === me ? L('Твоя дорога', 'Сенің жолың', 'Your road') : L('Дорога игрока {n}', '{n} жолы', "{n}'s road", { n: namesFrom(pub)(chain.owner) })}</b>
          <small>{L('длина: {r}', 'ұзындығы: {r}', 'length: {r}', { r: roads(n) })}</small>
          {branch > 0 && <small>{L('ещё в стороне: {r}, в длину не входит', 'бүйірде тағы: {r}, ұзындыққа кірмейді', 'side branches: {r}, not counted', { r: roads(branch) })}</small>}
        </span>
      </div>
      <p className="spot-note">
        {holder === chain.owner && n === best
          ? L('Это «{b}», +2 очка', 'Бұл — «{b}», +2 ұпай', 'This is "{b}", +2 points', { b: bonus })
          : n < best
            ? L('У игрока есть цепочка длиннее: {k}', 'Ойыншыда ұзынырақ тізбек бар: {k}', 'This player has a longer chain: {k}', { k: best })
            : n >= target
              ? L('Длины хватает для «{b}»', '«{b}» үшін ұзындығы жетеді', 'Long enough for "{b}"', { b: bonus })
              : L('Чтобы получить «{b}», не хватает: {r}', '«{b}» үшін жетпейді: {r}', '"{b}" needs {r} more', { b: bonus, r: roads(target - n) })}
      </p>
      <button className="spot-x" onClick={onClose} aria-label={L('Закрыть', 'Жабу', 'Close')}>
        <Icon name="close" size={16} />
      </button>
    </section>
  );
}
