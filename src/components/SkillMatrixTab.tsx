import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { 
  Search, 
  Plus, 
  Download, 
  Sparkles, 
  Edit3, 
  Award, 
  User, 
  CheckCircle2, 
  X,
  SlidersHorizontal,
  ArrowUpDown,
  Filter,
  Flame,
  Star,
  UserX,
  AlertCircle,
  Loader2,
  Info,
  Lock,
  Database,
  ExternalLink,
  HelpCircle,
  Table,
  Copy,
  Check,
  FileDown,
  Zap
} from 'lucide-react';
import { ExportPDFModal } from './ExportPDFModal';
import { Operator, GradeType, MachineCategory, LineLeader } from '../types';
import { 
  getOperatorMultiSkillCount, 
  getOperatorAvgRate, 
  setOperatorResigned, 
  getGradeFromTotalPoints, 
  getOperatorTotalPoints,
  getOperatorActiveMachineColumn,
  isOperatorResignedAtPeriod,
  calculateWorkTimeMonths,
  appendOperatorToByWorker,
  generateByWorkerPlantingRow,
  lookupNikFromDateOfJoin,
  formatFactoryForSheet,
  formatLineForSheet,
  normalizeFactoryName,
  normalizeLineName
} from '../utils/ieCalculations';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';
import { fetchLatestStyle } from '../utils/latestStyle';
import { classifyMachine } from '../utils/machineCategory';
import { supabase } from '../utils/supabaseClient';
import { OperatorDetailModal } from './OperatorDetailModal';
import { prefetchOperatorHistory } from '../utils/styleHistory';
import { useStyleHistoryText } from '../i18n/styleHistoryText';
import { MAX_OPERATOR_SCORE, MAX_POINT_PER_MACHINE } from '../utils/maxOperatorScore';
import type { MachineColumnType } from '../utils/ieCalculations';
import { CURRENT_OP_SHOW_LAST_RECORD_POINTS, CurrentOpSnapshot, currentOpKey } from '../utils/currentOperation';
import { getGradeFromRate, GRADE_BENCHMARKS } from '../data/mockData';
import { useLanguage } from '../i18n/LanguageContext';

const formatDate = (dateString: string | undefined) => {
  if (!dateString) return '-';
  // Ambil bagian depannya saja sebelum huruf 'T' (YYYY-MM-DD)
  const cleanDate = dateString.split('T')[0];
  const parts = cleanDate.split('-');
  if (parts.length === 3) {
    const [year, month, day] = parts;
    const monthsName = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const monthStr = monthsName[parseInt(month, 10) - 1] || month;
    return `${day} ${monthStr} ${year}`;
  }
  return cleanDate;
};

interface SkillMatrixTabProps {
  operators: Operator[];
  onAddOperator: (operator: Operator) => void;
  onUpdateOperator: (operator: Operator) => void;
  onDeleteOperator: (id: string) => void;
  userRole?: string;
  selectedLine: string;
  selectedFactory: string;
  selectedMonth?: number;
  selectedYear?: number;
  lineLeaders?: LineLeader[];
  /** Snapshot Current Operation per NIK (record terakhir di bulan terpilih). Terisolasi dari perhitungan lain. */
  currentOpMap?: Map<string, CurrentOpSnapshot>;
}

