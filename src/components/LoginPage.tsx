import { FormEvent, useState } from 'react';
import { ArrowRight, Eye, EyeOff, GraduationCap, Lock, Mail, ShieldCheck, User, UserPlus } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api.ts';
import type { UserPublic } from '../types.ts';
import { UinCrest } from './UinCrest.tsx';

interface LoginPageProps {
  needsAdminSetup: boolean;
  startupError?: string | null;
  institutionName: string;
  logoDataUrl?: string;
  onAuthSuccess: (user: UserPublic) => void;
}

type AuthTab = 'login' | 'register-mahasiswa' | 'setup-admin';

export function LoginPage({
  needsAdminSetup,
  startupError,
  institutionName,
  logoDataUrl,
  onAuthSuccess,
}: LoginPageProps) {
  const [tab, setTab] = useState<AuthTab>(needsAdminSetup ? 'setup-admin' : 'login');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(startupError || null);

  // Login fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Setup Admin fields
  const [adminNama, setAdminNama] = useState('Staf Tata Usaha Pusat');
  const [adminEmail, setAdminEmail] = useState('admin@uinsiber.ac.id');
  const [adminJabatan, setAdminJabatan] = useState('Admin Tata Usaha');
  const [adminPassword, setAdminPassword] = useState('');

  // Mahasiswa Register fields
  const [mhsNama, setMhsNama] = useState('');
  const [mhsNim, setMhsNim] = useState('');
  const [mhsFakultas, setMhsFakultas] = useState('FITK');
  const [mhsProdi, setMhsProdi] = useState('');
  const [mhsEmail, setMhsEmail] = useState('');
  const [mhsPassword, setMhsPassword] = useState('');

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Email dan password wajib diisi.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: UserPublic }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
      });
      setAuthToken(res.token);
      onAuthSuccess(res.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke sistem.');
    } finally {
      setLoading(false);
    }
  };

  const handleSetupAdmin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!adminNama.trim() || !adminEmail.trim() || adminPassword.length < 6) {
      setError('Nama, email, dan password minimal 6 karakter wajib diisi.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: UserPublic }>('/api/auth/setup-admin', {
        method: 'POST',
        body: JSON.stringify({
          nama: adminNama.trim(),
          email: adminEmail.trim(),
          jabatan: adminJabatan.trim(),
          password: adminPassword,
        }),
      });
      setAuthToken(res.token);
      onAuthSuccess(res.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal mengaktifkan akun Admin.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterMahasiswa = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!mhsNama.trim() || !mhsNim.trim() || !mhsProdi.trim() || !mhsEmail.trim() || mhsPassword.length < 6) {
      setError('Seluruh data mahasiswa dan password minimal 6 karakter wajib diisi.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: UserPublic }>('/api/auth/register-mahasiswa', {
        method: 'POST',
        body: JSON.stringify({
          nama: mhsNama.trim(),
          nim: mhsNim.trim(),
          fakultas: mhsFakultas,
          prodi: mhsProdi.trim(),
          email: mhsEmail.trim(),
          password: mhsPassword,
        }),
      });
      setAuthToken(res.token);
      onAuthSuccess(res.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal mendaftarkan akun mahasiswa.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col lg:flex-row bg-slate-50">
      {/* Left Institutional Brand Canvas */}
      <div className="lg:w-[48%] bg-navy-baby-gradient text-white p-8 md:p-12 lg:p-14 flex flex-col justify-between relative overflow-hidden">
        {/* Subtle Architectural Grid Overlay */}
        <svg
          className="absolute inset-0 w-full h-full opacity-[0.07] pointer-events-none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern id="grid-pattern" width="48" height="48" patternUnits="userSpaceOnUse">
              <path d="M 48 0 L 0 0 0 48" fill="none" stroke="#BAE6FD" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#grid-pattern)" />
        </svg>

        <div className="relative z-10">
          <div className="flex items-center gap-3.5">
            <UinCrest className="w-12 h-12 shrink-0" variant="light" logoDataUrl={logoDataUrl} />
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white">ARSIPKU</h1>
              <p className="text-xs text-sky-200 font-medium">
                Sistem Informasi Surat Menyurat & Arsip Digital
              </p>
            </div>
          </div>

          <div className="mt-12 lg:mt-16 max-w-lg">
            <p className="text-xs font-semibold uppercase tracking-widest text-sky-300 mb-3">
              Tata Usaha Digital Terpadu
            </p>
            <h2 className="text-2xl md:text-4xl font-bold leading-tight text-white [text-wrap:balance]">
              {institutionName}
            </h2>
            <p className="mt-4 text-sm md:text-base text-sky-100/85 leading-relaxed">
              Platform resmi pengelolaan surat masuk, penomoran otomatis surat keluar, pemantauan status
              berbasis garis waktu, pengajuan surat mahasiswa, dan arsip digital terstruktur.
            </p>
          </div>
        </div>

        <div className="relative z-10 mt-10 grid grid-cols-1 sm:grid-cols-2 gap-4 pt-8 border-t border-white/15">
          <div className="rounded-xl bg-white/10 backdrop-blur-xs p-4 border border-white/10">
            <div className="flex items-center gap-2 text-sky-200 text-xs font-semibold mb-1.5">
              <ShieldCheck className="w-4 h-4" />
              Akses Admin / Staf TU
            </div>
            <p className="text-xs text-sky-100/80 leading-relaxed">
              Kelola surat masuk & keluar, penomoran otomatis, pembaruan status, arsip, laporan PDF/Excel,
              dan pengaturan lembaga.
            </p>
          </div>
          <div className="rounded-xl bg-white/10 backdrop-blur-xs p-4 border border-white/10">
            <div className="flex items-center gap-2 text-sky-200 text-xs font-semibold mb-1.5">
              <GraduationCap className="w-4 h-4" />
              Akses Mahasiswa
            </div>
            <p className="text-xs text-sky-100/80 leading-relaxed">
              Ajukan permohonan surat keterangan, izin penelitian, magang, pantau progres persetujuan, dan
              unduh surat selesai.
            </p>
          </div>
        </div>
      </div>

      {/* Right Authentication Form Surface */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10 lg:p-14 bg-white">
        <div className="w-full max-w-md">
          {/* Segmented Mode Switcher */}
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-1 p-1 bg-slate-100 rounded-lg mb-7">
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setError(null);
              }}
              className={`flex-1 py-2 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                tab === 'login'
                  ? 'bg-white text-navy-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Masuk Akun
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('register-mahasiswa');
                setError(null);
              }}
              className={`flex-1 py-2 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                tab === 'register-mahasiswa'
                  ? 'bg-white text-navy-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Daftar Mahasiswa
            </button>
            {needsAdminSetup && (
              <button
                type="button"
                onClick={() => {
                  setTab('setup-admin');
                  setError(null);
                }}
                className={`flex-1 py-2 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  tab === 'setup-admin'
                    ? 'bg-navy-900 text-white shadow-xs'
                    : 'text-sky-700 hover:text-navy-900'
                }`}
              >
                Aktivasi Admin
              </button>
            )}
          </div>

          {error && (
            <div className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          {tab === 'setup-admin' && needsAdminSetup && (
            <div>
              <h3 className="text-xl font-bold text-slate-900">Aktivasi Akun Admin TU Pertama</h3>
              <p className="text-sm text-slate-500 mt-1 mb-6">
                Buat kredensial Admin Tata Usaha utama untuk mengelola sistem persuratan UIN Siber Syekh
                Nurjati Cirebon.
              </p>

              <form onSubmit={handleSetupAdmin} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Nama Lengkap</label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={adminNama}
                      onChange={(e) => setAdminNama(e.target.value)}
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400 focus:border-sky-500"
                      placeholder="Contoh: Staf Tata Usaha Pusat"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Email Admin TU</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      autoComplete="email"
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400 focus:border-sky-500"
                      placeholder="admin@uinsiber.ac.id"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Jabatan</label>
                  <input
                    type="text"
                    value={adminJabatan}
                    onChange={(e) => setAdminJabatan(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400 focus:border-sky-500"
                    placeholder="Admin Tata Usaha"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Buat Password (min. 6 karakter)
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      className="w-full pl-10 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400 focus:border-sky-500"
                      placeholder="Masukkan password admin"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      aria-label="Tampilkan atau sembunyikan password"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full mt-2 inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg transition-colors disabled:opacity-60"
                >
                  <span>{loading ? 'Mengaktifkan...' : 'Aktifkan & Masuk sebagai Admin TU'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            </div>
          )}

          {tab === 'login' && (
            <div>
              <h3 className="text-xl font-bold text-slate-900">Masuk ke Portal ARSIPKU</h3>
              <p className="text-sm text-slate-500 mt-1 mb-6">
                Gunakan email dan password akun Admin TU atau Mahasiswa Anda.
              </p>

              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Alamat Email</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400 focus:border-sky-500"
                      placeholder="nama@uinsiber.ac.id"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password</label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full pl-10 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400 focus:border-sky-500"
                      placeholder="Masukkan password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      aria-label="Tampilkan atau sembunyikan password"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full mt-2 inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg transition-colors disabled:opacity-60"
                >
                  <span>{loading ? 'Memverifikasi...' : 'Masuk ke Sistem'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <div className="mt-6 pt-5 border-t border-slate-100 text-xs text-slate-500 flex items-center justify-between gap-2">
                <span>Mahasiswa belum memiliki akun?</span>
                <button
                  type="button"
                  onClick={() => {
                    setTab('register-mahasiswa');
                    setError(null);
                  }}
                  className="font-semibold text-sky-700 hover:text-navy-900 transition-colors"
                >
                  Daftar Akun Mahasiswa
                </button>
              </div>
            </div>
          )}

          {tab === 'register-mahasiswa' && (
            <div>
              <h3 className="text-xl font-bold text-slate-900">Registrasi Akun Mahasiswa</h3>
              <p className="text-sm text-slate-500 mt-1 mb-5">
                Daftar untuk mengajukan permohonan surat resmi dan memantau status prosesnya.
              </p>

              <form onSubmit={handleRegisterMahasiswa} className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap</label>
                    <input
                      type="text"
                      required
                      value={mhsNama}
                      onChange={(e) => setMhsNama(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                      placeholder="Nadia Putri"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">NIM</label>
                    <input
                      type="text"
                      required
                      value={mhsNim}
                      onChange={(e) => setMhsNim(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                      placeholder="2408102015"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Fakultas</label>
                    <select
                      value={mhsFakultas}
                      onChange={(e) => setMhsFakultas(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-400"
                    >
                      <option value="FITK">FITK</option>
                      <option value="FST">FST</option>
                      <option value="Fasya">Fasya</option>
                      <option value="FUA">FUA</option>
                      <option value="FEBI">FEBI</option>
                      <option value="Pascasarjana">Pascasarjana</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Program Studi</label>
                    <input
                      type="text"
                      required
                      value={mhsProdi}
                      onChange={(e) => setMhsProdi(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                      placeholder="PJJ PAI / Informatika Siber"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Email Mahasiswa</label>
                  <input
                    type="email"
                    required
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoComplete="email"
                    value={mhsEmail}
                    onChange={(e) => setMhsEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                    placeholder="mahasiswa@uinsiber.ac.id"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Password (min. 6 karakter)
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={mhsPassword}
                      onChange={(e) => setMhsPassword(e.target.value)}
                      className="w-full px-3 pr-10 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                      placeholder="Minimal 6 karakter"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      aria-label="Tampilkan atau sembunyikan password"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full mt-2 inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg transition-colors disabled:opacity-60"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{loading ? 'Mendaftarkan...' : 'Daftar & Masuk Portal Mahasiswa'}</span>
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
