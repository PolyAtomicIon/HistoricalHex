import { describe, expect, it } from 'vitest';
import { resourceMap, toPrivateView, toPublicView, topologyFor } from '../src/engine';
import { robberStory } from '../src/app/RobberCard';
import { roadChain } from '../src/app/RoadCard';
import { nearestSpot, spotOptions } from '../src/app/spot';
import { act, mainPhase, newGame, setHand } from './helpers';

const base = () => {
  const s = mainPhase(newGame(3));
  s.buildings = {};
  s.roads = {};
  const t = topologyFor(s.board.layout);
  const v = [...t.vertices.values()].find((x) => x.edges.length === 3 && x.neighbors.every((n) => t.vertices.get(n)!.edges.length === 3))!;
  s.buildings[v.id] = { owner: 'a', kind: 'settlement' };
  s.roads[v.edges[0]] = 'a';
  return { s, t, v };
};
const ask = (s: ReturnType<typeof base>['s'], spot: { vertex?: string; edge?: string }, me = 'a') => spotOptions(toPublicView(s), toPrivateView(s, me), me, spot);

describe('нажатие на карту', () => {
  it('свой дом — город, и чего не хватает', () => {
    const { s, v } = base();
    setHand(s, 'a', { ore: 1, wheat: 2 });
    const o = ask(s, { vertex: v.id })!.options[0];
    expect(o).toMatchObject({ kind: 'city', at: v.id, affordable: false, missing: { ore: 2 } });
    setHand(s, 'a', { ore: 3, wheat: 2 });
    expect(ask(s, { vertex: v.id })!.options[0].affordable).toBe(true);
    s.buildings[v.id].kind = 'city';
    expect(ask(s, { vertex: v.id })).toMatchObject({ options: [], note: expect.any(String) });
    expect(ask(s, { vertex: v.id }, 'b')).toBeNull();
  });

  it('пустое ребро рядом — дорога; далёкое — объяснение; занятое — ничего', () => {
    const { s, t, v } = base();
    setHand(s, 'a', resourceMap({ brick: 1, wood: 1 }));
    expect(ask(s, { edge: v.edges[1] })!.options[0]).toMatchObject({ kind: 'road', affordable: true });
    expect(ask(s, { edge: v.edges[0] })).toBeNull();
    const far = [...t.edges.keys()].find((e) => !ask(s, { edge: e })?.options.length && !s.roads[e])!;
    expect(ask(s, { edge: far })!.note).toBeTruthy();
  });

  it('пустой угол: рядом с домом — дорога и почему нельзя дом; через две дороги — дом', () => {
    const { s, t, v } = base();
    setHand(s, 'a', {});
    const near = t.edges.get(v.edges[0])!.vertices.find((x) => x !== v.id)!;
    const r = ask(s, { vertex: near })!;
    expect(r.note).toBeTruthy();
    expect(r.options.map((o) => o.kind)).toEqual(['road']);
    const two = t.vertices.get(near)!.neighbors.find((x) => x !== v.id)!;
    const e2 = ask(s, { vertex: two })!.options;
    expect(e2[0]).toMatchObject({ kind: 'settlement' });
    expect(e2[0].roads.length).toBeGreaterThan(0);
    s.roads[e2[0].roads[0]] = 'a';
    expect(ask(s, { vertex: two })!.options[0]).toMatchObject({ kind: 'settlement', roads: [] });
  });

  it('разбойник: кто поставил, у кого забрал; карту знают только вор и жертва', () => {
    let { s, v } = base(); // eslint-disable-line prefer-const
    setHand(s, 'a', resourceMap({ ore: 1 }));
    setHand(s, 'b', {});
    s.current = s.order.indexOf('b');
    s.phase = 'moveRobber';
    const hex = v.hexes.find((h) => h !== s.robberHex)!;
    s = act(s, 'b', { type: 'moveRobber', hex });
    const story = (me: string) => robberStory(toPublicView(s), toPrivateView(s, me));
    expect(story('b')).toMatchObject({ by: 'b', victim: 'a', resource: 'ore' });
    expect(story('a').resource).toBe('ore');
    expect(story('c')).toMatchObject({ by: 'b', victim: 'a' });
    expect(story('c').resource).toBeUndefined();
    expect(JSON.stringify(toPublicView(s).robber)).not.toContain('ore');
  });

  it('цепочка дорог: длина без ответвлений, чужой дом разрывает', () => {
    const { s, t, v } = base();
    s.buildings = {};
    s.roads = {};
    // три дороги из одной точки: путь 2, всего 3
    for (const e of v.edges) s.roads[e] = 'a';
    expect(roadChain(s, v.edges[0])).toMatchObject({ owner: 'a', total: 3 });
    expect(roadChain(s, v.edges[0])!.path).toHaveLength(2);
    // чужой дом в середине: каждая дорога сама по себе
    s.buildings[v.id] = { owner: 'b', kind: 'settlement' };
    expect(roadChain(s, v.edges[0])).toMatchObject({ total: 1, path: [v.edges[0]] });
    expect(roadChain(s, [...t.edges.keys()].find((e) => !s.roads[e])!)).toBeNull();
  });

  it('ближайшее место: угол, ребро, середина гекса', () => {
    const { t, v } = base();
    const e = t.edges.get(v.edges[0])!;
    const pos = (id: string) => (id === e.vertices[0] ? { x: 0, y: 0 } : id === e.vertices[1] ? { x: 100, y: 0 } : undefined);
    expect(nearestSpot(t, pos, 5, 10, 100)).toEqual({ vertex: e.vertices[0] });
    expect(nearestSpot(t, pos, 50, 12, 100)).toEqual({ edge: v.edges[0] });
    expect(nearestSpot(t, pos, 50, 80, 100)).toBeNull();
  });
});