export const SkillMatrixTab: React.FC<SkillMatrixTabProps> = ({
  operators,
  onAddOperator,
  onUpdateOperator,
  onDeleteOperator,
  userRole = 'viewer',
  selectedLine,
  selectedFactory,
  selectedMonth = 9,
  selectedYear = 2026,
  lineLeaders,
  currentOpMap,
}) => {
  const { t, language } = useLanguage();
  const historyTx = useStyleHistoryText();
  const roleClean = String(userRole || 'viewer').toLowerCase();
  const canEdit = roleClean.includes('editor') || roleClean.includes('master') || roleClean === 'admin';
  const addOpT = t.addOperatorModal;
  const [searchTerm, setSearchTerm] = useState('');
  const [machineFilter, setMachineFilter] = useState<string>('ALL');
  const [selectedGrade, setSelectedGrade] = useState<string>('ALL');
  const [multiskillOnly, setMultiskillOnly] = useState(false);
  const [sortField, setSortField] = useState<'no' | 'name' | 'avgRate' | 'workTime' | 'multiskill' | 'currentOperation'>('no');
  const [sortAsc, setSortAsc] = useState(true);

  // Modals state
  const [selectedOperator, setSelectedOperator] = useState<Operator | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [detailOp, setDetailOp] = useState<Operator | null>(null); // jendela Detail Operator (riwayat style di line ini)
  const [isPointInfoOpen, setIsPointInfoOpen] = useState(false);

  // Halaman di belakang jendela tambah/edit operator dan Point Rating System tidak bisa di-scroll
  useBodyScrollLock(isAddModalOpen || isEditModalOpen || isPointInfoOpen);

  // Form state for add/edit
  const [formData, setFormData] = useState<Partial<Operator>>({});

  // Daftar mesin & kategori dari tabel `machines` di Supabase (dipakai pada form Tambah Operator)
  const [machineList, setMachineList] = useState<{ machine: string; category: string }[]>([]);
  useEffect(() => {
    let alive = true;
    (async () => {
      const { data, error } = await supabase.from('machines').select('machine, category').order('machine');
      if (alive && !error && Array.isArray(data)) setMachineList(data as { machine: string; category: string }[]);
    })();
    return () => { alive = false; };
  }, []);
  const machineGroups = useMemo(() => {
    const g = new Map<string, string[]>();
    machineList.forEach((m) => {
      if (!g.has(m.category)) g.set(m.category, []);
      g.get(m.category)!.push(m.machine);
    });
    return Array.from(g.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [machineList]);

  // Style No otomatis = style terakhir yang berjalan di line yang dipilih pada form tambah operator
  const [styleAuto, setStyleAuto] = useState<{ status: 'idle' | 'loading' | 'ok' | 'none' | 'error'; style?: string; date?: string; reason?: 'outdated' | 'network' }>({ status: 'idle' });
  const [styleManual, setStyleManual] = useState(false); // true = pengguna mengetik sendiri
  const styleManualRef = useRef(false);
  const setStyleManualFlag = (v: boolean) => {
    styleManualRef.current = v;
    setStyleManual(v);
  };

  useEffect(() => {
    if (!isAddModalOpen) {
      setStyleAuto({ status: 'idle' });
      return;
    }
    const fac = String(formData.factory ?? '').trim();
    const ln = String(formData.line ?? '').trim();
    if (!fac || !ln) return;

    // factory / line berubah (atau jendela baru dibuka): style otomatis berlaku lagi untuk line ini
    setStyleManualFlag(false);
    let cancelled = false;
    setStyleAuto({ status: 'loading' });
    const timer = setTimeout(async () => {
      const res = await fetchLatestStyle(fac, ln);
      if (cancelled) return;
      if (!res.ok) {
        setStyleAuto({ status: 'error', reason: res.reason });
      } else if (!res.styleNo) {
        setStyleAuto({ status: 'none' });
      } else {
        setStyleAuto({ status: 'ok', style: res.styleNo, date: res.date });
        if (!styleManualRef.current) setFormData((prev) => ({ ...prev, styleNo: res.styleNo }));
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isAddModalOpen, formData.factory, formData.line]);

  // Date of Join lookup state (Khusus Modal Tambah Operator)
  const [isSearchingDoj, setIsSearchingDoj] = useState<boolean>(false);
  const [dojLookupStatus, setDojLookupStatus] = useState<'idle' | 'found' | 'not_found' | 'error'>('idle');
  const [dojLookupMessage, setDojLookupMessage] = useState<string>('');
  const [allowManualInput, setAllowManualInput] = useState<boolean>(false);

  // Resign modal state
  const [resignTargetOp, setResignTargetOp] = useState<Operator | null>(null);
  const [isResigning, setIsResigning] = useState(false);
  const [resignToast, setResignToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // State untuk penanaman ke datasheet by_worker
  const [plantToByWorker, setPlantToByWorker] = useState<boolean>(true);
  const [isPlanting, setIsPlanting] = useState<boolean>(false);
  const [plantToast, setPlantToast] = useState<{ type: 'success' | 'warning' | 'error'; message: string } | null>(null);
  const [isPdfModalOpen, setIsPdfModalOpen] = useState<boolean>(false);
  const [hasCopiedFormula, setHasCopiedFormula] = useState<boolean>(false);

  const handleCopyPlantingFormula = () => {
    try {
      const cleanFac = formData.factory ?? formatFactoryForSheet(selectedFactory);
      const cleanLine = formData.line ?? formatLineForSheet(selectedLine);
      const dataToGenerate = {
        ...formData,
        factory: cleanFac,
        line: cleanLine,
        points: formData.points !== undefined && formData.points !== null ? formData.points : 0,
        tableCode: formData.tableCode || '1',
        machineName: formData.machineName || '1Needle Lockstitch Auto Trim',
        styleNo: formData.styleNo || 'NB17HQ271140',
        process: formData.process || 'SEWING',
        meta: formData.points === 0 ? 0 : (formData.meta || 844),
        production: formData.points === 0 ? 0 : (formData.production || 780),
        productionRate: formData.points === 0 ? 0 : (formData.productionRate || 92.44),
      };
      // Estimasi baris spreadsheet (di atas 19600)
      const res = generateByWorkerPlantingRow(dataToGenerate, 19625);
      navigator.clipboard.writeText(res.formulaTsvLine);
      setHasCopiedFormula(true);
      setTimeout(() => setHasCopiedFormula(false), 3000);
    } catch (e) {
      console.warn("Gagal menyalin rumus:", e);
    }
  };

  const handleConfirmResign = async () => {
    if (!resignTargetOp) return;
    setIsResigning(true);
    try {
      const success = await setOperatorResigned(
        resignTargetOp.nik,
        resignTargetOp.name,
        resignTargetOp.factory,
        resignTargetOp.line,
        selectedMonth,
        selectedYear
      );

      if (success) {
        onUpdateOperator({
          ...resignTargetOp,
          status: 'RESIGNED',
          resignDate: `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-01`
        });
        setResignToast({
          type: 'success',
          message: `${t.matrix.resignSuccess} ${resignTargetOp.name} (${resignTargetOp.nik})`
        });
      } else {
        setResignToast({
          type: 'error',
          message: t.matrix.resignFailed
        });
      }
    } catch (err) {
      setResignToast({
        type: 'error',
        message: t.matrix.resignFailed
      });
    } finally {
      setIsResigning(false);
      setResignTargetOp(null);
    }
  };

  // Filter and Sort operators
  const filteredOperators = useMemo(() => {
    return operators
      .filter((op) => {
        // Cek apakah operator sudah resign sebelum periode bulan yang dipilih
        // Jika operator baru resign di bulan Maret, maka di bulan Januari & Februari tetap tampil aktif
        const isResigned = isOperatorResignedAtPeriod(op, selectedMonth, selectedYear);
        if (isResigned) {
          return false;
        }

        // 3. Pencarian berdasarkan nama atau NIK
        const matchesSearch =
          op.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
          op.nik.includes(searchTerm);
        if (!matchesSearch) return false;

        // Filter Kategori Mesin
        if (machineFilter === 'LOCKSTITCH' && (op.lockstitch ?? 0) <= 0) return false;
        if (machineFilter === 'OVERLOCK' && (op.overlock ?? 0) <= 0) return false;
        if (machineFilter === 'FLATSEAM' && (op.flatseam ?? 0) <= 0) return false;
        if (machineFilter === 'SPECIAL' && (op.special ?? 0) <= 0) return false;
        if (machineFilter === 'AUTOMATE' && (op.automate ?? 0) <= 0) return false;
        if (machineFilter === 'BUTTON_HOLE' && (op.buttonHole ?? 0) <= 0) return false;
        if (machineFilter === 'BUTTON_SET' && (op.buttonSet ?? 0) <= 0) return false;

        // Multiskill filter
        if (multiskillOnly && getOperatorMultiSkillCount(op) < 2) return false;

        // Filter Grade
        if (selectedGrade !== 'ALL') {
          const totalPts = getOperatorTotalPoints(op);
          const g = getGradeFromTotalPoints(totalPts, totalPts <= 0);
          if (g.grade !== selectedGrade) return false;
        }

        return true;
      })
      .sort((a, b) => {
        // Logika sorting tetap
        let valA: any = a.no;
        let valB: any = b.no;
        if (sortField === 'name') { valA = a.name; valB = b.name; }
        else if (sortField === 'avgRate') { valA = getOperatorTotalPoints(a); valB = getOperatorTotalPoints(b); }
        else if (sortField === 'workTime') { 
          valA = (!isNaN(Number(a.workTimeMonths)) && a.workTimeMonths !== null && a.workTimeMonths !== undefined) ? Number(a.workTimeMonths) : 0; 
          valB = (!isNaN(Number(b.workTimeMonths)) && b.workTimeMonths !== null && b.workTimeMonths !== undefined) ? Number(b.workTimeMonths) : 0; 
        }
        else if (sortField === 'multiskill') { valA = getOperatorMultiSkillCount(a); valB = getOperatorMultiSkillCount(b); }
        else if (sortField === 'currentOperation') {
          valA = (currentOpMap?.get(currentOpKey(a))?.process ?? (a.process || a.currentOperation || '')).toLowerCase();
          valB = (currentOpMap?.get(currentOpKey(b))?.process ?? (b.process || b.currentOperation || '')).toLowerCase();
        }

        if (valA < valB) return sortAsc ? -1 : 1;
        if (valA > valB) return sortAsc ? 1 : -1;
        return 0;
      });
  }, [operators, searchTerm, machineFilter, multiskillOnly, selectedGrade, sortField, sortAsc, selectedMonth, selectedYear, currentOpMap]);

  // Hitung distribusi grade dari seluruh operator aktif di line
  const gradeCounts = useMemo(() => {
    const counts = { ALL: 0, S: 0, A: 0, B: 0, C: 0, HELPER: 0 };
    operators.forEach((op) => {
      const isResigned = isOperatorResignedAtPeriod(op, selectedMonth, selectedYear);
      if (isResigned) return;

      counts.ALL++;
      const totalPts = getOperatorTotalPoints(op);
      const g = getGradeFromTotalPoints(totalPts, totalPts <= 0);
      const opGrade = g.grade as keyof typeof counts;
      if (counts[opGrade] !== undefined) {
        counts[opGrade]++;
      }
    });
    return counts;
  }, [operators, selectedMonth, selectedYear]);

  const handleSort = (field: 'no' | 'name' | 'avgRate' | 'workTime' | 'multiskill' | 'currentOperation') => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(false);
    }
  };

  const handleOpenEdit = (op: Operator) => {
    setSelectedOperator(op);
    setFormData({ ...op });
    setDojLookupStatus('idle');
    setDojLookupMessage('');
    setIsEditModalOpen(true);
  };

  // Lookup operator di sheet "date_of_join" berdasarkan NIK (Multi-Tier: Backend -> Direct GViz CSV Vercel -> Sheets API v4 -> Local state)
  const handleLookupNik = async (nikToSearch: string) => {
    const cleanNik = String(nikToSearch || '').trim();
    if (!cleanNik) {
      setDojLookupStatus('idle');
      setDojLookupMessage('');
      setFormData(prev => ({ ...prev, nik: '', name: '', doj: '', workTimeMonths: 0 }));
      return;
    }

    setIsSearchingDoj(true);
    setDojLookupStatus('idle');
    setDojLookupMessage('');

    try {
      // Panggil Universal Lookup yang otomatis berhasil di AI Studio maupun Vercel
      const foundRecord = await lookupNikFromDateOfJoin(cleanNik);

      if (foundRecord) {
        const tenure = foundRecord.workTimeMonths ?? calculateWorkTimeMonths(foundRecord.doj);
        setFormData(prev => ({
          ...prev,
          nik: cleanNik,
          name: foundRecord.name.toUpperCase(),
          doj: foundRecord.doj || '-',
          workTimeMonths: tenure,
          factory: foundRecord.factory ? formatFactoryForSheet(foundRecord.factory) : prev.factory,
          line: foundRecord.line ? formatLineForSheet(foundRecord.line) : prev.line,
        }));
        setDojLookupStatus('found');
        setDojLookupMessage(`Data valid: ${foundRecord.name} (DOJ: ${foundRecord.doj || '-'} • Masa Kerja: ${tenure} Bulan)`);
      } else {
        // Fallback cek data operator lokal yang sudah termuat di tabel
        const matchInOps = operators.find(o => o.nik && o.nik.trim().toUpperCase() === cleanNik.toUpperCase());
        if (matchInOps && matchInOps.name) {
          const tenure = matchInOps.workTimeMonths || calculateWorkTimeMonths(matchInOps.doj);
          setFormData(prev => ({
            ...prev,
            nik: cleanNik,
            name: matchInOps.name.toUpperCase(),
            doj: matchInOps.doj || '-',
            workTimeMonths: tenure,
            factory: formatFactoryForSheet(matchInOps.factory),
            line: formatLineForSheet(matchInOps.line),
          }));
          setDojLookupStatus('found');
          setDojLookupMessage(`Data ditemukan dari riwayat operator: ${matchInOps.name} (DOJ: ${matchInOps.doj || '-'})`);
        } else {
          setFormData(prev => ({
            ...prev,
            nik: cleanNik,
            name: allowManualInput ? prev.name : '',
            doj: allowManualInput ? prev.doj : '',
            workTimeMonths: allowManualInput ? prev.workTimeMonths : 0
          }));
          setDojLookupStatus('not_found');
          setDojLookupMessage(`NIK "${cleanNik}" belum terdaftar. Anda dapat mengaktifkan "Input Manual" jika operator baru masuk.`);
        }
      }
    } catch (err: any) {
      console.warn("Lookup NIK error:", err);
      setDojLookupStatus('error');
      setDojLookupMessage('Pencarian NIK terhambat jaringan. Anda dapat mengaktifkan opsi input manual di bawah.');
    } finally {
      setIsSearchingDoj(false);
    }
  };

  const handleOpenAdd = () => {
    const cleanFac = formatFactoryForSheet(selectedFactory);
    const cleanLine = formatLineForSheet(selectedLine);

    setFormData({
      nik: '',
      name: '',
      doj: '',
      workTimeMonths: 0,
      factory: cleanFac, // Kolom A murni (e.g. "1")
      line: cleanLine,   // Kolom B murni (e.g. "28" atau "1")
      machineName: '',
      machineCategory: '',
      styleNo: 'NB17HQ271140',
      tableCode: '1',
      process: 'SEWING',
      points: 0, // DEFAULT: 0 POIN (Helper / Belum Dinilai)
      productionRate: 0,
      meta: 0,
      production: 0,
      lockstitch: null,
      overlock: null,
      flatseam: null,
      special: null,
      buttonHole: null,
      buttonSet: null,
    });
    setAllowManualInput(false);
    setDojLookupStatus('idle');
    setDojLookupMessage('');
    setIsSearchingDoj(false);
    setStyleManualFlag(false);
    setStyleAuto({ status: 'idle' });
    setIsAddModalOpen(true);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name || !formData.nik) return;
    onUpdateOperator(formData as Operator);
    setIsEditModalOpen(false);
  };

  const handleSaveAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name || !formData.nik) return;
    if (dojLookupStatus !== 'found' && !allowManualInput) {
      return;
    }
    if (machineList.length > 0 && !machineList.some((m) => m.machine === formData.machineName)) {
      setPlantToast({ type: 'warning', message: 'Pilih Machine Name dari daftar mesin.' });
      return;
    }

    setIsPlanting(true);

    const today = new Date();
    const formattedToday = `${String(today.getDate()).padStart(2, '0')}-${String(today.getMonth() + 1).padStart(2, '0')}-${today.getFullYear()}`;
    const formattedTodayYmd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    // Format Factory dan Line murni untuk sheet
    const facClean = formatFactoryForSheet(formData.factory || selectedFactory);
    const lineClean = formatLineForSheet(formData.line || selectedLine);
    const facNormalized = normalizeFactoryName(facClean);
    const lineNormalized = normalizeLineName(lineClean);

    // Parse nilai poin murni (0, 1, 2, 3 - 0 TETAP 0)
    let rawPoints: number;
    if (typeof formData.points === 'number') {
      rawPoints = formData.points;
    } else if (formData.points !== undefined && formData.points !== null && String(formData.points).trim() !== '') {
      rawPoints = parseInt(String(formData.points), 10);
    } else {
      rawPoints = 0;
    }
    const basePoint = isNaN(rawPoints) ? 0 : Math.min(3, Math.max(0, Math.round(rawPoints)));

    const machineName = String(formData.machineName || '1Needle Lockstitch Auto Trim').trim();
    const machineCat = String(formData.machineCategory || 'LOCKSTITCH').toUpperCase();
    const styleNo = String(formData.styleNo || 'NB17HQ271140').trim();
    const tableCode = String(formData.tableCode || formData.table || '1').trim();
    const process = String(formData.process || 'SEWING').trim();

    // Kategori mesin: MANUAL = helper, tidak pernah dihitung (poin 0, bukan skill mesin)
    const machineCls = classifyMachine(machineCat, machineName);
    const finalPoint = machineCls === 'manual' ? 0 : basePoint;
    const isLock = machineCls === 'lockstitch';
    const isOver = machineCls === 'overlock';
    const isFlat = machineCls === 'flatseam';
    const isSpec = machineCls === 'special';
    const isAuto = machineCls === 'automate';
    const isBH = machineCls === 'buttonHole';
    const isBS = machineCls === 'buttonSet';

    // Production rate: jika poin 0 maka rate 0%, jika poin > 0 berikan rate realistis
    const prodRate = finalPoint === 0 ? 0 : (formData.productionRate || (finalPoint === 1 ? 60 : finalPoint === 2 ? 80 : 92.44));
    const targetMeta = finalPoint === 0 ? 0 : (formData.meta || formData.target || 844);
    const actualProd = finalPoint === 0 ? 0 : (formData.production || formData.actual || Math.round(targetMeta * (prodRate / 100)));

    const newOp: Operator = {
      ...(formData as Operator),
      id: `op-${formData.nik}-${Date.now()}`,
      no: operators.length + 1,
      factory: facNormalized,
      line: lineNormalized,
      status: 'ACTIVE',
      date: formData.date || formattedTodayYmd,
      recordDate: formData.recordDate || formattedTodayYmd,
      machine: machineName,
      machineName: machineName,
      machineCategory: machineCat,
      styleNo: styleNo,
      tableCode: tableCode,
      process: process,
      points: finalPoint, // NILAI 0 TETAP 0
      productionRate: prodRate,
      meta: targetMeta,
      production: actualProd,
      // Poin mesin individual
      lockstitch: isLock ? finalPoint : null,
      overlock: isOver ? finalPoint : null,
      flatseam: isFlat ? finalPoint : null,
      special: isSpec ? finalPoint : null,
      automate: isAuto ? finalPoint : null,
      buttonHole: isBH ? finalPoint : null,
      buttonSet: isBS ? finalPoint : null,
    };

    if (plantToByWorker) {
      try {
        const payloadToAppend = {
          ...newOp,
          factory: facClean, // Kolom A diisi hanya angka (e.g. "1")
          line: lineClean,   // Kolom B diisi nomor line (e.g. "28")
          tableCode: tableCode,
          styleNo: styleNo,
          machineName: machineName,
          machineCategory: machineCat,
          process: process,
          points: finalPoint, // 0 TETAP 0
          productionRate: prodRate,
          meta: targetMeta,
          production: actualProd,
        };

        const res = await appendOperatorToByWorker(payloadToAppend, formattedTodayYmd);
        if (res.success) {
          setPlantToast({
            type: 'success',
            message: addOpT.toastSuccessPlant
              .replace('{name}', newOp.name)
              .replace('{nik}', newOp.nik) + ` [${facClean} / ${lineClean} - ${machineName} - Pts: ${finalPoint}]`,
          });
        } else {
          setPlantToast({
            type: 'warning',
            message: addOpT.toastWarningPlant.replace('{msg}', res.message),
          });
        }
      } catch (err: any) {
        console.warn("Gagal menanamkan ke by_worker:", err);
        setPlantToast({
          type: 'warning',
          message: addOpT.toastWarningPlant.replace('{msg}', err.message || 'Offline'),
        });
      }
    } else {
      setPlantToast({
        type: 'success',
        message: addOpT.toastSuccessAdd
          .replace('{name}', newOp.name)
          .replace('{nik}', newOp.nik),
      });
    }

    setIsPlanting(false);
    onAddOperator(newOp);
    setIsAddModalOpen(false);
  };

  // Export to CSV
  const handleExportCSV = () => {
    const headers = [
      'No',
      'NIK',
      'Nama Operator',
      'Masa Kerja (Bulan)',
      'Current Operation',
      'Lockstitch (Poin)',
      'Overlock (Poin)',
      'Flatseam (Poin)',
      'Special (Poin)',
      'Automate (Poin)',
      'Button Hole (Poin)',
      'Button Set (Poin)',
      'Multiskill Count',
      'Total Poin',
      'Grade'
    ];

    const rows = filteredOperators.map((op, idx) => {
      const totalPts = getOperatorTotalPoints(op);
      const grade = getGradeFromTotalPoints(totalPts, totalPts <= 0);
      const curOp = (currentOpMap?.get(currentOpKey(op))?.process ?? (op.process || op.currentOperation || '-')).replace(/"/g, '""');
      return [
        idx + 1,
        `"${op.nik}"`,
        `"${op.name}"`,
        op.workTimeMonths,
        `"${curOp}"`,
        op.lockstitch ?? '-',
        op.overlock ?? '-',
        op.flatseam ?? '-',
        op.special ?? '-',
        op.automate ?? '-',
        op.buttonHole ?? '-',
        op.buttonSet ?? '-',
        getOperatorMultiSkillCount(op),
        totalPts,
        grade.label
      ].join(',');
    });

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Skill_Matrix_${selectedFactory}_${selectedLine}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Render cell point badge (Maksimal 3 Poin per mesin sesuai standarisasi Kolom N)
  // Bedakan warna pill poin untuk mesin yang sedang aktif digunakan pada Current Operation
  const renderCellPointBadge = (val: number | null | undefined, isCurrentOpMachine: boolean = false, isHelper: boolean = false) => {
    if (val === null || val === undefined || typeof val !== 'number' || isNaN(val) || val <= 0) {
      if (isCurrentOpMachine && !isHelper) {
        return (
          <span 
            className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 shadow-2xs font-mono"
            title={language === 'id' ? 'Mesin sedang aktif digunakan pada Operasi Saat Ini (Belum ada sertifikasi poin)' : 'Active machine in Current Operation (No recorded points yet)'}
          >
            <span>Active</span>
          </span>
        );
      }
      return <span className="text-[#98A8A8] font-mono text-xs">-</span>;
    }
    const cappedPoint = Math.min(3, Math.max(1, Math.round(val)));
    if (isNaN(cappedPoint)) {
      return <span className="text-[#98A8A8] font-mono text-xs">-</span>;
    }

    // PILL MESIN YANG SEDANG DIGUNAKAN PADA CURRENT OPERATION (Warna Khusus Emerald High-Contrast)
    if (isCurrentOpMachine && !isHelper) {
      return (
        <span 
          className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-[11px] font-black bg-emerald-600 text-white border border-emerald-700 shadow-sm ring-2 ring-emerald-400/40 tracking-tight font-mono cursor-default"
          title={language === 'id' ? 'Poin Mesin yang Sedang Digunakan pada Operasi Saat Ini (Current Operation)' : 'Machine Points Currently in Use for Active Current Operation'}
        >
          <span>{cappedPoint} {t.common.points}</span>
        </span>
      );
    }

    // PILL MESIN STANDBY / KOMPETENSI LAINNYA
    return (
      <span 
        className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-gray-100 text-gray-800 border border-gray-300 shadow-2xs tracking-tight font-mono hover:bg-gray-200 transition-colors"
        title={language === 'id' ? 'Kompetensi Mesin Tersertifikasi (Standby)' : 'Certified Machine Competency (Standby)'}
      >
        {cappedPoint} {t.common.points}
      </span>
    );
  };

  return (
    <div className="space-y-5">
      
      {/* Resign Status Toast Notification */}
      {resignToast && (
        <div className={`p-4 rounded-2xl flex items-center justify-between shadow-sm border ${
          resignToast.type === 'success' 
            ? 'bg-emerald-50 border-emerald-200 text-emerald-900' 
            : 'bg-rose-50 border-rose-200 text-rose-900'
        }`}>
          <div className="flex items-center gap-2.5 text-xs font-semibold">
            {resignToast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{resignToast.message}</span>
          </div>
          <button
            onClick={() => setResignToast(null)}
            className="text-xs opacity-70 hover:opacity-100 ml-3 p-1 rounded hover:bg-black/5"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Plant to by_worker Status Toast Notification */}
      {plantToast && (
        <div className={`p-4 rounded-2xl flex items-center justify-between shadow-sm border ${
          plantToast.type === 'success' 
            ? 'bg-emerald-50 border-emerald-200 text-emerald-900' 
            : plantToast.type === 'warning'
            ? 'bg-amber-50 border-amber-200 text-amber-900'
            : 'bg-rose-50 border-rose-200 text-rose-900'
        }`}>
          <div className="flex items-center gap-2.5 text-xs font-semibold">
            {plantToast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : plantToast.type === 'warning' ? (
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{plantToast.message}</span>
          </div>
          <button
            onClick={() => setPlantToast(null)}
            className="text-xs opacity-70 hover:opacity-100 ml-3 p-1 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* --- FILTER GRADE BARU & STANDAR OPERATOR GRADE / IE POINT SYSTEM SEJAJAR DI BAWAHNYA --- */}
      <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200 mb-6 space-y-3.5">
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider shrink-0">{t.matrix.gradeFilter}:</span>
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => setSelectedGrade('ALL')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                selectedGrade === 'ALL' 
                  ? 'bg-slate-900 text-white shadow-sm' 
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {t.common.all} {gradeCounts.ALL > 0 && <span className="ml-1 opacity-80">({gradeCounts.ALL})</span>}
            </button>
            <button
              onClick={() => setSelectedGrade('S')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                selectedGrade === 'S' 
                  ? 'bg-[#6D28D9] text-white shadow-sm' 
                  : 'bg-purple-50 text-[#5B21B6] hover:bg-purple-100'
              }`}
            >
              Grade S {gradeCounts.S > 0 && <span className="ml-1 opacity-90">({gradeCounts.S})</span>}
            </button>
            <button
              onClick={() => setSelectedGrade('A')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                selectedGrade === 'A' 
                  ? 'bg-[#047857] text-white shadow-sm' 
                  : 'bg-emerald-50 text-[#047857] hover:bg-emerald-100'
              }`}
            >
              Grade A {gradeCounts.A > 0 && <span className="ml-1 opacity-90">({gradeCounts.A})</span>}
            </button>
            <button
              onClick={() => setSelectedGrade('B')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                selectedGrade === 'B' 
                  ? 'bg-[#0284c7] text-white shadow-sm' 
                  : 'bg-sky-50 text-[#0284c7] hover:bg-sky-100'
              }`}
            >
              Grade B {gradeCounts.B > 0 && <span className="ml-1 opacity-90">({gradeCounts.B})</span>}
            </button>
            <button
              onClick={() => setSelectedGrade('C')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                selectedGrade === 'C' 
                  ? 'bg-[#d97706] text-white shadow-sm' 
                  : 'bg-amber-50 text-[#d97706] hover:bg-amber-100'
              }`}
            >
              Grade C {gradeCounts.C > 0 && <span className="ml-1 opacity-90">({gradeCounts.C})</span>}
            </button>
            <button
              onClick={() => setSelectedGrade('HELPER')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                selectedGrade === 'HELPER' 
                  ? 'bg-[#475569] text-white shadow-sm' 
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Helper {gradeCounts.HELPER > 0 && <span className="ml-1 opacity-90">({gradeCounts.HELPER})</span>}
            </button>
          </div>
        </div>

        {/* Baris 2: Operator Grade & IE Point System Sejajar di Bawah Filter Grade Tanpa Garis Pembatas Vertikal */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            
            {/* Operator Grade */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-[#475569] flex items-center gap-1 mr-1 shrink-0">
                <Award className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
                <span>{t.matrix.gradeStandard}:</span>
              </span>
              <span className="inline-flex items-center justify-center px-3.5 sm:px-4 py-1 rounded-lg text-xs font-bold bg-[#6D28D9] text-white shadow-2xs tracking-tight" title="Grade S: > 13 Poin (Star Operator)">
                S (&gt;13p)
              </span>
              <span className="inline-flex items-center justify-center px-3.5 sm:px-4 py-1 rounded-lg text-xs font-bold bg-[#047857] text-white shadow-2xs tracking-tight" title="Grade A: 8 – 13 Poin (Skilled Operator)">
                A (8–13p)
              </span>
              <span className="inline-flex items-center justify-center px-3.5 sm:px-4 py-1 rounded-lg text-xs font-bold bg-[#0284c7] text-white shadow-2xs tracking-tight" title="Grade B: 4 – 7 Poin (Competent Operator)">
                B (4–7p)
              </span>
              <span className="inline-flex items-center justify-center px-3.5 sm:px-4 py-1 rounded-lg text-xs font-bold bg-[#d97706] text-white shadow-2xs tracking-tight" title="Grade C: 1 – 3 Poin (Novice Operator)">
                C (&lt;4p)
              </span>
              <span className="inline-flex items-center justify-center px-3.5 sm:px-4 py-1 rounded-lg text-xs font-bold bg-[#475569] text-white shadow-2xs tracking-tight" title="Helper: 0 Poin (Non-Mesin)">
                Helper (0p)
              </span>
              <span
                className="inline-flex items-center justify-center gap-1 px-3.5 sm:px-4 py-1 rounded-lg text-xs font-bold bg-white text-[#475569] border border-slate-300 tracking-tight"
                title={language === 'id'
                  ? `Skor maksimal operator: ${MAX_POINT_PER_MACHINE} poin × ${MAX_OPERATOR_SCORE / MAX_POINT_PER_MACHINE} kategori mesin = ${MAX_OPERATOR_SCORE} poin`
                  : `Maximum operator score: ${MAX_POINT_PER_MACHINE} points × ${MAX_OPERATOR_SCORE / MAX_POINT_PER_MACHINE} machine categories = ${MAX_OPERATOR_SCORE} points`}
              >
                {language === 'id' ? 'Skor Maks' : 'Max Score'}: {MAX_OPERATOR_SCORE}p
              </span>
            </div>

            {/* IE Point System (Sejajar tanpa garis pembatas vertikal) */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-[#475569] flex items-center gap-1 mr-1 shrink-0">
                <Zap className="w-3.5 h-3.5 text-[#2AAFA3]" aria-hidden="true" />
                <span>{t.matrix.legendTitle}:</span>
              </span>
              <span className="inline-flex items-center justify-center px-3 sm:px-3.5 py-1 rounded-lg text-xs font-bold bg-white border border-slate-200 text-slate-700 shadow-2xs tracking-tight" title="0 Poin: Eff 0% (Belum menguasai)">
                0p (0%)
              </span>
              <span className="inline-flex items-center justify-center px-3 sm:px-3.5 py-1 rounded-lg text-xs font-bold bg-amber-50 border border-amber-200 text-amber-800 shadow-2xs tracking-tight" title="1 Poin: Eff 1–60% (Tahap Belajar)">
                1p (1–60%)
              </span>
              <span className="inline-flex items-center justify-center px-3 sm:px-3.5 py-1 rounded-lg text-xs font-bold bg-sky-50 border border-sky-200 text-sky-800 shadow-2xs tracking-tight" title="2 Poin: Eff 61–89% (Standar Produksi)">
                2p (61–89%)
              </span>
              <span className="inline-flex items-center justify-center px-3 sm:px-3.5 py-1 rounded-lg text-xs font-bold bg-emerald-50 border border-emerald-200 text-emerald-800 shadow-2xs tracking-tight" title="3 Poin: Eff >90% (Mahir / Ahli)">
                3p (&gt;90%)
              </span>
            </div>

          </div>

          {/* Tombol Info (i) di ujung kanan baris sejajar */}
          <button
            type="button"
            onClick={() => setIsPointInfoOpen(true)}
            className="w-8 h-8 rounded-xl bg-[#F8FAFC] hover:bg-[#E0F0F0] text-[#475569] hover:text-[#247F77] border border-[#E2E8F0] hover:border-[#BDE5E2] flex items-center justify-center transition-all cursor-pointer shadow-2xs group shrink-0 ml-auto"
            title={t.metrics.pointSystemTitle || "Detail Standar Grade Operator & Sistem Poin IE"}
            aria-label={t.metrics.pointSystemTitle || "Detail Standar Grade Operator & Sistem Poin IE"}
          >
            <Info className="w-4 h-4 text-[#2AAFA3] group-hover:scale-110 transition-transform" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Main Card Container */}
      <div className="bg-white border border-[#E0E8E8] rounded-[20px] overflow-hidden shadow-[0_8px_30px_rgba(48,72,72,0.06)]">
        
        {/* TOP TOOLBAR */}
        <div className="p-4 sm:p-5 bg-white border-b border-[#E0E8E8] flex flex-wrap items-center justify-between gap-3">
          
          {/* Search Bar */}
          <div className="relative flex-grow max-w-md">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#788888]" aria-hidden="true" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t.matrix.searchPlaceholder}
              aria-label={t.matrix.searchPlaceholder}
              className="w-full bg-[#F8F8F8] border border-[#E0E8E8] text-[#304848] text-xs sm:text-sm pl-9 pr-4 py-2.5 rounded-xl focus:border-[#2AAFA3] placeholder:text-[#98A8A8]"
            />
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2.5 ml-auto">
            
            {/* Multi-skill Filter Toggle */}
            <button
              type="button"
              onClick={() => setMultiskillOnly(!multiskillOnly)}
              aria-pressed={multiskillOnly}
              className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer border ${
                multiskillOnly
                  ? 'bg-[#F5EAC5] text-[#8A6A08] border-[#E8D499]'
                  : 'bg-[#F8F8F8] text-[#788888] border-[#E0E8E8] hover:bg-[#E8EEEE]'
              }`}
            >
              <Star className="w-3.5 h-3.5 text-[#D0A018]" aria-hidden="true" />
              <span>{t.matrix.multiSkillOnly}</span>
            </button>

            {/* Export CSV Button */}
            <button
              type="button"
              onClick={handleExportCSV}
              aria-label={t.matrix.exportCSV}
              className="bg-[#E0F0F0] text-[#405858] hover:bg-[#C8D8D8] border border-[#C8D8D8] text-xs font-semibold px-3.5 py-2 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{t.matrix.exportCSV}</span>
            </button>

            {/* Export PDF Button */}
            <button
              type="button"
              onClick={() => setIsPdfModalOpen(true)}
              aria-label={t.matrix.exportPDF || 'Export PDF'}
              className="bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 text-xs font-semibold px-3.5 py-2 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
              title={t.matrix.exportPdfDesc || "Export Laporan PDF Skill Matrix Resmi (A4 Landscape)"}
            >
              <FileDown className="w-3.5 h-3.5 text-rose-600" aria-hidden="true" />
              <span className="hidden sm:inline">{t.matrix.exportPDF || 'Export PDF'}</span>
              <span className="text-[9px] bg-rose-200/80 text-rose-900 px-1.5 py-0.2 rounded font-bold uppercase tracking-wide">A4</span>
            </button>

            {/* Add Operator (Visible for Editor and Admin) */}
            {canEdit && (
              <button
                type="button"
                onClick={handleOpenAdd}
                className="bg-[#D0A018] hover:bg-[#B88C10] text-white text-xs font-semibold px-4 py-2 rounded-xl flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{t.matrix.addOperator}</span>
              </button>
            )}

          </div>
        </div>

        {/* SECONDARY FILTER PILLS */}
        <div className="px-5 py-3 bg-[#F8F8F8] border-b border-[#E0E8E8] flex flex-wrap items-center justify-between gap-2 text-xs">
          
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[#788888] font-semibold flex items-center gap-1 mr-1">
              <Filter className="w-3 h-3 text-[#405858]" aria-hidden="true" />
              {t.matrix.category}:
            </span>
            {[
              { id: 'ALL', label: t.matrix.allMachines },
              { id: 'LOCKSTITCH', label: 'Lockstitch' },
              { id: 'OVERLOCK', label: 'Overlock' },
              { id: 'FLATSEAM', label: 'Flatseam' },
              { id: 'SPECIAL', label: 'Special' },
              { id: 'AUTOMATE', label: 'Automate' },
              { id: 'BUTTON_HOLE', label: 'Button Hole' },
              { id: 'BUTTON_SET', label: 'Button Set' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setMachineFilter(tab.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  machineFilter === tab.id
                    ? 'bg-[#405858] text-white shadow-2xs font-semibold'
                    : 'bg-white text-[#506868] border border-[#E0E8E8] hover:bg-[#E0E8E8]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="text-[11px] text-[#788888] font-medium">
            {t.matrix.showing} <strong className="text-[#304848]">{filteredOperators.length}</strong> {t.matrix.of} {operators.length} {t.matrix.operatorsLabel}
          </div>

        </div>

        {/* TABLE CONTAINER - Freeze Header saat scroll bagian bawah */}
        <div className="overflow-x-auto overflow-y-auto max-h-[72vh] relative scroll-pt-12">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 z-20">
              <tr className="border-b border-gray-200 text-[#405858] font-bold text-[11px] uppercase tracking-wider select-none">
                <th className="sticky top-0 z-20 bg-[#F8F8F8] py-3 px-4 text-center w-12 shadow-[0_1px_0_0_#E5E7EB]">
                  <button
                    type="button"
                    onClick={() => handleSort('no')}
                    className="w-full flex items-center justify-center gap-1 cursor-pointer hover:text-[#2AAFA3] rounded-sm"
                  >
                    <span>{t.matrix.thNo}</span>
                    <ArrowUpDown className="w-3 h-3 text-[#98A8A8]" aria-hidden="true" />
                  </button>
                </th>
                <th className="sticky top-0 z-20 bg-[#F8F8F8] py-3 px-4 text-center w-28 shadow-[0_1px_0_0_#E5E7EB]">{t.matrix.thNik}</th>
                <th className="sticky top-0 z-20 bg-[#F8F8F8] py-3 px-4 text-left shadow-[0_1px_0_0_#E5E7EB]">
                  <button
                    type="button"
                    onClick={() => handleSort('name')}
                    className="w-full flex items-center gap-1 cursor-pointer hover:text-[#2AAFA3] rounded-sm"
                  >
                    <span>{t.matrix.thName}</span>
                    <ArrowUpDown className="w-3 h-3 text-[#98A8A8]" aria-hidden="true" />
                  </button>
                </th>
                <th className="sticky top-0 z-20 bg-[#F8F8F8] py-3 px-4 text-center w-20 shadow-[0_1px_0_0_#E5E7EB]">
                  <button
                    type="button"
                    onClick={() => handleSort('workTime')}
                    className="w-full flex items-center justify-center gap-1 cursor-pointer hover:text-[#2AAFA3] rounded-sm"
                  >
                    <span>{t.matrix.thTenure}</span>
                    <ArrowUpDown className="w-3 h-3 text-[#98A8A8]" aria-hidden="true" />
                  </button>
                </th>

                {/* Current Operation Column */}
                <th className="sticky top-0 z-20 bg-[#F8F8F8] py-3 px-4 text-left min-w-[200px] shadow-[0_1px_0_0_#E5E7EB]">
                  <button
                    type="button"
                    onClick={() => handleSort('currentOperation')}
                    className="w-full flex items-center gap-1 cursor-pointer hover:text-[#2AAFA3] rounded-sm"
                  >
                    <span>{t.matrix.thCurrentOperation || 'Current Operation'}</span>
                    <ArrowUpDown className="w-3 h-3 text-[#98A8A8]" aria-hidden="true" />
                  </button>
                </th>
                
                {/* Machine Columns - Note: Machine names are kept untranslated per user instruction */}
                <th className="sticky top-0 z-20 py-3 px-2 text-center text-[#2AAFA3] bg-[#F4F9F9] border-l border-r border-gray-200 w-28 shadow-[0_1px_0_0_#E5E7EB]">Lockstitch</th>
                <th className="sticky top-0 z-20 py-3 px-2 text-center text-[#2AAFA3] bg-[#F4F9F9] border-r border-gray-200 w-28 shadow-[0_1px_0_0_#E5E7EB]">Overlock</th>
                <th className="sticky top-0 z-20 py-3 px-2 text-center text-[#2AAFA3] bg-[#F4F9F9] border-r border-gray-200 w-28 shadow-[0_1px_0_0_#E5E7EB]">Flatseam</th>
                <th className="sticky top-0 z-20 py-3 px-2 text-center text-[#2AAFA3] bg-[#F4F9F9] border-r border-gray-200 w-28 shadow-[0_1px_0_0_#E5E7EB]">Special / Press</th>
                <th className="sticky top-0 z-20 py-3 px-2 text-center text-[#2AAFA3] bg-[#F4F9F9] border-r border-gray-200 w-28 shadow-[0_1px_0_0_#E5E7EB]">Automate</th>
                <th className="sticky top-0 z-20 py-3 px-2 text-center text-[#2AAFA3] bg-[#F4F9F9] border-r border-gray-200 w-28 shadow-[0_1px_0_0_#E5E7EB]">Button Hole</th>
                <th className="sticky top-0 z-20 py-3 px-2 text-center text-[#2AAFA3] bg-[#F4F9F9] border-r border-gray-200 w-28 shadow-[0_1px_0_0_#E5E7EB]">Button Set</th>
                
                {/* Aggregate Columns */}
                <th className="sticky top-0 z-20 bg-[#F8F8F8] py-3 px-4 text-center w-20 shadow-[0_1px_0_0_#E5E7EB]">
                  <button
                    type="button"
                    onClick={() => handleSort('multiskill')}
                    className="w-full flex items-center justify-center gap-1 cursor-pointer hover:text-[#2AAFA3] rounded-sm"
                  >
                    <span>{t.matrix.thSkill}</span>
                    <ArrowUpDown className="w-3 h-3 text-[#98A8A8]" aria-hidden="true" />
                  </button>
                </th>
                <th className="sticky top-0 z-20 bg-[#F8F8F8] py-3 px-4 text-center w-28 shadow-[0_1px_0_0_#E5E7EB]">
                  <button
                    type="button"
                    onClick={() => handleSort('avgRate')}
                    className="w-full flex items-center justify-center gap-1 cursor-pointer hover:text-[#2AAFA3] rounded-sm"
                  >
                    <span>{t.matrix.thGrade}</span>
                    <ArrowUpDown className="w-3 h-3 text-[#98A8A8]" aria-hidden="true" />
                  </button>
                </th>

                {canEdit && (
                  <th className="sticky top-0 z-20 bg-[#F8F8F8] py-3 px-4 text-center w-20 shadow-[0_1px_0_0_#E5E7EB]">{t.matrix.thAction}</th>
                )}
              </tr>
            </thead>
            
            <tbody className="divide-y divide-gray-200">
              {filteredOperators.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 15 : 14} className="py-12 text-center text-[#788888]">
                    <div className="flex flex-col items-center justify-center">
                      <User className="w-10 h-10 text-[#C8D8D8] mb-2" />
                      <p className="font-semibold text-sm text-[#304848]">{t.matrix.noOperators}</p>
                      <p className="text-xs text-[#788888] mt-1">
                        {operators.length === 0
                          ? `${t.matrix.noDataRegistered} ${selectedFactory} • ${selectedLine}.`
                          : t.matrix.adjustFilter}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredOperators.map((op, idx) => {
                  const totalPoints = getOperatorTotalPoints(op);
                  const isHelper = totalPoints <= 0;
                  const gradeInfo = getGradeFromTotalPoints(totalPoints, isHelper);
                  const isHelperOperator = totalPoints <= 0;
                  const multiCount = getOperatorMultiSkillCount(op);
                  // Current Operation: record terakhir di bulan terpilih (terisolasi dari data peak)
                  const curOpSnap = currentOpMap?.get(currentOpKey(op));
                  const curOpText = curOpSnap?.process ?? (op.process || op.currentOperation || '');
                  const activeMachine: MachineColumnType | null = curOpSnap ? curOpSnap.activeColumn : getOperatorActiveMachineColumn(op);
                  const cellPoint = (col: MachineColumnType, peak: number | null | undefined) =>
                    curOpSnap && CURRENT_OP_SHOW_LAST_RECORD_POINTS && curOpSnap.activeColumn === col ? curOpSnap.points : peak;

                  return (
                    <tr 
                      key={op.id}
                      className={`${idx % 2 === 1 ? 'bg-[#F2F6F6]' : 'bg-white'} hover:bg-[#E8F4F3] transition-colors group`}
                    >
                      {/* No */}
                      <td className="py-3 px-4 text-center font-mono text-gray-500 text-xs">
                        {idx + 1}
                      </td>

                      {/* NIK */}
                      <td className="py-3 px-4 text-center font-mono font-semibold text-gray-700 text-xs">
                        {op.nik}
                      </td>

                      {/* Nama Operator */}
                      <td className="py-3 px-4 text-left">
                        <div>
                          <button
                            type="button"
                            onClick={() => setDetailOp(op)}
                            onMouseEnter={() => prefetchOperatorHistory(String(op.nik || op.id).trim(), historyTx)}
                            onFocus={() => prefetchOperatorHistory(String(op.nik || op.id).trim(), historyTx)}
                            title={language === 'id' ? 'Klik untuk melihat detail dan riwayat style' : 'Click to view details and style history'}
                            className="block max-w-full text-left cursor-pointer"
                          >
                            <span className="font-bold text-gray-800 text-xs block group-hover:text-[#2AAFA3] hover:underline transition-colors">
                              {op.name}
                            </span>
                          </button>
                          <span className="block text-[10px] text-gray-400">
                            DOJ: {formatDate(op.doj)}
                          </span>
                        </div>
                      </td>

                      {/* Masa Kerja */}
                      <td className="py-3 px-4 text-center text-xs font-mono text-gray-600">
                        {!isNaN(Number(op.workTimeMonths)) && op.workTimeMonths !== null && op.workTimeMonths !== undefined && Number(op.workTimeMonths) > 0 
                          ? op.workTimeMonths 
                          : (calculateWorkTimeMonths(op.doj) || 0)}
                      </td>

                      {/* Current Operation */}
                      <td className="py-3 px-4 text-left text-xs text-gray-700 font-medium min-w-[200px]">
                        {curOpText && curOpText !== '-' ? (
                          <div
                            className="flex items-center gap-1.5"
                            title={curOpSnap?.date ? `${curOpText} (${language === 'id' ? 'data terakhir' : 'last record'}: ${curOpSnap.date})` : curOpText}
                          >
                            <span className="font-semibold text-gray-800 group-hover:text-[#2AAFA3] transition-colors leading-snug">
                              {curOpText}
                            </span>
                          </div>
                        ) : (
                          <span className="text-gray-400 font-mono text-xs">-</span>
                        )}
                      </td>

                      {/* Machine Rates - Border vertikal proporsional border-gray-150 (weight-150) */}
                      <td className="py-2.5 px-2 text-center border-l border-r border-gray-150 w-28">{renderCellPointBadge(cellPoint('LOCKSTITCH', op.lockstitch), activeMachine === 'LOCKSTITCH', isHelperOperator)}</td>
                      <td className="py-2.5 px-2 text-center border-r border-gray-150 w-28">{renderCellPointBadge(cellPoint('OVERLOCK', op.overlock), activeMachine === 'OVERLOCK', isHelperOperator)}</td>
                      <td className="py-2.5 px-2 text-center border-r border-gray-150 w-28">{renderCellPointBadge(cellPoint('FLATSEAM', op.flatseam), activeMachine === 'FLATSEAM', isHelperOperator)}</td>
                      <td className="py-2.5 px-2 text-center border-r border-gray-150 w-28">{renderCellPointBadge(cellPoint('SPECIAL', op.special), activeMachine === 'SPECIAL', isHelperOperator)}</td>
                      <td className="py-2.5 px-2 text-center border-r border-gray-150 w-28">{renderCellPointBadge(cellPoint('AUTOMATE', op.automate), activeMachine === 'AUTOMATE', isHelperOperator)}</td>
                      <td className="py-2.5 px-2 text-center border-r border-gray-150 w-28">{renderCellPointBadge(cellPoint('BUTTON_HOLE', op.buttonHole), activeMachine === 'BUTTON_HOLE', isHelperOperator)}</td>
                      <td className="py-2.5 px-2 text-center border-r border-gray-150 w-28">{renderCellPointBadge(cellPoint('BUTTON_SET', op.buttonSet), activeMachine === 'BUTTON_SET', isHelperOperator)}</td>

                      {/* Multiskill Count */}
                      <td className="py-3 px-4 text-center">
                        <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                          multiCount >= 2 
                            ? 'badge-gold' 
                            : 'bg-gray-100 text-gray-600'
                        }`}>
                          {multiCount >= 2 && <Star className="w-3 h-3 fill-current text-[#D0A018]" aria-hidden="true" />}
                          <span>{multiCount}</span>
                        </span>
                      </td>

                      {/* Average Rate & Grade Badge */}
                      <td className="py-3 px-4 text-center">
                        <div className="flex flex-col items-center justify-center">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${gradeInfo.cssBadge} shadow-2xs whitespace-nowrap`}>
                            {gradeInfo.label}
                          </span>
                          {totalPoints > 0 ? (
                            <span className="text-[10px] text-gray-500 font-mono mt-0.5">
                              {totalPoints} {t.common.points}
                            </span>
                          ) : (
                            <span className="text-[10px] text-gray-400 font-mono mt-0.5">
                              0 {t.common.points}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Actions */}
                      {canEdit && (
                        <td className="py-3 px-4 text-center">
                          <div className="flex items-center justify-center space-x-1">
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(op)}
                              aria-label={`Edit ${op.name} (${op.nik})`}
                              className="p-1.5 rounded-lg text-gray-600 hover:bg-gray-100 transition-colors cursor-pointer"
                              title="Edit Data Operator"
                            >
                              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setResignTargetOp(op)}
                              aria-label={`Tandai Resign ${op.name} (${op.nik})`}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                              title="Tandai Operator Resign (Kirim ke Google Sheets)"
                            >
                              <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* BOTTOM MACHINE POINT STATUS LEGEND */}
        <div className="py-3 px-6 bg-gray-50 border-t border-gray-200 flex flex-wrap items-center justify-between gap-3 select-none">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-700 shrink-0">
              <Zap className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>{language === 'id' ? 'Status Poin Mesin:' : 'Machine Point Status:'}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-600 text-white border border-emerald-700 shadow-2xs ring-2 ring-emerald-400/30">
                <span>{language === 'id' ? 'Sedang Digunakan (Current Operation)' : 'Currently in Use (Current Op)'}</span>
              </span>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-gray-100 text-gray-800 border border-gray-300 shadow-2xs">
                <span>{language === 'id' ? 'Kompetensi Standby' : 'Standby Competency'}</span>
              </span>
            </div>
          </div>
        </div>

      </div>

      {/* ADD / EDIT MODAL */}
      {(isAddModalOpen || isEditModalOpen) && createPortal(
        <div className="fixed inset-0 bg-[#304848]/40 backdrop-blur-xs z-50 flex items-center justify-center p-3 overflow-hidden" role="dialog" aria-modal="true">
          <div className="bg-white border border-[#E0E8E8] rounded-[24px] max-w-5xl w-full max-h-[calc(100dvh-1.5rem)] p-5 shadow-2xl animate-fade-in overflow-y-auto">
            
            <div className="flex items-center justify-between pb-3 border-b border-[#E0E8E8] mb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#D9F1EF] text-[#2AAFA3] flex items-center justify-center font-bold">
                  <User className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#304848]">
                    {isAddModalOpen ? addOpT.modalAddTitle : (addOpT.modalEditTitle || t.matrix.editTitle)}
                  </h3>
                </div>
              </div>
              <button
                onClick={() => {
                  setIsAddModalOpen(false);
                  setIsEditModalOpen(false);
                }}
                className="text-[#788888] hover:text-[#304848] p-1 rounded-lg hover:bg-[#F8F8F8] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={isAddModalOpen ? handleSaveAdd : handleSaveEdit} className="space-y-3">
              
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-6 gap-y-3 items-start">
              <div className="space-y-3 min-w-0">
              {/* NIK & SEARCH BAR */}
              <div>
                <label className="block text-xs font-semibold text-[#506868] mb-1">
                  {addOpT.nikLabel} <span className="text-[#e11d48]">*</span>
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      type="text"
                      required
                      autoFocus={isAddModalOpen}
                      placeholder={isAddModalOpen ? addOpT.nikPlaceholderAdd : addOpT.nikPlaceholderEdit}
                      value={formData.nik || ''}
                      onChange={(e) => {
                        const val = e.target.value.trim();
                        setFormData({ ...formData, nik: val });
                        if (isAddModalOpen && dojLookupStatus !== 'idle') {
                          setDojLookupStatus('idle');
                          setDojLookupMessage('');
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && isAddModalOpen) {
                          e.preventDefault();
                          handleLookupNik(formData.nik || '');
                        }
                      }}
                      className="w-full bg-[#F8F8F8] border border-[#E0E8E8] rounded-xl px-3.5 py-2.5 text-xs font-mono text-[#304848] focus:border-[#2AAFA3]"
                    />
                    {isSearchingDoj && (
                      <div className="absolute right-3 top-3">
                        <Loader2 className="w-4 h-4 text-[#2AAFA3] animate-spin" />
                      </div>
                    )}
                  </div>
                  {isAddModalOpen && (
                    <button
                      type="button"
                      onClick={() => handleLookupNik(formData.nik || '')}
                      disabled={isSearchingDoj || !formData.nik}
                      className="bg-[#2AAFA3] hover:bg-[#208E84] text-white px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {isSearchingDoj ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                      <span>{isSearchingDoj ? addOpT.searchingNik : addOpT.searchNikBtn}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* STATUS PENCARIAN SHEET DATE_OF_JOIN */}
              {isAddModalOpen && dojLookupStatus === 'found' && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-2.5 text-xs text-emerald-900 animate-fade-in">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-bold text-emerald-800">{addOpT.dataFoundTitle}</p>
                    <p className="text-[11px] text-emerald-700">
                      <strong>{formData.name}</strong> • {addOpT.joinDateLabel}: <strong>{formData.doj || '-'}</strong> ({addOpT.tenureLabel}: <strong>{formData.workTimeMonths || 0} {addOpT.monthsUnit}</strong>)
                    </p>
                  </div>
                </div>
              )}

              {isAddModalOpen && dojLookupStatus === 'not_found' && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-2 text-xs text-rose-900 animate-fade-in">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div className="space-y-0.5 flex-1">
                      <p className="font-bold text-rose-800">{addOpT.notFoundTitle}</p>
                      <p className="text-[11px] text-rose-700">
                        {dojLookupMessage || addOpT.notFoundDefaultMsg.replace('{nik}', formData.nik || '')}
                      </p>
                    </div>
                  </div>
                  <div className="pt-1 flex items-center justify-between border-t border-rose-200/60">
                    <span className="text-[11px] text-rose-800">{addOpT.hrdQuestion}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setAllowManualInput(!allowManualInput);
                        setDojLookupStatus('found');
                        setDojLookupMessage(addOpT.manualModeActivatedMsg);
                      }}
                      className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                    >
                      {allowManualInput ? addOpT.useLookupBtn : addOpT.enableManualBtn}
                    </button>
                  </div>
                </div>
              )}

              {/* Toggle Input Manual jika ingin diaktifkan tanpa mencari NIK */}
              {isAddModalOpen && dojLookupStatus !== 'not_found' && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !allowManualInput;
                      setAllowManualInput(next);
                      if (next) {
                        setDojLookupStatus('found');
                        setDojLookupMessage(addOpT.manualModeActivatedMsg);
                      }
                    }}
                    className="text-[11px] text-[#2AAFA3] hover:underline font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>{allowManualInput ? addOpT.switchLookupBtn : addOpT.switchManualBtn}</span>
                  </button>
                </div>
              )}

              {/* KOLOM NAMA LENGKAP */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-[#506868]">{addOpT.fullNameLabel}:</label>
                  {isAddModalOpen && !allowManualInput && (
                    <span className="text-[10px] text-[#788888] flex items-center gap-1 font-medium bg-[#F0F5F5] px-2 py-0.5 rounded-md border border-[#E0E8E8]">
                      <Lock className="w-3 h-3 text-[#2AAFA3]" /> {addOpT.autoFromDojBadge}
                    </span>
                  )}
                  {allowManualInput && (
                    <span className="text-[10px] text-amber-700 font-bold bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                      {addOpT.manualInputBadge}
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  required
                  readOnly={isAddModalOpen && !allowManualInput}
                  disabled={isAddModalOpen && !allowManualInput}
                  placeholder={isAddModalOpen && !allowManualInput ? addOpT.namePlaceholderAuto : addOpT.namePlaceholderManual}
                  value={formData.name || ''}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value.toUpperCase() })}
                  className={`w-full rounded-xl px-3.5 py-2.5 text-xs uppercase font-bold ${
                    isAddModalOpen && !allowManualInput
                      ? 'bg-[#F0F5F5] border border-[#D5E2E2] text-[#304848] cursor-not-allowed select-none' 
                      : 'bg-[#F8F8F8] border border-[#E0E8E8] text-[#304848] focus:border-[#2AAFA3]'
                  }`}
                />
              </div>

              {/* KOLOM MASA KERJA & DATE OF JOIN */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-[#506868]">{addOpT.workTenureLabel}:</label>
                    {isAddModalOpen && !allowManualInput && (
                      <span className="text-[10px] text-[#788888] flex items-center gap-1 font-medium">
                        <Lock className="w-2.5 h-2.5 text-[#2AAFA3]" /> {addOpT.autoBadge}
                      </span>
                    )}
                  </div>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    readOnly={isAddModalOpen && !allowManualInput}
                    disabled={isAddModalOpen && !allowManualInput}
                    value={formData.workTimeMonths ?? 0}
                    onChange={(e) => setFormData({ ...formData, workTimeMonths: parseInt(e.target.value, 10) || 0 })}
                    className={`w-full rounded-xl px-3.5 py-2.5 text-xs font-mono font-bold ${
                      isAddModalOpen && !allowManualInput
                        ? 'bg-[#F0F5F5] border border-[#D5E2E2] text-[#304848] cursor-not-allowed select-none' 
                        : 'bg-[#F8F8F8] border border-[#E0E8E8] text-[#304848] focus:border-[#2AAFA3]'
                    }`}
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-[#506868]">{addOpT.dojLabel}:</label>
                    {isAddModalOpen && !allowManualInput && (
                      <span className="text-[10px] text-[#788888] flex items-center gap-1 font-medium">
                        <Lock className="w-2.5 h-2.5 text-[#2AAFA3]" /> {addOpT.autoBadge}
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    readOnly={isAddModalOpen && !allowManualInput}
                    disabled={isAddModalOpen && !allowManualInput}
                    placeholder={isAddModalOpen && !allowManualInput ? "Auto Fill..." : "DD-MM-YYYY"}
                    value={formData.doj || ''}
                    onChange={(e) => setFormData({ ...formData, doj: e.target.value })}
                    className={`w-full rounded-xl px-3.5 py-2.5 text-xs font-mono ${
                      isAddModalOpen && !allowManualInput
                        ? 'bg-[#F0F5F5] border border-[#D5E2E2] text-[#304848] cursor-not-allowed select-none' 
                        : 'bg-[#F8F8F8] border border-[#E0E8E8] text-[#304848] focus:border-[#2AAFA3]'
                    }`}
                  />
                </div>
              </div>

              {/* PENEMPATAN LOKASI PABRIK & LINE (KOLOM A & B DATASHEET BY_WORKER) */}
              <div className="p-3 bg-[#F8FBFB] border border-[#E0E8E8] rounded-xl space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#304848] flex items-center gap-1.5">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#2AAFA3]" />
                    {addOpT.placementSectionTitle}:
                  </span>
                  <span className="text-[10px] font-mono px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded-full font-bold">
                    Status: {addOpT.statusActiveBadge}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-[#788888] mb-1 font-semibold">
                      {addOpT.factoryLabel}:
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="1"
                      value={formData.factory ?? formatFactoryForSheet(selectedFactory)}
                      onChange={(e) => setFormData({ ...formData, factory: e.target.value })}
                      className="w-full bg-white border border-[#D5E2E2] rounded-xl px-3 py-2 text-xs font-bold text-[#304848] focus:border-[#2AAFA3]"
                    />
                    <span className="text-[10px] text-[#809090] mt-0.5 block">{addOpT.factoryHint}</span>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#788888] mb-1 font-semibold">
                      {addOpT.lineLabel}:
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="28"
                      value={formData.line ?? formatLineForSheet(selectedLine)}
                      onChange={(e) => setFormData({ ...formData, line: e.target.value })}
                      className="w-full bg-white border border-[#D5E2E2] rounded-xl px-3 py-2 text-xs font-bold text-[#304848] focus:border-[#2AAFA3]"
                    />
                    <span className="text-[10px] text-[#809090] mt-0.5 block">{addOpT.lineHint}</span>
                  </div>
                </div>
              </div>

              </div>
              <div className="space-y-3 min-w-0">
              {/* DETAIL OPERASI & SPESIFIKASI MESIN GARMEN (KOLOM C, H, I, J, Q) */}
              <div className="p-3 bg-slate-50/80 border border-slate-200 rounded-xl space-y-2.5 text-xs">
                <h4 className="font-bold text-[#304848] flex items-center gap-1.5">
                  <Table className="w-3.5 h-3.5 text-[#2AAFA3]" />
                  {addOpT.specsSectionTitle}:
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {/* Style No (Kolom I) */}
                  <div>
                    <label className="block text-[11px] text-[#607070] mb-1 font-semibold">
                      {addOpT.styleNoLabel}:
                    </label>
                    <input
                      type="text"
                      placeholder="NB17HQ271140"
                      value={formData.styleNo ?? 'NB17HQ271140'}
                      onChange={(e) => {
                        setStyleManualFlag(true);
                        setFormData({ ...formData, styleNo: e.target.value });
                      }}
                      className="w-full bg-white border border-[#D0DCDC] rounded-xl px-3 py-2 text-xs font-mono font-bold text-[#304848] focus:border-[#2AAFA3]"
                    />
                    {isAddModalOpen && styleAuto.status !== 'idle' && (() => {
                      const id = language === 'id';
                      const d = (styleAuto.date || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
                      const dateText = d ? `${d[3]}-${d[2]}-${d[1]}` : '';
                      if (styleAuto.status === 'loading')
                        return <p className="mt-1 text-[10px] text-[#788888]">{id ? 'Mencari style terakhir di line ini...' : 'Looking up the latest style on this line...'}</p>;
                      if (styleAuto.status === 'none')
                        return <p className="mt-1 text-[10px] text-[#788888]">{id ? 'Belum ada data style di line ini. Isi manual.' : 'No style data on this line yet. Enter manually.'}</p>;
                      if (styleAuto.status === 'error' && styleAuto.reason === 'outdated')
                        return <p className="mt-1 text-[10px] text-amber-700">{id ? 'Apps Script belum versi terbaru (aksi getLatestStyle belum ada). Deploy New version, lalu coba lagi.' : 'Apps Script is not the latest version (getLatestStyle is missing). Deploy a New version and try again.'}</p>;
                      if (styleAuto.status === 'error')
                        return <p className="mt-1 text-[10px] text-amber-700">{id ? 'Gagal mengambil style terakhir. Isi manual.' : 'Could not fetch the latest style. Enter manually.'}</p>;
                      if (styleManual && styleAuto.style && String(formData.styleNo || '').trim() !== styleAuto.style)
                        return (
                          <p className="mt-1 text-[10px] text-[#788888]">
                            {id ? 'Style terakhir line ini' : 'Latest style on this line'}: <span className="font-mono font-bold">{styleAuto.style}</span>{' '}
                            <button
                              type="button"
                              onClick={() => {
                                setStyleManualFlag(false);
                                setFormData((prev) => ({ ...prev, styleNo: styleAuto.style }));
                              }}
                              className="font-bold text-[#2AAFA3] hover:underline cursor-pointer"
                            >
                              {id ? 'Pakai' : 'Use'}
                            </button>
                          </p>
                        );
                      return (
                        <p className="mt-1 text-[10px] text-emerald-700">
                          {id ? 'Otomatis dari style terakhir line ini' : 'Auto-filled from the latest style on this line'}
                          {dateText ? ` (${dateText})` : ''}
                        </p>
                      );
                    })()}
                  </div>

                  {/* Table / Style Code (Kolom C) */}
                  <div>
                    <label className="block text-[11px] text-[#607070] mb-1 font-semibold">
                      {addOpT.tableCodeLabel}:
                    </label>
                    <input
                      type="text"
                      placeholder="1"
                      value={formData.tableCode ?? '1'}
                      onChange={(e) => setFormData({ ...formData, tableCode: e.target.value })}
                      className="w-full bg-white border border-[#D0DCDC] rounded-xl px-3 py-2 text-xs font-mono font-bold text-[#304848] focus:border-[#2AAFA3]"
                    />
                  </div>
                </div>

                {isAddModalOpen && machineList.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {/* Nama Mesin: dari tabel machines (Supabase) */}
                    <div>
                      <label className="block text-[11px] text-[#607070] mb-1 font-semibold">
                        {addOpT.machineNameLabel}:
                      </label>
                      <select
                        required
                        value={formData.machineName ?? ''}
                        onChange={(e) => {
                          const m = machineList.find((x) => x.machine === e.target.value);
                          setFormData({
                            ...formData,
                            machineName: m ? m.machine : '',
                            machineCategory: m ? m.category : '',
                          });
                        }}
                        className="w-full bg-white border border-[#D0DCDC] rounded-xl px-3 py-2 text-xs font-semibold text-[#304848] focus:border-[#2AAFA3] cursor-pointer"
                      >
                        <option value="">-- Pilih mesin --</option>
                        {machineGroups.map(([cat, names]) => (
                          <optgroup key={cat} label={cat}>
                            {names.map((n) => (
                              <option key={n} value={n}>{n}</option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </div>

                    {/* Kategori Mesin: otomatis dari mesin yang dipilih */}
                    <div>
                      <label className="block text-[11px] text-[#607070] mb-1 font-semibold">
                        {addOpT.machineCatLabel}:
                      </label>
                      <input
                        type="text"
                        readOnly
                        tabIndex={-1}
                        value={formData.machineCategory ?? ''}
                        placeholder="Otomatis dari mesin"
                        className="w-full bg-[#F1F5F5] border border-[#D0DCDC] rounded-xl px-3 py-2 text-xs font-bold text-[#304848] cursor-not-allowed"
                      />
                    </div>
                  </div>
                ) : (
                  <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {/* Nama Mesin (Kolom H) */}
                  <div>
                    <label className="block text-[11px] text-[#607070] mb-1 font-semibold">
                      {addOpT.machineNameLabel}:
                    </label>
                    <input
                      type="text"
                      list="machine-presets"
                      placeholder="1Needle Lockstitch Auto Trim"
                      value={formData.machineName ?? '1Needle Lockstitch Auto Trim'}
                      onChange={(e) => {
                        const mName = e.target.value;
                        let cat = formData.machineCategory || 'LOCKSTITCH';
                        const upper = mName.toUpperCase();
                        if (upper.includes('FLAT') || upper.includes('COVER')) cat = 'FLATSEAM';
                        else if (upper.includes('OVERLOCK') || upper.includes('OL')) cat = 'OVERLOCK';
                        else if (upper.includes('LOCKSTITCH') || upper.includes('SN')) cat = 'LOCKSTITCH';
                        else if (upper.includes('BUTTON HOLE')) cat = 'BUTTON HOLE';
                        else if (upper.includes('BUTTON SET')) cat = 'BUTTON SET';
                        else if (upper.includes('BARTACK') || upper.includes('PRESS') || upper.includes('SPECIAL')) cat = 'SPECIAL';

                        setFormData({ 
                          ...formData, 
                          machineName: mName,
                          machineCategory: cat 
                        });
                      }}
                      className="w-full bg-white border border-[#D0DCDC] rounded-xl px-3 py-2 text-xs font-semibold text-[#304848] focus:border-[#2AAFA3]"
                    />
                    <datalist id="machine-presets">
                      <option value="1Needle Lockstitch Auto Trim" />
                      <option value="2Needle Flat Seam Auto Trim" />
                      <option value="2Needle Overlock" />
                      <option value="Bartack Auto Trim" />
                      <option value="Button Hole Auto" />
                      <option value="Button Set Auto" />
                      <option value="Coverstitch Machine" />
                      <option value="Press Machine" />
                    </datalist>
                  </div>

                  {/* Kategori Mesin (Kolom Q) */}
                  <div>
                    <label className="block text-[11px] text-[#607070] mb-1 font-semibold">
                      {addOpT.machineCatLabel}:
                    </label>
                    <select
                      value={formData.machineCategory ?? 'LOCKSTITCH'}
                      onChange={(e) => setFormData({ ...formData, machineCategory: e.target.value })}
                      className="w-full bg-white border border-[#D0DCDC] rounded-xl px-3 py-2 text-xs font-bold text-[#304848] focus:border-[#2AAFA3] cursor-pointer"
                    >
                      <option value="LOCKSTITCH">LOCKSTITCH (Single Needle / SN)</option>
                      <option value="OVERLOCK">OVERLOCK (Obras / OL)</option>
                      <option value="FLATSEAM">FLATSEAM (Coverstitch / FS)</option>
                      <option value="SPECIAL">SPECIAL (Bartack / Press)</option>
                      <option value="AUTOMATE">AUTOMATE (Mesin Otomatis)</option>
                      <option value="BUTTON HOLE">BUTTON HOLE (Lubang Kancing)</option>
                      <option value="BUTTON SET">BUTTON SET (Pasang Kancing)</option>
                      <option value="MANUAL">MANUAL (Helper, tidak dihitung)</option>
                    </select>
                  </div>
                </div>
                  </>
                )}

                {/* Proses (Kolom J) */}
                <div>
                  <label className="block text-[11px] text-[#607070] mb-1 font-semibold">
                    {addOpT.processLabel}:
                  </label>
                  <input
                    type="text"
                    placeholder="BIND 3PLIES ARMHOLE / SEWING"
                    value={formData.process ?? 'SEWING'}
                    onChange={(e) => setFormData({ ...formData, process: e.target.value.toUpperCase() })}
                    className="w-full bg-white border border-[#D0DCDC] rounded-xl px-3 py-2 text-xs font-semibold uppercase text-[#304848] focus:border-[#2AAFA3]"
                  />
                </div>
              </div>

              {/* POIN EVALUASI MESIN (KOLOM N DATASHEET BY_WORKER) - 0 POIN TETAP 0 */}
              <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-emerald-950 flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-emerald-600" />
                    {addOpT.pointsSectionTitle}:
                  </h4>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                    (formData.points ?? 0) === 0 
                      ? 'bg-amber-100 text-amber-900 border-amber-300' 
                      : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                  }`}>
                    {(formData.points ?? 0) === 0 ? addOpT.helperBadgeText : addOpT.pointsBadgeText.replace('{points}', String(formData.points))}
                  </span>
                </div>

                {/* Selector 4 Pilihan Cepat: 0, 1, 2, 3 */}
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { pt: 0, label: addOpT.p0Label, desc: addOpT.p0Desc },
                    { pt: 1, label: addOpT.p1Label, desc: addOpT.p1Desc },
                    { pt: 2, label: addOpT.p2Label, desc: addOpT.p2Desc },
                    { pt: 3, label: addOpT.p3Label, desc: addOpT.p3Desc },
                  ].map((item) => {
                    const isSelected = (formData.points ?? 0) === item.pt;
                    return (
                      <button
                        key={item.pt}
                        type="button"
                        onClick={() => {
                          setFormData({
                            ...formData,
                            points: item.pt,
                            productionRate: item.pt === 0 ? 0 : item.pt === 1 ? 60 : item.pt === 2 ? 80 : 92.44,
                            meta: item.pt === 0 ? 0 : 844,
                            production: item.pt === 0 ? 0 : item.pt === 1 ? 506 : item.pt === 2 ? 675 : 781,
                          });
                        }}
                        className={`p-2 rounded-xl text-center border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[#2AAFA3] border-[#2AAFA3] text-white shadow-sm font-bold'
                            : 'bg-white border-emerald-200 text-emerald-900 hover:bg-emerald-100/50'
                        }`}
                      >
                        <div className="text-sm font-extrabold">{item.pt}</div>
                        <div className="text-[10px] leading-tight opacity-90">{item.desc}</div>
                      </button>
                    );
                  })}
                </div>

                {/* Input Angka Langsung (Mendukung ketik '0') */}
                <div className="pt-1 flex items-center justify-between gap-3">
                  <label className="text-[11px] text-emerald-900 font-medium">
                    {addOpT.directInputLabel}:
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={3}
                    step={1}
                    value={formData.points !== undefined && formData.points !== null ? formData.points : 0}
                    onChange={(e) => {
                      const inputStr = e.target.value.trim();
                      const num = inputStr === '' ? 0 : parseInt(inputStr, 10);
                      const safeNum = isNaN(num) ? 0 : Math.min(3, Math.max(0, num));
                      setFormData({
                        ...formData,
                        points: safeNum, // Nilai 0 tersimpan sebagai 0
                        productionRate: safeNum === 0 ? 0 : safeNum === 1 ? 60 : safeNum === 2 ? 80 : 92.44,
                        meta: safeNum === 0 ? 0 : 844,
                        production: safeNum === 0 ? 0 : safeNum === 1 ? 506 : safeNum === 2 ? 675 : 781,
                      });
                    }}
                    className="w-20 bg-white border border-emerald-300 rounded-xl px-2.5 py-1.5 text-center text-xs font-bold font-mono text-emerald-950 focus:border-[#2AAFA3]"
                  />
                </div>
              </div>



              </div>
              </div>

              {/* Form Action Buttons */}
              <div className="pt-3 border-t border-[#E0E8E8] flex items-center justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddModalOpen(false);
                    setIsEditModalOpen(false);
                  }}
                  className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#E0F0F0] text-[#405858] hover:bg-[#C8D8D8] transition-colors cursor-pointer"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={isAddModalOpen && (isSearchingDoj || isPlanting || (dojLookupStatus !== 'found' && !allowManualInput) || !formData.name || !formData.nik)}
                  className="px-5 py-2.5 rounded-xl text-xs font-semibold bg-[#2AAFA3] hover:bg-[#208C82] text-white shadow-sm transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2"
                  title={isAddModalOpen && dojLookupStatus !== 'found' && !allowManualInput ? addOpT.disabledSubmitTooltip : ""}
                >
                  {isPlanting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{addOpT.submitPlanting}</span>
                    </>
                  ) : isAddModalOpen && plantToByWorker ? (
                    <>
                      <Database className="w-3.5 h-3.5" />
                      <span>{addOpT.submitPlantAndSave}</span>
                    </>
                  ) : (
                    <span>{addOpT.submitSave}</span>
                  )}
                </button>
              </div>

            </form>

          </div>
        </div>,
        document.body
      )}

      {/* DETAIL OPERATOR + RIWAYAT STYLE DI LINE INI */}
      <OperatorDetailModal
        operator={detailOp}
        factoryName={detailOp ? normalizeFactoryName(detailOp.factory) : ''}
        lineName={detailOp ? normalizeLineName(detailOp.line) : ''}
        currentOp={detailOp ? currentOpMap?.get(currentOpKey(detailOp)) : undefined}
        onClose={() => setDetailOp(null)}
      />

      {/* RESIGN CONFIRMATION MODAL */}
      {resignTargetOp && (
        <div className="fixed inset-0 bg-[#304848]/40 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E0E8E8] rounded-[24px] max-w-md w-full p-6 shadow-2xl animate-fade-in">
            <div className="flex items-center justify-between pb-3 border-b border-[#E0E8E8] mb-4">
              <div className="flex items-center gap-2 text-[#e11d48]">
                <UserX className="w-5 h-5" />
                <h3 className="text-base font-bold text-[#304848]">{t.matrix.resignTitle}</h3>
              </div>
              <button
                onClick={() => !isResigning && setResignTargetOp(null)}
                disabled={isResigning}
                className="text-[#788888] hover:text-[#304848] p-1 rounded-lg hover:bg-[#F8F8F8] disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs text-[#506868] mb-5">
              <p>{t.matrix.resignConfirmPrompt} <strong className="text-[#e11d48]">RESIGNED</strong>?</p>
              
              <div className="p-3 bg-[#F8F8F8] rounded-xl border border-[#E0E8E8] space-y-1.5 font-mono text-[11px]">
                <div><span className="text-[#788888]">{t.matrix.thName}:</span> <strong className="text-[#304848]">{resignTargetOp.name}</strong></div>
                <div><span className="text-[#788888]">NIK:</span> <strong className="text-[#304848]">{resignTargetOp.nik}</strong></div>
                <div><span className="text-[#788888]">Factory / Line:</span> <strong className="text-[#304848]">{resignTargetOp.factory} / {resignTargetOp.line}</strong></div>
                <div><span className="text-[#788888]">{t.header.period}:</span> <strong className="text-[#304848]">{selectedMonth} / {selectedYear}</strong></div>
              </div>

              <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2 text-amber-900 text-[11px]">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>{t.matrix.resignWarning}</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E0E8E8]">
              <button
                type="button"
                onClick={() => setResignTargetOp(null)}
                disabled={isResigning}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#E0F0F0] text-[#405858] hover:bg-[#C8D8D8] transition-colors cursor-pointer disabled:opacity-50"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                onClick={handleConfirmResign}
                disabled={isResigning}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#e11d48] hover:bg-[#be123c] text-white shadow-sm transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
              >
                {isResigning ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{t.matrix.sendingToSheets}</span>
                  </>
                ) : (
                  <>
                    <UserX className="w-3.5 h-3.5" />
                    <span>{t.matrix.confirmResign}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* IE POINT SYSTEM INFORMATION MODAL */}
      {isPointInfoOpen && createPortal(
        <div 
          className="fixed inset-0 bg-[#304848]/40 backdrop-blur-xs z-50 flex justify-center p-3 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          onClick={() => setIsPointInfoOpen(false)}
        >
          <div 
            className="bg-white border border-[#E0E8E8] rounded-[24px] max-w-4xl w-full p-5 sm:p-6 shadow-2xl animate-fade-in my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between pb-4 border-b border-[#E0E8E8] mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[#E0F0F0] border border-[#BDE5E2] flex items-center justify-center text-[#247F77] shrink-0">
                  <Award className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base sm:text-lg font-bold text-[#304848]">
                      {t.metrics.pointSystemTitle}
                    </h3>
                    <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[#E0F0F0] text-[#247F77] border border-[#BDE5E2]">
                      {t.metrics.pointSystemBadge}
                    </span>
                  </div>
                  <p className="text-xs text-[#788888] mt-1">
                    {t.metrics.pointSystemSubtitle}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsPointInfoOpen(false)}
                className="text-[#788888] hover:text-[#304848] p-1.5 rounded-xl hover:bg-[#F8F8F8] transition-colors cursor-pointer shrink-0 ml-2"
                aria-label={t.common.cancel || "Tutup"}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* SECTION 1: STANDAR EVALUASI GRADE OPERATOR */}
            <div className="my-3 p-3.5 bg-slate-50 border border-slate-200 rounded-2xl">
              <div className="flex items-center gap-2 mb-2.5">
                <Award className="w-4 h-4 text-amber-500 shrink-0" />
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                  {t.matrix.gradeStandard || 'Standar Evaluasi Grade Operator'}:
                </h4>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                {GRADE_BENCHMARKS.map((b) => (
                  <div key={b.grade} className="bg-white border border-slate-200 p-2.5 rounded-xl shadow-2xs flex flex-col justify-between">
                    <div className="flex items-center justify-between mb-1">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${b.cssBadge}`}>
                        {b.label.split(':')[0]}
                      </span>
                      <span className="text-[11px] font-bold text-slate-700 font-mono">
                        {b.label.split(':')[1]?.trim() || ''}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 leading-tight">
                      {b.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* SECTION 2: SISTEM POIN MESIN IE (0 - 3 POIN) */}
            <div className="flex items-center gap-2 mt-4 mb-2">
              <Zap className="w-4 h-4 text-[#2AAFA3] shrink-0" />
              <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                {t.matrix.legendTitle || 'Sistem Poin Mesin IE'}:
              </h4>
            </div>

            {/* 4 Tier Cards Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
              {/* 0 Poin */}
              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl p-4 flex flex-col justify-between hover:border-slate-300 transition-colors">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-[#475569] bg-white border border-[#CBD5E1] px-2.5 py-1 rounded-full shadow-2xs">
                      {t.metrics.p0Points}
                    </span>
                    <span className="text-xs font-extrabold text-[#64748B] font-mono bg-slate-200/80 px-2 py-0.5 rounded-md">
                      {t.metrics.p0Eff}
                    </span>
                  </div>
                  <h5 className="text-xs font-bold text-[#334155] mb-1">
                    {t.metrics.p0Title}
                  </h5>
                  <p className="text-[11px] text-[#64748B] leading-relaxed">
                    {t.metrics.p0Desc}
                  </p>
                </div>
                <div className="mt-3.5 pt-2.5 border-t border-slate-200 flex items-center justify-between text-[10px] text-[#64748B]">
                  <span className="font-semibold">{t.metrics.p0Limit}</span>
                  <div className="w-16 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                    <div className="h-full bg-slate-400 rounded-full" style={{ width: '0%' }} />
                  </div>
                </div>
              </div>

              {/* 1 Poin */}
              <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-2xl p-4 flex flex-col justify-between hover:border-[#F59E0B] transition-colors">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-[#B45309] bg-white border border-[#FCD34D] px-2.5 py-1 rounded-full shadow-2xs">
                      {t.metrics.p1Points}
                    </span>
                    <span className="text-xs font-extrabold text-[#D97706] font-mono bg-amber-100 px-2 py-0.5 rounded-md">
                      {t.metrics.p1Eff}
                    </span>
                  </div>
                  <h5 className="text-xs font-bold text-[#92400E] mb-1">
                    {t.metrics.p1Title}
                  </h5>
                  <p className="text-[11px] text-[#B45309] leading-relaxed">
                    {t.metrics.p1Desc}
                  </p>
                </div>
                <div className="mt-3.5 pt-2.5 border-t border-amber-200 flex items-center justify-between text-[10px] text-[#B45309]">
                  <span className="font-semibold">{t.metrics.p1Limit}</span>
                  <div className="w-16 h-1.5 bg-amber-200 rounded-full overflow-hidden">
                    <div className="h-full bg-amber-500 rounded-full" style={{ width: '50%' }} />
                  </div>
                </div>
              </div>

              {/* 2 Poin */}
              <div className="bg-[#F0F9FF] border border-[#BAE6FD] rounded-2xl p-4 flex flex-col justify-between hover:border-[#0284C7] transition-colors">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-[#0369A1] bg-white border border-[#7DD3FC] px-2.5 py-1 rounded-full shadow-2xs">
                      {t.metrics.p2Points}
                    </span>
                    <span className="text-xs font-extrabold text-[#0284C7] font-mono bg-sky-100 px-2 py-0.5 rounded-md">
                      {t.metrics.p2Eff}
                    </span>
                  </div>
                  <h5 className="text-xs font-bold text-[#075985] mb-1">
                    {t.metrics.p2Title}
                  </h5>
                  <p className="text-[11px] text-[#0369A1] leading-relaxed">
                    {t.metrics.p2Desc}
                  </p>
                </div>
                <div className="mt-3.5 pt-2.5 border-t border-sky-200 flex items-center justify-between text-[10px] text-[#0369A1]">
                  <span className="font-semibold">{t.metrics.p2Limit}</span>
                  <div className="w-16 h-1.5 bg-sky-200 rounded-full overflow-hidden">
                    <div className="h-full bg-sky-500 rounded-full" style={{ width: '75%' }} />
                  </div>
                </div>
              </div>

              {/* 3 Poin */}
              <div className="bg-[#ECFDF5] border border-[#A7F3D0] rounded-2xl p-4 flex flex-col justify-between hover:border-[#059669] transition-colors">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-[#047857] bg-white border border-[#6EE7B7] px-2.5 py-1 rounded-full shadow-2xs">
                      {t.metrics.p3Points}
                    </span>
                    <span className="text-xs font-extrabold text-[#059669] font-mono bg-emerald-100 px-2 py-0.5 rounded-md">
                      {t.metrics.p3Eff}
                    </span>
                  </div>
                  <h5 className="text-xs font-bold text-[#065F46] mb-1">
                    {t.metrics.p3Title}
                  </h5>
                  <p className="text-[11px] text-[#047857] leading-relaxed">
                    {t.metrics.p3Desc}
                  </p>
                </div>
                <div className="mt-3.5 pt-2.5 border-t border-emerald-200 flex items-center justify-between text-[10px] text-[#047857]">
                  <span className="font-semibold">{t.metrics.p3Limit}</span>
                  <div className="w-16 h-1.5 bg-emerald-200 rounded-full overflow-hidden">
                    <div className="h-full bg-emerald-600 rounded-full" style={{ width: '100%' }} />
                  </div>
                </div>
              </div>
            </div>

            {/* Note & Benchmark Info */}
            <div className="p-3.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl text-xs text-[#506868] space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold text-[#304848]">
                <Info className="w-4 h-4 text-[#2AAFA3]" />
                <span>Aturan IE PT. Winners International:</span>
              </div>
              <ul className="list-disc list-inside space-y-1 text-[11px] text-[#64748B] pl-1">
                <li>Setiap jenis mesin memiliki batas penilaian maksimal <strong>3 Poin</strong> per operator.</li>
                <li><strong>Grade Operator</strong> dihitung dari akumulasi total poin seluruh mesin: <strong>Grade S (&gt; 13 Poin)</strong>, <strong>Grade A (8 – 13 Poin)</strong>, <strong>Grade B (4 – 7 Poin)</strong>, <strong>Grade C (1 – 3 Poin)</strong>, <strong>Helper (0 Poin)</strong>.</li>
                <li>Perhitungan efisiensi mengacu pada standar Time Study GSD &amp; MOST Garment Manufacturing.</li>
              </ul>
            </div>

            {/* Footer Close Button */}
            <div className="flex justify-end pt-4 mt-4 border-t border-[#E0E8E8]">
              <button
                type="button"
                onClick={() => setIsPointInfoOpen(false)}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-[#304848] hover:bg-[#203434] text-white shadow-sm transition-colors cursor-pointer"
              >
                {t.common.close}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Export PDF Modal */}
      <ExportPDFModal
        isOpen={isPdfModalOpen}
        onClose={() => setIsPdfModalOpen(false)}
        operators={operators}
        selectedFactory={selectedFactory}
        selectedLine={selectedLine}
        selectedMonth={selectedMonth}
        selectedYear={selectedYear}
        lineLeaders={lineLeaders}
      />

    </div>
  );
};

