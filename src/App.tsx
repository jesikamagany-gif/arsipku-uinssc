import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  Archive,
  BarChart3,
  Bell,
  CheckCircle2,
  FileInput,
  FileOutput,
  FilePlus2,
  Hash,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Settings,
  X,
  XCircle,
} from 'lucide-react';
import { AjukanSuratView } from './components/AjukanSuratView.tsx';
import { ArsipDigitalView } from './components/ArsipDigitalView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { DocumentPreviewModal } from './components/DocumentPreviewModal.tsx';
import { LaporanView } from './components/LaporanView.tsx';
import { LoginPage } from './components/LoginPage.tsx';
import { MonitoringView } from './components/MonitoringView.tsx';
import { PengaturanView } from './components/PengaturanView.tsx';
import { PenomoranView } from './components/PenomoranView.tsx';
import { SuratKeluarView } from './components/SuratKeluarView.tsx';
import { SuratMasukView } from './components/SuratMasukView.tsx';
import { UinCrest } from './components/UinCrest.tsx';
import { apiRequest, formatDateTimeId, setAuthToken, setUnauthorizedHandler } from './lib/api.ts';
import type {
  DashboardStats,
  InstitutionSettings,
  LetterRecord,
  NotificationItem,
  PageId,
  UserPublic,
} from './types.ts';

interface ClientNotification extends NotificationItem {
  read?: boolean;
}

