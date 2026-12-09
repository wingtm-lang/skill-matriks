export type GradeType = 
  | 'S' 
  | 'A' 
  | 'B' 
  | 'C' 
  | 'HELPER'
  | 'S+' | 'A+' | 'B+' | 'C+' | 'D+' | 'D' | 'E+' | 'E' | 'F';

export type Department = 'cutting' | 'sewing' | 'finishing' | 'qc' | 'mechanic' | 'sample';

export type UserRole = 'viewer' | 'editor' | 'admin master' | 'VIEWER' | 'EDITOR' | 'ADMIN';

export interface AuthUser {
  nik: string;
  name: string; // Log In Profile (Kolom AL)
  role: 'viewer' | 'editor' | 'admin master';
  departments?: Department[]; // Departemen yang boleh diedit (hanya relevan untuk role 'editor')
  defaultView?: string; // Default Tampilan (Kolom AN)
  token?: string;
  avatarUrl?: string;
}

export interface UserAccount {
  nik: string;
  name: string; // Log In Profile (Kolom AL)
  password?: string; // Password (Kolom AK)
  role: 'viewer' | 'editor' | 'admin master';
  departments?: Department[]; // Departemen yang boleh diedit (hanya relevan untuk role 'editor')
  defaultView?: string; // Default Tampilan (Kolom AN)
  rowNumber?: number;
  lastLogin?: string;
}

export type MachineCategory = 
  | 'LOCKSTITCH' 
  | 'OVERLOCK' 
  | 'FLATSEAM' 
  | 'SPECIAL' 
  | 'BUTTON_HOLE' 
  | 'BUTTON_SET' 
  | 'CHAINSTITCH' 
  | 'BARTACK'
  | 'AUTOMATE';

export interface RawSheetRow {
  factory: string;
  line: string;
  date: string;
  nik: string;
  name: string;
  [key: string]: any;
}

export interface Operator {
  id: string;
  no: number;
  nik: string;
  name: string;
  doj: string; // Date of joining
  workTimeMonths: number;
  factory: string;
  line: string;
  recordDate?: string; // Date of this record / skill assessment (Format: YYYY-MM-DD or DD-MM-YYYY)
  date?: string; // Alias for recordDate / assessment date from spreadsheet
  updatedAt?: string; // Timestamp of record update
  status?: 'ACTIVE' | 'INACTIVE' | 'TRANSFERRED' | 'RESIGNED' | string; // Operational status at recordDate
  grade?: GradeType | string; // Calculated or assigned grade (S, A, B, C, HELPER)
  resignDate?: string | null; // Date of resignation if applicable
  transferDate?: string | null; // Date of transfer to another line/factory if applicable
  
  // Google Sheets by_worker direct columns
  machine?: string; // Kolom H: Machine
  machineName?: string;
  styleNo?: string; // Kolom I: Style No
  process?: string; // Kolom J: Process
  currentOperation?: string; // Kolom J: Process pada tanggal terakhir bulan aktif
  tableCode?: string | number; // Kolom C: Table / Style Code (e.g. "19", "1")
  table?: string | number;
  meta?: number; // Kolom K: SMV / Target Meta
  target?: number;
  production?: number; // Kolom L: Actual Production
  actual?: number;
  productionRate?: number; // Kolom M: Production Rate (%)
  points?: number; // Kolom N: POINT (langsung dari Sheets, 0, 1, 2, 3)
  workMonth?: number; // Kolom O: Work Month (langsung dari Sheets)
  dateOfResign?: string; // Kolom P: Date of Resign
  machineCategory?: string; // Kolom Q: Machine Category

  // Efficiency rate in % for each machine type (null if not tested/no competency)
  lockstitch: number | null;
  overlock: number | null;
  flatseam: number | null;
  special: number | null;
  buttonHole: number | null;
  buttonSet: number | null;
  chainstitch?: number | null; // tidak dipakai lagi: Chainstitch masuk FLATSEAM
  bartack?: number | null; // tidak dipakai lagi: Bartack masuk SPECIAL
  automate?: number | null; // kategori AUTOMATE (kolom setelah Special)
  notes?: string;
  avatarUrl?: string;
}

export interface LineLeader {
  factory: string;
  line: string;
  chief: string;
  supervisor: string;
  ie: string;
}

export interface MachineSkillSummary {
  category: MachineCategory;
  name: string;
  rate: number | null;
  grade: GradeType;
}

export interface OperationProcess {
  id: string;
  seq: number;
  name: string;
  machineType: MachineCategory;
  smvSeconds: number; // Standard Allowed Minutes in seconds (SAM/SMV)
  description?: string;
  category: 'PREPARATION' | 'ASSEMBLY' | 'FINISHING';
}

export interface GarmentStyle {
  id: string;
  styleCode: string;
  styleName: string;
  category: string;
  buyer: string;
  targetPcsPerHour: number;
  targetDailyOutput: number;
  totalSmvSeconds: number;
  processes: OperationProcess[];
  thumbnail?: string;
}

export interface WorkstationAssignment {
  stationNumber: number;
  process: OperationProcess;
  assignedOperator: Operator | null;
  operatorEfficiency: number; // in %
  actualCycleTime: number; // smv / (eff / 100)
  pitchTime: number;
  isBottleneck: boolean;
  backupOperator?: Operator | null;
  helperAssigned?: boolean;
  notes?: string;
}

export interface LineBalancingResult {
  styleId: string;
  styleName: string;
  line: string;
  pitchTime: number; // in seconds
  taktTime: number; // in seconds
  totalSmv: number; // in seconds
  totalManpower: number;
  lineEfficiency: number; // in %
  balanceDelay: number; // in %
  smoothnessIndex: number;
  bottleneckCycleTime: number; // max station time
  projectedOutputPerHour: number;
  projectedDailyOutput: number;
  assignments: WorkstationAssignment[];
  aiRecommendations: {
    overallAnalysis: string;
    bottleneckAlerts: Array<{
      stationNumber: number;
      processName: string;
      reason: string;
      recommendedAction: string;
      suggestedHelperOrBackup: string;
    }>;
    multiskillUtilizationScore: number; // 0-100
    leanKaizenTips: string[];
  };
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
}

export interface RetrainingCandidate {
  operatorId: string;
  operatorName: string;
  nik: string;
  currentPrimarySkill: string;
  currentGrade: GradeType;
  recommendedTargetMachine: MachineCategory;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  rationale: string;
  targetWeeks: number;
  status: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED';
}
