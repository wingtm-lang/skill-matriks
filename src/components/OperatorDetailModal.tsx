import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, X } from 'lucide-react';
import { useStyleHistoryText } from '../i18n/styleHistoryText';
import { Operator } from '../types';
import {
  calculateWorkTimeMonths,
  getGradeFromTotalPoints,
  getOperatorMultiSkillCount,
  getOperatorTotalPoints,
} from '../utils/ieCalculations';
import { CurrentOpSnapshot } from '../utils/currentOperation';
import { MAX_OPERATOR_SCORE } from '../utils/maxOperatorScore';
import { StyleHistoryData, fetchStyleHistoryCached, operatorHistoryRows } from '../utils/styleHistory';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';
import { OperatorHistoryTable } from './OperatorHistoryTable';

interface OperatorDetailModalProps {
  operator: Operator | null; // null = jendela tertutup
  factoryName: string; // mis. "Factory 1"
  lineName: string; // mis. "Line 3"
  currentOp?: CurrentOpSnapshot; // snapshot Current Operation (record terakhir di bulan terpilih)
  onClose: () => void;
}

const MACHINE_FIELDS: { label: string; key: keyof Operator }[] = [
  { label: 'Lockstitch', key: 'lockstitch' },
  { label: 'Overlock', key: 'overlock' },
  { label: 'Flatseam', key: 'flatseam' },
  { label: 'Special', key: 'special' },
  { label: 'Automate', key: 'automate' },
  { label: 'Button Hole', key: 'buttonHole' },
  { label: 'Button Set', key: 'buttonSet' },
];

/** Detail operator: grade, skill, masa kerja, poin per mesin, Current Operation, dan riwayat style di line ini. */
export const OperatorDetailModal: React.FC<OperatorDetailModalProps> = ({ operator, factoryName, lineName, currentOp, onClose }) => {
  const tx = useStyleHistoryText();
  const open = operator !== null;
  useBodyScrollLock(open);

  const [data, setData] = useState<StyleHistoryData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!operator) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchStyleHistoryCached(factoryName, lineName, tx)
      .then((d) => { if (!cancelled) setData(d); })
      .catch((e: any) => { if (!cancelled) { setData(null); setError(e?.message || tx.errLoad); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [operator?.nik, operator?.id, factoryName, lineName, tx]);

  const nik = operator ? String(operator.nik || operator.id).trim() : '';
  const rows = useMemo(() => operatorHistoryRows(data, nik), [data, nik]);

  if (!operator) return null;

  const total = getOperatorTotalPoints(operator);
  const grade = getGradeFromTotalPoints(total, total <= 0 || operator.status?.toUpperCase() === 'HELPER');
  const tenure = Number(operator.workTimeMonths) > 0 ? Number(operator.workTimeMonths) : calculateWorkTimeMonths(operator.doj) || 0;
  const machines = MACHINE_FIELDS.map((m) => ({ label: m.label, pts: Math.round(Number(operator[m.key]) || 0) })).filter((m) => m.pts > 0);

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-3 bg-[#102A2A]/50 backdrop-blur-xs overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="op-detail-title"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[calc(100dvh-1.5rem)] flex flex-col overflow-hidden border border-[#E0E8E8]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#183935] text-white p-4 shrink-0 flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-[#A3C8C4] font-bold">{tx.opDetail}</p>
            <h3 id="op-detail-title" className="text-base font-bold leading-tight">{operator.name}</h3>
            <p className="text-[11px] font-mono text-[#A3C8C4]">NIK: {nik} · {factoryName} • {lineName}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={tx.close} className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto min-h-0">
          {/* ringkasan */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="bg-[#F8FAFA] border border-[#E0E8E8] rounded-xl p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#708888]">{tx.opGradePoints}</p>
              <span className={`inline-block mt-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${grade.cssBadge}`}>{grade.label}</span>
              <p className="text-[10px] font-mono text-[#788888] mt-0.5">{tx.opTotalOf(total, MAX_OPERATOR_SCORE)}</p>
            </div>
            <div className="bg-[#F8FAFA] border border-[#E0E8E8] rounded-xl p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#708888]">{tx.opSkills}</p>
              <p className="text-xl font-bold text-[#102A2A] tabular-nums mt-0.5">{getOperatorMultiSkillCount(operator)}</p>
            </div>
            <div className="bg-[#F8FAFA] border border-[#E0E8E8] rounded-xl p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#708888]">{tx.opTenure}</p>
              <p className="text-xl font-bold text-[#1E5FA8] tabular-nums mt-0.5">{tx.opMonths(tenure)}</p>
            </div>
          </div>

          {/* poin per mesin */}
          <div>
            <h4 className="text-xs font-bold text-[#102A2A] mb-1.5">{tx.opMachines}</h4>
            {machines.length === 0 ? (
              <p className="text-[11px] text-[#788888]">{tx.opNoMachines}</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {machines.map((m) => (
                  <span key={m.label} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EAF5F5] border border-[#D8E5E5] text-[11px] font-bold text-[#183935]">
                    {m.label}
                    <span className="font-mono bg-[#214E49] text-white px-1.5 rounded-md">{m.pts}</span>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* current operation */}
          {currentOp && currentOp.process && currentOp.process !== '-' && (
            <div>
              <h4 className="text-xs font-bold text-[#102A2A] mb-1.5">{tx.opCurrentOp}</h4>
              <p className="text-xs text-[#183935] bg-[#F8FAFA] border border-[#E0E8E8] rounded-xl px-3 py-2">
                <span className="font-semibold">{currentOp.process}</span>
                {currentOp.date && <span className="text-[#788888]"> · {tx.opCurrentDate(currentOp.date)}</span>}
              </p>
            </div>
          )}

          {/* riwayat style */}
          <div>
            <h4 className="text-xs font-bold text-[#102A2A] mb-1.5">{tx.opHistory}</h4>
            {loading ? (
              <p className="py-6 text-center text-xs text-[#788888] flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> {tx.opHistoryLoading}
              </p>
            ) : error ? (
              <p className="text-xs text-rose-900 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{error}</p>
            ) : rows.length === 0 ? (
              <p className="text-[11px] text-[#788888] bg-[#F8FAFA] border border-[#E0E8E8] rounded-xl px-3 py-2">{tx.opNoHistory}</p>
            ) : (
              <OperatorHistoryTable rows={rows} />
            )}
          </div>
        </div>

        <div className="p-3 shrink-0 border-t border-[#E0E8E8] flex justify-end">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-bold text-white bg-[#214E49] hover:bg-[#163F3B] rounded-xl cursor-pointer">
            {tx.close}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
