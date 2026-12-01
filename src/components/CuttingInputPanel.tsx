import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Loader2, Search, Upload, X } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { AVAILABLE_YEARS } from '../utils/ieCalculations';
import {
  CUTTING_PROCESSES,
  CuttingLookupData,
  CuttingRow,
  isoToDisplay,
  lookupCuttingOperator,
  monthKey,
  saveCuttingScores,
} from '../utils/cuttingService';
import { downloadCuttingTemplate, ParsedImport, parseCuttingImport } from '../utils/cuttingImport';
import { useCuttingText } from '../i18n/cuttingText';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

interface CuttingInputPanelProps {
  allRows: CuttingRow[]; // seluruh riwayat dalam cakupan user (untuk template)
  allowedFactories: string[]; // admin: 4 factory; editor: 1 factory miliknya
  defaultFactory: string;
  defaultMonth: number;
  defaultYear: number;
  onSaved: () => void;
}

type LookupState =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'ok'; data: CuttingLookupData }
  | { state: 'error'; message: string };

interface Notice {
  type: 'success' | 'error';
  text: string;
  errors?: string[];
}

interface ConfirmState {
  message: string;
  duplicates: { nik: string; name: string; rowNumber: number }[];
  rows: { nik: string; scores: number[] }[];
}

const EMPTY_SCORES = (): number[] => CUTTING_PROCESSES.map(() => 0);

