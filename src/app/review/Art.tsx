// Картинки разбора: фишки чисел как на поле, гексы итогов, медали и анимированные иллюстрации советов.

import type { CSSProperties } from 'react';
import { eraIcon, eraThumb } from '../era';
import type { ReviewGameRow, TipCode } from '../../review/types';

const PIPS: Record<number, number> = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };
const SHIP = `${import.meta.env.BASE_URL}eras/ship.webp`;

export function NumToken({ n, size = 44, style }: { n: number; size?: number; style?: CSSProperties }) {
  return (
    <span className={`rv-tok ${n === 6 || n === 8 ? 'hot' : ''}`} style={{ width: size, height: size, fontSize: size * 0.4, ...style }}>
      {n}
      <i>{'•'.repeat(PIPS[n] ?? 0)}</i>
    </span>
  );
}

/** Ряд гексов: золотой — победа. Старые слева. */
export function HexStrip({ rows, size = 20, animate }: { rows: Pick<ReviewGameRow, 'won' | 'id'>[]; size?: number; animate?: boolean }) {
  return (
    <span className={`rv-strip ${animate ? 'pop' : ''}`}>
      {rows.map((r, i) => (
        <i key={r.id} className={r.won ? 'w' : ''} style={{ width: size, height: size * 1.14, animationDelay: `${Math.min(i * 40, 1400)}ms` }} />
      ))}
    </span>
  );
}

/** Очки гексами: мои закрашены, недостающие до победителя — красные. */
export function PointsHex({ vp, top, won }: { vp: number; top: number; won: boolean }) {
  return (
    <span className={`rv-pts ${won ? 'won' : ''}`} aria-hidden>
      {Array.from({ length: Math.max(10, top) }, (_, i) => (
        <i key={i} className={i < vp ? 'me' : i < top ? 'gap' : ''} />
      ))}
    </span>
  );
}

export function Medal({ place }: { place: number }) {
  return <span className={`rv-medal m${Math.min(place, 4)}`}>{place}</span>;
}

export function EraPic({ era, place, size = 60 }: { era: string; place?: number; size?: number }) {
  return (
    <span className="rv-era" style={{ width: size, height: size }}>
      <img src={eraThumb(era)} alt="" loading="lazy" />
      {place !== undefined && <Medal place={place} />}
    </span>
  );
}

const res = (era: string, r: string) => eraIcon(era, `res-${r}`);

/** Иллюстрация совета: одна понятная картинка с короткой анимацией. */
export function TipArt({ code, era, numbers }: { code: TipCode; era: string; numbers?: number[] }) {
  switch (code) {
    case 'start': {
      const mine = (numbers?.length ? numbers : [4, 11, 3]).filter((n) => n !== 6 && n !== 8).slice(0, 3);
      const show = mine.length >= 2 ? mine : [4, 11, 3];
      return (
        <div className="rv-art rv-art-start">
          <div className="row was">
            {show.map((n, i) => (
              <NumToken key={i} n={n} style={{ animationDelay: `${i * 90}ms` }} />
            ))}
          </div>
          <span className="arrow" aria-hidden>
            ↓
          </span>
          <div className="row now">
            {[6, 8, 5].map((n, i) => (
              <NumToken key={i} n={n} size={54} style={{ animationDelay: `${600 + i * 120}ms` }} />
            ))}
          </div>
        </div>
      );
    }
    case 'city':
      return (
        <div className="rv-art rv-art-recipe">
          {['ore', 'ore', 'ore', 'wheat', 'wheat'].map((r, i) => (
            <img key={i} src={res(era, r)} alt="" style={{ animationDelay: `${i * 110}ms` }} />
          ))}
          <span className="eq">=</span>
          <CityPiece />
        </div>
      );
    case 'roads':
      return (
        <div className="rv-art rv-art-roads">
          <span className="road" style={{ animationDelay: '0ms' }} />
          <span className="road" style={{ animationDelay: '220ms' }} />
          <HousePiece />
        </div>
      );
    case 'trade':
      return (
        <div className="rv-art rv-art-trade">
          <img className="ship" src={SHIP} alt="" />
          <div className="swap">
            <img src={res(era, 'sheep')} alt="" />
            <img src={res(era, 'sheep')} alt="" />
            <span className="eq">→</span>
            <img src={res(era, 'ore')} alt="" />
          </div>
        </div>
      );
    case 'discard':
      return (
        <div className="rv-art rv-art-cards">
          {Array.from({ length: 8 }, (_, i) => (
            <span key={i} style={{ ['--i' as string]: i - 3.5, animationDelay: `${i * 70}ms` }} />
          ))}
          <b>7</b>
        </div>
      );
    case 'robber':
      return (
        <div className="rv-art rv-art-one">
          <img src={eraIcon(era, 'robber')} alt="" />
        </div>
      );
    case 'army':
      return (
        <div className="rv-art rv-art-one">
          <img src={eraIcon(era, 'dev-knight')} alt="" />
        </div>
      );
    default:
      return (
        <div className="rv-art rv-art-one">
          <img src={eraIcon(era, 'emblem')} alt="" />
        </div>
      );
  }
}

export function CityPiece({ size = 54 }: { size?: number }) {
  return (
    <svg className="rv-piece" width={size} height={size} viewBox="0 0 42 42" aria-hidden>
      <path d="M5 37V20l9-8 9 8v3h14v14z" fill="#d94841" stroke="#f6f3ec" strokeWidth="2" strokeLinejoin="round" />
      <rect x="11" y="26" width="6" height="11" fill="#7a1f1a" />
    </svg>
  );
}

export function HousePiece({ size = 50 }: { size?: number }) {
  return (
    <svg className="rv-piece" width={size} height={size} viewBox="0 0 42 42" aria-hidden>
      <path d="M8 37V19L21 8l13 11v18z" fill="#d94841" stroke="#f6f3ec" strokeWidth="2" strokeLinejoin="round" />
      <rect x="18" y="26" width="6" height="11" fill="#7a1f1a" />
    </svg>
  );
}
