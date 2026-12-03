import { describe, expect, it } from 'vitest';
import { resourceMap, topologyFor, tradeRatios } from '../src/engine';
import { act, actFail, mainPhase, newGame, setHand } from './helpers';
import { counterIdeas, quickTrades } from '../src/app/planner';

const R = resourceMap;

describe('обмен с банком', () => {
  it('4:1 без гаваней', () => {
    let s = mainPhase(newGame(3));
    setHand(s, 'a', { brick: 4 });
    s = act(s, 'a', { type: 'bankTrade', give: 'brick', receive: 'ore' });
    expect(s.players.a.resources).toMatchObject({ brick: 0, ore: 1 });
    expect(s.bank).toMatchObject({ brick: 23, ore: 18 });
  });

  it('не хватает карт', () => {
    const s = mainPhase(newGame(3));
    setHand(s, 'a', { brick: 3 });
    expect(actFail(s, 'a', { type: 'bankTrade', give: 'brick', receive: 'ore' })).toBe('Нужно 4 карты этого ресурса');
  });

  it('гавани: 3:1 у общей, 2:1 у своего ресурса', () => {
    const s = mainPhase(newGame(3));
    const t = topologyFor(s.board.layout);
    const any = s.board.harbors.find((h) => h.type === 'any')!;
    const special = s.board.harbors.find((h) => h.type === 'wheat')!;
    s.buildings[t.edges.get(any.edge)!.vertices[0]] = { owner: 'a', kind: 'settlement' };
    expect(tradeRatios(s, 'a')).toEqual({ brick: 3, wood: 3, sheep: 3, wheat: 3, ore: 3 });
    s.buildings[t.edges.get(special.edge)!.vertices[1]] = { owner: 'a', kind: 'city' };
    expect(tradeRatios(s, 'a')).toEqual({ brick: 3, wood: 3, sheep: 3, wheat: 2, ore: 3 });

    setHand(s, 'a', { wheat: 4 });
    const s2 = act(s, 'a', { type: 'bankTrade', give: 'wheat', receive: 'ore', times: 2 });
    expect(s2.players.a.resources).toMatchObject({ wheat: 0, ore: 2 });
  });
});

