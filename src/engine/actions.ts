// Действия, которые игроки присылают хосту, и действия самого хоста.

import type { BotLevel, EdgeId, HexId, PlayerId, Resource, ResourceMap, VertexId } from './types';

export type Action =
  | { type: 'buildSettlement'; vertex: VertexId }
  | { type: 'buildRoad'; edge: EdgeId }
  | { type: 'buildCity'; vertex: VertexId }
  | { type: 'buyDevCard' }
  | { type: 'rollDice' }
  | { type: 'discard'; resources: ResourceMap }
  /** victim обязателен, только если рядом с гексом несколько игроков с картами. */
  | { type: 'moveRobber'; hex: HexId; victim?: PlayerId }
  | { type: 'playKnight' }
  | { type: 'playRoadBuilding' }
  | { type: 'playYearOfPlenty'; resources: [Resource, Resource] }
  | { type: 'playMonopoly'; resource: Resource }
  | { type: 'bankTrade'; give: Resource; receive: Resource; times?: number }
  /** Отменить последний обмен с банком за этот ход. */
  | { type: 'undoBankTrade' }
  /** give / want — с точки зрения активного игрока. */
  /** to — кому предложение (по умолчанию всем). */
  | { type: 'offerTrade'; give: ResourceMap; want: ResourceMap; to?: PlayerId[]; /** Обменяться с первым согласным сразу, без подтверждения. */ auto?: boolean }
  /** Для counter: give / want тоже с точки зрения активного игрока (что он отдаёт / получает). */
  | { type: 'respondTrade'; tradeId: number; kind: 'accept' | 'decline'; late?: boolean }
  | { type: 'respondTrade'; tradeId: number; kind: 'counter'; give: ResourceMap; want: ResourceMap }
  /** expect — условия, которые игрок видел: изменились — обмена не будет. */
  | { type: 'confirmTrade'; tradeId: number; with: PlayerId; expect?: { give: ResourceMap; want: ResourceMap } }
  /** tradeId — снять одно предложение; без него — все. */
  | { type: 'cancelTrade'; tradeId?: number }
  | { type: 'endTurn' }
  /** Выйти из партии: дальше за игрока играет бот выбранного уровня. */
  | { type: 'handToBot'; level: BotLevel }
  /** Вернуться в партию и забрать место у бота. */
  | { type: 'returnFromBot' };

export type ActionType = Action['type'];

/** Кнопки на экране хоста (например, для отвалившегося игрока). */
export type HostAction =
  /** Пропустить ход текущего игрока (на расстановке — поставить за него случайно). */
  | { type: 'skipTurn' }
  /** Сбросить за игрока случайные карты при семёрке. */
  | { type: 'forceDiscard'; player: PlayerId }
  /** Отдать отвалившегося игрока боту (вручную или по таймеру — auto). */
  | { type: 'handToBot'; player: PlayerId; level: BotLevel; auto?: boolean }
  /** Выгнать игрока посреди партии: его место до конца занимает бот (если бот уже играет за него — остаётся тот же). */
  | { type: 'kick'; player: PlayerId; level: BotLevel };
