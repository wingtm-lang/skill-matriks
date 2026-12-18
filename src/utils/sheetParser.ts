import { Operator, LineLeader } from "../types";
import { calculateWorkTimeMonths } from "./ieCalculations";
import { classifyMachine, isManualCategory } from "./machineCategory";
import { supabase } from "./supabaseClient";

export const DEFAULT_SPREADSHEET_ID = "1tA8YyHxFr1xwGWvdwHLOXaF9q8SjgbDuxDinzuH6kag";
export const CACHE_STORAGE_KEY = "WINNERS_OPERATORS_CACHE_V2";

export function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === "," && !inQuotes) {
      result.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  result.push(current);
  return result;
}

export function formatFactory(raw: any): string {
  if (raw === undefined || raw === null || raw === "") return "Factory 1";
  const str = String(raw).trim();
  if (!str || str === "-") return "Factory 1";
  if (/3\s*a/i.test(str) || /^(?:factory\s*)?3$/i.test(str)) {
    return "Factory 3A";
  }
  if (/3\s*b/i.test(str)) {
    return "Factory 3B";
  }
  if (/^factory\s*\d+/i.test(str)) {
    const num = str.match(/\d+/)?.[0];
    return `Factory ${num}`;
  }
  if (/^\d+$/.test(str)) {
    return `Factory ${str}`;
  }
  if (str.toLowerCase().startsWith("factory")) {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }
  return `Factory ${str}`;
}

export function formatLine(raw: any): string {
  if (raw === undefined || raw === null || raw === "") return "Line 1";
  const str = String(raw).trim();
  if (!str || str === "-") return "Line 1";
  if (/^line\s*\d+/i.test(str)) {
    const num = str.match(/\d+/)?.[0];
    return `Line ${num}`;
  }
  if (/^\d+$/.test(str)) {
    return `Line ${str}`;
  }
  if (str.toLowerCase().startsWith("line")) {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }
  return `Line ${str}`;
}

