import { ChangeEvent, FormEvent, useMemo, useState } from 'react';
import {
  BadgeCheck,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  FileText,
  FileUp,
  History,
  Inbox,
  Paperclip,
  PenTool,
  Plus,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  apiRequest,
  formatFileSize,
  formatTanggalId,
  readFileAsUploadPayload,
  UploadPayload,
} from '../lib/api.ts';
import type { InstitutionSettings, LetterRecord, LetterStatus } from '../types.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { StatusIndicator } from './StatusIndicator.tsx';

interface SuratMasukViewProps {
  letters: LetterRecord[];
  settings: InstitutionSettings | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error', msg: string) => void;
  onInspectLetter: (letter: LetterRecord) => void;
  onPreviewAttachment: (letter: LetterRecord) => void;
  onPreviewOfficialLetter: (letter: LetterRecord) => void;
}

const CATEGORIES = [
  'Undangan Resmi',
  'Edaran',
  'Kerja Sama',
  'Permohonan',
  'Surat Keterangan Aktif Kuliah',
  'Surat Izin Penelitian',
  'Surat Pengantar Magang',
  'Surat Rekomendasi',
  'Surat Keterangan',
  'Lainnya',
];

const STATUSES: ('Semua' | LetterStatus)[] = [
  'Semua',
  'Diterima',
  'Dalam Proses',
  'Menunggu Tanda Tangan',
  'Selesai',
  'Ditolak',
];

const DECISION_STATUSES: { value: LetterStatus; label: string; icon: typeof Inbox }[] = [
  { value: 'Diterima', label: 'Diterima', icon: Inbox },
  { value: 'Dalam Proses', label: 'Dalam Proses', icon: Clock },
  { value: 'Menunggu Tanda Tangan', label: 'Menunggu Tanda Tangan', icon: PenTool },
  { value: 'Selesai', label: 'Selesai', icon: BadgeCheck },
  { value: 'Ditolak', label: 'Ditolak', icon: XCircle },
];

