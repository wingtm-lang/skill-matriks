import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Grid3x3, Info, Loader2, Plus, RefreshCw, Search, Star, Trophy, Users, X } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { AuthUser } from '../types';
import { canEditDepartment } from '../utils/departments';
import { formatFactoryForSheet, normalizeFactoryName } from '../utils/ieCalculations';
import {
  CUTTING_FACTORY_OPTIONS,
  CUTTING_GRADE_BADGE,
  CUTTING_GRADE_RANGES,
  CUTTING_PROCESSES,
  CUTTING_SCORE_CELL,
  CuttingGrade,
  CuttingRow,
  factoryDisplayName,
  fetchCuttingRows,
  monthKey,
  rankRows,
  splitMonthKey,
} from '../utils/cuttingService';
import { CuttingInputPanel } from './CuttingInputPanel';
import { CuttingExportModal } from './CuttingExportModal';
import { CuttingText, useCuttingText } from '../i18n/cuttingText';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

interface CuttingTabProps {
  currentUser: AuthUser;
  selectedFactory: string; // 'All Factory' atau 'Factory 1' dst. (dari header)
  restrictedFactory: string | null; // factory terkunci milik user (null = bebas)
  selectedMonth: number;
  selectedYear: number;
}

type SubTab = 'matrix' | 'ranking' | 'input';

const isAllName = (v?: string | null) => !v || /^all(\s*factory|\s*factories)?$/i.test(String(v).trim());

// Gaya kartu grade (mengikuti kartu Overall Sewing: titik warna + huruf besar di kanan bawah)
const GRADE_CARD: Record<CuttingGrade, { dot: string; letter: string }> = {
  A: { dot: 'bg-[#059669]', letter: 'bg-emerald-50 border-emerald-300 text-[#047857]' },
  B: { dot: 'bg-[#0284c7]', letter: 'bg-sky-50 border-sky-300 text-[#0369a1]' },
  C: { dot: 'bg-[#d97706]', letter: 'bg-amber-50 border-amber-300 text-[#b45309]' },
  D: { dot: 'bg-[#be123c]', letter: 'bg-rose-50 border-rose-300 text-[#be123c]' },
};

const GradeBadge: React.FC<{ grade: CuttingGrade }> = ({ grade }) => (
  <span className={`inline-flex items-center justify-center min-w-[26px] px-2 py-0.5 rounded-md text-[11px] font-bold ${CUTTING_GRADE_BADGE[grade]}`}>
    {grade}
  </span>
);

