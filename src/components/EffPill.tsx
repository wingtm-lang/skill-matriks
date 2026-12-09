import React from 'react';
import { EFF_BADGE, efficiencyPoints } from '../utils/styleHistory';

/** Pil efisiensi berwarna menurut batas poin (0 / 1-60 / 61-89 / 90+). */
export const EffPill: React.FC<{ rate: number; title?: string }> = ({ rate, title }) => {
  const p = efficiencyPoints(rate);
  return (
    <span
      title={title}
      className={`inline-block min-w-[58px] text-center px-2 py-0.5 rounded-full border text-[11px] font-bold tabular-nums ${EFF_BADGE[p]}`}
    >
      {rate > 0 ? `${rate.toFixed(1)}%` : '-'}
    </span>
  );
};