describe('обмен между игроками', () => {
  it('отказались все — предложение закрывается само; пока думает хоть один — висит', () => {
    let s = mainPhase(newGame(3));
    setHand(s, 'a', { brick: 1 });
    s = act(s, 'a', { type: 'offerTrade', give: R({ brick: 1 }), want: R({ ore: 1 }) });
    const id = s.trade!.id;
    s = act(s, 'b', { type: 'respondTrade', tradeId: id, kind: 'decline' });
    expect(s.trades).toHaveLength(1);
    s = act(s, 'c', { type: 'respondTrade', tradeId: id, kind: 'decline' });
    expect(s.trades).toHaveLength(0);
    expect(s.trade).toBeUndefined();
  });

  it('предложение → согласие → подтверждение', () => {
    let s = mainPhase(newGame(3));
    setHand(s, 'a', { brick: 2 });
    setHand(s, 'b', { ore: 1 });
    s = act(s, 'a', { type: 'offerTrade', give: R({ brick: 2 }), want: R({ ore: 1 }) });
    const id = s.trade!.id;
    expect(actFail(s, 'c', { type: 'respondTrade', tradeId: id, kind: 'accept' })).toBe('У тебя нет нужных карт');
    s = act(s, 'b', { type: 'respondTrade', tradeId: id, kind: 'accept' });
    s = act(s, 'c', { type: 'respondTrade', tradeId: id, kind: 'decline' });
    expect(actFail(s, 'a', { type: 'confirmTrade', tradeId: id, with: 'c' })).toBe('Этот игрок не согласился на обмен');
    s = act(s, 'a', { type: 'confirmTrade', tradeId: id, with: 'b' });
    expect(s.players.a.resources).toMatchObject({ brick: 0, ore: 1 });
    expect(s.players.b.resources).toMatchObject({ brick: 2, ore: 0 });
    expect(s.trade).toBeUndefined();
  });

  it('встречное предложение', () => {
    let s = mainPhase(newGame(3));
    setHand(s, 'a', { brick: 2, wood: 1 });
    setHand(s, 'b', { ore: 2 });
    s = act(s, 'a', { type: 'offerTrade', give: R({ brick: 1 }), want: R({ ore: 1 }) });
    const id = s.trade!.id;
    // b хочет 2 кирпича + дерево за 2 руды
    s = act(s, 'b', { type: 'respondTrade', tradeId: id, kind: 'counter', give: R({ brick: 2, wood: 1 }), want: R({ ore: 2 }) });
    s = act(s, 'a', { type: 'confirmTrade', tradeId: id, with: 'b' });
    expect(s.players.a.resources).toMatchObject({ brick: 0, wood: 0, ore: 2 });
    expect(s.players.b.resources).toMatchObject({ brick: 2, wood: 1, ore: 0 });
  });

  it('нельзя дарить и нельзя один ресурс с обеих сторон', () => {
    const s = mainPhase(newGame(3));
    setHand(s, 'a', { brick: 2 });
    expect(actFail(s, 'a', { type: 'offerTrade', give: R({ brick: 1 }), want: R() })).toBe(
      'Нужно и отдать, и получить хотя бы по одной карте',
    );
    expect(actFail(s, 'a', { type: 'offerTrade', give: R({ brick: 1 }), want: R({ brick: 1 }) })).toBe(
      'Один и тот же ресурс не может быть с обеих сторон',
    );
  });

  it('несколько предложений сразу: стопка, отмена одного, конец хода убирает все', () => {
    let s = mainPhase(newGame(3));
    setHand(s, 'a', { brick: 2 });
    setHand(s, 'b', { ore: 2 });
    s = act(s, 'a', { type: 'offerTrade', give: R({ brick: 1 }), want: R({ ore: 1 }) });
    const oldId = s.trade!.id;
    s = act(s, 'b', { type: 'respondTrade', tradeId: oldId, kind: 'accept' });
    s = act(s, 'a', { type: 'offerTrade', give: R({ brick: 2 }), want: R({ ore: 1 }) });
    expect(s.trades).toHaveLength(2);
    expect(s.trade!.responses).toEqual({}); // зеркало — последнее предложение
    expect(s.trades![0].responses.b).toEqual({ kind: 'accept' }); // старое осталось со своим ответом
    // обмен по старому предложению — оно уходит из стопки, новое остаётся
    s = act(s, 'a', { type: 'confirmTrade', tradeId: oldId, with: 'b' });
    expect(s.trades!.map((t) => t.id)).not.toContain(oldId);
    expect(s.trades).toHaveLength(1);
    s = act(s, 'a', { type: 'offerTrade', give: R({ brick: 1 }), want: R({ ore: 1 }) });
    s = act(s, 'a', { type: 'cancelTrade', tradeId: s.trade!.id });
    expect(s.trades).toHaveLength(1);
    s = act(s, 'a', { type: 'endTurn' });
    expect(s.trade).toBeUndefined();
    expect(s.trades).toEqual([]);
  });

  it('если у партнёра карт уже нет — обмен не проходит', () => {
    let s = mainPhase(newGame(3));
    setHand(s, 'a', { brick: 1 });
    setHand(s, 'b', { ore: 1 });
    s = act(s, 'a', { type: 'offerTrade', give: R({ brick: 1 }), want: R({ ore: 1 }) });
    s = act(s, 'b', { type: 'respondTrade', tradeId: s.trade!.id, kind: 'accept' });
    s.players.b.resources.ore = 0;
    expect(actFail(s, 'a', { type: 'confirmTrade', tradeId: s.trade!.id, with: 'b' })).toBe('У игрока уже нет нужных карт');
  });
});

describe('адресное предложение', () => {
  it('отвечать может только адресат; «всем» — без адреса', () => {
    let s = mainPhase(newGame(3));
    setHand(s, 'a', { brick: 2 });
    setHand(s, 'b', { ore: 1 });
    setHand(s, 'c', { ore: 1 });
    s = act(s, 'a', { type: 'offerTrade', give: R({ brick: 1 }), want: R({ ore: 1 }), to: ['b'] });
    expect(s.trade!.to).toEqual(['b']);
    expect(actFail(s, 'c', { type: 'respondTrade', tradeId: s.trade!.id, kind: 'accept' })).toBe('Это предложение не тебе');
    s = act(s, 'b', { type: 'respondTrade', tradeId: s.trade!.id, kind: 'accept' });
    s = act(s, 'a', { type: 'confirmTrade', tradeId: s.trade!.id, with: 'b' });
    expect(s.players.b.resources).toMatchObject({ brick: 1, ore: 0 });

    s = act(s, 'a', { type: 'offerTrade', give: R({ brick: 1 }), want: R({ ore: 1 }), to: ['b', 'c'] });
    expect(s.trade!.to).toBeUndefined();
    expect(actFail(s, 'a', { type: 'offerTrade', give: R({ brick: 1 }), want: R({ ore: 1 }), to: [] })).toBe('Выбери, кому предложить');
    expect(actFail(s, 'a', { type: 'offerTrade', give: R({ brick: 1 }), want: R({ ore: 1 }), to: ['a'] })).toBe('Такого игрока нет');
  });
});