export default function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [publicInstName, setPublicInstName] = useState(
    'Universitas Islam Negeri Siber Syekh Nurjati Cirebon'
  );
  const [publicLogoUrl, setPublicLogoUrl] = useState('');
  const [user, setUser] = useState<UserPublic | null>(null);

  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Core Data
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [letters, setLetters] = useState<LetterRecord[]>([]);
  const [settings, setSettings] = useState<InstitutionSettings | null>(null);
  const [notifications, setNotifications] = useState<ClientNotification[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  // Selected Letter for Monitoring & Preview
  const [selectedLetterId, setSelectedLetterId] = useState<string | null>(null);
  const [previewState, setPreviewState] = useState<{
    letter: LetterRecord;
    mode: 'attachment' | 'official-letter';
  } | null>(null);

  // Header Global Search & Notifications Dropdown
  const [globalSearch, setGlobalSearch] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);

  // Toast Feedback
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4000);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler((message) => {
      setAuthToken(null);
      setUser(null);
      setStats(null);
      setLetters([]);
      setStartupError(message);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  // Check initial auth status and restore active session cookie before rendering dashboard
  useEffect(() => {
    async function init() {
      try {
        const [statusRes, instRes] = await Promise.all([
          apiRequest<{
            needsAdminSetup: boolean;
            institutionName: string;
            authenticated?: boolean;
            user?: UserPublic | null;
          }>('/api/auth/status'),
          apiRequest<{ namaLembaga: string; logoDataUrl: string }>('/api/institution-public'),
        ]);
        setStartupError(null);
        setNeedsAdminSetup(statusRes.needsAdminSetup);
        setPublicInstName(instRes.namaLembaga || statusRes.institutionName);
        setPublicLogoUrl(instRes.logoDataUrl || '');

        if (statusRes.authenticated && statusRes.user) {
          setUser(statusRes.user);
          if (statusRes.user.role === 'mahasiswa') {
            setActivePage('ajukan-surat');
          }
        } else {
          try {
            const me = await apiRequest<{ user: UserPublic }>('/api/auth/me');
            setUser(me.user);
            if (me.user.role === 'mahasiswa') {
              setActivePage('ajukan-surat');
            }
          } catch {
            // Not logged in yet
          }
        }
      } catch (err: unknown) {
        setStartupError(
          err instanceof Error
            ? err.message
            : 'Gagal terhubung ke server API. Periksa konfigurasi server atau database.'
        );
      } finally {
        setAuthChecking(false);
      }
    }
    init();
  }, []);

  const fetchAllData = useCallback(async () => {
    if (!user) return;
    setLoadingData(true);
    try {
      const [dashRes, lettersRes, settingsRes, notifRes] = await Promise.all([
        apiRequest<DashboardStats>('/api/dashboard'),
        apiRequest<{ letters: LetterRecord[] }>('/api/letters'),
        apiRequest<{ settings: InstitutionSettings }>('/api/settings'),
        apiRequest<{ notifications: ClientNotification[] }>('/api/notifications'),
      ]);
      setStats(dashRes);
      setLetters(lettersRes.letters);
      setSettings(settingsRes.settings);
      setNotifications(notifRes.notifications);
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Gagal memuat data sistem.');
    } finally {
      setLoadingData(false);
    }
  }, [user, showToast]);

  useEffect(() => {
    if (user) {
      fetchAllData();
    }
  }, [user, fetchAllData]);

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setStats(null);
    setLetters([]);
    setActivePage('dashboard');
    setSelectedLetterId(null);
    // Re-check status
    try {
      const statusRes = await apiRequest<{ needsAdminSetup: boolean }>('/api/auth/status');
      setNeedsAdminSetup(statusRes.needsAdminSetup);
    } catch {
      // ignore
    }
  };

  const handleInspectLetter = (ltr: LetterRecord) => {
    setSelectedLetterId(ltr.id);
    setActivePage('monitoring');
    setGlobalSearch('');
  };

  const handleMarkNotificationsRead = async () => {
    try {
      await apiRequest('/api/notifications/mark-read', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    } catch {
      // ignore
    }
  };

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const globalSearchResults = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return [];
    return letters
      .filter(
        (l) =>
          l.nomorSurat.toLowerCase().includes(q) ||
          (l.nomorAgenda || '').toLowerCase().includes(q) ||
          l.perihal.toLowerCase().includes(q) ||
          (l.asalSurat || '').toLowerCase().includes(q) ||
          (l.tujuanSurat || '').toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [globalSearch, letters]);

  if (authChecking) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 text-slate-600 gap-3">
        <UinCrest className="w-12 h-12 animate-pulse" variant="dark" />
        <p className="text-sm font-medium">Memuat Sistem ARSIPKU...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginPage
        needsAdminSetup={needsAdminSetup}
        startupError={startupError}
        institutionName={publicInstName}
        logoDataUrl={publicLogoUrl}
        onAuthSuccess={(loggedInUser) => {
          setUser(loggedInUser);
          setNeedsAdminSetup(false);
          setStartupError(null);
          setActivePage(loggedInUser.role === 'mahasiswa' ? 'ajukan-surat' : 'dashboard');
        }}
      />
    );
  }

  const isAdmin = user.role === 'admin';
  const unfinishedCount = stats?.belumSelesai ?? 0;

  const navItems: { id: PageId; label: string; icon: typeof LayoutDashboard; badge?: number }[] = isAdmin
    ? [
        { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { id: 'surat-masuk', label: 'Surat Masuk', icon: FileInput },
        { id: 'surat-keluar', label: 'Surat Keluar', icon: FileOutput },
        {
          id: 'monitoring',
          label: 'Monitoring Surat',
          icon: Activity,
          badge: unfinishedCount > 0 ? unfinishedCount : undefined,
        },
        { id: 'arsip', label: 'Arsip Digital', icon: Archive },
        { id: 'penomoran', label: 'Penomoran Surat', icon: Hash },
        { id: 'laporan', label: 'Laporan', icon: BarChart3 },
        { id: 'pengaturan', label: 'Pengaturan', icon: Settings },
      ]
    : [
        { id: 'ajukan-surat', label: 'Ajukan Surat', icon: FilePlus2 },
        {
          id: 'monitoring',
          label: 'Monitoring Surat',
          icon: Activity,
          badge: unfinishedCount > 0 ? unfinishedCount : undefined,
        },
        { id: 'arsip', label: 'Arsip Digital', icon: Archive },
        { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      ];

  const handleNavClick = (id: PageId) => {
    setActivePage(id);
    setMobileMenuOpen(false);
  };

  const sidebarContent = (
    <div className="h-full flex flex-col bg-navy-baby-gradient text-white">
      {/* Brand Header */}
      <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <UinCrest
            className="w-10 h-10 shrink-0"
            variant="light"
            logoDataUrl={settings?.logoDataUrl}
          />
          <div className="min-w-0">
            <h1 className="text-base font-bold tracking-tight text-white truncate">ARSIPKU</h1>
            <p className="text-[11px] text-sky-200 truncate">UIN Siber Cirebon</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-sky-100 hover:bg-white/10"
          aria-label="Tutup menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Menu Utama">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-sky-200 text-navy-950 shadow-xs'
                  : 'text-sky-100/85 hover:text-white hover:bg-white/10'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-navy-950' : 'text-sky-300'}`} />
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge !== undefined && (
                <span
                  className={`px-1.5 py-0.5 text-[10px] font-mono rounded-sm tabular-nums ${
                    active ? 'bg-navy-900 text-white' : 'bg-white/15 text-sky-100'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer Logout */}
      <div className="p-3 border-t border-white/10">
        <div className="px-3 py-2 mb-2 rounded-lg bg-white/10 text-[11px]">
          <p className="font-semibold text-white truncate">{user.nama}</p>
          <p className="text-sky-200 truncate">
            {isAdmin ? user.jabatan : `Mahasiswa · ${user.nim || '-'}`}
          </p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-semibold text-sky-100 hover:text-white hover:bg-rose-500/25 transition-colors"
        >
          <LogOut className="w-4 h-4 shrink-0 text-sky-300" />
          <span>Keluar</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Permanent Sidebar */}
      <aside className="no-print hidden lg:block w-64 shrink-0 sticky top-0 h-screen border-r border-slate-200">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] h-full z-10 shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header */}
        <header className="no-print sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Buka menu navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <span className="text-sm font-bold text-navy-900 block truncate">
                ARSIPKU · {settings?.namaLembaga || publicInstName}
              </span>
            </div>
          </div>

          {/* Search & Notifications & Profile */}
          <div className="flex items-center gap-3 shrink-0">
            {/* Global Quick Search */}
            <div className="relative hidden md:block w-64 xl:w-80">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Cari cepat nomor atau perihal surat..."
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-sky-400"
              />
              {globalSearch.trim() && (
                <div className="absolute left-0 right-0 mt-1.5 rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden z-40">
                  {globalSearchResults.length === 0 ? (
                    <div className="p-4 text-xs text-slate-500 text-center">
                      Tidak ditemukan surat yang cocok.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {globalSearchResults.map((ltr) => (
                        <button
                          key={ltr.id}
                          type="button"
                          onClick={() => handleInspectLetter(ltr)}
                          className="w-full text-left px-3.5 py-2.5 hover:bg-sky-50 transition-colors"
                        >
                          <div className="font-mono text-[11px] font-semibold text-navy-900">
                            {ltr.nomorSurat}
                          </div>
                          <div className="text-xs text-slate-800 truncate">{ltr.perihal}</div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Notification Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((p) => !p)}
                className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors"
                aria-label="Notifikasi"
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-sky-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] sm:w-96 rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden z-40">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">Notifikasi Surat</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkNotificationsRead}
                        className="text-[11px] font-semibold text-sky-700 hover:text-navy-900"
                      >
                        Tandai sudah dibaca
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500">
                        Belum ada notifikasi baru.
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            if (n.letterId) {
                              setSelectedLetterId(n.letterId);
                              setActivePage('monitoring');
                            }
                          }}
                          className={`w-full text-left px-4 py-3 hover:bg-sky-50/50 transition-colors ${
                            !n.read ? 'bg-sky-50/40' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900">{n.title}</span>
                            <span className="text-[10px] text-slate-400 tabular-nums whitespace-nowrap">
                              {formatDateTimeId(n.timestamp)}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 mt-0.5 line-clamp-2">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* User Profile Display */}
            {isAdmin ? (
              <button
                type="button"
                onClick={() => setActivePage('pengaturan')}
                className="hidden sm:flex items-center gap-2.5 pl-3 border-l border-slate-200 text-left hover:opacity-80 transition-opacity"
              >
                <div className="w-8 h-8 rounded-lg bg-navy-900 text-sky-200 font-bold text-xs flex items-center justify-center shrink-0">
                  {user.nama.slice(0, 2).toUpperCase()}
                </div>
                <div className="max-w-[160px]">
                  <p className="text-xs font-semibold text-slate-900 truncate">{user.nama}</p>
                  <p className="text-[11px] text-slate-500 truncate">Admin Tata Usaha</p>
                </div>
              </button>
            ) : (
              <div className="hidden sm:flex items-center gap-2.5 pl-3 border-l border-slate-200 text-left">
                <div className="w-8 h-8 rounded-lg bg-navy-900 text-sky-200 font-bold text-xs flex items-center justify-center shrink-0">
                  {user.nama.slice(0, 2).toUpperCase()}
                </div>
                <div className="max-w-[160px]">
                  <p className="text-xs font-semibold text-slate-900 truncate">{user.nama}</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    Mahasiswa · {user.nim || '-'}
                  </p>
                </div>
              </div>
            )}
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={activePage}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {activePage === 'dashboard' && (
                <DashboardView
                  user={user}
                  stats={stats}
                  loading={loadingData}
                  onNavigate={setActivePage}
                  onInspectLetter={handleInspectLetter}
                />
              )}

              {activePage === 'surat-masuk' && isAdmin && (
                <SuratMasukView
                  letters={letters}
                  settings={settings}
                  loading={loadingData}
                  onRefresh={fetchAllData}
                  onNotify={showToast}
                  onInspectLetter={handleInspectLetter}
                  onPreviewAttachment={(ltr) => setPreviewState({ letter: ltr, mode: 'attachment' })}
                  onPreviewOfficialLetter={(ltr) =>
                    setPreviewState({ letter: ltr, mode: 'official-letter' })
                  }
                />
              )}

              {activePage === 'surat-keluar' && isAdmin && (
                <SuratKeluarView
                  letters={letters}
                  settings={settings}
                  loading={loadingData}
                  onRefresh={fetchAllData}
                  onNotify={showToast}
                  onInspectLetter={handleInspectLetter}
                  onPreviewAttachment={(ltr) => setPreviewState({ letter: ltr, mode: 'attachment' })}
                  onPreviewOfficialLetter={(ltr) =>
                    setPreviewState({ letter: ltr, mode: 'official-letter' })
                  }
                />
              )}

              {activePage === 'ajukan-surat' && !isAdmin && (
                <AjukanSuratView
                  user={user}
                  letters={letters}
                  onRefresh={fetchAllData}
                  onNotify={showToast}
                  onInspectLetter={handleInspectLetter}
                />
              )}

              {activePage === 'monitoring' && (
                <MonitoringView
                  user={user}
                  letters={letters}
                  settings={settings}
                  selectedLetterId={selectedLetterId}
                  onSelectLetter={setSelectedLetterId}
                  onRefresh={fetchAllData}
                  onNotify={showToast}
                  onPreviewAttachment={(ltr) => setPreviewState({ letter: ltr, mode: 'attachment' })}
                  onPreviewOfficialLetter={(ltr) =>
                    setPreviewState({ letter: ltr, mode: 'official-letter' })
                  }
                />
              )}

              {activePage === 'arsip' && (
                <ArsipDigitalView
                  user={user}
                  letters={letters}
                  loading={loadingData}
                  onPreviewAttachment={(ltr) => setPreviewState({ letter: ltr, mode: 'attachment' })}
                  onPreviewOfficialLetter={(ltr) =>
                    setPreviewState({ letter: ltr, mode: 'official-letter' })
                  }
                  onInspectLetter={handleInspectLetter}
                />
              )}

              {activePage === 'penomoran' && isAdmin && (
                <PenomoranView settings={settings} onNavigate={setActivePage} />
              )}

              {activePage === 'laporan' && isAdmin && (
                <LaporanView letters={letters} settings={settings} onNotify={showToast} />
              )}

              {activePage === 'pengaturan' && isAdmin && (
                <PengaturanView
                  user={user}
                  settings={settings}
                  onUserUpdated={(updatedUser) => setUser(updatedUser)}
                  onSettingsUpdated={(updatedSettings) => {
                    setSettings(updatedSettings);
                    setPublicInstName(updatedSettings.namaLembaga);
                    setPublicLogoUrl(updatedSettings.logoDataUrl);
                  }}
                  onNotify={showToast}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Attachment & Official Letterhead Modal */}
      <DocumentPreviewModal
        letter={previewState?.letter || null}
        settings={settings}
        mode={previewState?.mode || 'attachment'}
        onClose={() => setPreviewState(null)}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          className={`no-print fixed bottom-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl border shadow-lg text-xs font-semibold ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
          role="status"
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
