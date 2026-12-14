import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import { Building2, Edit3, Hash, Plus, Save, Shield, Trash2, Upload, User, Users, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { InstitutionSettings, UserPublic, UserRole } from '../types.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { UinCrest } from './UinCrest.tsx';

interface PengaturanViewProps {
  user: UserPublic;
  settings: InstitutionSettings | null;
  onUserUpdated: (user: UserPublic) => void;
  onSettingsUpdated: (settings: InstitutionSettings) => void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

export function PengaturanView({
  user,
  settings,
  onUserUpdated,
  onSettingsUpdated,
  onNotify,
}: PengaturanViewProps) {
  const isAdmin = user.role === 'admin';
  const [activeTab, setActiveTab] = useState<'profil' | 'lembaga' | 'penomoran' | 'pengguna'>('profil');

  // Profile State
  const [nama, setNama] = useState(user.nama);
  const [jabatan, setJabatan] = useState(user.jabatan);
  const [nim, setNim] = useState(user.nim || '');
  const [prodi, setProdi] = useState(user.prodi || '');
  const [fakultas, setFakultas] = useState(user.fakultas || 'FITK');
  const [newPassword, setNewPassword] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Institution & Numbering State
  const [namaLembaga, setNamaLembaga] = useState(settings?.namaLembaga || '');
  const [alamatLembaga, setAlamatLembaga] = useState(settings?.alamatLembaga || '');
  const [telepon, setTelepon] = useState(settings?.telepon || '');
  const [emailLembaga, setEmailLembaga] = useState(settings?.emailLembaga || '');
  const [website, setWebsite] = useState(settings?.website || '');
  const [logoDataUrl, setLogoDataUrl] = useState(settings?.logoDataUrl || '');
  const [namaPimpinan, setNamaPimpinan] = useState(settings?.namaPimpinan || '');
  const [jabatanPimpinan, setJabatanPimpinan] = useState(settings?.jabatanPimpinan || '');
  const [nipPimpinan, setNipPimpinan] = useState(settings?.nipPimpinan || '');

  const [kodeLembaga, setKodeLembaga] = useState(settings?.kodeLembaga || 'UINSIBER');
  const [kodeBagian, setKodeBagian] = useState(settings?.kodeBagian || 'ADM');
  const [kodeBagianListText, setKodeBagianListText] = useState(
    (settings?.kodeBagianList || ['ADM', 'AKD', 'KMH', 'KEU', 'UMM']).join(', ')
  );
  const [formatNomorSurat, setFormatNomorSurat] = useState(
    settings?.formatNomorSurat || '{NOMOR}/{LEMBAGA}/{BAGIAN}/{ROMAWI}/{TAHUN}'
  );
  const [digitNomorUrut, setDigitNomorUrut] = useState(settings?.digitNomorUrut || 3);
  const [resetTahunan, setResetTahunan] = useState(settings?.resetTahunan ?? true);
  const [savingSettings, setSavingSettings] = useState(false);

  // Users Management (Admin only)
  const [usersList, setUsersList] = useState<UserPublic[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [newUserOpen, setNewUserOpen] = useState(false);
  const [uNama, setUNama] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uRole, setURole] = useState<UserRole>('mahasiswa');
  const [uJabatan, setUJabatan] = useState('');
  const [uNim, setUNim] = useState('');
  const [uProdi, setUProdi] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [deleteUserTarget, setDeleteUserTarget] = useState<UserPublic | null>(null);
  const [editingUser, setEditingUser] = useState<UserPublic | null>(null);
  const [eUNama, setEUNama] = useState('');
  const [eURole, setEURole] = useState<UserRole>('mahasiswa');
  const [eUJabatan, setEUJabatan] = useState('');
  const [eUNim, setEUNim] = useState('');
  const [eUFakultas, setEUFakultas] = useState('FITK');
  const [eUProdi, setEUProdi] = useState('');
  const [eUPassword, setEUPassword] = useState('');
  const [savingEditUser, setSavingEditUser] = useState(false);

  useEffect(() => {
    if (settings) {
      setNamaLembaga(settings.namaLembaga);
      setAlamatLembaga(settings.alamatLembaga);
      setTelepon(settings.telepon);
      setEmailLembaga(settings.emailLembaga);
      setWebsite(settings.website);
      setLogoDataUrl(settings.logoDataUrl);
      setNamaPimpinan(settings.namaPimpinan);
      setJabatanPimpinan(settings.jabatanPimpinan);
      setNipPimpinan(settings.nipPimpinan);
      setKodeLembaga(settings.kodeLembaga);
      setKodeBagian(settings.kodeBagian);
      setKodeBagianListText(settings.kodeBagianList.join(', '));
      setFormatNomorSurat(settings.formatNomorSurat);
      setDigitNomorUrut(settings.digitNomorUrut);
      setResetTahunan(settings.resetTahunan);
    }
  }, [settings]);

  const fetchUsers = async () => {
    if (!isAdmin) return;
    setLoadingUsers(true);
    try {
      const res = await apiRequest<{ users: UserPublic[] }>('/api/users');
      setUsersList(res.users);
    } catch {
      // ignore
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    if (isAdmin && activeTab === 'pengguna') {
      fetchUsers();
    }
  }, [isAdmin, activeTab]);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await apiRequest<{ user: UserPublic }>('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({
          nama,
          jabatan,
          nim,
          prodi,
          fakultas,
          newPassword: newPassword.trim() || undefined,
        }),
      });
      onUserUpdated(res.user);
      setNewPassword('');
      onNotify('success', 'Profil dan akun Anda berhasil diperbarui.');
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memperbarui profil.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleLogoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type)) {
      onNotify('error', 'Logo harus berupa gambar PNG, JPG, atau WEBP.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      onNotify('error', 'Ukuran logo maksimal 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setLogoDataUrl(String(reader.result || ''));
    };
    reader.readAsDataURL(file);
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const parsedList = kodeBagianListText
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      const res = await apiRequest<{ settings: InstitutionSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          namaLembaga,
          alamatLembaga,
          telepon,
          emailLembaga,
          website,
          logoDataUrl,
          namaPimpinan,
          jabatanPimpinan,
          nipPimpinan,
          kodeLembaga,
          kodeBagian,
          kodeBagianList: parsedList.length ? parsedList : ['ADM'],
          formatNomorSurat,
          digitNomorUrut: Number(digitNomorUrut),
          resetTahunan,
        }),
      });
      onSettingsUpdated(res.settings);
      onNotify('success', 'Pengaturan lembaga & format penomoran berhasil disimpan.');
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddUser = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          nama: uNama,
          email: uEmail,
          role: uRole,
          jabatan: uJabatan || (uRole === 'admin' ? 'Staf Tata Usaha' : 'Mahasiswa'),
          nim: uRole === 'mahasiswa' ? uNim : undefined,
          prodi: uRole === 'mahasiswa' ? uProdi : undefined,
          password: uPassword,
        }),
      });
      onNotify('success', 'Pengguna baru berhasil ditambahkan.');
      setNewUserOpen(false);
      setUNama('');
      setUEmail('');
      setUJabatan('');
      setUNim('');
      setUProdi('');
      setUPassword('');
      await fetchUsers();
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menambahkan pengguna.');
    }
  };

  const handleToggleUserStatus = async (target: UserPublic) => {
    try {
      await apiRequest(`/api/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ aktif: !target.aktif }),
      });
      onNotify('success', `Status akun ${target.nama} diperbarui.`);
      await fetchUsers();
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memperbarui pengguna.');
    }
  };

  const handleChangeUserRole = async (target: UserPublic, newRole: UserRole) => {
    try {
      await apiRequest(`/api/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: newRole }),
      });
      onNotify('success', `Hak akses ${target.nama} diubah ke ${newRole}.`);
      await fetchUsers();
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengubah hak akses.');
    }
  };

  const handleDeleteUser = async () => {
    if (!deleteUserTarget) return;
    try {
      await apiRequest(`/api/users/${deleteUserTarget.id}`, { method: 'DELETE' });
      onNotify('success', 'Akun pengguna berhasil dihapus.');
      setDeleteUserTarget(null);
      await fetchUsers();
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus pengguna.');
    }
  };

  const openEditUserModal = (target: UserPublic) => {
    setEditingUser(target);
    setEUNama(target.nama);
    setEURole(target.role);
    setEUJabatan(target.jabatan || '');
    setEUNim(target.nim || '');
    setEUFakultas(target.fakultas || 'FITK');
    setEUProdi(target.prodi || '');
    setEUPassword('');
  };

  const handleSaveEditUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSavingEditUser(true);
    try {
      await apiRequest(`/api/users/${editingUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          nama: eUNama,
          role: eURole,
          jabatan: eUJabatan,
          nim: eURole === 'mahasiswa' ? eUNim : undefined,
          fakultas: eURole === 'mahasiswa' ? eUFakultas : undefined,
          prodi: eURole === 'mahasiswa' ? eUProdi : undefined,
          resetPassword: eUPassword.trim() || undefined,
        }),
      });
      onNotify('success', `Data pengguna ${eUNama} berhasil diperbarui.`);
      setEditingUser(null);
      await fetchUsers();
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memperbarui data pengguna.');
    } finally {
      setSavingEditUser(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Pengaturan Sistem & Profil</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Kelola profil akun pribadi{isAdmin ? ', identitas lembaga, format nomor surat, dan hak akses pengguna' : ''}
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('profil')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors ${
            activeTab === 'profil'
              ? 'bg-white text-navy-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <User className="w-3.5 h-3.5" />
          Profil & Akun
        </button>
        {isAdmin && (
          <>
            <button
              type="button"
              onClick={() => setActiveTab('lembaga')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors ${
                activeTab === 'lembaga'
                  ? 'bg-white text-navy-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              Identitas Lembaga
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('penomoran')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors ${
                activeTab === 'penomoran'
                  ? 'bg-white text-navy-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Hash className="w-3.5 h-3.5" />
              Format Penomoran
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pengguna')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors ${
                activeTab === 'pengguna'
                  ? 'bg-white text-navy-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Pengguna & Hak Akses
            </button>
          </>
        )}
      </div>

      {/* Tab 1: Profil & Akun */}
      {activeTab === 'profil' && (
        <form
          onSubmit={handleSaveProfile}
          className="max-w-2xl rounded-xl bg-white border border-slate-200 p-6 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Informasi Akun Anda</h3>
              <p className="text-xs text-slate-500">Peran aktif: {isAdmin ? 'Admin / Staf TU' : 'Mahasiswa'}</p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy-900 bg-sky-50 border border-sky-200 px-2.5 py-1 rounded-md">
              <Shield className="w-3.5 h-3.5 text-sky-700" />
              {isAdmin ? 'Admin TU' : 'Mahasiswa'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap</label>
              <input
                type="text"
                required
                value={nama}
                onChange={(e) => setNama(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email Akun</label>
              <input
                type="email"
                disabled
                value={user.email}
                className="w-full px-3 py-2 text-sm bg-slate-50 text-slate-500 border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          {isAdmin ? (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Jabatan</label>
              <input
                type="text"
                value={jabatan}
                onChange={(e) => setJabatan(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">NIM</label>
                <input
                  type="text"
                  value={nim}
                  onChange={(e) => setNim(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Fakultas</label>
                <input
                  type="text"
                  value={fakultas}
                  onChange={(e) => setFakultas(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Program Studi</label>
                <input
                  type="text"
                  value={prodi}
                  onChange={(e) => setProdi(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Ganti Password Baru (kosongkan jika tidak ingin mengubah)
            </label>
            <input
              type="password"
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              placeholder="Minimal 6 karakter"
            />
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-navy-900 rounded-lg hover:bg-navy-800 disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {savingProfile ? 'Menyimpan...' : 'Simpan Profil'}
            </button>
          </div>
        </form>
      )}

      {/* Tab 2: Identitas Lembaga */}
      {isAdmin && activeTab === 'lembaga' && (
        <form
          onSubmit={handleSaveSettings}
          className="max-w-3xl rounded-xl bg-white border border-slate-200 p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center gap-4 pb-4 border-b border-slate-100">
            <UinCrest className="w-14 h-14 shrink-0" variant="dark" logoDataUrl={logoDataUrl} />
            <div className="flex-1 min-w-[200px]">
              <h3 className="text-sm font-bold text-slate-900">Logo & Kop Surat Lembaga</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Digunakan otomatis pada cetakan surat resmi dan laporan administrasi
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-navy-900 bg-sky-50 border border-sky-200 rounded-lg hover:bg-sky-100 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Unggah Logo
                <input type="file" accept=".png,.jpg,.jpeg,.webp" onChange={handleLogoUpload} className="hidden" />
              </label>
              {logoDataUrl && (
                <button
                  type="button"
                  onClick={() => setLogoDataUrl('')}
                  className="px-3 py-2 text-xs font-medium text-slate-600 border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  Reset Default
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Sekolah / Perguruan Tinggi / Lembaga *
              </label>
              <input
                type="text"
                required
                value={namaLembaga}
                onChange={(e) => setNamaLembaga(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Alamat Lembaga *
              </label>
              <input
                type="text"
                required
                value={alamatLembaga}
                onChange={(e) => setAlamatLembaga(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Telepon</label>
              <input
                type="text"
                value={telepon}
                onChange={(e) => setTelepon(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email Resmi TU</label>
              <input
                type="email"
                value={emailLembaga}
                onChange={(e) => setEmailLembaga(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Website</label>
              <input
                type="text"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Pejabat Penandatangan
              </label>
              <input
                type="text"
                value={namaPimpinan}
                onChange={(e) => setNamaPimpinan(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Jabatan Penandatangan
              </label>
              <input
                type="text"
                value={jabatanPimpinan}
                onChange={(e) => setJabatanPimpinan(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">NIP Penandatangan</label>
              <input
                type="text"
                value={nipPimpinan}
                onChange={(e) => setNipPimpinan(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-navy-900 rounded-lg hover:bg-navy-800 disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {savingSettings ? 'Menyimpan...' : 'Simpan Identitas Lembaga'}
            </button>
          </div>
        </form>
      )}

      {/* Tab 3: Format Penomoran Surat */}
      {isAdmin && activeTab === 'penomoran' && (
        <form
          onSubmit={handleSaveSettings}
          className="max-w-2xl rounded-xl bg-white border border-slate-200 p-6 space-y-4"
        >
          <h3 className="text-sm font-bold text-slate-900 pb-3 border-b border-slate-100">
            Konfigurasi Kode & Format Penomoran Otomatis
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kode Lembaga *</label>
              <input
                type="text"
                required
                value={kodeLembaga}
                onChange={(e) => setKodeLembaga(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Kode Bagian Default *
              </label>
              <input
                type="text"
                required
                value={kodeBagian}
                onChange={(e) => setKodeBagian(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Daftar Pilihan Kode Bagian (pisahkan dengan koma)
            </label>
            <input
              type="text"
              value={kodeBagianListText}
              onChange={(e) => setKodeBagianListText(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg"
              placeholder="ADM, AKD, KMH, KEU, UMM"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Template Format Nomor Surat
              </label>
              <input
                type="text"
                required
                value={formatNomorSurat}
                onChange={(e) => setFormatNomorSurat(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                Variabel: {'{NOMOR}'}, {'{LEMBAGA}'}, {'{BAGIAN}'}, {'{ROMAWI}'}, {'{TAHUN}'}
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Jumlah Digit Nomor Urut
              </label>
              <select
                value={digitNomorUrut}
                onChange={(e) => setDigitNomorUrut(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value={3}>3 Digit (001)</option>
                <option value={4}>4 Digit (0001)</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={resetTahunan}
              onChange={(e) => setResetTahunan(e.target.checked)}
              className="rounded border-slate-300 text-navy-900"
            />
            <span className="text-xs font-medium text-slate-700">
              Reset nomor urut kembali ke 001 secara otomatis setiap tahun berganti
            </span>
          </label>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-navy-900 rounded-lg hover:bg-navy-800 disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {savingSettings ? 'Menyimpan...' : 'Simpan Format Penomoran'}
            </button>
          </div>
        </form>
      )}

      {/* Tab 4: Manajemen Pengguna & Hak Akses */}
      {isAdmin && activeTab === 'pengguna' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500">
              Kelola akun Admin Tata Usaha dan Mahasiswa beserta hak aksesnya ({usersList.length} akun)
            </p>
            <button
              type="button"
              onClick={() => setNewUserOpen((p) => !p)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-navy-900 rounded-lg hover:bg-navy-800"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Pengguna
            </button>
          </div>

          {newUserOpen && (
            <form
              onSubmit={handleAddUser}
              className="rounded-xl bg-white border border-sky-200 p-5 space-y-4"
            >
              <h4 className="text-sm font-bold text-slate-900">Tambah Akun Pengguna Baru</h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={uNama}
                  onChange={(e) => setUNama(e.target.value)}
                  placeholder="Nama Lengkap *"
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  type="email"
                  required
                  value={uEmail}
                  onChange={(e) => setUEmail(e.target.value)}
                  placeholder="Email *"
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <select
                  value={uRole}
                  onChange={(e) => setURole(e.target.value as UserRole)}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="mahasiswa">Mahasiswa</option>
                  <option value="admin">Admin / Staf TU</option>
                </select>
                {uRole === 'admin' ? (
                  <input
                    type="text"
                    value={uJabatan}
                    onChange={(e) => setUJabatan(e.target.value)}
                    placeholder="Jabatan (misal: Staf TU)"
                    className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                ) : (
                  <>
                    <input
                      type="text"
                      value={uNim}
                      onChange={(e) => setUNim(e.target.value)}
                      placeholder="NIM Mahasiswa"
                      className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={uProdi}
                      onChange={(e) => setUProdi(e.target.value)}
                      placeholder="Program Studi"
                      className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                  </>
                )}
                <input
                  type="password"
                  required
                  minLength={6}
                  value={uPassword}
                  onChange={(e) => setUPassword(e.target.value)}
                  placeholder="Password (min. 6 karakter) *"
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setNewUserOpen(false)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 border border-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-navy-900 rounded-lg"
                >
                  Simpan Akun
                </button>
              </div>
            </form>
          )}

          <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
            {loadingUsers ? (
              <div className="p-6 text-center text-xs text-slate-500">Memuat data pengguna...</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 uppercase">
                      <th className="py-3 px-4">Nama & Email</th>
                      <th className="py-3 px-4">Detail / NIM</th>
                      <th className="py-3 px-4">Hak Akses</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {usersList.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{u.nama}</div>
                          <div className="text-[11px] text-slate-500">{u.email}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-600">
                          {u.role === 'admin'
                            ? u.jabatan
                            : `NIM ${u.nim || '-'} · ${u.prodi || '-'}`}
                        </td>
                        <td className="py-3 px-4">
                          <select
                            value={u.role}
                            disabled={u.id === user.id}
                            onChange={(e) => handleChangeUserRole(u, e.target.value as UserRole)}
                            className="px-2.5 py-1 text-xs border border-slate-200 rounded-md bg-white disabled:opacity-60"
                          >
                            <option value="admin">Admin / Staf TU</option>
                            <option value="mahasiswa">Mahasiswa</option>
                          </select>
                        </td>
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            disabled={u.id === user.id}
                            onClick={() => handleToggleUserStatus(u)}
                            className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border disabled:opacity-50 ${
                              u.aktif
                                ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                                : 'text-slate-500 bg-slate-100 border-slate-200'
                            }`}
                          >
                            {u.aktif ? 'Aktif' : 'Nonaktif'}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditUserModal(u)}
                              className="p-1.5 text-slate-500 hover:text-amber-700 hover:bg-amber-50 rounded-md"
                              title="Edit Data Pengguna"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {u.id !== user.id && (
                              <button
                                type="button"
                                onClick={() => setDeleteUserTarget(u)}
                                className="p-1.5 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-md"
                                title="Hapus Akun"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Edit Pengguna (Admin) */}
      {editingUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <h3 className="text-base font-bold text-slate-900">Edit Data Pengguna</h3>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEditUser} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap *</label>
                <input
                  type="text"
                  required
                  value={eUNama}
                  onChange={(e) => setEUNama(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Hak Akses</label>
                  <select
                    value={eURole}
                    disabled={editingUser.id === user.id}
                    onChange={(e) => setEURole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:opacity-60"
                  >
                    <option value="admin">Admin / Staf TU</option>
                    <option value="mahasiswa">Mahasiswa</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jabatan / Status</label>
                  <input
                    type="text"
                    value={eUJabatan}
                    onChange={(e) => setEUJabatan(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {eURole === 'mahasiswa' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">NIM</label>
                    <input
                      type="text"
                      value={eUNim}
                      onChange={(e) => setEUNim(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Fakultas</label>
                    <input
                      type="text"
                      value={eUFakultas}
                      onChange={(e) => setEUFakultas(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Prodi</label>
                    <input
                      type="text"
                      value={eUProdi}
                      onChange={(e) => setEUProdi(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Reset Password (opsional, min. 6 karakter)
                </label>
                <input
                  type="password"
                  minLength={6}
                  value={eUPassword}
                  onChange={(e) => setEUPassword(e.target.value)}
                  placeholder="Kosongkan jika tidak ingin mengganti password"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEditUser}
                  className="px-4 py-2 text-xs font-semibold text-white bg-navy-900 rounded-lg hover:bg-navy-800 disabled:opacity-60"
                >
                  {savingEditUser ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteUserTarget)}
        title="Hapus Akun Pengguna"
        message={`Hapus akun "${deleteUserTarget?.nama} (${deleteUserTarget?.email})"? Pengguna tersebut tidak akan bisa masuk lagi.`}
        onConfirm={handleDeleteUser}
        onCancel={() => setDeleteUserTarget(null)}
      />
    </div>
  );
}