describe('встречные предложения', () => {
  const m = (o: Partial<Record<'brick' | 'wood' | 'sheep' | 'wheat' | 'ore', number>>) => ({ brick: 0, wood: 0, sheep: 0, wheat: 0, ore: 0, ...o });
  it('нечем ответить — предлагает «сколько есть» и замену тем, чего много', () => {
    const ideas = counterIdeas(m({ wheat: 2 }), m({ ore: 2 }), m({ wheat: 1, sheep: 4 }));
    expect(ideas.length).toBeGreaterThanOrEqual(2);
    expect(ideas[0]).toMatchObject({ give: m({ wheat: 1 }), get: m({ ore: 1 }) });
    expect(ideas.some((c) => c.give.sheep === 1 && c.give.wheat === 1 && c.get.ore === 2)).toBe(true);
    for (const c of ideas) expect(c.give.wheat).toBeLessThanOrEqual(1);
  });
  it('можно принять — встречных нет', () => {
    expect(counterIdeas(m({ wheat: 1 }), m({ ore: 1 }), m({ wheat: 3 }))).toEqual([]);
  });
  it('пустая рука — ничего не предлагает', () => {
    expect(counterIdeas(m({ wheat: 1 }), m({ ore: 1 }), m({}))).toEqual([]);
  });
});

describe('быстрый и свободный обмен', () => {
  it('auto: первый согласный меняется сразу', () => {
    let s = mainPhase(newGame(3));
    setHand(s, 'a', { brick: 1 });
    setHand(s, 'b', { ore: 1 });
    setHand(s, 'c', { ore: 1 });
    s = act(s, 'a', { type: 'offerTrade', give: R({ brick: 1 }), want: R({ ore: 1 }), auto: true });
    const id = s.trade!.id;
    s = act(s, 'b', { type: 'respondTrade', tradeId: id, kind: 'accept' });
    expect(s.players.a.resources).toMatchObject({ brick: 0, ore: 1 });
    expect(s.players.b.resources).toMatchObject({ brick: 1, ore: 0 });
    expect(s.trade).toBeUndefined();
    expect(actFail(s, 'c', { type: 'respondTrade', tradeId: id, kind: 'accept' })).toBe('Это предложение уже неактуально');
  });

  it('auto: карт уже нет — обмен не проходит, согласие ждёт', () => {
    let s = mainPhase(newGame(3));
    setHand(s, 'a', { brick: 1 });
    setHand(s, 'b', { ore: 1 });
    s = act(s, 'a', { type: 'offerTrade', give: R({ brick: 1 }), want: R({ ore: 1 }), auto: true });
    setHand(s, 'a', {});
    s = act(s, 'b', { type: 'respondTrade', tradeId: s.trade!.id, kind: 'accept' });
    expect(s.players.b.resources).toMatchObject({ brick: 0, ore: 1 });
    expect(s.trade!.responses.b.kind).toBe('accept');
  });

  it('«что угодно»: только по правилу, принять нельзя — только назвать цену', () => {
    let s = mainPhase(newGame(3));
    setHand(s, 'a', { sheep: 1 });
    setHand(s, 'b', { ore: 1 });
    const offer = { type: 'offerTrade' as const, give: R({ sheep: 1 }), want: R({}), auto: true };
    actFail(s, 'a', offer);
    s.settings.freeTrade = true;
    s = act(s, 'a', offer);
    const id = s.trade!.id;
    actFail(s, 'b', { type: 'respondTrade', tradeId: id, kind: 'accept' });
    actFail(s, 'b', { type: 'respondTrade', tradeId: id, kind: 'counter', give: R({ sheep: 1 }), want: R({}) });
    // карты на руке для встречного не нужны, но обмен без них не пройдёт
    s = act(s, 'c', { type: 'respondTrade', tradeId: id, kind: 'counter', give: R({ sheep: 1 }), want: R({ wheat: 1 }) });
    expect(actFail(s, 'a', { type: 'confirmTrade', tradeId: id, with: 'c' })).toBe('У игрока уже нет нужных карт');
    s = act(s, 'b', { type: 'respondTrade', tradeId: id, kind: 'counter', give: R({ sheep: 1 }), want: R({ ore: 1 }) });
    s = act(s, 'a', { type: 'confirmTrade', tradeId: id, with: 'b' });
    expect(s.players.a.resources).toMatchObject({ sheep: 0, ore: 1 });
  });
});

