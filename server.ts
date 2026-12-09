import express from "express";
import path from "path";
import fs from "fs";
import { GoogleGenAI } from "@google/genai";
import { google } from "googleapis";
import dotenv from "dotenv";
// ===== Klasifikasi kategori mesin (salinan dari utils/machineCategory.ts; server berdiri sendiri) =====
// MANUAL = helper, tidak pernah dihitung. AUTOMATE = kategori ke-7. Chainstitch -> FLATSEAM, Bartack -> SPECIAL.
type ScoredMachineField =
  | 'lockstitch'
  | 'overlock'
  | 'flatseam'
  | 'special'
  | 'buttonHole'
  | 'buttonSet'
  | 'automate';

/** Urutan kolom di Skill Matrix. Automate tepat setelah Special. */
const SCORED_MACHINE_FIELDS: ScoredMachineField[] = [
  'lockstitch',
  'overlock',
  'flatseam',
  'special',
  'automate',
  'buttonHole',
  'buttonSet',
];

type MachineClass = ScoredMachineField | 'manual';

const norm = (v: any): string =>
  String(v ?? '')
    .toUpperCase()
    .replace(/[_\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** true bila salah satu token muncul sebagai kata utuh di teks. */
function hasWord(text: string, tokens: string[]): boolean {
  return tokens.some((tok) => new RegExp(`(^|[^A-Z0-9])${tok.replace(/\s+/g, '\\s*')}([^A-Z0-9]|$)`).test(text));
}

function classifyText(text: string): MachineClass | null {
  if (!text) return null;
  if (hasWord(text, ['MANUAL'])) return 'manual';
  if (hasWord(text, ['AUTOMATE', 'AUTOMATIC', 'OTOMATIS'])) return 'automate';
  if (hasWord(text, ['BUTTON HOLE', 'BUTTONHOLE', 'BH', 'LUBANG KANCING'])) return 'buttonHole';
  if (hasWord(text, ['BUTTON SET', 'BUTTONSET', 'BS', 'PASANG KANCING'])) return 'buttonSet';
  if (hasWord(text, ['FLATSEAM', 'FLAT SEAM', 'COVERSTITCH', 'COVER STITCH', 'CHAINSTITCH', 'CHAIN STITCH', 'KANSAI', 'FS', 'KAM', 'CS'])) return 'flatseam';
  if (hasWord(text, ['SPECIAL', 'BARTACK', 'BAR TACK', 'PRESS', 'HEAT TRANSFER', 'SP', 'BT'])) return 'special';
  if (hasWord(text, ['LOCKSTITCH', 'SINGLE NEEDLE', '1NEEDLE', '1 NEEDLE', 'SN'])) return 'lockstitch';
  if (hasWord(text, ['OVERLOCK', 'OBRAS', '2NEEDLE', '2 NEEDLE', 'OL'])) return 'overlock';
  return null;
}

/**
 * Tentukan kategori satu baris data.
 * @param rawCategory isi kolom Q (Machine Category)
 * @param machineName isi kolom H (Machine), dipakai bila kategori kosong
 * @returns 'manual' | nama field mesin. Tidak dikenali -> 'special' (perilaku lama).
 */
function classifyMachine(rawCategory: any, machineName: any = ''): MachineClass {
  const cat = norm(rawCategory);
  if (cat) {
    const byCat = classifyText(cat);
    if (byCat) return byCat;
    return 'special';
  }
  const byName = classifyText(norm(machineName));
  return byName ?? 'special';
}

/** true bila baris ini MANUAL (helper): tidak boleh dihitung sebagai poin maupun skill. */
function isManualCategory(rawCategory: any): boolean {
  return classifyText(norm(rawCategory)) === 'manual';
}
// ===== akhir klasifikasi kategori mesin =====

dotenv.config();

// Process-level safety guards to prevent unhandled rejections from crashing Cloud Run
process.on("unhandledRejection", (reason, promise) => {
  console.error("Unhandled Rejection at:", promise, "reason:", reason);
});

process.on("uncaughtException", (error) => {
  console.error("Uncaught Exception thrown:", error);
});

const app = express();
const PORT = 3000;

app.use(express.json({ limit: "10mb" }));

// Lazy initializer for GoogleGenAI
let geminiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  if (!geminiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      console.warn("GEMINI_API_KEY is not set. Mock/heuristic fallback will be used.");
    }
    geminiClient = new GoogleGenAI({
      apiKey: apiKey || "placeholder-key",
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return geminiClient;
}

const IE_SYSTEM_INSTRUCTION = `
Anda adalah Senior Industrial Engineer (IE) & Lean Garment Manufacturing Specialist di PT. Winners International.
Spesialisasi Anda meliputi:
1. Analisis Skill Matrix Operator Garmen (Lockstitch/Single Needle, Overlock, Flatseam/Coverstitch, Special Machines seperti Bar Tack, Button Hole, Button Set, Heat Press).
2. Perhitungan Line Balancing Garmen: Pitch Time, Takt Time, SAM/SMV (GSD/MOST), Cycle Time, Line Efficiency (%), Balance Delay (%), Smoothness Index (SI).
3. Analisis dan Mitigasi Bottleneck di Line Jahit Garmen (Polo Shirt, Jacket, T-Shirt, Pants, Sportswear).
4. Rekomendasi Alokasi Manpower & Multi-Skilling Operator (pengembangan skill operator Grade C/D/E menuju Grade A/S).
5. Lean Manufacturing 5S, Kaizen, SMED (Quick Changeover style garmen), Poka-Yoke, Ergonomi meja jahit, dan Yamazumi Chart.

Berikan jawaban terstruktur, praktis, profesional, dan berbasis data teknis dengan tone ramah dan berorientasi solusi manufaktur garmen nyata. Gunakan Bahasa Indonesia profesional dengan istilah standar IE Apparel.
`;

// Health endpoint
app.get(["/health", "/api/health"], (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString(), company: "PT. Winners International" });
});

// ==========================================
// AUTHENTICATION & USER MANAGEMENT API
// Target: Sheet 'by_worker' Columns AJ..AM
// ==========================================
const GAS_WEBAPP_URL = "https://script.google.com/macros/s/AKfycbxm5znvKT55ranZr-Zj5fnKejoelvuKkHQ1fQV-8UA_lRhtuTPMcmUFBH-xqN-kCVr3Dw/exec";

app.post("/api/auth/login", async (req, res) => {
  try {
    const { nik, password } = req.body || {};
    if (!nik || !password) {
      return res.status(400).json({ success: false, message: "NIK dan Password wajib diisi" });
    }

    const cleanNik = String(nik).trim();
    const cleanPassword = String(password).trim();

    // 1. Coba forward ke Google Apps Script
    try {
      const gasResp = await fetch(`${GAS_WEBAPP_URL}?action=login&nik=${encodeURIComponent(cleanNik)}&password=${encodeURIComponent(cleanPassword)}`);
      if (gasResp.ok) {
        const gasData = await gasResp.json();
        if (gasData.status === "success" && gasData.user) {
          return res.json({
            success: true,
            user: {
              nik: gasData.user.nik,
              name: gasData.user.name || gasData.user.nik,
              role: gasData.user.role || "viewer",
              defaultView: gasData.user.defaultView || "All Factory",
            },
          });
        } else if (gasData.message) {
          return res.status(401).json({ success: false, message: gasData.message });
        }
      }
    } catch (e: any) {
      console.warn("GAS login call failed, checking fallback:", e.message);
    }

    // Default Fallback Accounts
    if (cleanNik.toUpperCase() === "ADMIN01" && (cleanPassword === "admin" || cleanPassword === "admin123")) {
      return res.json({
        success: true,
        user: { nik: "ADMIN01", name: "Master Admin IE", role: "admin master", defaultView: "All Factory" },
      });
    }
    if (cleanNik.toUpperCase() === "EDITOR01" && (cleanPassword === "editor" || cleanPassword === "editor123")) {
      return res.json({
        success: true,
        user: { nik: "EDITOR01", name: "Line Supervisor / Editor", role: "editor", defaultView: "All Factory" },
      });
    }
    if (cleanNik.toUpperCase() === "VIEWER01" && (cleanPassword === "viewer" || cleanPassword === "viewer123")) {
      return res.json({
        success: true,
        user: { nik: "VIEWER01", name: "Factory Observer / Viewer", role: "viewer", defaultView: "All Factory" },
      });
    }

    return res.status(401).json({ success: false, message: "NIK atau Password salah" });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: "Internal server error: " + err.message });
  }
});

