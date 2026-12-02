// Игрок посреди партии зашёл с другого устройства — его id в журнале меняется. Сводим все его id к последнему,
// иначе для графика и разбора это два разных человека.

import type { LogLine } from './analyze';

/** Замены id одной партии: старый → последний. */
function idMap(seg: LogLine[]): Map<string, string> {
  const step = new Map<string, string>();
  const link = (from: string, to: string) => {
    if (from !== to && !step.has(from)) step.set(from, to);
  };
  let slots: string[] | null = null;
  const order = (seg[0]?.order as string[]) ?? [];
  for (const e of seg) {
    if (e.type === 'rebind' && typeof e.from === 'string' && typeof e.to === 'string') {
      link(e.from, e.to);
      // место в снимке то же, id новый
      if (slots) slots = slots.map((id) => (id === e.from ? (e.to as string) : id));
      continue;
    }
    if (e.type !== 'snap' || !e.p) continue;
    const ids = Object.keys(e.p as object);
    if (!slots) {
      // до первого снимка известен только состав стола: один пропал, один появился — это он же
      const known = order.map((id) => step.get(id) ?? id);
      const gone = known.filter((id) => !ids.includes(id));
      const came = ids.filter((id) => !known.includes(id));
      if (gone.length === 1 && came.length === 1) link(gone[0], came[0]);
    } else if (slots.length === ids.length) {
      // в снимках игроки идут в одном порядке: сменился id — на том же месте
      const gone = slots.filter((id) => !ids.includes(id));
      const came = ids.filter((id) => !slots!.includes(id));
      if (gone.length === came.length) gone.forEach((id) => {
        const to = ids[slots!.indexOf(id)];
        if (came.includes(to)) link(id, to);
      });
    }
    slots = ids;
  }
  const out = new Map<string, string>();
  for (const from of step.keys()) {
    let to = from;
    for (let i = 0; i < 20 && step.has(to); i++) to = step.get(to)!;
    if (to !== from) out.set(from, to);
  }
  return out;
}

/** Журнал комнаты (может быть несколько партий подряд), где у каждого игрока один id на всю партию. */
export function mergeRebinds(lines: LogLine[]): LogLine[] {
  const out: LogLine[] = [];
  const starts = lines.flatMap((e, i) => (e.type === 'gameStarted' ? [i] : []));
  if (!starts.length) return lines;
  out.push(...lines.slice(0, starts[0]));
  starts.forEach((from, k) => {
    const seg = lines.slice(from, starts[k + 1] ?? lines.length);
    const map = idMap(seg);
    if (!map.size) return out.push(...seg);
    let text = JSON.stringify(seg);
    for (const [a, b] of map) text = text.split(JSON.stringify(a)).join(JSON.stringify(b));
    out.push(...(JSON.parse(text) as LogLine[]));
  });
  return out;
}