describe('отмена обмена с банком', () => {
  const traded = () => {
    const s = mainPhase(newGame(3));
    setHand(s, 'a', { brick: 4 });
    return act(s, 'a', { type: 'bankTrade', give: 'brick', receive: 'ore' });
  };
  it('возвращает карты и банк; второй раз отменять нечего', () => {
    let s = traded();
    const before = { ...s.bank };
    s = act(s, 'a', { type: 'undoBankTrade' });
    expect(s.players.a.resources).toMatchObject({ brick: 4, ore: 0 });
    expect(s.bank).toMatchObject({ brick: before.brick - 4, ore: before.ore + 1 });
    expect(actFail(s, 'a', { type: 'undoBankTrade' })).toBe('Нет обмена с банком, который можно отменить');
  });
  it('нельзя, если карта потрачена, курс изменился, ход не мой или кончился', () => {
    let s = traded();
    actFail(s, 'b', { type: 'undoBankTrade' });
    const spent = structuredClone(s);
    setHand(spent, 'a', {});
    expect(actFail(spent, 'a', { type: 'undoBankTrade' })).toBe('Карты из банка уже потрачены — отменить нельзя');
    const harbor = structuredClone(s);
    const t = topologyFor(harbor.board.layout);
    harbor.buildings[t.edges.get(harbor.board.harbors.find((h) => h.type === 'any')!.edge)!.vertices[0]] = { owner: 'a', kind: 'settlement' };
    expect(actFail(harbor, 'a', { type: 'undoBankTrade' })).toBe('Курс уже другой — отменить нельзя');
    s = act(s, 'a', { type: 'endTurn' });
    expect(s.lastBank).toBeUndefined();
  });
});

describe('защита от случайного обмена и готовые обмены', () => {
  it('условия поменялись, пока игрок нажимал, — обмена нет', () => {
    let s = mainPhase(newGame(3));
    setHand(s, 'a', { brick: 3 });
    setHand(s, 'b', { ore: 2 });
    s = act(s, 'a', { type: 'offerTrade', give: R({ brick: 1 }), want: R({ ore: 1 }) });
    const id = s.trade!.id;
    const seen = { give: R({ brick: 1 }), want: R({ ore: 1 }) };
    s = act(s, 'b', { type: 'respondTrade', tradeId: id, kind: 'accept' });
    s = act(s, 'b', { type: 'respondTrade', tradeId: id, kind: 'counter', give: R({ brick: 3 }), want: R({ ore: 1 }) });
    expect(actFail(s, 'a', { type: 'confirmTrade', tradeId: id, with: 'b', expect: seen })).toBe('Условия изменились — посмотри ещё раз');
    s = act(s, 'a', { type: 'confirmTrade', tradeId: id, with: 'b', expect: { give: R({ brick: 3 }), want: R({ ore: 1 }) } });
    expect(s.players.a.resources).toMatchObject({ brick: 0, ore: 1 });
  });
  it('готовый обмен: недостающее на лишнее, нужное для постройки не отдаём', () => {
    expect(quickTrades(R({ wheat: 2, ore: 2, sheep: 1 }))[0]).toEqual({ goal: 'city', give: 'sheep', want: 'ore' });
    expect(quickTrades(R({}))).toEqual([]);
    // до города двух карт не хватает — не предлагаем; до поселения двух — тоже
    expect(quickTrades(R({ brick: 1, sheep: 1, ore: 3 })).map((q) => q.goal)).toEqual(['devCard', 'road']);
  });
});