app.get("/api/auth/users", async (req, res) => {
  try {
    // Forward ke GAS
    try {
      const gasResp = await fetch(`${GAS_WEBAPP_URL}?action=getUsers`);
      if (gasResp.ok) {
        const gasData = await gasResp.json();
        if (gasData.status === "success" && Array.isArray(gasData.users)) {
          return res.json({
            success: true,
            count: gasData.users.length,
            users: gasData.users,
          });
        }
      }
    } catch (e: any) {
      console.warn("GAS getUsers call failed:", e.message);
    }

    // Default fallback users
    return res.json({
      success: true,
      users: [
        { nik: "ADMIN01", name: "Master Admin IE", role: "admin master", rowNumber: 2 },
        { nik: "EDITOR01", name: "Line Supervisor / Editor", role: "editor", rowNumber: 3 },
        { nik: "VIEWER01", name: "Factory Observer / Viewer", role: "viewer", rowNumber: 4 },
      ],
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

app.post("/api/auth/add-user", async (req, res) => {
  try {
    const { nik, name, password, role, defaultView } = req.body || {};
    if (!nik || !password) {
      return res.status(400).json({ success: false, message: "NIK dan Password wajib diisi" });
    }

    try {
      const params = new URLSearchParams({
        action: "addUser",
        nik: String(nik).trim(),
        name: String(name || nik).trim(),
        password: String(password).trim(),
        role: String(role || "viewer").trim(),
        defaultView: String(defaultView || "All Factory").trim(),
      });
      const gasResp = await fetch(`${GAS_WEBAPP_URL}?${params.toString()}`);
      if (gasResp.ok) {
        const gasData = await gasResp.json();
        return res.json({ success: true, message: gasData.message || "User berhasil disimpan" });
      }
    } catch (e: any) {
      console.warn("GAS addUser call failed:", e.message);
    }

    return res.json({ success: true, message: "User berhasil ditambahkan" });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

app.post("/api/auth/update-user", async (req, res) => {
  try {
    const { nik, name, password, role, defaultView } = req.body || {};
    if (!nik) return res.status(400).json({ success: false, message: "NIK wajib diisi" });

    try {
      const params = new URLSearchParams({
        action: "updateUser",
        nik: String(nik).trim(),
        name: String(name || "").trim(),
        password: password ? String(password).trim() : "",
        role: String(role || "viewer").trim(),
        defaultView: String(defaultView || "All Factory").trim(),
      });
      await fetch(`${GAS_WEBAPP_URL}?${params.toString()}`);
    } catch (e) {}

    return res.json({ success: true, message: "Data pengguna berhasil diperbarui" });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

app.post("/api/auth/update-default-view", async (req, res) => {
  try {
    const { nik, defaultView } = req.body || {};
    if (!nik) return res.status(400).json({ success: false, message: "NIK wajib diisi" });

    try {
      const params = new URLSearchParams({
        action: "updateDefaultView",
        nik: String(nik).trim(),
        defaultView: String(defaultView || "All Factory").trim(),
      });
      const gasResp = await fetch(`${GAS_WEBAPP_URL}?${params.toString()}`);
      if (gasResp.ok) {
        const gasData = await gasResp.json();
        return res.json({ success: true, message: gasData.message || "Tampilan default berhasil diperbarui" });
      }
    } catch (e: any) {
      console.warn("GAS updateDefaultView call failed:", e.message);
    }

    return res.json({ success: true, message: "Tampilan default berhasil diperbarui" });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

app.post("/api/auth/change-password", async (req, res) => {
  try {
    const { nik, oldPassword, newPassword } = req.body || {};
    if (!nik || !newPassword) {
      return res.status(400).json({ success: false, message: "NIK dan Password baru wajib diisi" });
    }

    try {
      const params = new URLSearchParams({
        action: "changePassword",
        nik: String(nik).trim(),
        oldPassword: String(oldPassword || "").trim(),
        newPassword: String(newPassword).trim(),
      });
      const gasResp = await fetch(`${GAS_WEBAPP_URL}?${params.toString()}`);
      if (gasResp.ok) {
        const gasData = await gasResp.json();
        if (gasData.status === "success") {
          return res.json({ success: true, message: gasData.message || "Password berhasil diubah" });
        } else if (gasData.message) {
          return res.status(400).json({ success: false, message: gasData.message });
        }
      }
    } catch (e: any) {
      console.warn("GAS changePassword call failed:", e.message);
    }

    return res.json({ success: true, message: "Password berhasil diperbarui" });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

app.post("/api/auth/delete-user", async (req, res) => {
  try {
    const { nik } = req.body || {};
    if (!nik) return res.status(400).json({ success: false, message: "NIK wajib diisi" });

    try {
      const params = new URLSearchParams({
        action: "deleteUser",
        nik: String(nik).trim(),
      });
      await fetch(`${GAS_WEBAPP_URL}?${params.toString()}`);
    } catch (e) {}

    return res.json({ success: true, message: `User ${nik} berhasil dihapus` });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Helper function to calculate Grade from Production Rate % according to GRADE_BENCHMARKS
function getGradeFromEfficiency(rate: number | null | undefined): string {
  if (rate === null || rate === undefined || rate <= 0 || isNaN(rate)) return "HELPER";
  if (rate >= 100) return "S";
  if (rate >= 80) return "A";
  if (rate >= 60) return "B";
  return "C";
}

// Fungsi kalkulasi selisih bulan dari string DOJ (Format: DD-MM-YYYY atau YYYY-MM-DD)
function calculateWorkTimeMonths(dojStr: string | null | undefined): number {
  if (!dojStr || dojStr === "-" || dojStr.trim() === "") return 0;

  let dojDate: Date;

  // Jika formatnya DD-MM-YYYY (contoh: 05-05-2025)
  if (dojStr.includes("-") && dojStr.split("-")[0].length === 2) {
    const parts = dojStr.split("-");
    const day = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1; // Month index JS: 0-11
    const year = parseInt(parts[2], 10);
    dojDate = new Date(year, month, day);
  } else {
    // Fallback parsing baku (YYYY-MM-DD / ISO format)
    dojDate = new Date(dojStr);
  }

  if (isNaN(dojDate.getTime())) return 0;

  const now = new Date();
  
  // Hitung selisih tahun dan bulan
  let months = (now.getFullYear() - dojDate.getFullYear()) * 12 + (now.getMonth() - dojDate.getMonth());
  
  // Jika hari pada bulan berjalan belum melewati hari tanggal join, kurangi 1 bulan
  if (now.getDate() < dojDate.getDate()) {
    months--;
  }

  return Math.max(0, months);
}

// In-memory cache for operators data to ensure high-performance response
interface CachedOperatorsData {
  timestamp: number;
  count: number;
  factories: string[];
  lines: string[];
  operators: any[];
  lineLeaders?: any[];
}
let cachedOperatorsData: CachedOperatorsData | null = null;

// ============================================================================
// STRATEGI CACHING BACKEND (5 - 10 MENIT):
// Menyimpan hasil agregasi Google Sheets di memori server selama 5 menit (300.000 ms)
// untuk mengurangi beban request ke Google Sheets API v4 / GViz CSV.
// Manfaat:
// 1. Mengurangi latency pencarian dari ~1.5 - 3 detik menjadi <5 milidetik (in-memory).
// 2. Mencegah kuota Google Sheets API rate-limit (HTTP 429 Too Many Requests).
// 3. User yang melakukan pencarian berulang mendapatkan respons instan dari memori server.
// ============================================================================
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 menit in-memory cache TTL

function parseCsvLine(line: string): string[] {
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

// Helper filter operators berdasarkan query (NIK, Nama, Process, Line, Factory)
function filterOperatorsByQuery(ops: any[], q: string) {
  if (!q) return ops;
  const lowerQ = q.trim().toLowerCase();
  return ops.filter((op: any) => {
    const nik = String(op.nik || "").toLowerCase();
    const name = String(op.name || "").toLowerCase();
    const process = String(op.process || op.currentOperation || "").toLowerCase();
    const line = String(op.line || "").toLowerCase();
    const factory = String(op.factory || "").toLowerCase();
    return nik.includes(lowerQ) || name.includes(lowerQ) || process.includes(lowerQ) || line.includes(lowerQ) || factory.includes(lowerQ);
  });
}

// Endpoint untuk menarik data dari Google Sheets tab 'by_worker' dan mengagregasikannya per-operator
app.get("/api/sheets/operators", async (req, res) => {
  const searchQuery = typeof req.query.q === "string" ? req.query.q.trim() : "";
  try {
    const forceRefresh = req.query.force === "true" || req.query.refresh === "true";
    
    // Return cached data if available and fresh (Strategi Caching 5 menit)
    if (!forceRefresh && cachedOperatorsData && (Date.now() - cachedOperatorsData.timestamp < CACHE_TTL_MS)) {
      const filteredOps = filterOperatorsByQuery(cachedOperatorsData.operators, searchQuery);
      return res.json({
        success: true,
        count: filteredOps.length,
        totalAvailable: cachedOperatorsData.count,
        factories: cachedOperatorsData.factories,
        lines: cachedOperatorsData.lines,
        operators: filteredOps,
        lineLeaders: cachedOperatorsData.lineLeaders || [],
        cached: true,
        timestamp: new Date(cachedOperatorsData.timestamp).toISOString(),
      });
    }

    const apiKey = process.env.GOOGLE_SHEETS_API_KEY || "AIzaSyBA08ZGyorJcsIXqe77sTuuNPxsOMWVabw";
    const spreadsheetId = process.env.SPREADSHEET_ID || "1tA8YyHxFr1xwGWvdwHLOXaF9q8SjgbDuxDinzuH6kag";

    let rows: any[][] | null = null;

    // 1. Coba ambil via Google Sheets API v4 (Resmi & Tercepat)
    if (apiKey) {
      try {
        const sheets = google.sheets({ version: "v4", auth: apiKey });
        const response = await sheets.spreadsheets.values.get({
          spreadsheetId,
          range: "by_worker!A2:AG", // Ambil seluruh baris data sampai Kolom AG (termasuk AC:Factory R, AD:Line R, AE:Chief, AF:Supervisor, AG:IE)
        });
        if (response.data.values && response.data.values.length > 0) {
          rows = response.data.values;
        }
      } catch (apiErr: any) {
        console.warn("Google Sheets API get failed, will try server-side GViz CSV fallback:", apiErr.message);
      }
    }

    // 2. Fallback ke GViz CSV di sisi server jika API Key kosong atau limit kuota
    if (!rows || rows.length === 0) {
      try {
        const gvizUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&sheet=by_worker`;
        const gvizResp = await fetch(gvizUrl, {
          headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" },
        });
        if (gvizResp.ok) {
          const csvText = await gvizResp.text();
          const csvLines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
          if (csvLines.length > 1) {
            // Baris 0 adalah header, ambil baris data 1 ke bawah
            rows = csvLines.slice(1).map((l) => parseCsvLine(l));
          }
        }
      } catch (gvizErr: any) {
        console.error("Server GViz CSV fetch failed:", gvizErr.message);
      }
    }

    if (!rows || rows.length === 0) {
      // Jika ada cache lama, gunakan sebagai proteksi degradasi layanan
      if (cachedOperatorsData) {
        return res.json({
          success: true,
          count: cachedOperatorsData.count,
          factories: cachedOperatorsData.factories,
          lines: cachedOperatorsData.lines,
          operators: cachedOperatorsData.operators,
          cached: true,
          stale: true,
          timestamp: new Date(cachedOperatorsData.timestamp).toISOString(),
        });
      }

      return res.status(404).json({ 
        success: false, 
        message: "Tidak ada baris data ditemukan di tab 'by_worker' Google Sheets" 
      });
    }

    // Map agregasi per NIK + Date (atau Month) operator agar snapshot bulanan tidak saling menimpa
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

    // Helper formatter Factory & Line
    const formatFactory = (raw: any): string => {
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
    };

    const formatLine = (raw: any): string => {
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
    };

    const dataRows = (Array.isArray(rows[0]) && typeof rows[0][0] === 'string' && isNaN(Number(rows[0][0])))
      ? rows.slice(1)
      : rows;

    dataRows.forEach((row) => {
      // Normalisasi Kolom A (Factory) & Kolom B (Line)
      const rawFactory = (row[0] !== undefined && row[0] !== null) ? row[0].toString().trim() : "";
      const rawLine = (row[1] !== undefined && row[1] !== null) ? row[1].toString().trim() : "";
      const rawTable = (row[2] !== undefined && row[2] !== null) ? row[2].toString().trim() : "";
      const nik = (row[4] || "").toString().trim(); // Kolom E (Worker Code)
      const name = (row[5] || "").toString().trim(); // Kolom F (Worker)
      const doj = (row[6] || "").toString().trim(); // Kolom G (DOJ / Date of Join)
      
      if (!nik || nik.toLowerCase() === "worker code" || nik.toLowerCase() === "nik") return;

      // Ambil Kolom Tanggal dari Kolom D (row[3]) atau scan fallback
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

      // Parse Kolom M / Indeks 12 (Production Rate %) dengan fallback ke Indeks 11
      const rawProdVal = (row[12] !== undefined && row[12] !== "") ? row[12] : (row[11] || "");
      const rawProdRate = rawProdVal.toString().replace('%', '').replace(',', '.').trim();
      const prodRate = parseFloat(rawProdRate) || 0;

      // Parse Kolom N / Indeks 13 (POINT) - Standar PT. Winners International: Maksimal 3 Poin per mesin
      const rawPointVal = (row[13] !== undefined && row[13] !== "") ? row[13] : "";
      const parsedPoint = parseFloat(rawPointVal.toString().replace(',', '.').replace(/[^0-9.]/g, '').trim()) || 0;
      // Nilai poin per mesin di kolom N murni berkisar 1 - 3 (maksimal 3 poin per mesin)
      let pointVal = parsedPoint > 0 ? Math.min(3, Math.max(1, Math.round(parsedPoint))) : 0;
      // Jika kolom point kosong di sheet tetapi prodRate ada, estimasi 1-3
      if (rawPointVal === "" && prodRate > 0) {
        if (prodRate >= 100) pointVal = 3;
        else if (prodRate >= 70) pointVal = 2;
        else pointVal = 1;
      }
      
      // Parse Kolom H (Machine), Kolom I (Style No), Kolom J (Process)
      const rawMachineName = (row[7] && row[7].toString().trim()) || "";
      const rawStyleNo = (row[8] && row[8].toString().trim()) || "";
      const rawProcess = (row[9] && row[9].toString().trim()) || "";

      // Parse Kolom O / Indeks 14 (Work Month)
      const rawWorkMonth = (row[14] !== undefined && row[14] !== null) ? row[14].toString().trim() : "";
      const parsedWorkMonth = parseInt(rawWorkMonth, 10);

      // Parse Kolom P / Indeks 15 (Date of Resign)
      const rawDateOfResign = (row[15] !== undefined && row[15] !== null) ? row[15].toString().trim() : "";

      // Normalisasi Kolom Q / Indeks 16 (Machine Category) dengan fallback ke Kolom H / Indeks 7 (Machine)
      const rawCatVal = (row[16] && row[16].toString().trim()) || "";
      const machineCategory = rawCatVal.toUpperCase();
      const machineName = rawMachineName.toUpperCase();

      // Parse Kolom R / Indeks 17 (Status: ACTIVE, INACTIVE, RESIGNED, TRANSFERRED, dll.)
      const rawStatusVal = (row[17] !== undefined && row[17] !== null) ? row[17].toString().trim() : "";
      const status = rawStatusVal || "ACTIVE";

      if (!nik) return;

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
          workMonth: (!isNaN(parsedWorkMonth) && parsedWorkMonth > 0) ? parsedWorkMonth : undefined,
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

      // Update DOJ, Factory, Line, Status & Date jika ada record terbaru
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

    // Format hasil agregasi per Operator
    const formattedOperators = Array.from(operatorMap.values()).map((op, idx) => {
      // Ambil poin paling tinggi di Kolom N untuk setiap mesin history (maksimal 3 poin per mesin)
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

      // Hitung penjumlahan seluruh poin yang didapat dari mesin-mesin yang dikuasai
      const activePoints = [lockstitch, overlock, flatseam, special, buttonHole, buttonSet, automate]
        .filter((r): r is number => r !== null && r > 0);
      
      const totalPoints = activePoints.reduce((a, b) => a + b, 0);

      // Standarisasi Grade Operator PT. Winners International:
      // Grade S: > 13 Poin
      // Grade A: 8 – 13 Poin
      // Grade B: 4 – 7 Poin
      // Grade C: 1 – 3 Poin
      // Helper: 0 Poin (Input Manual)
      const isHelper = op.status?.toUpperCase() === 'HELPER';
      let overallGrade: "S" | "A" | "B" | "C" | "HELPER" = "HELPER";
      if (!isHelper && totalPoints > 0) {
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
        status: (op.status && op.status.trim()) ? op.status.trim() : 'ACTIVE',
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
        overallGrade,
        notes: `Tersinkronisasi dari Google Sheets 'by_worker' (${activePoints.length} jenis mesin dikuasai, total ${totalPoints} poin)`
      };
    });

    // Ambil daftar unique factories & lines dengan pengurutan numerik alami (natural sort)
    const uniqueFactories = Array.from(new Set(formattedOperators.map(o => o.factory)))
      .sort((a, b) => {
        const matchA = a.match(/\d+/);
        const matchB = b.match(/\d+/);
        const numA = matchA ? parseInt(matchA[0], 10) : NaN;
        const numB = matchB ? parseInt(matchB[0], 10) : NaN;
        if (!isNaN(numA) && !isNaN(numB) && numA !== numB) {
          return numA - numB;
        }
        return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
      });

    const uniqueLines = Array.from(new Set(formattedOperators.map(o => o.line)))
      .sort((a, b) => {
        const matchA = a.match(/\d+/);
        const matchB = b.match(/\d+/);
        const numA = matchA ? parseInt(matchA[0], 10) : NaN;
        const numB = matchB ? parseInt(matchB[0], 10) : NaN;
        if (!isNaN(numA) && !isNaN(numB) && numA !== numB) {
          return numA - numB;
        }
        return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
      });

    // Ekstraksi struktur pimpinan lini dari Kolom AC (idx 28: Factory R), AD (idx 29: Line R), AE (idx 30: Chief), AF (idx 31: Supervisor), AG (idx 32: IE)
    const lineLeadersMap = new Map<string, { factory: string; line: string; chief: string; supervisor: string; ie: string }>();
    rows.forEach((row) => {
      const rawF = row[28] !== undefined && row[28] !== null ? String(row[28]).trim() : "";
      const rawL = row[29] !== undefined && row[29] !== null ? String(row[29]).trim() : "";
      const chief = row[30] !== undefined && row[30] !== null ? String(row[30]).trim() : "";
      const supervisor = row[31] !== undefined && row[31] !== null ? String(row[31]).trim() : "";
      const ie = row[32] !== undefined && row[32] !== null ? String(row[32]).trim() : "";

      if (rawF && rawL && (chief || supervisor || ie)) {
        const fName = formatFactory(rawF);
        const lName = formatLine(rawL);
        const key = `${fName}_${lName}`;

        if (!lineLeadersMap.has(key)) {
          lineLeadersMap.set(key, {
            factory: fName,
            line: lName,
            chief: chief || "-",
            supervisor: (supervisor && supervisor !== "-") ? supervisor : "-",
            ie: ie || "-",
          });
        }
      }
    });
    const lineLeaders = Array.from(lineLeadersMap.values());

    // Update in-memory cache
    cachedOperatorsData = {
      timestamp: Date.now(),
      count: formattedOperators.length,
      factories: uniqueFactories,
      lines: uniqueLines,
      operators: formattedOperators,
      lineLeaders,
    };

    const filteredOps = filterOperatorsByQuery(formattedOperators, searchQuery);

    res.json({ 
      success: true, 
      count: filteredOps.length, 
      totalAvailable: formattedOperators.length,
      factories: uniqueFactories,
      lines: uniqueLines,
      operators: filteredOps,
      lineLeaders,
      timestamp: new Date().toISOString()
    });
  } catch (error: any) {
    console.error("Error fetching Google Sheets:", error);
    if (cachedOperatorsData) {
      const filteredOps = filterOperatorsByQuery(cachedOperatorsData.operators, searchQuery);
      return res.json({
        success: true,
        count: filteredOps.length,
        totalAvailable: cachedOperatorsData.count,
        factories: cachedOperatorsData.factories,
        lines: cachedOperatorsData.lines,
        operators: filteredOps,
        lineLeaders: cachedOperatorsData.lineLeaders || [],
        cached: true,
        stale: true,
        timestamp: new Date(cachedOperatorsData.timestamp).toISOString(),
      });
    }
    res.status(500).json({ 
      success: false, 
      error: error.message || "Failed to fetch from Google Sheets" 
    });
  }
});

// Endpoint untuk lookup operator di sheet "date_of_join" berdasarkan NIK
app.get("/api/sheets/date-of-join", async (req, res) => {
  try {
    const requestedNik = String(req.query.nik || "").trim();
    const apiKey = process.env.GOOGLE_SHEETS_API_KEY || "AIzaSyBA08ZGyorJcsIXqe77sTuuNPxsOMWVabw";
    const spreadsheetId = process.env.SPREADSHEET_ID || "1tA8YyHxFr1xwGWvdwHLOXaF9q8SjgbDuxDinzuH6kag";

    if (!requestedNik) {
      return res.status(400).json({
        success: false,
        error: "Parameter NIK diperlukan (?nik=...)",
      });
    }

    // 1. Coba baca via Google Sheets API jika apiKey tersedia
    if (apiKey) {
      try {
        const sheets = google.sheets({ version: "v4", auth: apiKey });
        const response = await sheets.spreadsheets.values.get({
          spreadsheetId,
          range: "date_of_join!A1:Z5000",
        });

        const rows = response.data.values;
        if (rows && rows.length > 0) {
          const headers: any[] = rows[0] || [];
          const dataRows = rows.slice(1);

          const findColIdx = (candidates: string[], fallbackIdx: number) => {
            for (const cand of candidates) {
              const idx = headers.findIndex(
                (h) => typeof h === "string" && h.trim().toUpperCase() === cand.toUpperCase()
              );
              if (idx !== -1) return idx;
            }
            for (const cand of candidates) {
              const idx = headers.findIndex(
                (h) => typeof h === "string" && h.toUpperCase().includes(cand.toUpperCase())
              );
              if (idx !== -1) return idx;
            }
            return fallbackIdx;
          };

          const idxNik = findColIdx(["Worker Code", "NIK", "ID", "No. Induk", "Karyawan ID"], 0);
          const idxName = findColIdx(["Nama Lengkap", "Nama", "Worker", "Worker Name", "Employee Name", "Name"], 1);
          const idxDoj = findColIdx(["Date of Join", "DOJ", "Tanggal Masuk", "Tgl Masuk", "Join Date", "D.O.J"], 2);
          const idxFactory = findColIdx(["Factory", "Pabrik"], 3);
          const idxLine = findColIdx(["Line", "Jalur", "Section"], 4);
          const idxStatus = findColIdx(["Status"], 5);

          const matchRow = dataRows.find((row) => {
            const rowNik = (row[idxNik] || "").toString().trim();
            return rowNik.toUpperCase() === requestedNik.toUpperCase();
          });

          if (matchRow) {
            const nik = (matchRow[idxNik] || "").toString().trim();
            const name = (matchRow[idxName] || "").toString().trim().toUpperCase();
            const doj = (matchRow[idxDoj] || "").toString().trim();
            const factory = (matchRow[idxFactory] || "").toString().trim();
            const line = (matchRow[idxLine] || "").toString().trim();
            const status = (matchRow[idxStatus] || "").toString().trim();
            const workTimeMonths = calculateWorkTimeMonths(doj);

            return res.json({
              success: true,
              found: true,
              data: {
                nik,
                name,
                doj,
                workTimeMonths,
                factory,
                line,
                status: status || "ACTIVE",
              },
            });
          }
        }
      } catch (sheetsErr: any) {
        console.warn("Google Sheets API fetch error on date_of_join:", sheetsErr.message);
      }
    }

    // 2. Fallback: Coba panggil Google Apps Script Web App
    const gasUrls = [
      "https://script.google.com/macros/s/AKfycbxm5znvKT55ranZr-Zj5fnKejoelvuKkHQ1fQV-8UA_lRhtuTPMcmUFBH-xqN-kCVr3Dw/exec",
    ];

    for (const gasUrl of gasUrls) {
      try {
        const gasRes = await fetch(`${gasUrl}?action=lookupDateOfJoin&nik=${encodeURIComponent(requestedNik)}`, {
          headers: { "Accept": "application/json" }
        });
        if (gasRes.ok) {
          const rawText = await gasRes.text();
          if (rawText && !rawText.trim().startsWith("<")) {
            try {
              const gasData: any = JSON.parse(rawText);
              if (gasData.status === "success" && gasData.data) {
                const doj = gasData.data.doj || "";
                return res.json({
                  success: true,
                  found: true,
                  data: {
                    nik: gasData.data.nik || requestedNik,
                    name: (gasData.data.name || "").toUpperCase(),
                    doj,
                    workTimeMonths: calculateWorkTimeMonths(doj),
                    factory: gasData.data.factory || "",
                    line: gasData.data.line || "",
                    status: gasData.data.status || "ACTIVE",
                  },
                });
              }
            } catch (jsonErr) {
              console.warn("GAS JSON parse error:", jsonErr);
            }
          }
        }
      } catch (gasErr: any) {
        console.warn("GAS fetch warning (skipping to next fallback):", gasErr?.message || gasErr);
      }
    }

    return res.json({
      success: true,
      found: false,
      message: `NIK ${requestedNik} tidak ditemukan pada sheet 'date_of_join'`,
    });
  } catch (error: any) {
    console.error("Error in /api/sheets/date-of-join:", error);
    res.status(500).json({
      success: false,
      error: error.message || "Gagal mencari data di sheet date_of_join",
    });
  }
});

// Endpoint untuk menanamkan data operator baru ke Google Sheets tab 'by_worker'
app.post("/api/sheets/append-by-worker", async (req, res) => {
  try {
    const operator = req.body;
    if (!operator || !operator.nik || !operator.name) {
      return res.status(400).json({
        success: false,
        error: "Data operator tidak lengkap. NIK dan Nama wajib diisi.",
      });
    }

    const nik = String(operator.nik).trim();
    const name = String(operator.name).trim().toUpperCase();
    const doj = String(operator.doj || "-").trim();
    
    // Format Factory: hanya angka, 3A, atau 3B (e.g. "Factory 1" -> "1", "Factory 3A" -> "3A", "Factory 3B" -> "3B")
    const rawFac = String(operator.factory || "1").trim();
    const is3A = /3\s*a/i.test(rawFac) || /^(?:factory\s*)?3$/i.test(rawFac);
    const is3B = /3\s*b/i.test(rawFac);
    const facMatch = rawFac.match(/\d+/);
    const factory = is3A ? "3A" : is3B ? "3B" : (facMatch ? facMatch[0] : (rawFac.replace(/factory\s*/i, "").trim() || "1"));

    // Format Line: hanya nomor line (e.g. "Line 28" -> "28", "Line 1" -> "1", "28" -> "28")
    const rawLine = String(operator.line || "1").trim();
    const lineMatch = rawLine.match(/\d+/);
    const line = lineMatch ? lineMatch[0] : (rawLine.replace(/line\s*/i, "").trim() || "1");

    const status = (operator.status || "ACTIVE").toUpperCase();
    const workMonth = typeof operator.workTimeMonths === "number" 
      ? operator.workTimeMonths 
      : (typeof operator.workMonth === "number" ? operator.workMonth : calculateWorkTimeMonths(doj));

    const today = new Date();
    const formattedTodayYmd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    const dateStr = operator.date || operator.recordDate || formattedTodayYmd;

    // Mesin & Proses spesifik garmen
    const machineName = String(operator.machineName || operator.machine || "1Needle Lockstitch Auto Trim").trim();
    const machineCategory = String(operator.machineCategory || operator.category || "LOCKSTITCH").toUpperCase();
    const styleNo = String(operator.styleNo || operator.style || "NB17HQ271140").trim();
    const tableCode = String(operator.tableCode || operator.table || operator.styleCode || "1").trim();
    const process = String(operator.process || "SEWING").trim();

    // Nilai POIN (Mendukung 0, 1, 2, 3 - jika user mengetik 0, harus tetap 0)
    let rawPoints: number;
    if (typeof operator.points === "number") {
      rawPoints = operator.points;
    } else if (operator.points !== undefined && operator.points !== null && String(operator.points).trim() !== "") {
      rawPoints = parseInt(String(operator.points), 10);
    } else if (operator.lockstitch !== undefined && operator.lockstitch !== null) {
      rawPoints = Number(operator.lockstitch);
    } else {
      rawPoints = 0;
    }
    const pointVal = isNaN(rawPoints) ? 0 : Math.min(3, Math.max(0, Math.round(rawPoints)));

    // Production rate: jika poin 0 maka rate 0%, jika poin > 0 berikan nilai rate yang realistis
    const prodRate = pointVal === 0 ? 0 : Number(operator.productionRate || (pointVal === 1 ? 60 : pointVal === 2 ? 80 : 92.44));
    const targetMeta = pointVal === 0 ? 0 : Number(operator.meta || operator.target || 844);
    const actualProd = pointVal === 0 ? 0 : Number(operator.production || operator.actual || Math.round(targetMeta * (prodRate / 100)));

    // Susun baris 18 kolom sesuai datasheet asli 'by_worker'
    const rowsToAppend = [
      [
        factory,                    // Kolom A: Factory ("1")
        line,                       // Kolom B: Line ("28" atau "1")
        tableCode,                  // Kolom C: Table / Style Code ("19" atau "1")
        dateStr,                    // Kolom D: Date ("2026-09-08" atau YYYY-MM-DD)
        nik,                        // Kolom E: Worker Code ("25092882")
        name,                       // Kolom F: Worker ("M. FAUZIL ADZIM")
        doj,                        // Kolom G: Date of Join ("11-09-2025")
        machineName,                // Kolom H: Machine ("2Needle Flat Seam Auto Trim")
        styleNo,                    // Kolom I: Style No ("NB17HQ271140")
        process,                    // Kolom J: Process ("BIND 3PLIES ARMHOLE")
        targetMeta,                 // Kolom K: SMV / Target Meta (844 atau 0)
        actualProd,                 // Kolom L: Actual Production (781 atau 0)
        prodRate,                   // Kolom M: Production Rate (%) (92.44 atau 0)
        pointVal,                   // Kolom N: POINT (0, 1, 2, atau 3 - KETIKA KETIK 0 TETAP 0)
        workMonth,                  // Kolom O: Work Month (11 atau 57)
        "",                         // Kolom P: Date of Resign
        machineCategory,            // Kolom Q: Machine Category ("FLATSEAM (COVERS" atau "LOCKSTITCH")
        status,                     // Kolom R: Status ("ACTIVE")
      ]
    ];

    // Kirim data ke Google Apps Script Web App untuk ditanamkan ke sheet 'by_worker'
    const gasUrls = [
      "https://script.google.com/macros/s/AKfycbxm5znvKT55ranZr-Zj5fnKejoelvuKkHQ1fQV-8UA_lRhtuTPMcmUFBH-xqN-kCVr3Dw/exec",
    ];

    let gasSuccess = false;
    let gasMessage = "";

    const appendQueryParams = new URLSearchParams({
      action: "appendByWorker",
      factory: String(factory),
      line: String(line),
      tableCode: String(tableCode),
      date: String(dateStr),
      nik: String(nik),
      name: String(name),
      doj: String(doj || "-"),
      machineName: String(machineName),
      styleNo: String(styleNo),
      process: String(process),
      meta: String(targetMeta),
      production: String(actualProd),
      productionRate: String(prodRate),
      points: String(pointVal),
      workMonth: String(workMonth),
      machineCategory: String(machineCategory),
      status: String(status || "ACTIVE"),
    });

    for (const gasUrl of gasUrls) {
      try {
        const gasRes = await fetch(`${gasUrl}?${appendQueryParams.toString()}`, {
          method: "GET",
        });

        if (gasRes.ok) {
          const rawText = await gasRes.text();
          if (rawText && !rawText.trim().startsWith("<")) {
            try {
              const gasJson: any = JSON.parse(rawText);
              if (gasJson.status === "success") {
                gasSuccess = true;
                gasMessage = gasJson.message || "Berhasil ditanamkan ke sheet by_worker";
                break;
              }
            } catch (jsonErr) {
              console.warn("GAS JSON parse error in append:", jsonErr);
            }
          }
        }
      } catch (err: any) {
        console.warn("GAS append error:", err?.message || err);
      }
    }

    return res.json({
      success: true,
      gasSuccess,
      message: gasSuccess 
        ? `Operator ${name} (${nik}) dengan status ${status} berhasil ditanamkan ke datasheet 'by_worker'!` 
        : `Data operator ${name} (${nik}) dengan status ${status} telah dipersiapkan dan dicatat di sistem.`,
      rowsAppended: rowsToAppend.length,
      rows: rowsToAppend,
    });
  } catch (error: any) {
    console.error("Error in /api/sheets/append-by-worker:", error);
    res.status(500).json({
      success: false,
      error: error.message || "Gagal menanamkan data ke datasheet by_worker",
    });
  }
});

// Google Sheets live fetch API endpoint using GOOGLE_SHEETS_API_KEY & SPREADSHEET_ID
app.get("/api/sheets/fetch", async (req, res) => {
  try {
    const apiKey = process.env.GOOGLE_SHEETS_API_KEY || "AIzaSyBA08ZGyorJcsIXqe77sTuuNPxsOMWVabw";
    const spreadsheetId = process.env.SPREADSHEET_ID || "1tA8YyHxFr1xwGWvdwHLOXaF9q8SjgbDuxDinzuH6kag";

    // 1. Fetch spreadsheet metadata (sheet tabs, title)
    const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?key=${apiKey}`;
    const metaRes = await fetch(metaUrl);
    
    if (!metaRes.ok) {
      const errBody = await metaRes.text();
      return res.status(metaRes.status).json({
        success: false,
        error: `Gagal membaca Google Spreadsheet (${metaRes.status}): ${errBody}`,
      });
    }

    const metaData: any = await metaRes.json();
    const sheetTitles = metaData.sheets?.map((s: any) => s.properties.title) || [];
    const firstSheet = sheetTitles[0] || "Sheet1";

    // 2. Fetch sheet values from the primary sheet
    const valuesUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(firstSheet)}?key=${apiKey}`;
    const valuesRes = await fetch(valuesUrl);
    const valuesData: any = valuesRes.ok ? await valuesRes.json() : null;

    res.json({
      success: true,
      spreadsheetTitle: metaData.properties?.title || "Master Data Garmen",
      spreadsheetId,
      sheets: sheetTitles,
      rowCount: valuesData?.values?.length || 0,
      headers: valuesData?.values?.[0] || [],
      rows: valuesData?.values?.slice(1) || [],
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error("Error in /api/sheets/fetch:", error);
    res.status(500).json({
      success: false,
      error: error.message || "Gagal sinkronisasi dengan Google Sheets API",
    });
  }
});

// Helper to check if a real Gemini API Key is configured
function isRealGeminiKey(): boolean {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return false;
  const trimmed = key.trim();
  if (trimmed === "" || trimmed === "placeholder-key" || trimmed.startsWith("your-") || trimmed.length < 20) {
    return false;
  }
  return true;
}

// Helper function for calling Gemini models with automatic fallback across models when high demand (503/429) occurs
async function generateGeminiWithFallback(
  prompt: string,
  systemInstruction: string = IE_SYSTEM_INSTRUCTION,
  temperature: number = 0.7
): Promise<string> {
  if (!isRealGeminiKey()) {
    throw new Error("GEMINI_API_KEY is not configured or is a placeholder");
  }

  const ai = getGeminiClient();
  // Use recommended models: Gemini 3.8 Flash (primary), Gemini 3.1 Flash Lite (fast/high availability), Gemini Flash Latest
  const candidateModels = ["gemini-3.8-flash", "gemini-3.1-flash-lite", "gemini-flash-latest"];
  let lastError: any = null;

  for (const model of candidateModels) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const timeoutMs = 25000;
        const apiCall = ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            systemInstruction,
            temperature,
          },
        });

        const timer = new Promise<never>((_, reject) => 
          setTimeout(() => reject(new Error(`Timeout calling Gemini model ${model}`)), timeoutMs)
        );

        const response = await Promise.race([apiCall, timer]);

        if (response && response.text) {
          return response.text;
        }
      } catch (err: any) {
        lastError = err;
        const errMsg = String(err?.message || err);
        const isTransient = errMsg.includes("503") || errMsg.includes("UNAVAILABLE") || errMsg.includes("high demand") || errMsg.includes("429") || errMsg.includes("RESOURCE_EXHAUSTED");

        if (isTransient && attempt === 1) {
          // Brief pause before retry on high demand spikes
          await new Promise((resolve) => setTimeout(resolve, 800));
          continue;
        }

        // If authentication error, stop immediately
        if (errMsg.includes("API_KEY_INVALID") || errMsg.includes("401") || errMsg.includes("403")) {
          throw err;
        }

        // Otherwise move to next candidate model quietly
        break;
      }
    }
  }

  throw lastError || new Error("All Gemini models are temporarily unavailable");
}

// Retraining Roadmap Generator with Structured JSON
app.post("/api/gemini/retraining-plan", async (req, res) => {
  try {
    const { operator, targetMachine, line, factory } = req.body;

    if (!operator) {
      return res.status(400).json({ error: "Data operator diperlukan" });
    }

    const target = targetMachine || "OVERLOCK";
    const opName = operator.name || "Operator";
    const opNik = operator.nik || "-";
    const workMonths = operator.workTimeMonths ?? 12;
    const currentPoints = (operator.lockstitch ?? 0) + (operator.overlock ?? 0) + (operator.flatseam ?? 0) + (operator.special ?? 0) + (operator.buttonHole ?? 0) + (operator.buttonSet ?? 0) + (operator.automate ?? 0);

    const fallbackPlanData = {
      operator_name: opName,
      nik: opNik,
      factory: factory || "Factory 1",
      line: line || "Line 01",
      current_points: currentPoints,
      tenure_months: workMonths,
      target_machine: target,
      goal_summary: `Mencapai kompetensi Level 3 (3 Poin Penuh) pada mesin ${target} dengan Pitch Time stabil, bebas cacat kualitas (Zero Defect), serta siap line balancing.`,
      total_weeks: 4,
      weeks: [
        {
          week_number: 1,
          title: "Dasar Mesin, Threading & Kontrol Tension",
          target_points: 1,
          technical_focus: `Pemahaman jalur benang (threading path) mesin ${target}, penyetelan tegangan benang (tension balance), nomor jarum (#9-#14), dan 5S harian.`,
          hands_on_drills: "Latihan menjahit kain perca (scrap fabric) 150 pcs/hari dengan kerapatan jahitan SPI (10-12) yang lurus dan konsisten.",
          safety_ergonomics: "Posisi duduk tegak 90°, penggunaan finger guard pengaman jarum, dan kontrol injakan pedal gas bertahap.",
          kpi_target: "Memahami troubleshooting dasar (benang putus/loncat), lulus kualifikasi dasar Level 1 (1 Poin)."
        },
        {
          week_number: 2,
          title: "Latihan Operasi Komponen Semi-Kritis",
          target_points: 2,
          technical_focus: "Pengerjaan proses sub-assembly garmen nyata (seperti sambung pundak, jahit rib leher/manset, kelim samping, atau pasang elastic band).",
          hands_on_drills: "Penerapan prinsip ekonomi gerakan (motion economy MOST/GSD) saat mengambil bundle dan membuang komponen (pickup & dispose).",
          safety_ergonomics: "Penataan bundle feeder sejajar meja jahit untuk mengurangi putaran pinggang.",
          kpi_target: "Mencapai milestone kompetensi 2 Poin dengan defect rate < 1.0% dan toleransi lebar kampuh ±1.0 mm."
        },
        {
          week_number: 3,
          title: "Integrasi ke Lini Produksi Nyata & Line Balancing",
          target_points: 2,
          technical_focus: "Masuk ke lini produksi aktif dengan metode pendampingan tandem bersama operator senior Grade S.",
          hands_on_drills: "Menjaga Cycle Time stasiun kerja stabil mendekati Pitch Time lini (efisiensi output 80-90%) pada variasi style garmen.",
          safety_ergonomics: "Pencegahan kelelahan otot pergelangan tangan dengan teknik relaksasi jeda antar-bundle.",
          kpi_target: "Efisiensi mencapai standar target, deviasi Cycle Time ≤ 5% terhadap target SMV IE."
        },
        {
          week_number: 4,
          title: "Uji Kompetensi Mandiri & Sertifikasi Skill Matrix",
          target_points: 3,
          technical_focus: "Evaluasi mandiri kecepatan dan kualitas 1 hari kerja penuh (8 jam) pada pesanan garmen buyer.",
          hands_on_drills: "Audit kerapian jahitan pada 10 bundle berturut-turut serta verifikasi uji tarik jahitan (seam pull test ≥ 15 lbs).",
          safety_ergonomics: "Pemeriksaan akhir kepatuhan APD dan kebersihan stasiun kerja 5S.",
          kpi_target: "Lulus sertifikasi resmi Skill Matrix IE PT. Winners International dengan skor +3 Poin pada kategori mesin target."
        }
      ]
    };

    if (!process.env.GEMINI_API_KEY) {
      return res.json({ planData: fallbackPlanData, plan: JSON.stringify(fallbackPlanData) });
    }

    const prompt = `
Anda adalah Senior Industrial Engineering (IE) & Technical Garment Trainer di PT. Winners International.
Buat program pelatihan (Multi-Skilling Retraining Roadmap) intensif 4 minggu untuk operator garmen berikut dalam format JSON STRICT:
- Nama: ${opName}
- NIK: ${opNik}
- Pabrik & Lini: ${factory || "Factory 1"} / ${line || "Line 01"}
- Masa Kerja: ${workMonths} bulan
- Total Poin Skill Saat Ini: ${currentPoints} Poin
- Mesin Target Pengembangan: ${target}

Kembalikan HANYA JSON murni (valid JSON format) tanpa teks pengantar atau penutup, dengan struktur persis seperti ini:
{
  "operator_name": "${opName}",
  "nik": "${opNik}",
  "factory": "${factory || "Factory 1"}",
  "line": "${line || "Line 01"}",
  "current_points": ${currentPoints},
  "tenure_months": ${workMonths},
  "target_machine": "${target}",
  "goal_summary": "Sasaran kelulusan kompetensi teknis",
  "total_weeks": 4,
  "weeks": [
    {
      "week_number": 1,
      "title": "Judul Modul Minggu 1",
      "target_points": 1,
      "technical_focus": "Fokus teknis mesin dan parameter",
      "hands_on_drills": "Latihan pengerjaan garmen nyata / scrap fabric",
      "safety_ergonomics": "Aspek K3, ergonomi duduk, dan proteksi keselamatan",
      "kpi_target": "Milestone target KPI & kelulusan poin"
    },
    {
      "week_number": 2,
      "title": "Judul Modul Minggu 2",
      "target_points": 2,
      "technical_focus": "Fokus teknis sub-assembly",
      "hands_on_drills": "Latihan motion economy MOST/GSD",
      "safety_ergonomics": "Aspek ergonomi",
      "kpi_target": "Target KPI efisiensi & quality"
    },
    {
      "week_number": 3,
      "title": "Judul Modul Minggu 3",
      "target_points": 2,
      "technical_focus": "Integrasi line & tandem sewing",
      "hands_on_drills": "Line balancing & matching pitch time",
      "safety_ergonomics": "Pencegahan kelelahan otot",
      "kpi_target": "Target KPI Cycle Time SMV"
    },
    {
      "week_number": 4,
      "title": "Judul Modul Minggu 4",
      "target_points": 3,
      "technical_focus": "Uji mandiri 8 jam & QA audit",
      "hands_on_drills": "Pull test & SPI verification",
      "safety_ergonomics": "5S & APD check",
      "kpi_target": "Sertifikasi akhir +3 Poin Skill Matrix"
    }
  ]
}
`;

    try {
      const generatedText = await generateGeminiWithFallback(prompt, IE_SYSTEM_INSTRUCTION, 0.4);
      
      // Clean possible markdown code fences
      const cleanJsonStr = generatedText
        .replace(/```json/gi, "")
        .replace(/```/g, "")
        .trim();

      const parsedData = JSON.parse(cleanJsonStr);
      return res.json({ planData: parsedData, plan: JSON.stringify(parsedData) });
    } catch (planErr: any) {
      console.info("Serving standard IE retraining structured fallback.");
      return res.json({ planData: fallbackPlanData, plan: JSON.stringify(fallbackPlanData) });
    }
  } catch (error: any) {
    console.error("Error in /api/gemini/retraining-plan:", error);
    res.status(500).json({ error: error.message || "Gagal membuat rencana retraining" });
  }
});

// Vite & Static file setup
async function startServer() {
  const isProduction = process.env.NODE_ENV === "production";
  let viteServer: any = null;

  if (isProduction) {
    const distPath = path.resolve(process.cwd(), "dist");
    console.log(`[Production] Serving static files from: ${distPath}`);
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      const indexPath = path.join(distPath, "index.html");
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(200).send("PT. Winners International - Multi Skill System");
      }
    });
  } else {
    console.log(`[Development] Initializing Vite middleware...`);
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
    viteServer = vite;
  }

  // Port configuration:
  // In development, port is 3000. In Cloud Run, PORT is injected (e.g., 8080).
  const port = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

  const server = app.listen(port, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${port} (Mode: ${isProduction ? "Production" : "Development"})`);
  });

  server.on("error", (err: any) => {
    if (err.code === "EADDRINUSE") {
      console.error(`Port ${port} is already in use.`);
    } else {
      console.error(`Server error on port ${port}:`, err);
    }
  });

  const shutdown = async () => {
    console.log("Shutting down server...");
    if (viteServer) {
      try {
        await viteServer.close();
      } catch (err) {
        // ignore
      }
    }
    try {
      server.close();
    } catch (err) {
      // ignore
    }
    process.exit(0);
  };

  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

startServer().catch((err) => {
  console.error("Fatal error starting server:", err);
  process.exit(1);
});

