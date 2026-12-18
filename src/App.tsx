import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { MetricsOverview } from './components/MetricsOverview';
import { SkillMatrixTab } from './components/SkillMatrixTab';
import { MultiSkillDevelopmentTab } from './components/MultiSkillDevelopmentTab';
import { OverallDashboardTab } from './components/OverallDashboardTab';
import { UserSearchTab } from './components/UserSearchTab';
import { UserManagementTab } from './components/UserManagementTab';
import { CuttingTab } from './components/CuttingTab';
import { StyleHistoryTab } from './components/StyleHistoryTab';
import { LoginPage } from './components/LoginPage';
import { ProfileModal } from './components/ProfileModal';
import { WelcomeModal } from './components/WelcomeModal';
import { FACTORIES, LINES, DEFAULT_LINE_LEADERS } from './data/mockData';
import { Operator, LineLeader, AuthUser } from './types';
import { 
  sortLinesNumerically, 
  sortFactoriesNumerically, 
  filterOperatorsByPointInTime,
  normalizeFactoryName,
  normalizeLineName,
  isOperatorResignedAtPeriod,
  getPointsFromEfficiency,
  calculateWorkTimeMonths,
} from './utils/ieCalculations';
import { fetchDirectFromGoogleSheets, getStoredOperatorsCache } from './utils/sheetParser';
import { getStoredAuthUser, setStoredAuthUser, clearStoredAuthUser } from './utils/authService';
import { supabase } from './utils/supabaseClient';
import { canEditDepartment } from './utils/departments';
import { AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react';
import { buildCurrentOperationMap } from './utils/currentOperation';
import { classifyMachine } from './utils/machineCategory';
import type { ScoredMachineField } from './utils/machineCategory';

export default function App() {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => getStoredAuthUser());
  const [isProfileModalOpen, setIsProfileModalOpen] = useState<boolean>(false);
  const [showWelcomeModal, setShowWelcomeModal] = useState<boolean>(false);
  const [operators, setOperators] = useState<Operator[]>([]);
  const [selectedFactory, setSelectedFactory] = useState<string>(() => {
    const stored = getStoredAuthUser();
    return stored?.defaultView || 'All Factory';
  });

  const [selectedLine, setSelectedLine] = useState<string>('Line 1');
  const [selectedMonth, setSelectedMonth] = useState<number>(() => new Date().getMonth() + 1); // Current active month (1-12)
  const [selectedYear, setSelectedYear] = useState<number>(() => new Date().getFullYear()); // Current active year
  const [activeTab, setActiveTab] = useState<string>('overall');
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false);


  // Factory authorization restriction based on currentUser.defaultView (Tampilan Default di User Management)
  // Apabila defaultView adalah factory spesifik (misal 'Factory 1'), pengguna hanya diizinkan melihat factory tersebut.
  const userRestrictedFactory = useMemo(() => {
    if (!currentUser?.defaultView) return null;
    const trimmed = currentUser.defaultView.trim();
    if (!trimmed || /^all(\s*factory|\s*factories)?$/i.test(trimmed)) {
      return null;
    }
    return normalizeFactoryName(trimmed);
  }, [currentUser?.defaultView]);

  // Role efektif untuk Sewing: admin master, atau editor yang memegang departemen sewing di factory-nya.
  // (SkillMatrixTab tidak perlu diubah: ia hanya membaca 'editor' / 'admin master' / 'viewer'.)
  const userRole = useMemo(() => {
    if (!currentUser) return 'viewer';
    if (currentUser.role === 'admin master') return 'admin master';
    return canEditDepartment(currentUser, 'sewing', userRestrictedFactory) ? 'editor' : 'viewer';
  }, [currentUser, userRestrictedFactory]);

  // Sync selected factory when currentUser or defaultView changes
  useEffect(() => {
    if (userRestrictedFactory) {
      setSelectedFactory(userRestrictedFactory);
    } else if (currentUser?.defaultView) {
      setSelectedFactory(currentUser.defaultView);
    }
  }, [currentUser?.nik, currentUser?.defaultView, userRestrictedFactory]);

  // Otomatis ubah selectedFactory ke 'Factory 1' saat membuka tab lini (Skill Matrix / Training)
  // jika sebelumnya bernilai 'All Factory', agar tidak menggabungkan Line 1 dari semua pabrik
  useEffect(() => {
    if (userRestrictedFactory) return;
    if (activeTab !== 'overall' && activeTab !== 'search' && activeTab !== 'users' && activeTab !== 'cutting') {
      if (!selectedFactory || /^all(\s*factory|\s*factories)?$/i.test(String(selectedFactory).trim())) {
        setSelectedFactory('Factory 1');
      }
    }
  }, [activeTab, selectedFactory, userRestrictedFactory]);

  // Connection & sync state
  const [isLoadingSheets, setIsLoadingSheets] = useState<boolean>(false);
  const [isLiveFromSheets, setIsLiveFromSheets] = useState<boolean>(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [availableFactories, setAvailableFactories] = useState<string[]>(FACTORIES);
  const [availableLines, setAvailableLines] = useState<string[]>(LINES);
  const [lineLeaders, setLineLeaders] = useState<LineLeader[]>(DEFAULT_LINE_LEADERS);

  // Fetch live operators directly from Google Sheets via backend proxy or direct API (for Vercel & static hosting)
  const fetchLiveOperators = useCallback(async () => {
    setIsLoadingSheets(true);
    setSyncError(null);

    // Pre-hydrate from cache if current operators list is empty for instant display
    const cachedData = getStoredOperatorsCache();
    if (cachedData && cachedData.operators.length > 0) {
      setOperators(cachedData.operators.map((op: Operator) => ({
        ...op,
        factory: normalizeFactoryName(op.factory),
      })));
      if (cachedData.factories.length > 0) {
        setAvailableFactories(sortFactoriesNumerically(Array.from(new Set([...FACTORIES, ...cachedData.factories.map(normalizeFactoryName)]))));
      }
      if (cachedData.lines.length > 0) {
        setAvailableLines(sortLinesNumerically(Array.from(new Set([...LINES, ...cachedData.lines]))));
      }
      if (cachedData.lineLeaders && cachedData.lineLeaders.length > 0) {
        setLineLeaders(cachedData.lineLeaders);
      }
      setSyncMessage(`Memuat cache (${cachedData.operators.length} operator)... Menyinkronkan data terbaru...`);
    }

    try {
      const { data: auth } = await supabase.auth.getSession();
      if (!auth.session) return;
      const data = await fetchDirectFromGoogleSheets();
      const ops: Operator[] = data.operators.map((op: Operator) => ({
        ...op,
        factory: normalizeFactoryName(op.factory),
        line: normalizeLineName(op.line),
        status: op.status || 'ACTIVE',
      }));
      setOperators(ops);
      setIsLiveFromSheets(true);
      setSyncMessage(`Tersambung ke database: ${ops.length} data operator dimuat`);
      if (data.factories.length > 0) {
        setAvailableFactories(sortFactoriesNumerically(Array.from(new Set([...FACTORIES, ...data.factories.map(normalizeFactoryName)]))));
      }
      if (data.lines.length > 0) {
        setAvailableLines(sortLinesNumerically(Array.from(new Set([...LINES, ...data.lines]))));
      }
      if (data.lineLeaders.length > 0) setLineLeaders(data.lineLeaders);
    } catch (err: any) {
      console.warn('Gagal memuat data:', err);
      setSyncError('Tidak dapat memuat data dari database. Periksa koneksi lalu coba lagi.');
    } finally {
      setIsLoadingSheets(false);
    }
  }, []);

  // Sesi Supabase habis / tidak ada: kembali ke halaman login
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) setCurrentUser(null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        setCurrentUser(null);
        setOperators([]);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  // Fetch on initial app load & whenever authenticated user changes
  useEffect(() => {
    fetchLiveOperators();
  }, [fetchLiveOperators, currentUser?.nik]);

  // Operator yang diizinkan untuk diakses user berdasarkan otorisasi Tampilan Default
  const userAccessibleOperators = useMemo(() => {
    if (!userRestrictedFactory) return operators;
    const target = userRestrictedFactory.toLowerCase();
    return operators.filter((op) => normalizeFactoryName(op.factory).toLowerCase() === target);
  }, [operators, userRestrictedFactory]);

    // Current Operation per NIK: record dengan tanggal paling akhir di bulan terpilih (terisolasi, bukan data peak)
  const currentOpMap = useMemo(
    () => buildCurrentOperationMap(userAccessibleOperators, selectedMonth, selectedYear),
    [userAccessibleOperators, selectedMonth, selectedYear]
  );

  // Available factories yang diizinkan untuk pengguna
  const effectiveAvailableFactories = useMemo(() => {
    if (userRestrictedFactory) {
      return [userRestrictedFactory];
    }
    return availableFactories;
  }, [userRestrictedFactory, availableFactories]);

  // Guard handler untuk perubahan factory
  const handleFactoryChange = useCallback((fac: string) => {
    if (userRestrictedFactory) {
      setSelectedFactory(userRestrictedFactory);
      return;
    }
    setSelectedFactory(fac);
  }, [userRestrictedFactory]);

  // 1. Total Point-in-Time Active Operators (Semua Line) untuk agregasi
  const pointInTimeAllOperators = useMemo(() => {
    return filterOperatorsByPointInTime(userAccessibleOperators, selectedMonth, selectedYear);
  }, [userAccessibleOperators, selectedMonth, selectedYear]);

  // Total unique active operators count based on unique NIK for the selected month/year
  const totalActiveOperatorsCount = useMemo(() => {
    const uniqueNikSet = new Set<string>();
    pointInTimeAllOperators.forEach((op: any) => {
      const nik = op.nik || op.id;
      const isResigned = isOperatorResignedAtPeriod(op, selectedMonth, selectedYear);
      if (nik && !isResigned) {
        uniqueNikSet.add(String(nik).trim());
      }
    });
    return uniqueNikSet.size;
  }, [pointInTimeAllOperators, selectedMonth, selectedYear]);

  // 2. Point-in-Time Filtered Operators untuk Factory & Line terpilih
  const displayedOperators = useMemo(() => {
    const isAll = !selectedFactory || /^all(\s*factory|\s*factories)?$/i.test(String(selectedFactory).trim());
    const facToUse = userRestrictedFactory || (
      isAll && activeTab !== 'overall' && activeTab !== 'cutting'
        ? 'Factory 1'
        : selectedFactory
    );
    return filterOperatorsByPointInTime(
      userAccessibleOperators,
      selectedMonth,
      selectedYear,
      facToUse,
      selectedLine
    );
  }, [userAccessibleOperators, selectedMonth, selectedYear, selectedFactory, activeTab, selectedLine, userRestrictedFactory]);

  // Handlers for Operator CRUD
  const handleAddOperator = (newOp: Operator) => {
    setOperators((prev) => [newOp, ...prev]);
  };

  const handleUpdateOperator = (updatedOp: Operator) => {
    setOperators((prev) =>
      prev.map((op) => (op.id === updatedOp.id ? updatedOp : op))
    );
  };

  const handleDeleteOperator = (id: string) => {
    setOperators((prev) => prev.filter((op) => op.id !== id));
  };

  const handleLogout = () => {
    clearStoredAuthUser();
    setCurrentUser(null);
  };

  // If user is not authenticated, show the Login Page
  if (!currentUser) {
    return (
      <LoginPage
        onLoginSuccess={(user) => {
          setCurrentUser(user);
          if (user.defaultView && !/^all(\s*factory|\s*factories)?$/i.test(user.defaultView.trim())) {
            setSelectedFactory(normalizeFactoryName(user.defaultView));
          } else if (user.defaultView) {
            setSelectedFactory(user.defaultView);
          } else {
            setSelectedFactory('All Factory');
          }
          setShowWelcomeModal(true);
          fetchLiveOperators();
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#EAF5F5] text-[#102A2A] flex flex-col lg:flex-row antialiased selection:bg-[#214E49] selection:text-white animate-fadeInSmooth">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-4 focus:py-2.5 focus:rounded-xl focus:bg-[#102A2A] focus:text-white focus:font-bold focus:text-xs focus:shadow-xl focus:outline-2 focus:outline-[#0b5fff] focus:outline-offset-2"
      >
        Skip to main content
      </a>
      
      {/* SIDEBAR NAVIGATION */}
      <Sidebar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        selectedFactory={userRestrictedFactory || selectedFactory}
        selectedLine={selectedLine}
        totalOperatorsCount={displayedOperators.length}
        totalActiveOperatorsCount={totalActiveOperatorsCount}
        userRole={userRole}
        currentUser={currentUser}
        onOpenProfile={() => setIsProfileModalOpen(true)}
        onLogout={handleLogout}
        operators={pointInTimeAllOperators && pointInTimeAllOperators.length > 0 ? pointInTimeAllOperators : userAccessibleOperators}
        onNavigateToLine={(fac, line) => {
          handleFactoryChange(fac);
          setSelectedLine(line);
          setActiveTab('matrix');
        }}
      />

      {/* MAIN CONTENT AREA */}
      <main id="main-content" tabIndex={-1} className="flex-1 flex flex-col p-3 sm:p-5 lg:p-6 overflow-x-hidden min-h-screen scroll-mt-4 focus:outline-none">
        
        {/* TOP HEADER WITH POINT-IN-TIME CONTROLS */}
        <Header
          activeTab={activeTab}
          onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
          selectedFactory={userRestrictedFactory || selectedFactory}
          onFactoryChange={handleFactoryChange}
          selectedLine={selectedLine}
          onLineChange={setSelectedLine}
          selectedMonth={selectedMonth}
          onMonthChange={setSelectedMonth}
          selectedYear={selectedYear}
          onYearChange={setSelectedYear}
          availableFactories={effectiveAvailableFactories}
          availableLines={availableLines}
          isLive={isLiveFromSheets}
          isLoading={isLoadingSheets}
          onRefresh={fetchLiveOperators}
        />

        {/* NOTIFICATION SYNC STATUS TOAST BANNER */}
        {syncError && (
          <div className="mb-4 p-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl flex items-center justify-between text-xs shadow-2xs">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
              <span>{syncError}</span>
            </div>
            <button
              type="button"
              onClick={fetchLiveOperators}
              className="font-bold underline text-amber-800 hover:text-amber-950 ml-3 cursor-pointer shrink-0"
            >
              Coba Lagi
            </button>
          </div>
        )}

        {/* METRICS KPI SUMMARY ROW - Only displayed on line-specific tabs */}
        {activeTab !== 'overall' && activeTab !== 'search' && activeTab !== 'users' && activeTab !== 'cutting' && activeTab !== 'styles' && (
          <MetricsOverview
            operators={displayedOperators}
            selectedLine={selectedLine}
            selectedFactory={
              userRestrictedFactory || (
                (!selectedFactory || /^all(\s*factory|\s*factories)?$/i.test(String(selectedFactory).trim()))
                  ? 'Factory 1'
                  : selectedFactory
              )
            }
            targetGrade="Grade A"
            selectedMonth={selectedMonth}
            selectedYear={selectedYear}
            lineLeaders={lineLeaders}
          />
        )}

        {/* TAB CONTENTS */}
        <div className="flex-1">
          {activeTab === 'overall' && (
            <OverallDashboardTab
              operators={userAccessibleOperators}
              availableFactories={effectiveAvailableFactories}
              selectedFactory={userRestrictedFactory || selectedFactory}
              onFactoryChange={handleFactoryChange}
              selectedMonth={selectedMonth}
              onMonthChange={setSelectedMonth}
              selectedYear={selectedYear}
              onYearChange={setSelectedYear}
              onNavigateToLine={(fac, line) => {
                handleFactoryChange(fac);
                setSelectedLine(line);
                setActiveTab('matrix');
              }}
              lineLeaders={lineLeaders}
            />
          )}

          {activeTab === 'matrix' && (
            <SkillMatrixTab
              operators={displayedOperators}
              onAddOperator={handleAddOperator}
              onUpdateOperator={handleUpdateOperator}
              onDeleteOperator={handleDeleteOperator}
              userRole={
                currentUser?.role === 'admin master'
                  ? 'admin master'
                  : canEditDepartment(currentUser, 'sewing', userRestrictedFactory)
                  ? 'editor'
                  : 'viewer'
              }
              selectedLine={selectedLine}
              selectedFactory={
                userRestrictedFactory || (
                  (!selectedFactory || /^all(\s*factory|\s*factories)?$/i.test(String(selectedFactory).trim()))
                    ? 'Factory 1'
                    : selectedFactory
                )
              }
              selectedMonth={selectedMonth}
              selectedYear={selectedYear}
              lineLeaders={lineLeaders}
              currentOpMap={currentOpMap}
            />
          )}

          {activeTab === 'training' && (
            <MultiSkillDevelopmentTab
              operators={displayedOperators}
              selectedLine={selectedLine}
              selectedFactory={
                userRestrictedFactory || (
                  (!selectedFactory || /^all(\s*factory|\s*factories)?$/i.test(String(selectedFactory).trim()))
                    ? 'Factory 1'
                    : selectedFactory
                )
              }
              selectedMonth={selectedMonth}
              selectedYear={selectedYear}
              lineLeaders={lineLeaders}
            />
          )}

          {activeTab === 'cutting' && currentUser && (
            <CuttingTab
              currentUser={currentUser}
              selectedFactory={userRestrictedFactory || selectedFactory}
              restrictedFactory={userRestrictedFactory}
              selectedMonth={selectedMonth}
              selectedYear={selectedYear}
            />
          )}

          {activeTab === 'styles' && (
            <StyleHistoryTab
              selectedFactory={
                userRestrictedFactory || (
                  (!selectedFactory || /^all(\s*factory|\s*factories)?$/i.test(String(selectedFactory).trim()))
                    ? 'Factory 1'
                    : selectedFactory
                )
              }
              selectedLine={selectedLine}
              operators={displayedOperators}
            />
          )}

          {activeTab === 'search' && (
            <UserSearchTab
              operators={pointInTimeAllOperators && pointInTimeAllOperators.length > 0 ? pointInTimeAllOperators : userAccessibleOperators}
              availableFactories={effectiveAvailableFactories}
              onNavigateToLine={(fac, line) => {
                handleFactoryChange(fac);
                setSelectedLine(line);
                setActiveTab('matrix');
              }}
            />
          )}

          {activeTab === 'users' && currentUser && (
            <UserManagementTab currentUser={currentUser} />
          )}
        </div>

        {/* FOOTER */}
        <footer className="mt-8 pt-4 border-t border-[#E0E8E8] text-center text-xs text-[#788888] flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <img src="/winners-logo.png" alt="" className="w-4 h-4 object-contain inline-block shrink-0" />
            PT. Winners International &copy; 2026 — Industrial Engineering & Lean Manufacturing System
          </span>
          <span className="font-mono text-[11px] font-bold tracking-wider text-[#98A8A8] uppercase">POWERED BY ME TEAM</span>
        </footer>

      </main>

      {/* Profile & Change Password Modal */}
      {isProfileModalOpen && currentUser && (
        <ProfileModal
          user={currentUser}
          isOpen={isProfileModalOpen}
          onClose={() => setIsProfileModalOpen(false)}
          onUserUpdated={(updatedUser) => {
            setCurrentUser(updatedUser);
            setStoredAuthUser(updatedUser);
          }}
        />
      )}

      {/* Welcome Greeting Pop-up after Login */}
      {showWelcomeModal && currentUser && (
        <WelcomeModal
          userName={currentUser.name}
          isOpen={showWelcomeModal}
          onClose={() => setShowWelcomeModal(false)}
        />
      )}

    </div>
  );
}