export function parseSheetRowsToOperators(rows: any[][]): {
  operators: Operator[];
  factories: string[];
  lines: string[];
  lineLeaders: LineLeader[];
} {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { operators: [], factories: [], lines: [], lineLeaders: [] };
  }

  const operatorMap = new Map<string, {
    nik: string;
    name: string;
    doj: string;
    factory: string;
    line: string;
    status: string;
    dateOfResign?: string;
    recordDate?: string;
    workMonth?: number;
    styleNo?: string;
    process?: string;
    machine?: string;
    machineCategory?: string;
    table?: string;
    productionRate?: number;
    pointsRates: number[];
    lockstitchRates: number[];
    overlockRates: number[];
    flatseamRates: number[];
    specialRates: number[];
    buttonHoleRates: number[];
    buttonSetRates: number[];
    automateRates: number[];
  }>();

  // Jika baris pertama adalah header, lewati
  const dataRows = (Array.isArray(rows[0]) && typeof rows[0][0] === "string" && isNaN(Number(rows[0][0])))
    ? rows.slice(1)
    : rows;

  dataRows.forEach((row) => {
    if (!row || row.length === 0) return;

    const rawFactory = row[0] !== undefined && row[0] !== null ? row[0].toString().trim() : "";
    const rawLine = row[1] !== undefined && row[1] !== null ? row[1].toString().trim() : "";
    const rawTable = row[2] !== undefined && row[2] !== null ? row[2].toString().trim() : "";
    const nik = (row[4] || "").toString().trim();
    const name = (row[5] || "").toString().trim();
    const doj = (row[6] || "").toString().trim();

    if (!nik || nik.toLowerCase() === "worker code" || nik.toLowerCase() === "nik") return;

    let rowDate = (row[3] || "").toString().trim();
    if (!rowDate) {
      for (let c = 0; c < Math.min(row.length, 7); c++) {
        const cellVal = (row[c] || "").toString().trim();
        if (
          /^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(cellVal) ||
          /^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}/.test(cellVal) ||
          /^\d{1,2}[-\s/][A-Za-z]{3,10}[-\s/]\d{2,4}/.test(cellVal)
        ) {
          rowDate = cellVal;
          break;
        }
      }
    }

    const rawProdVal = row[12] !== undefined && row[12] !== "" ? row[12] : (row[11] || "");
    const rawProdRate = rawProdVal.toString().replace("%", "").replace(",", ".").trim();
    const prodRate = parseFloat(rawProdRate) || 0;

    const rawPointVal = row[13] !== undefined && row[13] !== "" ? row[13] : "";
    const parsedPoint = parseFloat(rawPointVal.toString().replace(",", ".").replace(/[^0-9.]/g, "").trim()) || 0;
    let pointVal = parsedPoint > 0 ? Math.min(3, Math.max(1, Math.round(parsedPoint))) : 0;
    if (rawPointVal === "" && prodRate > 0) {
      if (prodRate >= 100) pointVal = 3;
      else if (prodRate >= 70) pointVal = 2;
      else pointVal = 1;
    }

    const rawMachineName = (row[7] && row[7].toString().trim()) || "";
    const rawStyleNo = (row[8] && row[8].toString().trim()) || "";
    const rawProcess = (row[9] && row[9].toString().trim()) || "";

    const rawWorkMonth = row[14] !== undefined && row[14] !== null ? row[14].toString().trim() : "";
    const parsedWorkMonth = parseInt(rawWorkMonth, 10);

    const rawDateOfResign = row[15] !== undefined && row[15] !== null ? row[15].toString().trim() : "";

    const rawCatVal = (row[16] && row[16].toString().trim()) || "";
    const machineCategory = rawCatVal.toUpperCase();
    const machineName = rawMachineName.toUpperCase();

    const rawStatusVal = row[17] !== undefined && row[17] !== null ? row[17].toString().trim() : "";
    const status = rawStatusVal || "ACTIVE";

    const formattedFactory = formatFactory(rawFactory);
    const formattedLine = formatLine(rawLine);
    const mapKey = rowDate ? `${nik}_${rowDate}` : nik;

    if (!operatorMap.has(mapKey)) {
      operatorMap.set(mapKey, {
        nik,
        name: name || `Operator ${nik}`,
        doj: doj || "-",
        factory: formattedFactory,
        line: formattedLine,
        status,
        dateOfResign: rawDateOfResign || undefined,
        recordDate: rowDate || undefined,
        workMonth: !isNaN(parsedWorkMonth) && parsedWorkMonth > 0 ? parsedWorkMonth : undefined,
        styleNo: rawStyleNo || undefined,
        process: rawProcess || undefined,
        machine: rawMachineName || undefined,
        machineCategory: rawCatVal || undefined,
        table: rawTable || undefined,
        productionRate: prodRate || undefined,
        pointsRates: [],
        lockstitchRates: [],
        overlockRates: [],
        flatseamRates: [],
        specialRates: [],
        buttonHoleRates: [],
        buttonSetRates: [],
        automateRates: [],
      });
    }

    const op = operatorMap.get(mapKey)!;
    if (pointVal > 0 && !isManualCategory(rawCatVal)) {
        op.pointsRates.push(pointVal);
      }

    if (doj && op.doj === "-") op.doj = doj;
    if (formattedFactory) op.factory = formattedFactory;
    if (formattedLine) op.line = formattedLine;
    if (rawStatusVal) op.status = rawStatusVal;
    if (rawDateOfResign && !op.dateOfResign) op.dateOfResign = rawDateOfResign;
    if (rowDate && !op.recordDate) op.recordDate = rowDate;
    if (name && !op.name) op.name = name;
    if (rawStyleNo) op.styleNo = rawStyleNo;
    if (rawProcess) op.process = rawProcess;
    if (rawMachineName && !op.machine) op.machine = rawMachineName;
    if (rawCatVal && !op.machineCategory) op.machineCategory = rawCatVal;
    if (rawTable && !op.table) op.table = rawTable;
    if (prodRate > 0 && !op.productionRate) op.productionRate = prodRate;
    if (!isNaN(parsedWorkMonth) && parsedWorkMonth > 0 && !op.workMonth) {
      op.workMonth = parsedWorkMonth;
    }

    // Kategori mesin dari kolom Q. MANUAL = helper: tidak pernah dihitung (bukan poin, bukan skill).
    const machineCls = classifyMachine(machineCategory, machineName);
    if (pointVal > 0 && machineCls !== "manual") {
      switch (machineCls) {
        case "lockstitch": op.lockstitchRates.push(pointVal); break;
        case "overlock": op.overlockRates.push(pointVal); break;
        case "flatseam": op.flatseamRates.push(pointVal); break;
        case "buttonHole": op.buttonHoleRates.push(pointVal); break;
        case "buttonSet": op.buttonSetRates.push(pointVal); break;
        case "automate": op.automateRates.push(pointVal); break;
        default: op.specialRates.push(pointVal);
      }
    }
  });

  const formattedOperators: Operator[] = Array.from(operatorMap.values()).map((op, idx) => {
    const calcMax = (rates: number[]): number | null => {
      if (rates.length === 0) return null;
      const max = Math.max(...rates);
      return max > 0 ? Math.min(3, max) : null;
    };

    const lockstitch = calcMax(op.lockstitchRates);
    const overlock = calcMax(op.overlockRates);
    const flatseam = calcMax(op.flatseamRates);
    const special = calcMax(op.specialRates);
    const buttonHole = calcMax(op.buttonHoleRates);
    const buttonSet = calcMax(op.buttonSetRates);
    const automate = calcMax(op.automateRates);

    const activePoints = [lockstitch, overlock, flatseam, special, buttonHole, buttonSet, automate]
      .filter((r): r is number => r !== null && r > 0);

    const totalPoints = activePoints.reduce((a, b) => a + b, 0);

    let overallGrade: "S" | "A" | "B" | "C" | "HELPER" = "HELPER";
    if (totalPoints > 0) {
      if (totalPoints > 13) overallGrade = "S";
      else if (totalPoints >= 8) overallGrade = "A";
      else if (totalPoints >= 4) overallGrade = "B";
      else overallGrade = "C";
    }

    const tenureMonths = op.workMonth || calculateWorkTimeMonths(op.doj) || 0;

    return {
      no: idx + 1,
      id: op.recordDate ? `op-${op.nik}-${op.recordDate}` : `op-${op.nik}-${idx}`,
      nik: op.nik,
      name: op.name,
      doj: op.doj || "-",
      workTimeMonths: tenureMonths,
      workMonth: tenureMonths,
      factory: op.factory,
      line: op.line,
      status: op.status && op.status.trim() ? op.status.trim() : "ACTIVE",
      dateOfResign: op.dateOfResign || undefined,
      resignDate: op.dateOfResign || undefined,
      recordDate: op.recordDate || undefined,
      date: op.recordDate || undefined,
      styleNo: op.styleNo || undefined,
      process: op.process || undefined,
      currentOperation: op.process || undefined,
      machine: op.machine || undefined,
      machineCategory: op.machineCategory || undefined,
      table: op.table || undefined,
      productionRate: op.productionRate || undefined,
      lockstitch,
      overlock,
      flatseam,
      special,
      buttonHole,
      buttonSet,
      automate,
      avgRate: totalPoints,
      points: totalPoints,
      grade: overallGrade,
      overallGrade,
      notes: `Tersinkronisasi dari Google Sheets 'by_worker' (${activePoints.length} jenis mesin dikuasai, total ${totalPoints} poin)`,
    };
  });

  // Ekstraksi struktur pimpinan lini (Kolom AC: Factory R, AD: Line R, AE: Chief, AF: Supervisor, AG: IE)
  const lineLeadersMap = new Map<string, LineLeader>();
  dataRows.forEach((row) => {
    const rawF = row[28] !== undefined && row[28] !== null ? row[28].toString().trim() : "";
    const rawL = row[29] !== undefined && row[29] !== null ? row[29].toString().trim() : "";
    const rawChief = row[30] !== undefined && row[30] !== null ? row[30].toString().trim() : "";
    const rawSpv = row[31] !== undefined && row[31] !== null ? row[31].toString().trim() : "";
    const rawIE = row[32] !== undefined && row[32] !== null ? row[32].toString().trim() : "";

    if (rawF && rawL && (rawChief || rawSpv || rawIE)) {
      const fName = formatFactory(rawF);
      const lName = formatLine(rawL);
      const key = `${fName}_${lName}`;

      if (!lineLeadersMap.has(key)) {
        lineLeadersMap.set(key, {
          factory: fName,
          line: lName,
          chief: rawChief || "-",
          supervisor: (rawSpv && rawSpv !== "-") ? rawSpv : "-",
          ie: rawIE || "-",
        });
      }
    }
  });
  const lineLeaders = Array.from(lineLeadersMap.values());

  const uniqueFactories = Array.from(new Set(formattedOperators.map((o) => o.factory))).sort((a, b) => {
    const matchA = a.match(/\d+/);
    const matchB = b.match(/\d+/);
    const numA = matchA ? parseInt(matchA[0], 10) : NaN;
    const numB = matchB ? parseInt(matchB[0], 10) : NaN;
    if (!isNaN(numA) && !isNaN(numB) && numA !== numB) {
      return numA - numB;
    }
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
  });

  const uniqueLines = Array.from(new Set(formattedOperators.map((o) => o.line))).sort((a, b) => {
    const matchA = a.match(/\d+/);
    const matchB = b.match(/\d+/);
    const numA = matchA ? parseInt(matchA[0], 10) : NaN;
    const numB = matchB ? parseInt(matchB[0], 10) : NaN;
    if (!isNaN(numA) && !isNaN(numB) && numA !== numB) {
      return numA - numB;
    }
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
  });

  return {
    operators: formattedOperators,
    factories: uniqueFactories,
    lines: uniqueLines,
    lineLeaders,
  };
}

