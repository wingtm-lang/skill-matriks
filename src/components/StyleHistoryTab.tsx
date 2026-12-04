import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpDown, ChevronDown, ChevronRight, Download, Loader2, RefreshCw, Search, Shirt, X } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { useStyleHistoryText } from '../i18n/styleHistoryText';
import { Operator } from '../types';
import {
  getGradeFromTotalPoints,
  getOperatorMultiSkillCount,
  getOperatorTotalPoints,
  normalizeFactoryName,
  normalizeLineName,
} from '../utils/ieCalculations';
import {
  EFF_BADGE,
  StyleHistoryData,
  StyleHistoryItem,
  StyleHistoryStyle,
  efficiencyPoints,
  exportStyleHistoryXlsx,
  fetchStyleHistory,
} from '../utils/styleHistory';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

interface StyleHistoryTabProps {
  selectedFactory: string; // dari header, mis. "Factory 1"
  selectedLine: string; // dari header, mis. "Line 3"
  operators: Operator[]; // operator point-in-time (untuk grade/poin di detail operator)
}

type SortKey = 'styleNo' | 'lastDate' | 'days' | 'processCount' | 'operatorCount' | 'avgEfficiency';

export const StyleHistoryTab: React.FC<StyleHistoryTabProps> = ({ selectedFactory, selectedLine, operators }) => {
  const { getMonthName } = useLanguage();
  const tx = useStyleHistoryText();

  const factoryName = normalizeFactoryName(selectedFactory);
  const lineName = normalizeLineName(selectedLine);
  const cacheKey = `${factoryName}|${lineName}`;

  const cache = useRef<Map<string, StyleHistoryData>>(new Map());
  const [data, setData] = useState<StyleHistoryData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('lastDate');
  const [sortAsc, setSortAsc] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [operatorNik, setOperatorNik] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useBodyScrollLock(operatorNik !== null);

  const load = useCallback(
    async (force = false) => {
      if (!force) {
        const cached = cache.current.get(cacheKey);
        if (cached) {
          setData(cached);
          setError(null);
          return;
        }
      }
      setLoading(true);
      setError(null);
      try {
        const result = await fetchStyleHistory(factoryName, lineName, tx);
        cache.current.set(cacheKey, result);
        setData(result);
      } catch (e: any) {
        setData(null);
        setError(e?.message || tx.errLoad);
      } finally {
        setLoading(false);
      }
    },
    [cacheKey, factoryName, lineName, tx]
  );

  // muat ulang setiap factory / line di header berubah
  useEffect(() => {
    setExpanded(new Set());
    setOperatorNik(null);
    load();
  }, [load]);

  const fmtDate = (iso: string) => {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]} ${getMonthName(parseInt(m[2], 10)).slice(0, 3)} ${m[1]}` : '-';
  };

  const periodText = (s: StyleHistoryStyle) =>
    !s.firstDate ? '-' : s.firstDate === s.lastDate ? fmtDate(s.firstDate) : `${fmtDate(s.firstDate)} – ${fmtDate(s.lastDate)}`;

  const styles = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (data?.styles || []).filter((s) => !q || s.styleNo.toLowerCase().includes(q));
    const dir = sortAsc ? 1 : -1;
    return [...list].sort((a, b) => {
      let c = 0;
      if (sortKey === 'styleNo') c = a.styleNo.localeCompare(b.styleNo, undefined, { numeric: true });
      else if (sortKey === 'lastDate') c = (a.lastDate || '').localeCompare(b.lastDate || '');
      else c = (a[sortKey] as number) - (b[sortKey] as number);
      if (c === 0) c = a.styleNo.localeCompare(b.styleNo, undefined, { numeric: true });
      return c * dir;
    });
  }, [data, search, sortKey, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(key === 'styleNo');
    }
  };

  const toggleExpand = (styleNo: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(styleNo)) next.delete(styleNo);
      else next.add(styleNo);
      return next;
    });

  const runExport = async (onlyStyleNo?: string) => {
    if (!data || exporting) return;
    setExporting(true);
    try {
      const base = `Style_History_${factoryName.replace(/\s+/g, '_')}_${lineName.replace(/\s+/g, '_')}`;
      await exportStyleHistoryXlsx(
        data.styles,
        tx,
        onlyStyleNo ? `${base}_${onlyStyleNo.replace(/[^\w-]+/g, '_')}.xlsx` : `${base}.xlsx`,
        onlyStyleNo
      );
    } catch (e: any) {
      setError(tx.exportFailed(String(e?.message || e)));
    } finally {
      setExporting(false);
    }
  };

  // ----- detail operator -----
  const operatorRecord = useMemo(
    () => (operatorNik ? operators.find((o) => String(o.nik || o.id).trim() === operatorNik) : undefined),
    [operatorNik, operators]
  );

  const operatorRows = useMemo(() => {
    if (!operatorNik || !data) return [] as { styleNo: string; item: StyleHistoryItem }[];
    const rows: { styleNo: string; item: StyleHistoryItem }[] = [];
    data.styles.forEach((s) =>
      s.items.forEach((it) => {
        if (it.nik === operatorNik) rows.push({ styleNo: s.styleNo, item: it });
      })
    );
    return rows.sort(
      (a, b) => a.styleNo.localeCompare(b.styleNo, undefined, { numeric: true }) || a.item.process.localeCompare(b.item.process)
    );
  }, [operatorNik, data]);

  const operatorName = operatorRecord?.name || operatorRows[0]?.item.name || operatorNik || '';

  // ----- komponen kecil -----
  const EffPill: React.FC<{ rate: number; title: string }> = ({ rate, title }) => {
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

  const SortTh: React.FC<{ k: SortKey; label: string; align?: 'left' | 'center'; title?: string }> = ({ k, label, align = 'center', title }) => (
    <th className={`py-2.5 px-3 ${align === 'left' ? 'text-left' : 'text-center'}`} title={title}>
      <button
        type="button"
        onClick={() => toggleSort(k)}
        className="inline-flex items-center gap-1 uppercase tracking-wide font-semibold cursor-pointer hover:text-[#F4C430]"
      >
        {label}
        <ArrowUpDown className={`w-3 h-3 ${sortKey === k ? 'text-[#F4C430]' : 'text-white/50'}`} aria-hidden="true" />
      </button>
    </th>
  );

  const gradeInfo = operatorRecord
    ? getGradeFromTotalPoints(getOperatorTotalPoints(operatorRecord), false)
    : null;

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* Header halaman */}
      <div className="bg-white border border-[#D8E5E5] rounded-[20px] p-4 sm:p-5 shadow-[0_4px_20px_rgba(22,63,59,0.04)] flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-[12px] bg-[#214E49] flex items-center justify-center shrink-0">
            <Shirt className="w-5 h-5 text-[#F4C430]" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm sm:text-base font-bold text-[#102A2A] leading-tight">{tx.title(factoryName, lineName)}</h2>
            <p className="text-[11px] sm:text-xs text-[#647878] mt-0.5 max-w-xl">{tx.subtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#708888]" aria-hidden="true" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tx.searchPlaceholder}
              aria-label={tx.searchAria}
              className="pl-8 pr-3 py-1.5 text-xs bg-[#F8FAFA] border border-[#D0E0E0] rounded-xl w-44"
            />
          </div>
          <button
            type="button"
            onClick={() => runExport()}
            disabled={!data || data.styles.length === 0 || exporting}
            className="px-3 py-1.5 text-xs font-bold text-[#214E49] bg-[#EAF5F5] hover:bg-[#D4E8E8] border border-[#D8E5E5] rounded-xl cursor-pointer flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-default"
          >
            {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <Download className="w-3.5 h-3.5" aria-hidden="true" />}
            {tx.exportAll}
          </button>
          <button
            type="button"
            onClick={() => load(true)}
            disabled={loading}
            className="px-3 py-1.5 text-xs font-bold text-[#214E49] bg-white hover:bg-[#EAF5F5] border border-[#D8E5E5] rounded-xl cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            {tx.reload}
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-900 rounded-2xl text-xs flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => load(true)} className="font-bold underline cursor-pointer shrink-0">{tx.retry}</button>
        </div>
      )}

      {/* Daftar style */}
      <div className="bg-white border border-[#D8E5E5] rounded-2xl overflow-hidden">
        {data && (
          <div className="px-4 py-2.5 border-b border-[#E0E8E8] text-[11px] text-[#647878]">
            {tx.summaryCount(styles.length, data.styles.length)}
          </div>
        )}

        {loading && !data ? (
          <p className="py-14 text-center text-xs text-[#788888] flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> {tx.loading}
          </p>
        ) : !data || data.styles.length === 0 ? (
          !error && <p className="py-14 text-center text-xs text-[#788888]">{tx.noData(factoryName, lineName)}</p>
        ) : styles.length === 0 ? (
          <p className="py-14 text-center text-xs text-[#788888]">{tx.noMatch}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs">
              <thead>
                <tr className="bg-[#214E49] text-white text-[10px]">
                  <th className="py-2.5 px-3 w-8" aria-hidden="true" />
                  <SortTh k="styleNo" label={tx.thStyle} align="left" />
                  <SortTh k="lastDate" label={tx.thPeriod} />
                  <SortTh k="days" label={tx.thDays} />
                  <SortTh k="processCount" label={tx.thProcesses} />
                  <SortTh k="operatorCount" label={tx.thOperators} />
                  <SortTh k="avgEfficiency" label={tx.thAvgEff} title={tx.avgTip} />
                </tr>
              </thead>
              <tbody>
                {styles.map((s) => {
                  const open = expanded.has(s.styleNo);
                  return (
                    <React.Fragment key={s.styleNo}>
                      <tr
                        onClick={() => toggleExpand(s.styleNo)}
                        className={`border-b border-[#EEF3F3] cursor-pointer transition-colors ${open ? 'bg-[#F3FAFA]' : 'hover:bg-[#F8FCFC]'}`}
                      >
                        <td className="py-3 px-3 text-[#214E49]">
                          <button
                            type="button"
                            aria-expanded={open}
                            aria-label={tx.expandAria(s.styleNo)}
                            onClick={(e) => { e.stopPropagation(); toggleExpand(s.styleNo); }}
                            className="cursor-pointer"
                          >
                            {open ? <ChevronDown className="w-4 h-4" aria-hidden="true" /> : <ChevronRight className="w-4 h-4" aria-hidden="true" />}
                          </button>
                        </td>
                        <td className="py-3 px-3 font-bold text-[#102A2A] font-mono whitespace-nowrap">{s.styleNo}</td>
                        <td className="py-3 px-3 text-center text-[#405858] whitespace-nowrap">{periodText(s)}</td>
                        <td className="py-3 px-3 text-center tabular-nums text-[#405858]">{s.days}</td>
                        <td className="py-3 px-3 text-center tabular-nums text-[#405858]">{s.processCount}</td>
                        <td className="py-3 px-3 text-center tabular-nums text-[#405858]">{s.operatorCount}</td>
                        <td className="py-3 px-3 text-center"><EffPill rate={s.avgEfficiency} title={tx.avgTip} /></td>
                      </tr>

                      {open && (
                        <tr className="bg-[#FAFDFD] border-b border-[#E0E8E8]">
                          <td colSpan={7} className="px-3 sm:px-6 py-3">
                            <div className="flex justify-end mb-2">
                              <button
                                type="button"
                                onClick={() => runExport(s.styleNo)}
                                disabled={exporting}
                                className="px-2.5 py-1 text-[11px] font-bold text-[#214E49] bg-white hover:bg-[#EAF5F5] border border-[#D8E5E5] rounded-lg cursor-pointer flex items-center gap-1 disabled:opacity-50"
                              >
                                <Download className="w-3 h-3" aria-hidden="true" />
                                {tx.exportStyle}
                              </button>
                            </div>
                            <div className="overflow-x-auto border border-[#E0E8E8] rounded-xl bg-white">
                              <table className="min-w-full text-xs">
                                <thead>
                                  <tr className="bg-[#EAF5F5] text-[#405858] text-[10px] uppercase tracking-wide">
                                    <th className="py-2 px-3 text-left">{tx.thProcess}</th>
                                    <th className="py-2 px-3 text-left">{tx.thMachine}</th>
                                    <th className="py-2 px-3 text-left">{tx.thOperator}</th>
                                    <th className="py-2 px-3 text-center" title={tx.pcsTip}>{tx.thMaxPcs}</th>
                                    <th className="py-2 px-3 text-center">{tx.thEff}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {s.items.map((it, idx) => {
                                    const groupStart = idx === 0 || s.items[idx - 1].process !== it.process;
                                    return (
                                      <tr
                                        key={`${it.process}|${it.nik}`}
                                        className={`${groupStart && idx > 0 ? 'border-t border-[#D8E5E5]' : 'border-t border-[#F1F5F5]'}`}
                                      >
                                        <td className="py-2 px-3 font-semibold text-[#102A2A]">{groupStart ? it.process : ''}</td>
                                        <td className="py-2 px-3 text-[#405858]">{it.machine || '-'}</td>
                                        <td className="py-2 px-3">
                                          <button
                                            type="button"
                                            onClick={() => setOperatorNik(it.nik)}
                                            title={tx.clickOperator}
                                            className="text-left cursor-pointer group"
                                          >
                                            <span className="font-bold text-[#1E5FA8] group-hover:underline">{it.name || it.nik}</span>
                                            <span className="block text-[10px] font-mono text-[#8A9BA8]">{it.nik}</span>
                                          </button>
                                        </td>
                                        <td className="py-2 px-3 text-center" title={tx.pcsTip}>
                                          <span className="font-bold tabular-nums text-[#102A2A]">{it.maxPcs.toLocaleString()}</span>
                                          {it.maxPcsDate && (
                                            <span className="block text-[10px] text-[#8A9BA8]">{tx.onDate(fmtDate(it.maxPcsDate))}</span>
                                          )}
                                        </td>
                                        <td className="py-2 px-3 text-center">
                                          <EffPill rate={it.maxEff} title={tx.effTip(efficiencyPoints(it.maxEff))} />
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Detail operator */}
      {operatorNik &&
        createPortal(
          <div
            className="fixed inset-0 z-[90] flex items-center justify-center p-3 bg-[#102A2A]/50 backdrop-blur-xs overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-labelledby="style-op-title"
            onClick={() => setOperatorNik(null)}
          >
            <div
              className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[calc(100dvh-1.5rem)] flex flex-col overflow-hidden border border-[#E0E8E8]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="bg-[#183935] text-white p-4 shrink-0 flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-[#A3C8C4] font-bold">{tx.opDetail}</p>
                  <h3 id="style-op-title" className="text-base font-bold leading-tight">{operatorName}</h3>
                  <p className="text-[11px] font-mono text-[#A3C8C4]">NIK: {operatorNik}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setOperatorNik(null)}
                  aria-label={tx.close}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <div className="p-4 space-y-4 overflow-y-auto min-h-0">
                {operatorRecord && gradeInfo ? (
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="bg-[#F8FAFA] border border-[#E0E8E8] rounded-xl p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#708888]">{tx.opGradePoints}</p>
                      <span className={`inline-block mt-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${gradeInfo.cssBadge}`}>{gradeInfo.label}</span>
                      <p className="text-[10px] font-mono text-[#788888] mt-0.5">{tx.opPoints(getOperatorTotalPoints(operatorRecord))}</p>
                    </div>
                    <div className="bg-[#F8FAFA] border border-[#E0E8E8] rounded-xl p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#708888]">{tx.opSkills}</p>
                      <p className="text-xl font-bold text-[#102A2A] tabular-nums mt-0.5">{getOperatorMultiSkillCount(operatorRecord)}</p>
                    </div>
                    <div className="bg-[#F8FAFA] border border-[#E0E8E8] rounded-xl p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#708888]">{tx.opTenure}</p>
                      <p className="text-xl font-bold text-[#1E5FA8] tabular-nums mt-0.5">
                        {tx.opMonths(Number(operatorRecord.workTimeMonths) || 0)}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-[#788888] bg-[#F8FAFA] border border-[#E0E8E8] rounded-xl px-3 py-2">{tx.opNoGrade}</p>
                )}

                <div>
                  <h4 className="text-xs font-bold text-[#102A2A] mb-1.5">{tx.opHistory}</h4>
                  <div className="overflow-x-auto border border-[#E0E8E8] rounded-xl">
                    <table className="min-w-full text-xs">
                      <thead>
                        <tr className="bg-[#EAF5F5] text-[#405858] text-[10px] uppercase tracking-wide">
                          <th className="py-2 px-3 text-left">{tx.thStyle}</th>
                          <th className="py-2 px-3 text-left">{tx.thProcess}</th>
                          <th className="py-2 px-3 text-left">{tx.thMachine}</th>
                          <th className="py-2 px-3 text-center">{tx.thMaxPcs}</th>
                          <th className="py-2 px-3 text-center">{tx.thEff}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {operatorRows.map(({ styleNo, item }) => (
                          <tr key={`${styleNo}|${item.process}`} className="border-t border-[#F1F5F5]">
                            <td className="py-2 px-3 font-mono font-bold text-[#102A2A] whitespace-nowrap">{styleNo}</td>
                            <td className="py-2 px-3 text-[#102A2A]">{item.process}</td>
                            <td className="py-2 px-3 text-[#405858]">{item.machine || '-'}</td>
                            <td className="py-2 px-3 text-center">
                              <span className="font-bold tabular-nums">{item.maxPcs.toLocaleString()}</span>
                              {item.maxPcsDate && <span className="block text-[10px] text-[#8A9BA8]">{tx.onDate(fmtDate(item.maxPcsDate))}</span>}
                            </td>
                            <td className="py-2 px-3 text-center"><EffPill rate={item.maxEff} title={tx.effTip(efficiencyPoints(item.maxEff))} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div className="p-3 shrink-0 border-t border-[#E0E8E8] flex justify-end">
                <button type="button" onClick={() => setOperatorNik(null)} className="px-4 py-2 text-xs font-bold text-white bg-[#214E49] hover:bg-[#163F3B] rounded-xl cursor-pointer">
                  {tx.close}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
