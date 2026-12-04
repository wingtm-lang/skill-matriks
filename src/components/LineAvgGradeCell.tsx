import React, { useMemo } from 'react';
import { Operator } from '../types';
import { calcLineAverageGradePoints } from '../utils/lineGradeAverage';

interface LineAvgGradeCellProps {
  operators: Operator[]; // operator pada satu line (sudah difilter factory, line, dan periode)
}

/**
 * Isi sel kolom "Avg Grade Point" di tabel Operator Breakdown per Line:
 * angka rata-rata poin + pil grade rata-rata. Taruh di dalam <td>.
 */
export const LineAvgGradeCell: React.FC<LineAvgGradeCellProps> = ({ operators }) => {
  const r = useMemo(() => calcLineAverageGradePoints(operators), [operators]);

  if (r.operatorCount === 0) return <span className="text-[#98A8A8]">-</span>;

  return (
    <div className="inline-flex items-center gap-1.5" title={`${r.average.toFixed(2)} · ${r.operatorCount}`}>
      <span className="font-bold tabular-nums text-[#102A2A]">{r.average.toFixed(1)}</span>
      <span className={`inline-flex items-center justify-center min-w-[22px] px-1.5 py-0.5 rounded-md text-[10px] font-bold ${r.cssBadge}`}>
        {r.gradeLetter}
      </span>
    </div>
  );
};