export const CuttingTab: React.FC<CuttingTabProps> = ({
  currentUser,
  selectedFactory,
  restrictedFactory,
  selectedMonth,
  selectedYear,
}) => {
  const { getMonthName } = useLanguage();
  const tx = useCuttingText();
  const isAdmin = currentUser.role === 'admin master';
  const canEdit = canEditDepartment(currentUser, 'cutting', restrictedFactory);
  const editorWithoutFactory =
    currentUser.role === 'editor' && (currentUser.departments || []).includes('cutting') && !restrictedFactory;

  const [subTab, setSubTab] = useState<SubTab>('matrix');
  const [rows, setRows] = useState<CuttingRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [gradeFilter, setGradeFilter] = useState<CuttingGrade[]>([]);
  const [procKey, setProcKey] = useState('');
  const [procMin, setProcMin] = useState(2);
  const [rankScope, setRankScope] = useState<string>(selectedFactory);
  const [trendNik, setTrendNik] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  const period = monthKey(selectedMonth, selectedYear);
  const periodLabel = `${getMonthName(selectedMonth)} ${selectedYear}`;

  // "DOJ: 2025 Okt 07" (nama bulan mengikuti bahasa aktif)
  const dojLabel = (iso: string) => {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${tx.thDoj}: ${m[1]} ${getMonthName(parseInt(m[2], 10)).slice(0, 3)} ${m[3]}` : '';
  };

  // cakupan data yang diambil dari server: factory terkunci, atau semua
  const fetchScope = restrictedFactory || null;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRows(await fetchCuttingRows(fetchScope, tx));
    } catch (e: any) {
      setError(e?.message || tx.errLoad);
    } finally {
      setLoading(false);
    }
  }, [fetchScope, tx]);

  useEffect(() => {
    load();
  }, [load]);

  // ranking mengikuti pilihan factory di header, kecuali diubah manual (admin)
  useEffect(() => {
    setRankScope(restrictedFactory || selectedFactory);
  }, [selectedFactory, restrictedFactory]);

  // tab input hanya untuk yang berhak
  useEffect(() => {
    if (subTab === 'input' && !canEdit) setSubTab('matrix');
  }, [subTab, canEdit]);

  const factoryFilter = (scope: string) =>
    isAllName(scope) ? null : formatFactoryForSheet(normalizeFactoryName(scope));

  // semua penilaian pada bulan + factory terpilih (dasar ringkasan)
  const periodRows = useMemo(() => {
    const f = factoryFilter(restrictedFactory || selectedFactory);
    return rows
      .filter((r) => r.month === period && (!f || r.factory === f))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [rows, period, selectedFactory, restrictedFactory]);

  const filtersActive = search.trim() !== '' || gradeFilter.length > 0 || procKey !== '';

  const applyFilters = useCallback(
    (list: CuttingRow[]) => {
      const q = search.trim().toLowerCase();
      const procIdx = procKey ? CUTTING_PROCESSES.findIndex((p) => p.key === procKey) : -1;
      return list.filter(
        (r) =>
          (!q || r.name.toLowerCase().includes(q) || r.nik.includes(q)) &&
          (gradeFilter.length === 0 || gradeFilter.includes(r.grade)) &&
          (procIdx < 0 || r.scores[procIdx] >= procMin)
      );
    },
    [search, gradeFilter, procKey, procMin]
  );

  const resetFilters = () => {
    setSearch('');
    setGradeFilter([]);
    setProcKey('');
    setProcMin(2);
  };

  const toggleGrade = (g: CuttingGrade) =>
    setGradeFilter((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]));

  const matrixRows = useMemo(() => applyFilters(periodRows), [applyFilters, periodRows]);

  // ranking asli (tanpa filter) agar nomor rank tetap benar saat difilter
  const rankingAll = useMemo(() => {
    const f = factoryFilter(restrictedFactory || rankScope);
    return rankRows(rows.filter((r) => r.month === period && (!f || r.factory === f)));
  }, [rows, period, rankScope, restrictedFactory]);

  const rankMap = useMemo(() => new Map(rankingAll.map((r, i) => [r.nik, i + 1])), [rankingAll]);
  const rankingRows = useMemo(() => applyFilters(rankingAll), [applyFilters, rankingAll]);

  const countGrades = (list: CuttingRow[]) => {
    const c: Record<CuttingGrade, number> = { A: 0, B: 0, C: 0, D: 0 };
    list.forEach((r) => { c[r.grade]++; });
    return c;
  };

  const summary = useMemo(() => {
    const grades: Record<CuttingGrade, number> = { A: 0, B: 0, C: 0, D: 0 };
    periodRows.forEach((r) => { grades[r.grade]++; });
    return { n: periodRows.length, grades };
  }, [periodRows]);

  const trendRows = useMemo(
    () => (trendNik ? rows.filter((r) => r.nik === trendNik).sort((a, b) => (a.month < b.month ? -1 : 1)) : []),
    [rows, trendNik]
  );

  // Halaman di belakang jendela tren tidak bisa di-scroll
  useBodyScrollLock(Boolean(trendNik && trendRows.length > 0));

  const allowedInputFactories = isAdmin ? CUTTING_FACTORY_OPTIONS : restrictedFactory ? [restrictedFactory] : [];
  const inputDefaultFactory = isAdmin
    ? isAllName(selectedFactory) ? CUTTING_FACTORY_OPTIONS[0] : normalizeFactoryName(selectedFactory)
    : restrictedFactory || CUTTING_FACTORY_OPTIONS[0];

  const monthShort = (key: string) => {
    const { month, year } = splitMonthKey(key);
    return `${getMonthName(month).slice(0, 3)} ${String(year).slice(2)}`;
  };

  const subTabs: { id: SubTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'matrix', label: tx.tabMatrix, icon: Grid3x3 },
    { id: 'ranking', label: tx.tabRanking, icon: Trophy },
    ...(canEdit ? [{ id: 'input' as SubTab, label: tx.tabInput, icon: Plus }] : []),
  ];

  const emptyMessage = tx.empty(
    periodLabel,
    isAllName(restrictedFactory || selectedFactory) ? null : restrictedFactory || selectedFactory
  );

  return (
    <div className="space-y-4 animate-fadeIn">
      {editorWithoutFactory && (
        <div className="p-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl text-xs">
          {tx.editorNoFactory}
        </div>
      )}

      {/* Sub-tab + refresh */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center bg-white rounded-xl p-0.5 border border-[#D8E5E5]">
          {subTabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                aria-pressed={subTab === t.id}
                className={`px-3 py-1.5 text-xs font-bold rounded-[10px] flex items-center gap-1.5 cursor-pointer transition-all ${
                  subTab === t.id ? 'bg-[#214E49] text-white shadow-xs' : 'text-[#405858] hover:text-[#102A2A]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                {t.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="px-3 py-1.5 text-xs font-bold text-[#214E49] bg-white hover:bg-[#EAF5F5] border border-[#D8E5E5] rounded-xl cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          {tx.reload}
        </button>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-900 rounded-2xl text-xs flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={load} className="font-bold underline cursor-pointer shrink-0">{tx.retry}</button>
        </div>
      )}

      {/* ---------- MATRIKS ---------- */}
      {subTab === 'matrix' && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {/* Total operator */}
            <div className="col-span-2 lg:col-span-1 relative overflow-hidden bg-[#214E49] text-white rounded-[20px] p-4 flex flex-col justify-between min-h-[150px] shadow-[0_4px_20px_rgba(22,63,59,0.12)]">
              <div className="absolute -right-6 -bottom-6 w-24 h-24 rounded-full bg-white/5 pointer-events-none" aria-hidden="true" />
              <div className="relative">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#A3C8C4]">{tx.kpiTotalOperator}</p>
                  <Users className="w-4 h-4 text-[#F4C430]" aria-hidden="true" />
                </div>
                <p className="text-3xl font-bold tabular-nums mt-2">{summary.n.toLocaleString()}</p>
                <p className="text-[11px] font-semibold text-white/90 mt-0.5">
                  {tx.kpiPopulation(isAllName(restrictedFactory || selectedFactory) ? tx.allFactories : (restrictedFactory || selectedFactory))}
                </p>
              </div>
              <div className="relative mt-3 pt-2 border-t border-white/15 flex items-center justify-between text-[11px]">
                <span className="font-semibold text-white/80">{tx.kpiPeriod}:</span>
                <span className="font-bold text-[#F4C430]">{periodLabel}</span>
              </div>
            </div>

            {/* Kartu per grade */}
            {(['A', 'B', 'C', 'D'] as CuttingGrade[]).map((g) => {
              const count = summary.grades[g];
              const pct = summary.n > 0 ? ((count / summary.n) * 100).toFixed(1) : '0.0';
              return (
                <div key={g} className="bg-white border border-[#D8E5E5] rounded-[20px] p-4 flex flex-col justify-between min-h-[150px] shadow-[0_4px_20px_rgba(22,63,59,0.04)]">
                  <div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${GRADE_CARD[g].dot}`} aria-hidden="true" />
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#405858]">{tx.kpiGrade(g)}</p>
                      </div>
                      <span title={tx.kpiRangeTip(CUTTING_GRADE_RANGES[g])} aria-label={tx.kpiRangeTip(CUTTING_GRADE_RANGES[g])} className="text-[#708888] cursor-help">
                        <Info className="w-3.5 h-3.5" aria-hidden="true" />
                      </span>
                    </div>
                    <p className="text-3xl font-bold text-[#102A2A] tabular-nums mt-2">{count.toLocaleString()}</p>
                    <p className="text-[11px] text-[#405858] mt-0.5">
                      <span className="font-bold">{pct}%</span> {tx.kpiOfTotal}
                    </p>
                  </div>
                  <div className="flex justify-end mt-2">
                    <span className={`w-10 h-10 rounded-xl border-2 flex items-center justify-center text-xl font-bold ${GRADE_CARD[g].letter}`} aria-hidden="true">
                      {g}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bg-white border border-[#D8E5E5] rounded-2xl overflow-hidden">
            <div className="p-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#E0E8E8]">
              <h3 className="text-sm font-bold text-[#102A2A]">{tx.matrixTitle(periodLabel)}</h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setExportOpen(true)}
                  disabled={rows.length === 0}
                  className="px-3 py-1.5 text-xs font-bold text-[#214E49] bg-[#EAF5F5] hover:bg-[#D4E8E8] border border-[#D8E5E5] rounded-xl cursor-pointer flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-default"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  {tx.exportButton}
                </button>
              </div>
            </div>

            <FilterBar
              tx={tx}
              search={search}
              onSearch={setSearch}
              grades={gradeFilter}
              onToggleGrade={toggleGrade}
              gradeCounts={countGrades(periodRows)}
              procKey={procKey}
              onProcKey={setProcKey}
              procMin={procMin}
              onProcMin={setProcMin}
              active={filtersActive}
              onReset={resetFilters}
              shown={matrixRows.length}
              total={periodRows.length}
            />

            {loading && rows.length === 0 ? (
              <p className="py-12 text-center text-xs text-[#788888] flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> {tx.loadingData}
              </p>
            ) : matrixRows.length === 0 ? (
              <p className="py-12 text-center text-xs text-[#788888]">{periodRows.length > 0 && filtersActive ? tx.filterNone : emptyMessage}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs">
                  <thead>
                    <tr className="bg-[#214E49] text-white text-[10px] uppercase tracking-wide">
                      <th className="py-2.5 px-2 text-left">{tx.thNo}</th>
                      <th className="py-2.5 px-2 text-left">{tx.thNik}</th>
                      <th className="py-2.5 px-2 text-left sticky left-0 bg-[#214E49] z-10">{tx.thName}</th>
                      <th className="py-2.5 px-2 text-center">{tx.thTenure}</th>
                      {isAllName(restrictedFactory || selectedFactory) && <th className="py-2.5 px-2 text-left">{tx.thFactory}</th>}
                      {CUTTING_PROCESSES.map((p) => (
                        <th key={p.key} className="py-2.5 px-1.5 text-center font-semibold min-w-[64px]">{p.short}</th>
                      ))}
                      <th className="py-2.5 px-2 text-center">{tx.thSkill}</th>
                      <th className="py-2.5 px-2 text-center">{tx.thGradePoints}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matrixRows.map((r, i) => (
                      <tr
                        key={`${r.nik}-${r.month}`}
                        onClick={() => setTrendNik(r.nik)}
                        className="border-b border-[#EEF3F3] hover:bg-[#F3FAFA] cursor-pointer"
                        title={tx.rowTitle}
                      >
                        <td className="py-2 px-2 text-[#708888] tabular-nums">{i + 1}</td>
                        <td className="py-2 px-2 font-mono text-[#405858]">{r.nik}</td>
                        <td className="py-2 px-2 sticky left-0 bg-white whitespace-nowrap">
                          <div className="font-bold text-[#102A2A]">{r.name}</div>
                          {r.doj && <div className="text-[10px] text-[#7B8FC0]">{dojLabel(r.doj)}</div>}
                        </td>
                        <td className="py-2 px-2 text-center font-semibold text-[#1E5FA8] tabular-nums">{r.tenureMonths ?? '-'}</td>
                        {isAllName(restrictedFactory || selectedFactory) && (
                          <td className="py-2 px-2 text-[#405858] whitespace-nowrap">{factoryDisplayName(r.factory)}</td>
                        )}
                        {r.scores.map((s, k) => (
                          <td key={k} className="py-1.5 px-1.5 text-center">
                            <span className={`inline-block w-7 py-1 rounded-md font-bold tabular-nums ${CUTTING_SCORE_CELL[s] || ''}`}>{s}</span>
                          </td>
                        ))}
                        <td className="py-2 px-2 text-center">
                          {r.masteredCount >= 2 ? (
                            <span className="inline-flex items-center gap-1 font-bold text-[#102A2A] tabular-nums">
                              <Star className="w-3.5 h-3.5 fill-[#E8A317] text-[#E8A317]" aria-hidden="true" />
                              {r.masteredCount}
                            </span>
                          ) : (
                            <span className="inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-full bg-slate-100 text-[11px] font-bold text-[#607878] tabular-nums">{r.masteredCount}</span>
                          )}
                        </td>
                        <td className="py-2 px-2 text-center">
                          <span className={`inline-flex items-center px-3 py-0.5 rounded-full text-[11px] font-bold ${CUTTING_GRADE_BADGE[r.grade]}`}>{tx.kpiGrade(r.grade)}</span>
                          <div className="text-[10px] font-mono text-[#788888] mt-0.5">{tx.pointsOf(r.total)}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <p className="text-[11px] text-[#708888]">
            {tx.matrixNote(periodLabel)}
          </p>
        </>
      )}

      {/* ---------- RANKING ---------- */}
      {subTab === 'ranking' && (
        <div className="bg-white border border-[#D8E5E5] rounded-2xl overflow-hidden">
          <div className="p-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#E0E8E8]">
            <h3 className="text-sm font-bold text-[#102A2A]">{tx.rankingTitle(periodLabel)}</h3>
            <label className="flex items-center gap-2 text-[11px] font-bold text-[#405858]">
              {tx.scopeLabel}
              <select
                value={restrictedFactory || (isAllName(rankScope) ? 'All Factory' : normalizeFactoryName(rankScope))}
                onChange={(e) => setRankScope(e.target.value)}
                disabled={!isAdmin && !!restrictedFactory}
                className="bg-[#F8FAFA] text-xs font-bold text-[#183935] px-2.5 py-1.5 rounded-xl border border-[#D0E0E0] cursor-pointer disabled:opacity-60 disabled:cursor-default"
              >
                {restrictedFactory && !isAdmin ? (
                  <option value={restrictedFactory}>{restrictedFactory}</option>
                ) : (
                  <>
                    <option value="All Factory">{tx.allFactories}</option>
                    {CUTTING_FACTORY_OPTIONS.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </>
                )}
              </select>
            </label>
          </div>

            <FilterBar
              tx={tx}
              search={search}
              onSearch={setSearch}
              grades={gradeFilter}
              onToggleGrade={toggleGrade}
              gradeCounts={countGrades(rankingAll)}
              procKey={procKey}
              onProcKey={setProcKey}
              procMin={procMin}
              onProcMin={setProcMin}
              active={filtersActive}
              onReset={resetFilters}
              shown={rankingRows.length}
              total={rankingAll.length}
            />

          {rankingRows.length === 0 ? (
            <p className="py-12 text-center text-xs text-[#788888]">{loading ? tx.loadingData : rankingAll.length > 0 && filtersActive ? tx.filterNone : emptyMessage}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead>
                  <tr className="bg-[#214E49] text-white text-[10px] uppercase tracking-wide">
                    <th className="py-2.5 px-3 text-center">{tx.thRank}</th>
                    <th className="py-2.5 px-2 text-left">{tx.thNik}</th>
                    <th className="py-2.5 px-2 text-left">{tx.thName}</th>
                    <th className="py-2.5 px-2 text-center">{tx.thTenure}</th>
                    <th className="py-2.5 px-2 text-left">{tx.thFactory}</th>
                    <th className="py-2.5 px-2 text-center">{tx.thSkill}</th>
                    <th className="py-2.5 px-2 text-center">{tx.thGradePoints}</th>
                  </tr>
                </thead>
                <tbody>
                  {rankingRows.map((r, i) => (
                    <tr key={`${r.nik}-${r.month}`} onClick={() => setTrendNik(r.nik)} className="border-b border-[#EEF3F3] hover:bg-[#F3FAFA] cursor-pointer">
                      <td className="py-2 px-3 text-center font-bold tabular-nums text-[#214E49]">{rankMap.get(r.nik) ?? i + 1}</td>
                      <td className="py-2 px-2 font-mono text-[#405858]">{r.nik}</td>
                      <td className="py-2 px-2 whitespace-nowrap">
                        <div className="font-bold text-[#102A2A]">{r.name}</div>
                        {r.doj && <div className="text-[10px] text-[#7B8FC0]">{dojLabel(r.doj)}</div>}
                      </td>
                      <td className="py-2 px-2 text-center font-semibold text-[#1E5FA8] tabular-nums">{r.tenureMonths ?? '-'}</td>
                      <td className="py-2 px-2 text-[#405858] whitespace-nowrap">{factoryDisplayName(r.factory)}</td>
                      <td className="py-2 px-2 text-center">
                        {r.masteredCount >= 2 ? (
                          <span className="inline-flex items-center gap-1 font-bold text-[#102A2A] tabular-nums">
                            <Star className="w-3.5 h-3.5 fill-[#E8A317] text-[#E8A317]" aria-hidden="true" />
                            {r.masteredCount}
                          </span>
                        ) : (
                          <span className="inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-full bg-slate-100 text-[11px] font-bold text-[#607878] tabular-nums">{r.masteredCount}</span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-center">
                        <span className={`inline-flex items-center px-3 py-0.5 rounded-full text-[11px] font-bold ${CUTTING_GRADE_BADGE[r.grade]}`}>{tx.kpiGrade(r.grade)}</span>
                        <div className="text-[10px] font-mono text-[#788888] mt-0.5">{tx.pointsOf(r.total)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="px-3 py-2 text-[11px] text-[#708888] border-t border-[#E0E8E8]">
            {tx.rankingNote}
          </p>
        </div>
      )}

      {/* ---------- INPUT ---------- */}
      {subTab === 'input' && canEdit && (
        <CuttingInputPanel
          allRows={rows}
          allowedFactories={allowedInputFactories}
          defaultFactory={inputDefaultFactory}
          defaultMonth={selectedMonth}
          defaultYear={selectedYear}
          onSaved={load}
        />
      )}

      {/* ---------- EXPORT XLSX ---------- */}
      <CuttingExportModal
        isOpen={exportOpen}
        onClose={() => setExportOpen(false)}
        rows={rows}
        period={period}
        periodLabel={periodLabel}
        lockedFactory={restrictedFactory}
        defaultFactory={restrictedFactory || selectedFactory}
      />

      {/* ---------- TREN OPERATOR ---------- */}
      {trendNik && trendRows.length > 0 && createPortal(
        <div className="fixed inset-0 z-[90] flex items-center justify-center p-3 bg-[#102A2A]/50 backdrop-blur-xs overflow-hidden" role="dialog" aria-modal="true" aria-labelledby="cutting-trend-title">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 id="cutting-trend-title" className="text-sm font-bold text-[#102A2A]">{trendRows[trendRows.length - 1].name}</h3>
                <p className="text-[11px] text-[#708888] font-mono">{trendNik} · {factoryDisplayName(trendRows[trendRows.length - 1].factory)}</p>
              </div>
              <button type="button" onClick={() => setTrendNik(null)} aria-label={tx.close} className="text-[#708888] hover:text-[#102A2A] cursor-pointer">
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <TrendChart rows={trendRows} label={monthShort} ariaLabel={tx.trendChartAria} />

            <table className="w-full text-xs">
              <thead>
                <tr className="text-[10px] uppercase tracking-wide text-[#708888] border-b border-[#E0E8E8]">
                  <th className="py-1.5 text-left">{tx.trendMonth}</th>
                  <th className="py-1.5 text-center">{tx.thTotal}</th>
                  <th className="py-1.5 text-center">{tx.thMastered}</th>
                  <th className="py-1.5 text-center">{tx.thGrade}</th>
                </tr>
              </thead>
              <tbody>
                {[...trendRows].reverse().map((r) => (
                  <tr key={r.month} className="border-b border-[#EEF3F3]">
                    <td className="py-1.5">{monthShort(r.month)}</td>
                    <td className="py-1.5 text-center font-bold tabular-nums">{r.total}</td>
                    <td className="py-1.5 text-center tabular-nums">{r.masteredCount}</td>
                    <td className="py-1.5 text-center"><GradeBadge grade={r.grade} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

interface FilterBarProps {
  tx: CuttingText;
  search: string;
  onSearch: (v: string) => void;
  grades: CuttingGrade[];
  onToggleGrade: (g: CuttingGrade) => void;
  gradeCounts: Record<CuttingGrade, number>;
  procKey: string;
  onProcKey: (v: string) => void;
  procMin: number;
  onProcMin: (n: number) => void;
  active: boolean;
  onReset: () => void;
  shown: number;
  total: number;
}

const FilterBar: React.FC<FilterBarProps> = ({
  tx, search, onSearch, grades, onToggleGrade, gradeCounts, procKey, onProcKey, procMin, onProcMin, active, onReset, shown, total,
}) => {
  const selectCls =
    'bg-white text-xs font-bold text-[#183935] px-2 py-1.5 rounded-xl border border-[#D0E0E0] cursor-pointer disabled:opacity-50 disabled:cursor-default';
  return (
    <div className="px-3 py-2.5 flex flex-wrap items-center gap-2 border-b border-[#E0E8E8] bg-[#FAFCFC]">
      <div className="relative">
        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#708888]" aria-hidden="true" />
        <input
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder={tx.searchPlaceholder}
          aria-label={tx.searchAria}
          className="pl-8 pr-3 py-1.5 text-xs bg-white border border-[#D0E0E0] rounded-xl w-48"
        />
      </div>

      <div className="flex items-center gap-1" role="group" aria-label={tx.filterGrade}>
        <span className="text-[11px] font-bold text-[#405858] mr-0.5">{tx.filterGrade}</span>
        {(['A', 'B', 'C', 'D'] as CuttingGrade[]).map((g) => {
          const on = grades.includes(g);
          return (
            <button
              key={g}
              type="button"
              aria-pressed={on}
              onClick={() => onToggleGrade(g)}
              className={`px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                on ? CUTTING_GRADE_BADGE[g] : 'bg-white text-[#405858] border border-[#D0E0E0] hover:bg-[#F0F5F5]'
              }`}
            >
              {g} <span className="font-normal opacity-80">({gradeCounts[g]})</span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-1.5">
        <select value={procKey} onChange={(e) => onProcKey(e.target.value)} aria-label={tx.filterProcess} className={selectCls}>
          <option value="">{tx.filterAllProcess}</option>
          {CUTTING_PROCESSES.map((p) => (
            <option key={p.key} value={p.key}>{p.label}</option>
          ))}
        </select>
        <select
          value={procMin}
          onChange={(e) => onProcMin(parseInt(e.target.value, 10))}
          disabled={!procKey}
          aria-label={tx.filterMinScore}
          className={selectCls}
        >
          {[1, 2, 3, 4].map((n) => (
            <option key={n} value={n}>{tx.filterMinScore} {n}</option>
          ))}
        </select>
      </div>

      {active && (
        <button type="button" onClick={onReset} className="px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer flex items-center gap-1">
          <X className="w-3 h-3" aria-hidden="true" />
          {tx.filterReset}
        </button>
      )}

      <span className="ml-auto text-[11px] text-[#708888] tabular-nums">{tx.filterShowing(shown, total)}</span>
    </div>
  );
};

/** Grafik garis sederhana (SVG), skala total 11-44. */
const TrendChart: React.FC<{ rows: CuttingRow[]; label: (key: string) => string; ariaLabel: string }> = ({ rows, label, ariaLabel }) => {
  const W = 440;
  const H = 150;
  const padL = 28;
  const padR = 12;
  const padT = 12;
  const padB = 26;
  const minY = 11;
  const maxY = 44;
  const x = (i: number) => (rows.length === 1 ? (W + padL - padR) / 2 : padL + (i * (W - padL - padR)) / (rows.length - 1));
  const y = (v: number) => padT + ((maxY - v) * (H - padT - padB)) / (maxY - minY);
  const points = rows.map((r, i) => `${x(i)},${y(r.total)}`).join(' ');

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={ariaLabel}>
      {[12, 23, 34].map((v) => (
        <g key={v}>
          <line x1={padL} x2={W - padR} y1={y(v)} y2={y(v)} stroke="#D8E5E5" strokeDasharray="3 3" />
          <text x={padL - 4} y={y(v) + 3} textAnchor="end" fontSize="9" fill="#708888">{v}</text>
        </g>
      ))}
      {rows.length > 1 && <polyline points={points} fill="none" stroke="#214E49" strokeWidth="2" />}
      {rows.map((r, i) => (
        <g key={r.month}>
          <circle cx={x(i)} cy={y(r.total)} r="3.5" fill="#2AAFA3" stroke="#214E49" />
          <text x={x(i)} y={y(r.total) - 7} textAnchor="middle" fontSize="9" fontWeight="bold" fill="#102A2A">{r.total}</text>
          <text x={x(i)} y={H - 8} textAnchor="middle" fontSize="9" fill="#708888">{label(r.month)}</text>
        </g>
      ))}
    </svg>
  );
};
