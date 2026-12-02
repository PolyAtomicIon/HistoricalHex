// Жесты карты: один палец — двигать, два — щипок, колесо — зум, двойной тап — приблизить/отдалить.
// Трансформация пишется прямо в style (без перерисовки React). Тап после перетаскивания отменяется.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as RPointerEvent } from 'react';

const MIN = 0.55; // меньше единицы — остров целиком с морем вокруг
const MAX = 3.2;
const SLOP = 8;
// Палец на телефоне дрожит сильнее мыши: до этого сдвига касание ещё считается тапом
const TOUCH_SLOP = 14;

export function usePanZoom(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const t = useRef({ s: 1, x: 0, y: 0 });
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const g = useRef<{ moved: boolean; sx: number; sy: number; d0: number; s0: number; x0: number; y0: number; mx: number; my: number; multi?: boolean; touch?: boolean } | null>(null);
  const trail = useRef<{ x: number; y: number; t: number }[]>([]);
  const suppress = useRef(false);
  const lastTap = useRef(0);
  const anim = useRef(0);
  const [zoomed, setZoomed] = useState(false);

  const clampT = (s: number, x: number, y: number) => {
    const el = ref.current;
    if (!el) return { s, x, y };
    const w = el.clientWidth;
    const h = el.clientHeight;
    s = Math.min(MAX, Math.max(MIN, s));
    // Море вокруг: любой край острова можно вытащить почти к середине экрана (и без зума)
    x = Math.min(w * 0.42, Math.max(w * 0.58 - w * s, x));
    y = Math.min(h * 0.42, Math.max(h * 0.58 - h * s, y));
    return { s, x, y };
  };

  const apply = useCallback((live: boolean) => {
    const el = inner.current;
    if (!el) return;
    const { s, x, y } = t.current;
    el.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${s})`;
    // Во время жеста — слой GPU; после — пусть браузер перерисует SVG чётко
    el.style.willChange = live ? 'transform' : 'auto';
    setZoomed(Math.abs(s - 1) > 0.02 || Math.abs(x) > 4 || Math.abs(y) > 4);
  }, []);

  const animateTo = useCallback(
    (s: number, x: number, y: number, ms = 280) => {
      cancelAnimationFrame(anim.current);
      const from = { ...t.current };
      const to = clampT(s, x, y);
      const t0 = performance.now();
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / ms);
        const e = 1 - Math.pow(1 - k, 3);
        t.current = { s: from.s + (to.s - from.s) * e, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
        apply(k < 1);
        if (k < 1) anim.current = requestAnimationFrame(step);
      };
      anim.current = requestAnimationFrame(step);
    },
    [apply],
  );

  const zoomAt = (cx: number, cy: number, s: number) => {
    const { s: s0, x, y } = t.current;
    const k = s / s0;
    return { s, x: cx - (cx - x) * k, y: cy - (cy - y) * k };
  };

  const local = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onPointerDown = (e: RPointerEvent) => {
    if (!enabled) return;
    cancelAnimationFrame(anim.current);
    // новый первый палец: забываем «потерянные» касания, иначе один палец считался бы щипком
    if (e.isPrimary) pts.current.clear();
    pts.current.set(e.pointerId, local(e));
    const p = [...pts.current.values()];
    if (p.length === 1) {
      g.current = { moved: false, sx: p[0].x, sy: p[0].y, d0: 0, s0: t.current.s, x0: t.current.x, y0: t.current.y, mx: 0, my: 0, touch: e.pointerType !== 'mouse' };
      suppress.current = false;
    } else if (p.length === 2) {
      const mx = (p[0].x + p[1].x) / 2;
      const my = (p[0].y + p[1].y) / 2;
      g.current = { moved: true, multi: true, sx: mx, sy: my, d0: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), s0: t.current.s, x0: t.current.x, y0: t.current.y, mx, my };
      suppress.current = true;
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!enabled || !pts.current.has(e.pointerId) || !g.current) return;
    pts.current.set(e.pointerId, local(e));
    const p = [...pts.current.values()];
    const st = g.current;
    if (p.length >= 2) {
      trail.current = [];
      const mx = (p[0].x + p[1].x) / 2;
      const my = (p[0].y + p[1].y) / 2;
      const d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
      const s = Math.min(MAX * 1.1, Math.max(MIN * 0.9, (st.s0 * d) / Math.max(1, st.d0)));
      const k = s / st.s0;
      t.current = { s, x: mx - (st.mx - st.x0) * k, y: my - (st.my - st.y0) * k };
      apply(true);
      return;
    }
    const dx = p[0].x - st.sx;
    const dy = p[0].y - st.sy;
    if (!st.moved && Math.hypot(dx, dy) < (st.touch ? TOUCH_SLOP : SLOP)) return;
    if (!st.moved) {
      st.moved = true;
      suppress.current = true;
      // карта сдвинулась на порог — продолжаем от пальца без прыжка
      st.sx = p[0].x;
      st.sy = p[0].y;
      trail.current = [];
      return;
    }
    const nx = st.x0 + dx;
    const ny = st.y0 + dy;
    const now = performance.now();
    trail.current = [...trail.current.filter((q) => now - q.t < 90), { x: nx, y: ny, t: now }];
    const c = clampT(t.current.s, nx, ny);
    // за краем карта тянется туго, а не упирается
    t.current = { s: c.s, x: c.x + (nx - c.x) * 0.25, y: c.y + (ny - c.y) * 0.25 };
    apply(true);
  };

  const end = (e: PointerEvent) => {
    if (!pts.current.has(e.pointerId)) return;
    pts.current.delete(e.pointerId);
    if (pts.current.size === 1) {
      // Остался один палец — продолжаем как перетаскивание от текущего места
      const [p] = [...pts.current.values()];
      g.current = { moved: true, multi: true, sx: p.x, sy: p.y, d0: 0, s0: t.current.s, x0: t.current.x, y0: t.current.y, mx: 0, my: 0 };
      return;
    }
    if (pts.current.size === 0) {
      const { s, x, y } = t.current;
      // Бросок: карта докатывается по инерции
      const q = trail.current;
      const a = q[0];
      const b = q[q.length - 1];
      const fresh = g.current?.moved && a && b && b.t > a.t && performance.now() - b.t < 60;
      const vx = fresh ? (b.x - a.x) / (b.t - a.t) : 0;
      const vy = fresh ? (b.y - a.y) / (b.t - a.t) : 0;
      trail.current = [];
      const c = clampT(s, x + vx * 160, y + vy * 160);
      if (c.s !== s || c.x !== x || c.y !== y) animateTo(c.s, c.x, c.y, Math.hypot(vx, vy) > 0.15 ? 520 : 280);
      else apply(false);
      // Двойной тап по пустому месту — приблизить/отдалить
      if (g.current && !g.current.moved) {
        const now = Date.now();
        const tgt = e.target as Element;
        const onTarget = !!tgt.closest?.('.vertex-target, .edge-target, .hex-target');
        if (!onTarget && now - lastTap.current < 300) {
          const l = local(e);
          const z = s > 1.3 ? { s: 1, x: 0, y: 0 } : zoomAt(l.x, l.y, 2);
          animateTo(z.s, z.x, z.y);
          lastTap.current = 0;
        } else lastTap.current = now;
      }
      g.current = null;
    }
  };

  // Движение и отпускание слушаем на окне: палец может уйти за карту, а Safari при смене цели шлёт лишний «выход»
  const live = useRef({ onPointerMove, end });
  live.current = { onPointerMove, end };
  useEffect(() => {
    if (!enabled) return;
    const move = (e: PointerEvent) => live.current.onPointerMove(e);
    const up = (e: PointerEvent) => live.current.end(e);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [enabled]);

  const onClickCapture = (e: React.MouseEvent) => {
    if (suppress.current) {
      e.stopPropagation();
      e.preventDefault();
      suppress.current = false;
    }
  };

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const l = local(e);
      const s = t.current.s * Math.exp(-e.deltaY * 0.0022);
      const z = zoomAt(l.x, l.y, Math.min(MAX, Math.max(MIN, s)));
      t.current = clampT(z.s, z.x, z.y);
      apply(false);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [enabled, apply]); // eslint-disable-line react-hooks/exhaustive-deps

  const reset = () => animateTo(1, 0, 0);

  /** Приблизить так, чтобы прямоугольник (в координатах обёртки при текущем зуме) занял экран. */
  const fitTo = (r: { left: number; top: number; right: number; bottom: number }, maxScale = 2, free?: { top: number; bottom: number }) => {
    const el = ref.current;
    if (!el) return;
    const { s, x, y } = t.current;
    // в «нулевые» координаты (без текущего зума)
    const x0 = (r.left - x) / s;
    const y0 = (r.top - y) / s;
    const x1 = (r.right - x) / s;
    const y1 = (r.bottom - y) / s;
    const w = el.clientWidth;
    const h = el.clientHeight;
    const pad = 70;
    // Часть карты закрыта панелями — вписываем в свободную полосу (можно и чуть отдалить)
    if (free && free.bottom - free.top > 120) {
      const fh = free.bottom - free.top;
      const k = Math.max(0.7, Math.min(maxScale, (w - pad) / Math.max(1, x1 - x0), (fh - 24) / Math.max(1, y1 - y0)));
      return animateTo(k, w / 2 - ((x0 + x1) / 2) * k, (free.top + free.bottom) / 2 - ((y0 + y1) / 2) * k);
    }
    const k = Math.max(1, Math.min(maxScale, (w - pad) / Math.max(1, x1 - x0), (h * 0.55) / Math.max(1, y1 - y0)));
    if (k < 1.15) return animateTo(1, 0, 0);
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    animateTo(k, w / 2 - cx * k, h * 0.45 - cy * k);
  };

  return {
    ref,
    inner,
    zoomed,
    reset,
    fitTo,
    handlers: enabled
      ? { onPointerDown, onClickCapture }
      : {},
  };
}