const PAGE = 1000; // batas baris per permintaan Supabase
const PARALLEL = 6;

async function fetchAll(table: string, order: string[]): Promise<any[]> {
  const page = async (from: number, count = false) => {
    let q = supabase.from(table).select('*', count ? { count: 'exact' } : undefined);
    order.forEach((c) => { q = q.order(c); });
    const res = await q.range(from, from + PAGE - 1);
    if (res.error) throw new Error(res.error.message);
    return res;
  };
  const first = await page(0, true);
  const rows: any[] = [...(first.data || [])];
  const starts: number[] = [];
  for (let from = PAGE; from < (first.count || 0); from += PAGE) starts.push(from);
  for (let i = 0; i < starts.length; i += PARALLEL) {
    const results = await Promise.all(starts.slice(i, i + PARALLEL).map((f) => page(f)));
    results.forEach((r) => rows.push(...(r.data || [])));
  }
  return rows;
}

// yyyy-MM-dd -> dd-MM-yyyy, sama seperti tampilan di spreadsheet
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('-') : '');
const txt = (v: any) => (v === null || v === undefined ? '' : String(v));

// Nama fungsi dipertahankan agar pemanggil lama tetap jalan. Sumber data: Supabase.
export async function fetchDirectFromGoogleSheets() {
  const [perf, staff] = await Promise.all([
    fetchAll('v_worker_performance', ['id']),
    fetchAll('line_staff', ['factory', 'line']),
  ]);
  // Susunan kolom A..R sama dengan sheet by_worker
  const rows: any[][] = [['Factory']];
  perf.forEach((r) => rows.push([
    r.factory, r.line, txt(r.table_no), dmy(r.work_date), r.nik, txt(r.nama), dmy(r.date_of_join),
    txt(r.machine), txt(r.style_no), txt(r.process), txt(r.meta), txt(r.production),
    txt(r.production_rate), txt(r.poin), txt(r.work_month), dmy(r.date_of_resign),
    txt(r.machine_category), r.status,
  ]));
  // Kolom AC..AG: pimpinan lini
  staff.forEach((s) => {
    const row: any[] = new Array(33).fill('');
    row.splice(28, 5, s.factory, s.line, txt(s.chief), txt(s.supervisor), txt(s.ie));
    rows.push(row);
  });
  return { ...parseSheetRowsToOperators(rows), source: `Supabase (${perf.length} baris)` };
}

// Cache localStorage tidak dipakai lagi: data karyawan tidak disimpan di browser.
export function getStoredOperatorsCache(): {
  operators: Operator[];
  factories: string[];
  lines: string[];
  lineLeaders: LineLeader[];
} | null {
  return null;
}
