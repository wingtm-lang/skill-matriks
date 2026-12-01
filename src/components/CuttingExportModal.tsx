import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileSpreadsheet, Loader2, X } from 'lucide-react';
import { useCuttingText } from '../i18n/cuttingText';
import { formatFactoryForSheet, normalizeFactoryName } from '../utils/ieCalculations';
import { CUTTING_FACTORY_OPTIONS, CuttingRow } from '../utils/cuttingService';
import { downloadCuttingXlsx } from '../utils/cuttingExport';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

interface CuttingExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  rows: CuttingRow[]; // seluruh riwayat dalam cakupan user (operator resign sudah disaring server)
  period: string; // "yyyy-MM"
  periodLabel: string; // contoh "Juni 2026"
  lockedFactory: string | null; // factory terkunci milik user (null = boleh pilih)
  defaultFactory: string; // factory yang sedang dipilih di header
}

const isAllName = (v?: string | null) => !v || /^all(\s*factory|\s*factories)?$/i.test(String(v).trim());

export const CuttingExportModal: React.FC<CuttingExportModalProps> = ({
  isOpen,
  onClose,
  rows,
  period,
  periodLabel,
  lockedFactory,
  defaultFactory,
}) => {
  const tx = useCuttingText();

  const [scope, setScope] = useState<'month' | 'all'>('month');
  const [factory, setFactory] = useState<string>(lockedFactory || defaultFactory);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [includeDoj, setIncludeDoj] = useState(true);
  const [includeSummary, setIncludeSummary] = useState(true);

  // Halaman di belakang jendela tidak bisa di-scroll selama jendela terbuka
  useBodyScrollLock(isOpen);

  // setiap dibuka, factory kembali mengikuti pilihan di header
  useEffect(() => {
    if (isOpen) {
      setScope('month');
      setError(null);
      setFactory(lockedFactory || defaultFactory);
    }
  }, [isOpen, lockedFactory, defaultFactory]);

  const factoryOptions = lockedFactory ? [lockedFactory] : ['All Factory', ...CUTTING_FACTORY_OPTIONS];
  const factoryCode = isAllName(factory) ? null : formatFactoryForSheet(normalizeFactoryName(factory));

  const exportRows = useMemo(
    () =>
      rows
        .filter((r) => (scope === 'all' || r.month === period) && (!factoryCode || r.factory === factoryCode))
        .sort((a, b) => {
          if (a.month !== b.month) return a.month < b.month ? -1 : 1;
          if (a.factory !== b.factory) return a.factory < b.factory ? -1 : 1;
          return a.name.localeCompare(b.name);
        }),
    [rows, scope, period, factoryCode]
  );

  const operatorCount = useMemo(() => new Set(exportRows.map((r) => r.nik)).size, [exportRows]);

  if (!isOpen) return null;

  const handleDownload = async () => {
    if (exportRows.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const factoryPart = factoryCode ? `Factory_${factoryCode}` : 'All_Factory';
      const periodPart = scope === 'all' ? 'All_History' : period;
      await downloadCuttingXlsx(
        exportRows,
        { includeDoj, includeSummary },
        tx,
        `Cutting_Skill_Matrix_${factoryPart}_${periodPart}.xlsx`
      );
      onClose();
    } catch (e: any) {
      setError(tx.exportFailed(String(e?.message || e)));
    } finally {
      setBusy(false);
    }
  };

  const optionBtn = (active: boolean) =>
    `px-3 py-2 rounded-xl border text-xs font-bold text-left cursor-pointer transition-all ${
      active ? 'border-[#2AAFA3] bg-teal-50 text-[#183935]' : 'border-[#E0E8E8] text-[#607878] hover:bg-[#F8FAFA]'
    }`;

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-3 bg-[#102A2A]/50 backdrop-blur-xs overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cutting-export-title"
    >
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[calc(100dvh-1.5rem)] flex flex-col overflow-hidden border border-[#E0E8E8]">
        {/* Header */}
        <div className="bg-[#183935] text-white p-4 shrink-0 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-[10px] bg-white/10 border border-white/20 flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5 text-[#F4C430]" aria-hidden="true" />
            </div>
            <div>
              <h3 id="cutting-export-title" className="text-sm font-bold leading-tight">{tx.exportTitle}</h3>
              <p className="text-[11px] text-[#A3C8C4]">{tx.exportSubtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tx.close}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Isi */}
        <div className="p-4 space-y-3.5 overflow-y-auto min-h-0">
          {/* Cakupan periode */}
          <div className="space-y-1.5">
            <span className="text-xs font-bold text-[#405858]">{tx.exportScope}</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="group" aria-label={tx.exportScope}>
              <button type="button" aria-pressed={scope === 'month'} onClick={() => setScope('month')} className={optionBtn(scope === 'month')}>
                {tx.exportScopeMonth(periodLabel)}
              </button>
              <button type="button" aria-pressed={scope === 'all'} onClick={() => setScope('all')} className={optionBtn(scope === 'all')}>
                {tx.exportScopeAll}
              </button>
            </div>
          </div>

          {/* Factory */}
          <label className="block space-y-1.5">
            <span className="text-xs font-bold text-[#405858]">{tx.factoryLabel}</span>
            <select
              value={factory}
              onChange={(e) => setFactory(e.target.value)}
              disabled={factoryOptions.length <= 1}
              className="w-full bg-[#F8FAFA] text-xs font-bold text-[#183935] px-3 py-2 rounded-xl border border-[#D0E0E0] cursor-pointer disabled:opacity-60 disabled:cursor-default"
            >
              {factoryOptions.map((f) => (
                <option key={f} value={f}>{isAllName(f) ? tx.allFactories : f}</option>
              ))}
            </select>
          </label>

          {/* Kolom tambahan */}
          <fieldset className="space-y-1.5">
            <legend className="text-xs font-bold text-[#405858] mb-1.5">{tx.exportColumns}</legend>
            <label className="flex items-center gap-2 text-xs text-[#183935] cursor-pointer">
              <input type="checkbox" checked={includeDoj} onChange={(e) => setIncludeDoj(e.target.checked)} className="w-4 h-4 accent-[#214E49]" />
              {tx.exportIncludeDoj}
            </label>
            <label className="flex items-center gap-2 text-xs text-[#183935] cursor-pointer">
              <input type="checkbox" checked={includeSummary} onChange={(e) => setIncludeSummary(e.target.checked)} className="w-4 h-4 accent-[#214E49]" />
              {tx.exportIncludeSummary}
            </label>
          </fieldset>

          {/* Pratinjau jumlah */}
          <p
            className={`text-xs rounded-xl px-3 py-2 border ${
              exportRows.length > 0
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
            role="status"
          >
            {exportRows.length > 0 ? tx.exportPreview(exportRows.length, operatorCount) : tx.exportNoData}
          </p>
          {error && (
            <p className="text-xs rounded-xl px-3 py-2 border bg-rose-50 border-rose-200 text-rose-900" role="alert">{error}</p>
          )}
        </div>

        {/* Tombol */}
        <div className="p-4 pt-3 shrink-0 border-t border-[#E0E8E8] flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-bold text-[#607878] hover:bg-[#F0F5F5] rounded-xl cursor-pointer">
            {tx.cancel}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={exportRows.length === 0 || busy}
            className="px-5 py-2 text-xs font-bold text-white bg-[#214E49] hover:bg-[#163F3B] rounded-xl shadow-xs cursor-pointer flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-default"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <Download className="w-3.5 h-3.5" aria-hidden="true" />}
            {tx.exportDownload}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