export function SuratMasukView({
  letters,
  settings,
  loading,
  onRefresh,
  onNotify,
  onInspectLetter,
  onPreviewAttachment,
  onPreviewOfficialLetter,
}: SuratMasukViewProps) {
  const [search, setSearch] = useState('');
  const [filterKategori, setFilterKategori] = useState('Semua');
  const [filterStatus, setFilterStatus] = useState<'Semua' | LetterStatus>('Semua');
  const [filterDateStart, setFilterDateStart] = useState('');
  const [filterDateEnd, setFilterDateEnd] = useState('');

  // Form Add/Edit modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingLetter, setEditingLetter] = useState<LetterRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [nomorAgenda, setNomorAgenda] = useState('');
  const [nomorSurat, setNomorSurat] = useState('');
  const [tanggalSurat, setTanggalSurat] = useState(new Date().toISOString().slice(0, 10));
  const [tanggalDiterima, setTanggalDiterima] = useState(new Date().toISOString().slice(0, 10));
  const [asalSurat, setAsalSurat] = useState('');
  const [tujuanSurat, setTujuanSurat] = useState('');
  const [perihal, setPerihal] = useState('');
  const [kategori, setKategori] = useState('Undangan Resmi');
  const [keterangan, setKeterangan] = useState('');
  const [fileUpload, setFileUpload] = useState<UploadPayload | null>(null);

  // Status decision fields inside Edit modal
  const [editStatus, setEditStatus] = useState<LetterStatus>('Diterima');
  const [editAlasanPenolakan, setEditAlasanPenolakan] = useState('');
  const [editStatusNote, setEditStatusNote] = useState('');
  const [editTerbitkanNomor, setEditTerbitkanNomor] = useState(false);
  const [editKodeBagian, setEditKodeBagian] = useState(settings?.kodeBagian || 'AKD');

  // Quick Status Decision Modal
  const [decisionTarget, setDecisionTarget] = useState<LetterRecord | null>(null);
  const [decStatus, setDecStatus] = useState<LetterStatus>('Diterima');
  const [decNote, setDecNote] = useState('');
  const [decRejection, setDecRejection] = useState('');
  const [decTerbitkanNomor, setDecTerbitkanNomor] = useState(false);
  const [decKodeBagian, setDecKodeBagian] = useState(settings?.kodeBagian || 'AKD');
  const [decFile, setDecFile] = useState<UploadPayload | null>(null);
  const [decSaving, setDecSaving] = useState(false);
  const [decError, setDecError] = useState<string | null>(null);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<LetterRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const masukList = useMemo(() => {
    return letters.filter((l) => {
      if (l.jenis !== 'masuk') return false;
      if (filterKategori !== 'Semua' && l.kategori !== filterKategori) return false;
      if (filterStatus !== 'Semua' && l.status !== filterStatus) return false;
      const tgl = l.tanggalDiterima || l.tanggalSurat;
      if (filterDateStart && tgl < filterDateStart) return false;
      if (filterDateEnd && tgl > filterDateEnd) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const match =
          (l.nomorAgenda || '').toLowerCase().includes(q) ||
          l.nomorSurat.toLowerCase().includes(q) ||
          (l.asalSurat || '').toLowerCase().includes(q) ||
          (l.tujuanSurat || '').toLowerCase().includes(q) ||
          (l.nim || '').toLowerCase().includes(q) ||
          l.perihal.toLowerCase().includes(q) ||
          l.kategori.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [letters, filterKategori, filterStatus, filterDateStart, filterDateEnd, search]);

  const openCreateForm = async () => {
    setEditingLetter(null);
    setFormError(null);
    const today = new Date().toISOString().slice(0, 10);
    setTanggalSurat(today);
    setTanggalDiterima(today);
    setNomorSurat('');
    setAsalSurat('');
    setTujuanSurat('');
    setPerihal('');
    setKategori('Undangan Resmi');
    setKeterangan('');
    setFileUpload(null);
    setEditStatus('Diterima');
    setEditAlasanPenolakan('');
    setEditStatusNote('');
    setEditTerbitkanNomor(false);
    setFormOpen(true);

    try {
      const preview = await apiRequest<{ nextAgenda: string }>(
        `/api/numbering/preview?tanggalSurat=${today}`
      );
      setNomorAgenda(preview.nextAgenda);
    } catch {
      setNomorAgenda(`AGD/${new Date().getFullYear()}/001`);
    }
  };

  const openEditForm = (ltr: LetterRecord) => {
    setEditingLetter(ltr);
    setFormError(null);
    setNomorAgenda(ltr.nomorAgenda || '');
    setNomorSurat(ltr.nomorSurat);
    setTanggalSurat(ltr.tanggalSurat);
    setTanggalDiterima(ltr.tanggalDiterima || ltr.tanggalSurat);
    setAsalSurat(ltr.asalSurat || '');
    setTujuanSurat(ltr.tujuanSurat || '');
    setPerihal(ltr.perihal);
    setKategori(ltr.kategori);
    setKeterangan(ltr.keterangan || '');
    setFileUpload(null);
    setEditStatus(ltr.status);
    setEditAlasanPenolakan(ltr.alasanPenolakan || '');
    setEditStatusNote('');
    setEditTerbitkanNomor(false);
    setEditKodeBagian(settings?.kodeBagian || 'AKD');
    setFormOpen(true);
  };

  const openDecisionModal = (ltr: LetterRecord) => {
    setDecisionTarget(ltr);
    setDecStatus(ltr.status);
    setDecNote('');
    setDecRejection(ltr.alasanPenolakan || '');
    setDecTerbitkanNomor(false);
    setDecKodeBagian(settings?.kodeBagian || 'AKD');
    setDecFile(null);
    setDecError(null);
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);
    try {
      const payload = await readFileAsUploadPayload(file);
      setFileUpload(payload);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Format file tidak valid.');
      e.target.value = '';
    }
  };

  const handleDecFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDecError(null);
    try {
      const payload = await readFileAsUploadPayload(file);
      setDecFile(payload);
    } catch (err: unknown) {
      setDecError(err instanceof Error ? err.message : 'Format file tidak valid.');
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!nomorSurat.trim() || !asalSurat.trim() || !perihal.trim() || !tanggalSurat || !tanggalDiterima) {
      setFormError('Nomor surat, tanggal, pengirim, dan perihal wajib diisi.');
      return;
    }
    if (editingLetter && editStatus === 'Ditolak' && !editAlasanPenolakan.trim()) {
      setFormError('Alasan penolakan wajib diisi ketika memilih status Ditolak.');
      return;
    }

    setSubmitting(true);
    try {
      if (editingLetter) {
        await apiRequest(`/api/letters/${editingLetter.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            nomorAgenda,
            nomorSurat,
            tanggalSurat,
            tanggalDiterima,
            asalSurat,
            tujuanSurat,
            perihal,
            kategori,
            keterangan,
            fileUpload,
          }),
        });

        const statusChanged =
          editStatus !== editingLetter.status ||
          editStatusNote.trim().length > 0 ||
          editTerbitkanNomor;

        if (statusChanged) {
          await apiRequest(`/api/letters/${editingLetter.id}/status`, {
            method: 'PATCH',
            body: JSON.stringify({
              status: editStatus,
              note: editStatusNote.trim(),
              alasanPenolakan: editStatus === 'Ditolak' ? editAlasanPenolakan.trim() : undefined,
              terbitkanNomorResmi: editTerbitkanNomor,
              kodeBagian: editKodeBagian,
            }),
          });
        }

        onNotify('success', 'Data & status surat masuk berhasil diperbarui.');
      } else {
        await apiRequest('/api/letters/masuk', {
          method: 'POST',
          body: JSON.stringify({
            nomorAgenda,
            nomorSurat,
            tanggalSurat,
            tanggalDiterima,
            asalSurat,
            perihal,
            kategori,
            keterangan,
            fileUpload,
          }),
        });
        onNotify('success', 'Surat masuk baru berhasil dicatat dan dinotifikasikan.');
      }
      setFormOpen(false);
      await onRefresh();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan surat masuk.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveDecision = async (e: FormEvent) => {
    e.preventDefault();
    if (!decisionTarget) return;
    setDecError(null);
    if (decStatus === 'Ditolak' && !decRejection.trim()) {
      setDecError('Alasan penolakan wajib diisi agar pemohon mengetahui kekurangannya.');
      return;
    }
    setDecSaving(true);
    try {
      await apiRequest(`/api/letters/${decisionTarget.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: decStatus,
          note: decNote.trim(),
          alasanPenolakan: decStatus === 'Ditolak' ? decRejection.trim() : undefined,
          terbitkanNomorResmi: decTerbitkanNomor,
          kodeBagian: decKodeBagian,
          fileUpload: decFile,
        }),
      });
      onNotify('success', `Keputusan surat diperbarui menjadi "${decStatus}".`);
      setDecisionTarget(null);
      await onRefresh();
    } catch (err: unknown) {
      setDecError(err instanceof Error ? err.message : 'Gagal memperbarui status surat.');
    } finally {
      setDecSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/letters/${deleteTarget.id}`, { method: 'DELETE' });
      onNotify('success', 'Data surat masuk telah dihapus.');
      setDeleteTarget(null);
      await onRefresh();
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus data.');
    } finally {
      setDeleting(false);
    }
  };

  const bagianOptions = settings?.kodeBagianList?.length
    ? settings.kodeBagianList
    : ['ADM', 'AKD', 'KMH', 'KEU', 'UMM'];

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Surat Masuk & Permohonan Mahasiswa</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Admin dapat langsung menerima, memproses, menolak, dan mengedit seluruh data surat ({masukList.length} data)
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Tambah Surat Masuk
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
        <div className="xl:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nomor agenda, nomor surat, pengirim, NIM, atau perihal..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
          />
        </div>
        <div>
          <select
            value={filterKategori}
            onChange={(e) => setFilterKategori(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-400"
            aria-label="Filter kategori"
          >
            <option value="Semua">Semua Kategori</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as 'Semua' | LetterStatus)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-400"
            aria-label="Filter status"
          >
            {STATUSES.map((st) => (
              <option key={st} value={st}>
                {st === 'Semua' ? 'Semua Status' : st}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={filterDateStart}
            onChange={(e) => setFilterDateStart(e.target.value)}
            className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
            title="Tanggal mulai"
          />
          <input
            type="date"
            value={filterDateEnd}
            onChange={(e) => setFilterDateEnd(e.target.value)}
            className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
            title="Tanggal akhir"
          />
        </div>
      </div>

      {/* Table Container */}
      <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="p-8 space-y-3 animate-pulse">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-12 bg-slate-100 rounded-lg" />
            ))}
          </div>
        ) : masukList.length === 0 ? (
          <div className="p-12 text-center">
            <Inbox className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <h3 className="text-sm font-semibold text-slate-800">Belum ada surat masuk ditemukan</h3>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              Sesuaikan filter pencarian atau catat surat masuk baru ke dalam sistem.
            </p>
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-navy-900 rounded-lg hover:bg-navy-800"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Surat Masuk
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                  <th className="py-3 px-4 whitespace-nowrap">No. Agenda</th>
                  <th className="py-3 px-4 whitespace-nowrap">No. Surat</th>
                  <th className="py-3 px-4 whitespace-nowrap">Tgl Diterima</th>
                  <th className="py-3 px-4">Pengirim / Mahasiswa</th>
                  <th className="py-3 px-4">Perihal</th>
                  <th className="py-3 px-4 whitespace-nowrap">Kategori</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Tindakan Admin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {masukList.map((ltr) => (
                  <tr key={ltr.id} className="hover:bg-sky-50/40 transition-colors">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-700 whitespace-nowrap">
                      {ltr.nomorAgenda || '-'}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-900 whitespace-nowrap">
                      {ltr.nomorSurat}
                    </td>
                    <td className="py-3 px-4 text-slate-600 tabular-nums whitespace-nowrap">
                      {formatTanggalId(ltr.tanggalDiterima || ltr.tanggalSurat)}
                    </td>
                    <td className="py-3 px-4 text-slate-800 max-w-[180px]">
                      <div className="font-medium truncate">{ltr.asalSurat}</div>
                      {ltr.isStudentRequest && (
                        <div className="text-[11px] text-sky-700 truncate">
                          Pengajuan Mahasiswa · {ltr.prodi}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-800 max-w-[230px]">
                      <div className="font-medium line-clamp-2">{ltr.perihal}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{ltr.kategori}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openDecisionModal(ltr)}
                        className="hover:opacity-80 transition-opacity"
                        title="Klik untuk ubah status (Terima / Proses / Tolak / Selesai)"
                      >
                        <StatusIndicator status={ltr.status} compact />
                      </button>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openDecisionModal(ltr)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-semibold text-navy-900 bg-sky-100 hover:bg-sky-200 transition-colors"
                          title="Tentukan Status: Terima, Proses, TTD, Selesai, atau Tolak"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Status</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditForm(ltr)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 transition-colors"
                          title="Edit Surat & Status"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        {ltr.file && (
                          <button
                            type="button"
                            onClick={() => onPreviewAttachment(ltr)}
                            className="p-1.5 rounded-md text-sky-700 hover:bg-sky-100 transition-colors"
                            title="Lihat Dokumen Lampiran"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {(ltr.isStudentRequest || ltr.status === 'Selesai') && (
                          <button
                            type="button"
                            onClick={() => onPreviewOfficialLetter(ltr)}
                            className="p-1.5 rounded-md text-navy-800 hover:bg-sky-100 transition-colors"
                            title="Cetak Lembar Surat Resmi"
                          >
                            <FileText className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onInspectLetter(ltr)}
                          className="p-1.5 rounded-md text-slate-600 hover:text-navy-900 hover:bg-slate-100 transition-colors"
                          title="Lihat Timeline Lengkap"
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(ltr)}
                          className="p-1.5 rounded-md text-slate-500 hover:text-rose-700 hover:bg-rose-50 transition-colors"
                          title="Hapus Surat"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Quick Decision / Status Modal (Terima, Proses, TTD, Selesai, Tolak) */}
      {decisionTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <div>
                <h3 className="text-base font-bold text-slate-900">Keputusan & Status Surat Masuk</h3>
                <p className="text-xs text-slate-500 mt-0.5 truncate max-w-md">
                  {decisionTarget.nomorSurat} · {decisionTarget.perihal}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDecisionTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveDecision} className="p-6 overflow-y-auto space-y-4">
              {decError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                  {decError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-2">
                  Pilih Keputusan / Status Surat *
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {DECISION_STATUSES.map((st) => {
                    const Icon = st.icon;
                    const active = decStatus === st.value;
                    return (
                      <button
                        key={st.value}
                        type="button"
                        onClick={() => setDecStatus(st.value)}
                        className={`flex items-center gap-2 px-3 py-2.5 rounded-lg border text-xs font-semibold transition-colors text-left ${
                          active
                            ? st.value === 'Ditolak'
                              ? 'bg-rose-600 text-white border-rose-600'
                              : st.value === 'Selesai'
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-navy-900 text-white border-navy-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{st.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {decisionTarget.nomorSurat.startsWith('REQ-MHS/') && decStatus !== 'Ditolak' && (
                <div className="rounded-lg bg-sky-50 border border-sky-200 p-3 space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={decTerbitkanNomor}
                      onChange={(e) => setDecTerbitkanNomor(e.target.checked)}
                      className="rounded border-slate-300 text-navy-900"
                    />
                    <span className="text-xs font-semibold text-navy-900">
                      Terbitkan Nomor Surat Resmi UIN Siber Otomatis
                    </span>
                  </label>
                  {decTerbitkanNomor && (
                    <div className="flex items-center gap-2 pl-6">
                      <span className="text-[11px] text-slate-600">Kode Bagian:</span>
                      <select
                        value={decKodeBagian}
                        onChange={(e) => setDecKodeBagian(e.target.value)}
                        className="px-2.5 py-1 text-xs font-mono border border-sky-300 rounded-md bg-white"
                      >
                        {bagianOptions.map((code) => (
                          <option key={code} value={code}>
                            {code}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              {decStatus === 'Ditolak' && (
                <div>
                  <label className="block text-xs font-semibold text-rose-700 mb-1">
                    Alasan Penolakan (Wajib Diisi) *
                  </label>
                  <textarea
                    rows={2}
                    required
                    value={decRejection}
                    onChange={(e) => setDecRejection(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-rose-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-400"
                    placeholder="Contoh: Berkas persyaratan belum lengkap, silakan unggah ulang KRS semester berjalan."
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Catatan / Keterangan untuk Pemohon
                </label>
                <textarea
                  rows={2}
                  value={decNote}
                  onChange={(e) => setDecNote(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  placeholder="Contoh: Permohonan disetujui, surat sedang dalam proses penandatanganan..."
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Unggah File Balasan / Surat Resmi (Opsional)
                </label>
                <label className="flex items-center gap-2.5 px-3.5 py-2.5 border border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-sky-50/50 cursor-pointer text-xs text-slate-700">
                  <FileUp className="w-4 h-4 text-sky-700" />
                  <span>
                    {decFile
                      ? `Terpilih: ${decFile.originalName}`
                      : 'Pilih file PDF / Scan Surat Resmi (opsional)'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp"
                    onChange={handleDecFileChange}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    const target = decisionTarget;
                    setDecisionTarget(null);
                    openEditForm(target);
                  }}
                  className="text-xs font-semibold text-amber-700 hover:text-amber-800"
                >
                  Edit Isi Surat Lengkap →
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDecisionTarget(null)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={decSaving}
                    className="px-4 py-2 text-xs font-semibold text-white bg-navy-900 rounded-lg hover:bg-navy-800 disabled:opacity-60"
                  >
                    {decSaving ? 'Menyimpan...' : 'Simpan Keputusan'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Modal (includes status decision when editing) */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <h3 className="text-base font-bold text-slate-900">
                {editingLetter ? 'Edit Surat Masuk & Status Proses' : 'Tambah Surat Masuk Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
              {formError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                  {formError}
                </div>
              )}

              {/* Status Decision Block inside Edit Modal */}
              {editingLetter && (
                <div className="rounded-xl bg-baby-white-gradient border border-sky-200 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-navy-900">
                      Keputusan & Status Surat
                    </span>
                    <StatusIndicator status={editStatus} compact />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Tentukan Status
                      </label>
                      <select
                        value={editStatus}
                        onChange={(e) => setEditStatus(e.target.value as LetterStatus)}
                        className="w-full px-3 py-2 text-xs font-semibold border border-sky-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-400"
                      >
                        {DECISION_STATUSES.map((st) => (
                          <option key={st.value} value={st.value}>
                            {st.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Catatan Perubahan Status
                      </label>
                      <input
                        type="text"
                        value={editStatusNote}
                        onChange={(e) => setEditStatusNote(e.target.value)}
                        placeholder="Catatan petugas TU (opsional)"
                        className="w-full px-3 py-2 text-xs border border-sky-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-400"
                      />
                    </div>
                  </div>
                  {editStatus === 'Ditolak' && (
                    <div>
                      <label className="block text-[11px] font-semibold text-rose-700 mb-1">
                        Alasan Penolakan (Wajib Diisi) *
                      </label>
                      <input
                        type="text"
                        required
                        value={editAlasanPenolakan}
                        onChange={(e) => setEditAlasanPenolakan(e.target.value)}
                        placeholder="Tuliskan alasan mengapa surat ditolak..."
                        className="w-full px-3 py-2 text-xs border border-rose-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-rose-400"
                      />
                    </div>
                  )}
                  {editingLetter.nomorSurat.startsWith('REQ-MHS/') && editStatus !== 'Ditolak' && (
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editTerbitkanNomor}
                          onChange={(e) => setEditTerbitkanNomor(e.target.checked)}
                          className="rounded border-slate-300 text-navy-900"
                        />
                        <span className="text-xs font-semibold text-navy-900">
                          Terbitkan Nomor Surat Resmi Otomatis
                        </span>
                      </label>
                      {editTerbitkanNomor && (
                        <select
                          value={editKodeBagian}
                          onChange={(e) => setEditKodeBagian(e.target.value)}
                          className="px-2 py-1 text-xs font-mono border border-sky-300 rounded-md bg-white"
                        >
                          {bagianOptions.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nomor Agenda *
                  </label>
                  <input
                    type="text"
                    required
                    value={nomorAgenda}
                    onChange={(e) => setNomorAgenda(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                    placeholder="AGD/2026/007"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nomor Surat Asal / Pengajuan *
                  </label>
                  <input
                    type="text"
                    required
                    value={nomorSurat}
                    onChange={(e) => setNomorSurat(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                    placeholder="Contoh: 120/KEMENAG/XII/2026"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal Surat *
                  </label>
                  <input
                    type="date"
                    required
                    value={tanggalSurat}
                    onChange={(e) => setTanggalSurat(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal Diterima *
                  </label>
                  <input
                    type="date"
                    required
                    value={tanggalDiterima}
                    onChange={(e) => setTanggalDiterima(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Asal Surat / Nama Pengirim *
                  </label>
                  <input
                    type="text"
                    required
                    value={asalSurat}
                    onChange={(e) => setAsalSurat(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                    placeholder="Contoh: LLDIKTI Wilayah IV"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kategori Surat *
                  </label>
                  <select
                    value={kategori}
                    onChange={(e) => setKategori(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-400"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {editingLetter && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tujuan Surat / Instansi Dituju (opsional)
                  </label>
                  <input
                    type="text"
                    value={tujuanSurat}
                    onChange={(e) => setTujuanSurat(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                    placeholder="Tujuan surat jika surat permohonan diteruskan/dibalas"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Perihal Surat *
                </label>
                <input
                  type="text"
                  required
                  value={perihal}
                  onChange={(e) => setPerihal(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  placeholder="Ringkasan pokok isi surat"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Keterangan / Isi Ringkas</label>
                <textarea
                  rows={2}
                  value={keterangan}
                  onChange={(e) => setKeterangan(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  placeholder="Catatan tambahan atau isi surat yang akan dicetak..."
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Upload Dokumen Surat (PDF / JPG / PNG / WEBP, maks. 10 MB)
                </label>
                <label className="flex items-center justify-center gap-2.5 px-4 py-3 border border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-sky-50/50 cursor-pointer transition-colors">
                  <FileUp className="w-4 h-4 text-sky-700" />
                  <span className="text-xs font-medium text-slate-700">
                    {fileUpload
                      ? `Terpilih: ${fileUpload.originalName}`
                      : editingLetter?.file
                        ? `Lampiran saat ini: ${editingLetter.file.originalName} (${formatFileSize(editingLetter.file.size)}) — klik untuk ganti`
                        : 'Pilih file PDF atau gambar pindaian surat'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
                {editingLetter?.file && !fileUpload && (
                  <p className="mt-1 text-[11px] text-slate-500 inline-flex items-center gap-1">
                    <Paperclip className="w-3 h-3" /> Lampiran lama tetap tersimpan jika tidak diganti.
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 text-xs font-semibold text-white bg-navy-900 rounded-lg hover:bg-navy-800 disabled:opacity-60"
                >
                  {submitting
                    ? 'Menyimpan...'
                    : editingLetter
                      ? 'Simpan Perubahan & Status'
                      : 'Simpan Surat Masuk'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Data Surat Masuk"
        message={`Apakah Anda yakin ingin menghapus surat "${deleteTarget?.nomorSurat} - ${deleteTarget?.perihal}"? Riwayat surat yang dihapus tidak dapat dipulihkan.`}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
        busy={deleting}
      />
    </div>
  );
}