export const CuttingInputPanel: React.FC<CuttingInputPanelProps> = ({
  allRows,
  allowedFactories,
  defaultFactory,
  defaultMonth,
  defaultYear,
  onSaved,
}) => {
  const { getMonthName } = useLanguage();
  const tx = useCuttingText();

  const [mode, setMode] = useState<'form' | 'import'>('form');
  const [factory, setFactory] = useState<string>(
    allowedFactories.includes(defaultFactory) ? defaultFactory : allowedFactories[0] || 'Factory 1'
  );
  const [month, setMonth] = useState<number>(defaultMonth);
  const [year, setYear] = useState<number>(defaultYear);

  // form
  const [nikInput, setNikInput] = useState('');
  const [lookup, setLookup] = useState<LookupState>({ state: 'idle' });
  const [scores, setScores] = useState<number[]>(EMPTY_SCORES());

  // import
  const [parsed, setParsed] = useState<ParsedImport | null>(null);
  const [fileName, setFileName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [fileInputKey, setFileInputKey] = useState(0);

  // umum
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  // Halaman di belakang dialog konfirmasi tidak bisa di-scroll
  useBodyScrollLock(Boolean(confirm));

  const key = monthKey(month, year);
  const monthLabel = `${getMonthName(month).slice(0, 3)} ${year}`;
  const factoryLocked = allowedFactories.length <= 1;
  const allScored = scores.every((s) => s >= 1 && s <= 4);

  const total = useMemo(() => scores.reduce((a, b) => a + b, 0), [scores]);

  const doSave = async (rows: { nik: string; scores: number[] }[], overwrite: boolean) => {
    setSaving(true);
    setNotice(null);
    const res = await saveCuttingScores({ factory, month: key, rows, overwrite }, tx);
    setSaving(false);

    if (res.status === 'confirm_overwrite') {
      setConfirm({ message: res.message, duplicates: res.duplicates, rows });
      return;
    }
    if (res.status === 'success') {
      setConfirm(null);
      setNotice({ type: 'success', text: res.message });
      setNikInput('');
      setLookup({ state: 'idle' });
      setScores(EMPTY_SCORES());
      setParsed(null);
      setFileName('');
      setFileInputKey((k) => k + 1);
      onSaved();
      return;
    }
    setConfirm(null);
    setNotice({ type: 'error', text: res.message, errors: res.errors });
  };

  const handleLookup = async () => {
    setLookup({ state: 'loading' });
    const res = await lookupCuttingOperator(nikInput, tx);
    if ('message' in res) {
      setLookup({ state: 'error', message: res.message });
    } else if (res.data.isResigned) {
      setLookup({ state: 'error', message: tx.resignedBlocked(res.data.name, isoToDisplay(res.data.resignISO)) });
    } else {
      setLookup({ state: 'ok', data: res.data });
    }
  };

  const handleSubmitForm = () => {
    if (lookup.state !== 'ok' || !allScored) return;
    doSave([{ nik: lookup.data.nik, scores }], false);
  };

  const handleDownloadTemplate = async () => {
    try {
      await downloadCuttingTemplate(factory, monthLabel, key, allRows, tx);
    } catch (e: any) {
      setNotice({ type: 'error', text: tx.templateFailed(String(e?.message || e)) });
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setNotice(null);
    setParsing(true);
    setFileName(file.name);
    setParsed(await parseCuttingImport(file, tx));
    setParsing(false);
  };

  const canImport = parsed && parsed.errors.length === 0 && parsed.rows.length > 0;

  const selectCls =
    'bg-[#F8FAFA] text-xs font-bold text-[#183935] px-2.5 py-2 rounded-xl border border-[#D0E0E0] cursor-pointer disabled:opacity-60 disabled:cursor-default';

  return (
    <div className="space-y-4">
      {/* Pengaturan umum: factory + bulan */}
      <div className="bg-white border border-[#D8E5E5] rounded-2xl p-4 flex flex-wrap items-end gap-3">
        <label className="space-y-1">
          <span className="block text-[11px] font-bold text-[#405858]">{tx.factoryLabel}</span>
          <select value={factory} onChange={(e) => setFactory(e.target.value)} disabled={factoryLocked} className={selectCls}>
            {allowedFactories.map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-[11px] font-bold text-[#405858]">{tx.monthLabel}</span>
          <div className="flex gap-1.5">
            <select value={month} onChange={(e) => setMonth(parseInt(e.target.value, 10))} className={selectCls}>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>{getMonthName(m)}</option>
              ))}
            </select>
            <select value={year} onChange={(e) => setYear(parseInt(e.target.value, 10))} className={selectCls}>
              {AVAILABLE_YEARS.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>
        </label>

        <div className="ml-auto flex items-center bg-[#EAF5F5] rounded-xl p-0.5 border border-[#D8E5E5]">
          {(['form', 'import'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => { setMode(m); setNotice(null); }}
              className={`px-3 py-1.5 text-xs font-bold rounded-[10px] cursor-pointer transition-all ${
                mode === m ? 'bg-[#214E49] text-white shadow-xs' : 'text-[#405858] hover:text-[#102A2A]'
              }`}
            >
              {m === 'form' ? tx.modeForm : tx.modeImport}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div
          className={`p-3 rounded-2xl border text-xs flex gap-2 ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
          role="status"
        >
          {notice.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" aria-hidden="true" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" aria-hidden="true" />
          )}
          <div className="min-w-0">
            <p className="font-bold">{notice.text}</p>
            {notice.errors && notice.errors.length > 0 && (
              <ul className="mt-1.5 list-disc pl-4 space-y-0.5 max-h-48 overflow-y-auto">
                {notice.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* ---------- FORM ---------- */}
      {mode === 'form' && (
        <div className="bg-white border border-[#D8E5E5] rounded-2xl p-4 space-y-4">
          <div className="space-y-1">
            <label htmlFor="cutting-nik" className="text-[11px] font-bold text-[#405858]">{tx.nikLabel}</label>
            <div className="flex gap-2">
              <input
                id="cutting-nik"
                value={nikInput}
                onChange={(e) => { setNikInput(e.target.value); setLookup({ state: 'idle' }); }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (nikInput.trim()) handleLookup(); } }}
                placeholder={tx.nikPlaceholder}
                className="flex-1 min-w-0 bg-[#F8FAFA] text-sm px-3 py-2 rounded-xl border border-[#D0E0E0] font-mono"
              />
              <button
                type="button"
                onClick={handleLookup}
                disabled={!nikInput.trim() || lookup.state === 'loading'}
                className="px-4 py-2 text-xs font-bold text-white bg-[#214E49] hover:bg-[#163F3B] rounded-xl cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
              >
                {lookup.state === 'loading' ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <Search className="w-3.5 h-3.5" aria-hidden="true" />}
                {tx.checkNik}
              </button>
            </div>
            {lookup.state === 'ok' && (
              <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 mt-1.5">
                <span className="font-bold">{lookup.data.name}</span> · {tx.joinDate} {isoToDisplay(lookup.data.dojISO)}
              </p>
            )}
            {lookup.state === 'error' && (
              <p className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2 mt-1.5">{lookup.message}</p>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#405858]">{tx.scoreHeading}</span>
              <span className="text-xs font-bold text-[#214E49] tabular-nums">{tx.totalLabel}: {allScored ? total : '-'}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5">
              {CUTTING_PROCESSES.map((p, i) => (
                <div key={p.key} className="flex items-center justify-between gap-2 py-1 border-b border-[#EEF3F3]">
                  <span className="text-xs font-semibold text-[#183935]">{p.label}</span>
                  <div className="flex gap-1" role="group" aria-label={p.label}>
                    {[1, 2, 3, 4].map((v) => (
                      <button
                        key={v}
                        type="button"
                        aria-pressed={scores[i] === v}
                        onClick={() => setScores((prev) => prev.map((s, k) => (k === i ? v : s)))}
                        className={`w-8 h-8 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                          scores[i] === v
                            ? 'bg-[#214E49] text-white border-[#214E49]'
                            : 'bg-white text-[#405858] border-[#D0E0E0] hover:bg-[#EAF5F5]'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#E0E8E8]">
            <p className="text-[11px] text-[#708888]">
              {tx.formFooter(factory, monthLabel)}
            </p>
            <button
              type="button"
              onClick={handleSubmitForm}
              disabled={saving || lookup.state !== 'ok' || !allScored}
              className="px-5 py-2 text-xs font-bold text-white bg-[#2AAFA3] hover:bg-[#22998F] rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 disabled:opacity-50 shrink-0"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              {tx.saveAssessment}
            </button>
          </div>
        </div>
      )}

      {/* ---------- IMPORT ---------- */}
      {mode === 'import' && (
        <div className="bg-white border border-[#D8E5E5] rounded-2xl p-4 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="px-4 py-2 text-xs font-bold text-[#214E49] bg-[#EAF5F5] hover:bg-[#D4E8E8] border border-[#D8E5E5] rounded-xl cursor-pointer flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              {tx.downloadTemplate(factory)}
            </button>
            <p className="text-[11px] text-[#708888] flex-1 min-w-[220px]">
              {tx.templateHint(factory)}
            </p>
          </div>

          <label
            key={fileInputKey}
            className="flex flex-col items-center justify-center gap-1.5 border-2 border-dashed border-[#C5D8D8] hover:border-[#2AAFA3] rounded-2xl py-6 cursor-pointer text-[#405858]"
          >
            <Upload className="w-5 h-5 text-[#2AAFA3]" aria-hidden="true" />
            <span className="text-xs font-bold">{fileName || tx.chooseFile}</span>
            <input
              type="file"
              accept=".xlsx"
              className="sr-only"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
          </label>

          {parsing && (
            <p className="text-xs text-[#405858] flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> {tx.reading}
            </p>
          )}

          {parsed && !parsing && (
            <div className="space-y-2">
              {parsed.errors.length > 0 ? (
                <div className="p-3 rounded-2xl border bg-rose-50 border-rose-200 text-rose-900 text-xs">
                  <p className="font-bold">{tx.rejected(parsed.errors.length)}</p>
                  <ul className="mt-1.5 list-disc pl-4 space-y-0.5 max-h-56 overflow-y-auto">
                    {parsed.errors.slice(0, 100).map((e, i) => (
                      <li key={i}>{e}</li>
                    ))}
                  </ul>
                  {parsed.errors.length > 100 && <p className="mt-1">{tx.moreErrors(parsed.errors.length - 100)}</p>}
                </div>
              ) : (
                <div className="p-3 rounded-2xl border bg-emerald-50 border-emerald-200 text-emerald-900 text-xs flex items-start gap-2">
                  <FileSpreadsheet className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-bold">{tx.ready(parsed.rows.length, factory, monthLabel)}</p>
                    {parsed.skippedBlank > 0 && (
                      <p className="mt-0.5">{tx.skipped(parsed.skippedBlank)}</p>
                    )}
                    <p className="mt-0.5 text-emerald-800/80">{tx.serverValidates}</p>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end pt-3 border-t border-[#E0E8E8]">
            <button
              type="button"
              onClick={() => parsed && doSave(parsed.rows.map((r) => ({ nik: r.nik, scores: r.scores })), false)}
              disabled={saving || !canImport}
              className="px-5 py-2 text-xs font-bold text-white bg-[#2AAFA3] hover:bg-[#22998F] rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              {tx.saveImport}
            </button>
          </div>
        </div>
      )}

      {/* ---------- KONFIRMASI TIMPA ---------- */}
      {confirm && createPortal(
        <div className="fixed inset-0 z-[90] flex items-center justify-center p-3 bg-[#102A2A]/50 backdrop-blur-xs overflow-hidden" role="dialog" aria-modal="true" aria-labelledby="cutting-confirm-title">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <h3 id="cutting-confirm-title" className="text-sm font-bold text-[#102A2A]">{tx.confirmTitle}</h3>
              <button type="button" onClick={() => setConfirm(null)} aria-label={tx.close} className="text-[#708888] hover:text-[#102A2A] cursor-pointer">
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <p className="text-xs text-[#405858]">
              {tx.confirmBody(confirm.duplicates.length, confirm.rows.length, monthLabel)}
            </p>
            <ul className="text-xs text-[#183935] bg-[#F8FAFA] border border-[#E0E8E8] rounded-xl p-2.5 max-h-40 overflow-y-auto space-y-0.5">
              {confirm.duplicates.map((d) => (
                <li key={d.nik}>
                  <span className="font-mono">{d.nik}</span> · {d.name}
                </li>
              ))}
            </ul>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setConfirm(null)} className="px-4 py-2 text-xs font-bold text-[#607878] hover:bg-[#F0F5F5] rounded-xl cursor-pointer">
                {tx.cancel}
              </button>
              <button
                type="button"
                onClick={() => doSave(confirm.rows, true)}
                disabled={saving}
                className="px-4 py-2 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-xl cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                {tx.confirmYes}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
