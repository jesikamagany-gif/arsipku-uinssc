import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BadgeCheck,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  FileText,
  FileUp,
  Inbox,
  PenTool,
  Search,
  Send,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  apiRequest,
  formatDateTimeId,
  formatTanggalId,
  readFileAsUploadPayload,
  UploadPayload,
} from '../lib/api.ts';
import type { InstitutionSettings, LetterRecord, LetterStatus, UserPublic } from '../types.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { StatusIndicator } from './StatusIndicator.tsx';

interface MonitoringViewProps {
  user: UserPublic;
  letters: LetterRecord[];
  settings: InstitutionSettings | null;
  selectedLetterId: string | null;
  onSelectLetter: (id: string | null) => void;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error', msg: string) => void;
  onPreviewAttachment: (letter: LetterRecord) => void;
  onPreviewOfficialLetter: (letter: LetterRecord) => void;
}

const ALL_STATUSES: LetterStatus[] = [
  'Diterima',
  'Dalam Proses',
  'Menunggu Tanda Tangan',
  'Selesai',
  'Ditolak',
];

const TIMELINE_STEPS: { status: LetterStatus; label: string; icon: typeof Inbox }[] = [
  { status: 'Diterima', label: 'Pengajuan Diterima', icon: Inbox },
  { status: 'Dalam Proses', label: 'Dalam Proses', icon: Clock },
  { status: 'Menunggu Tanda Tangan', label: 'Menunggu Tanda Tangan', icon: PenTool },
  { status: 'Selesai', label: 'Selesai', icon: BadgeCheck },
];

export function MonitoringView({
  user,
  letters,
  settings,
  selectedLetterId,
  onSelectLetter,
  onRefresh,
  onNotify,
  onPreviewAttachment,
  onPreviewOfficialLetter,
}: MonitoringViewProps) {
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<'Semua' | LetterStatus>('Semua');
  const [filterJenis, setFilterJenis] = useState<'semua' | 'masuk' | 'keluar'>('semua');

  // Admin status update form
  const [newStatus, setNewStatus] = useState<LetterStatus>('Dalam Proses');
  const [note, setNote] = useState('');
  const [alasanPenolakan, setAlasanPenolakan] = useState('');
  const [terbitkanNomorResmi, setTerbitkanNomorResmi] = useState(false);
  const [kodeBagian, setKodeBagian] = useState(settings?.kodeBagian || 'AKD');
  const [fileUpload, setFileUpload] = useState<UploadPayload | null>(null);
  const [updating, setUpdating] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);

  // Admin full edit letter modal
  const [editOpen, setEditOpen] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [eNomorSurat, setENomorSurat] = useState('');
  const [eNomorAgenda, setENomorAgenda] = useState('');
  const [eTanggalSurat, setETanggalSurat] = useState('');
  const [eTanggalDiterima, setETanggalDiterima] = useState('');
  const [eAsalSurat, setEAsalSurat] = useState('');
  const [eTujuanSurat, setETujuanSurat] = useState('');
  const [eNamaPenerima, setENamaPenerima] = useState('');
  const [ePenanggungJawab, setEPenanggungJawab] = useState('');
  const [eNim, setENim] = useState('');
  const [eProdi, setEProdi] = useState('');
  const [eFakultas, setEFakultas] = useState('');
  const [ePerihal, setEPerihal] = useState('');
  const [eKategori, setEKategori] = useState('');
  const [eKeterangan, setEKeterangan] = useState('');
  const [eFileUpload, setEFileUpload] = useState<UploadPayload | null>(null);

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const filtered = useMemo(() => {
    return letters.filter((l) => {
      if (filterStatus !== 'Semua' && l.status !== filterStatus) return false;
      if (filterJenis !== 'semua' && l.jenis !== filterJenis) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const match =
          l.nomorSurat.toLowerCase().includes(q) ||
          (l.nomorAgenda || '').toLowerCase().includes(q) ||
          l.perihal.toLowerCase().includes(q) ||
          (l.asalSurat || '').toLowerCase().includes(q) ||
          (l.tujuanSurat || '').toLowerCase().includes(q) ||
          (l.submittedByName || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [letters, filterStatus, filterJenis, search]);

  const selectedLetter = useMemo(() => {
    if (selectedLetterId) {
      const found = letters.find((l) => l.id === selectedLetterId);
      if (found) return found;
    }
    return filtered[0] || letters[0] || null;
  }, [letters, filtered, selectedLetterId]);

  useEffect(() => {
    if (selectedLetter) {
      setNewStatus(selectedLetter.status);
      setNote('');
      setAlasanPenolakan(selectedLetter.alasanPenolakan || '');
      setTerbitkanNomorResmi(false);
      setFileUpload(null);
      setUpdateError(null);
    }
  }, [selectedLetter?.id, selectedLetter?.status]);

  const unfinishedCount = letters.filter(
    (l) => l.status !== 'Selesai' && l.status !== 'Ditolak'
  ).length;

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUpdateError(null);
    try {
      const payload = await readFileAsUploadPayload(file);
      setFileUpload(payload);
    } catch (err: unknown) {
      setUpdateError(err instanceof Error ? err.message : 'File tidak valid.');
      e.target.value = '';
    }
  };

  const handleUpdateStatus = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedLetter) return;
    setUpdateError(null);

    if (newStatus === 'Ditolak' && !alasanPenolakan.trim()) {
      setUpdateError('Alasan penolakan wajib diisi ketika menolak pengajuan surat.');
      return;
    }

    setUpdating(true);
    try {
      await apiRequest(`/api/letters/${selectedLetter.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: newStatus,
          note: note.trim(),
          alasanPenolakan: newStatus === 'Ditolak' ? alasanPenolakan.trim() : undefined,
          terbitkanNomorResmi,
          kodeBagian,
          fileUpload,
        }),
      });
      onNotify('success', `Status surat diperbarui menjadi "${newStatus}".`);
      setNote('');
      setFileUpload(null);
      setTerbitkanNomorResmi(false);
      await onRefresh();
    } catch (err: unknown) {
      setUpdateError(err instanceof Error ? err.message : 'Gagal memperbarui status surat.');
    } finally {
      setUpdating(false);
    }
  };

  const openEditModal = () => {
    if (!selectedLetter) return;
    setEditError(null);
    setENomorSurat(selectedLetter.nomorSurat);
    setENomorAgenda(selectedLetter.nomorAgenda || '');
    setETanggalSurat(selectedLetter.tanggalSurat);
    setETanggalDiterima(selectedLetter.tanggalDiterima || '');
    setEAsalSurat(selectedLetter.asalSurat || '');
    setETujuanSurat(selectedLetter.tujuanSurat || '');
    setENamaPenerima(selectedLetter.namaPenerima || '');
    setEPenanggungJawab(selectedLetter.penanggungJawab || '');
    setENim(selectedLetter.nim || '');
    setEProdi(selectedLetter.prodi || '');
    setEFakultas(selectedLetter.fakultas || '');
    setEPerihal(selectedLetter.perihal);
    setEKategori(selectedLetter.kategori);
    setEKeterangan(selectedLetter.keterangan || '');
    setEFileUpload(null);
    setEditOpen(true);
  };

  const handleEditFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setEditError(null);
    try {
      const payload = await readFileAsUploadPayload(file);
      setEFileUpload(payload);
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : 'File tidak valid.');
      e.target.value = '';
    }
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedLetter) return;
    setEditError(null);
    if (!eNomorSurat.trim() || !ePerihal.trim() || !eTanggalSurat) {
      setEditError('Nomor surat, tanggal surat, dan perihal wajib diisi.');
      return;
    }
    setEditSaving(true);
    try {
      await apiRequest(`/api/letters/${selectedLetter.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          nomorSurat: eNomorSurat,
          nomorAgenda: eNomorAgenda,
          tanggalSurat: eTanggalSurat,
          tanggalDiterima: eTanggalDiterima || undefined,
          asalSurat: eAsalSurat,
          tujuanSurat: eTujuanSurat,
          namaPenerima: eNamaPenerima,
          penanggungJawab: ePenanggungJawab,
          nim: eNim || undefined,
          prodi: eProdi || undefined,
          fakultas: eFakultas || undefined,
          perihal: ePerihal,
          kategori: eKategori,
          keterangan: eKeterangan,
          fileUpload: eFileUpload,
        }),
      });
      onNotify('success', 'Seluruh perubahan data surat berhasil disimpan.');
      setEditOpen(false);
      await onRefresh();
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : 'Gagal menyimpan perubahan surat.');
    } finally {
      setEditSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!selectedLetter) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/letters/${selectedLetter.id}`, { method: 'DELETE' });
      onNotify('success', 'Surat berhasil dihapus dari sistem.');
      setDeleteConfirmOpen(false);
      onSelectLetter(null);
      await onRefresh();
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus surat.');
    } finally {
      setDeleting(false);
    }
  };

  const getStepState = (letter: LetterRecord, stepStatus: LetterStatus) => {
    if (letter.status === 'Ditolak') {
      const reached = letter.statusHistory.some((h) => h.status === stepStatus);
      return reached ? 'done' : 'pending';
    }
    const order: LetterStatus[] = ['Diterima', 'Dalam Proses', 'Menunggu Tanda Tangan', 'Selesai'];
    const currentIdx = order.indexOf(letter.status);
    const stepIdx = order.indexOf(stepStatus);
    if (stepIdx < currentIdx || letter.status === 'Selesai') return 'done';
    if (stepIdx === currentIdx) return 'current';
    return 'pending';
  };

  const bagianOptions = settings?.kodeBagianList?.length
    ? settings.kodeBagianList
    : ['ADM', 'AKD', 'KMH', 'KEU', 'UMM'];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Monitoring Status & Proses Surat</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Pantau perkembangan pengerjaan surat secara real-time ·{' '}
            <span className="font-semibold text-navy-900 tabular-nums">
              {unfinishedCount} surat aktif belum selesai
            </span>
          </p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="flex-1 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nomor surat, agenda, perihal, atau nama pemohon..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(['Semua', ...ALL_STATUSES] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilterStatus(st)}
              className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                filterStatus === st
                  ? 'bg-white text-navy-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        {user.role === 'admin' && (
          <select
            value={filterJenis}
            onChange={(e) => setFilterJenis(e.target.value as 'semua' | 'masuk' | 'keluar')}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-400"
          >
            <option value="semua">Semua Jenis</option>
            <option value="masuk">Surat Masuk / Pengajuan</option>
            <option value="keluar">Surat Keluar</option>
          </select>
        )}
      </div>

      {/* Master-Detail Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left List */}
        <div className="lg:col-span-5 rounded-xl bg-white border border-slate-200 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">
              Daftar Surat ({filtered.length})
            </span>
            <span className="text-[11px] text-slate-400">Pilih untuk detail</span>
          </div>
          {filtered.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Tidak ada surat yang cocok dengan filter saat ini.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[640px] overflow-y-auto">
              {filtered.map((ltr) => {
                const isSelected = selectedLetter?.id === ltr.id;
                return (
                  <button
                    key={ltr.id}
                    type="button"
                    onClick={() => onSelectLetter(ltr.id)}
                    className={`w-full text-left p-4 transition-colors ${
                      isSelected ? 'bg-sky-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-navy-900 truncate">
                        {ltr.nomorSurat}
                      </span>
                      <StatusIndicator status={ltr.status} compact />
                    </div>
                    <p className="text-xs font-semibold text-slate-800 mt-1.5 line-clamp-1">
                      {ltr.perihal}
                    </p>
                    <div className="mt-1 text-[11px] text-slate-500 flex items-center justify-between gap-2">
                      <span className="truncate">
                        {ltr.jenis === 'masuk' ? ltr.asalSurat : ltr.tujuanSurat}
                      </span>
                      <span className="tabular-nums shrink-0">{formatTanggalId(ltr.tanggalSurat)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Detail & Timeline */}
        <div className="lg:col-span-7 space-y-5">
          {!selectedLetter ? (
            <div className="rounded-xl bg-white border border-slate-200 p-12 text-center">
              <Activity className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <p className="text-sm font-semibold text-slate-700">Pilih surat untuk melihat detail monitoring</p>
            </div>
          ) : (
            <>
              {/* Header Detail */}
              <div className="rounded-xl bg-white border border-slate-200 p-6">
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-navy-900">
                        {selectedLetter.nomorSurat}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {selectedLetter.jenis === 'masuk'
                          ? selectedLetter.isStudentRequest
                            ? 'Pengajuan Surat Mahasiswa'
                            : 'Surat Masuk'
                          : 'Surat Keluar'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{selectedLetter.kategori}</span>
                    </div>
                    <h3 className="text-lg font-bold text-slate-900 mt-1">{selectedLetter.perihal}</h3>
                  </div>
                  <StatusIndicator status={selectedLetter.status} />
                </div>

                {/* Metadata Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-4 text-xs border-b border-slate-100">
                  <div>
                    <span className="text-slate-400 block">
                      {selectedLetter.jenis === 'masuk' ? 'Pengirim / Pemohon' : 'Tujuan & Penerima'}
                    </span>
                    <span className="font-semibold text-slate-800 mt-0.5 block">
                      {selectedLetter.jenis === 'masuk'
                        ? selectedLetter.asalSurat
                        : `${selectedLetter.tujuanSurat} (${selectedLetter.namaPenerima || '-'})`}
                    </span>
                    {selectedLetter.nim && (
                      <span className="text-slate-500 block mt-0.5">
                        NIM {selectedLetter.nim} · {selectedLetter.fakultas} · {selectedLetter.prodi}
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="text-slate-400 block">Tanggal Surat</span>
                    <span className="font-semibold text-slate-800 mt-0.5 block tabular-nums">
                      {formatTanggalId(selectedLetter.tanggalSurat)}
                    </span>
                    {selectedLetter.nomorAgenda && (
                      <span className="text-slate-500 font-mono block mt-0.5">
                        Agenda: {selectedLetter.nomorAgenda}
                      </span>
                    )}
                  </div>
                  {selectedLetter.keterangan && (
                    <div className="sm:col-span-2">
                      <span className="text-slate-400 block">Keterangan</span>
                      <span className="text-slate-700 mt-0.5 block leading-relaxed">
                        {selectedLetter.keterangan}
                      </span>
                    </div>
                  )}
                </div>

                {/* Rejection Banner if Ditolak */}
                {selectedLetter.status === 'Ditolak' && selectedLetter.alasanPenolakan && (
                  <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-4 flex items-start gap-3">
                    <XCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                    <div className="text-xs">
                      <p className="font-bold text-rose-900">Pengajuan Surat Ditolak</p>
                      <p className="text-rose-800 mt-1 leading-relaxed">
                        Alasan: {selectedLetter.alasanPenolakan}
                      </p>
                    </div>
                  </div>
                )}

                {/* Visual Step Progress Timeline */}
                <div className="mt-5">
                  <p className="text-xs font-semibold text-slate-700 mb-4">
                    Garis Waktu Tahapan Proses
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {TIMELINE_STEPS.map((step, index) => {
                      const state = getStepState(selectedLetter, step.status);
                      const Icon = step.icon;
                      return (
                        <div
                          key={step.status}
                          className={`rounded-lg border p-3 transition-colors ${
                            state === 'done'
                              ? 'border-emerald-200 bg-emerald-50/70'
                              : state === 'current'
                                ? 'border-sky-300 bg-sky-50'
                                : 'border-slate-200 bg-slate-50/60 opacity-65'
                          }`}
                        >
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="text-[11px] font-mono text-slate-400">
                              0{index + 1}
                            </span>
                            {state === 'done' ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            ) : (
                              <Icon
                                className={`w-4 h-4 ${
                                  state === 'current' ? 'text-sky-700' : 'text-slate-400'
                                }`}
                              />
                            )}
                          </div>
                          <p className="text-xs font-semibold text-slate-800 leading-snug">
                            {step.label}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Action Buttons for Documents */}
                <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center gap-2.5">
                  {selectedLetter.file && (
                    <button
                      type="button"
                      onClick={() => onPreviewAttachment(selectedLetter)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-sky-800 bg-sky-50 border border-sky-200 rounded-lg hover:bg-sky-100 transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Lihat / Unduh Lampiran ({selectedLetter.file.originalName})
                    </button>
                  )}
                  {(selectedLetter.jenis === 'keluar' || selectedLetter.status === 'Selesai') && (
                    <button
                      type="button"
                      onClick={() => onPreviewOfficialLetter(selectedLetter)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-navy-900 rounded-lg hover:bg-navy-800 transition-colors"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Lihat & Cetak Surat Resmi
                    </button>
                  )}
                  {user.role === 'admin' && (
                    <>
                      <button
                        type="button"
                        onClick={openEditModal}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 transition-colors"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit Data Surat
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Hapus Surat
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Admin Status Update Form */}
              {user.role === 'admin' && (
                <form
                  onSubmit={handleUpdateStatus}
                  className="rounded-xl bg-white border border-slate-200 p-6 space-y-4"
                >
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">Perbarui Status Proses Surat</h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Perubahan status tersimpan dalam riwayat dan mengirim notifikasi otomatis
                    </p>
                  </div>

                  {updateError && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{updateError}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Pilih Status Baru
                      </label>
                      <select
                        value={newStatus}
                        onChange={(e) => setNewStatus(e.target.value as LetterStatus)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-400"
                      >
                        {ALL_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>

                    {selectedLetter.nomorSurat.startsWith('REQ-MHS/') && (
                      <div className="flex flex-col justify-end">
                        <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-sky-200 bg-sky-50/70 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={terbitkanNomorResmi}
                            onChange={(e) => setTerbitkanNomorResmi(e.target.checked)}
                            className="rounded border-slate-300 text-navy-900 focus:ring-sky-400"
                          />
                          <span className="text-xs font-semibold text-navy-900">
                            Terbitkan Nomor Resmi Otomatis
                          </span>
                        </label>
                        {terbitkanNomorResmi && (
                          <div className="mt-1.5 flex items-center gap-2">
                            <span className="text-[11px] text-slate-500">Kode Bagian:</span>
                            <select
                              value={kodeBagian}
                              onChange={(e) => setKodeBagian(e.target.value)}
                              className="px-2 py-1 text-xs font-mono border border-slate-300 rounded-md bg-white"
                            >
                              {bagianOptions.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {newStatus === 'Ditolak' && (
                    <div>
                      <label className="block text-xs font-semibold text-rose-700 mb-1">
                        Alasan Penolakan (Wajib Diisi) *
                      </label>
                      <textarea
                        rows={2}
                        required
                        value={alasanPenolakan}
                        onChange={(e) => setAlasanPenolakan(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-rose-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-400"
                        placeholder="Jelaskan kekurangan berkas atau alasan penolakan agar pemohon dapat memperbaiki..."
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Catatan Petugas TU
                    </label>
                    <textarea
                      rows={2}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                      placeholder="Contoh: Surat telah diparaf dan siap diambil di loket TU / diunduh..."
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Unggah Dokumen Final / Bertanda Tangan (Opsional)
                    </label>
                    <label className="flex items-center gap-2.5 px-3.5 py-2.5 border border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-sky-50/50 cursor-pointer text-xs text-slate-700">
                      <FileUp className="w-4 h-4 text-sky-700" />
                      <span>
                        {fileUpload
                          ? `Terpilih: ${fileUpload.originalName}`
                          : 'Unggah PDF / Scan Surat Resmi (opsional)'}
                      </span>
                      <input
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg,.webp"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                    </label>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={updating}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg transition-colors disabled:opacity-60"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{updating ? 'Menyimpan...' : 'Simpan Perubahan Status'}</span>
                    </button>
                  </div>
                </form>
              )}

              {/* Chronological History Log */}
              <div className="rounded-xl bg-white border border-slate-200 p-6">
                <h4 className="text-sm font-bold text-slate-900 mb-4">Riwayat Perubahan Status</h4>
                <div className="space-y-4">
                  {[...selectedLetter.statusHistory].reverse().map((item) => (
                    <div
                      key={item.id}
                      className="relative pl-6 pb-4 last:pb-0 border-l border-slate-200"
                    >
                      <span className="w-2.5 h-2.5 rounded-full bg-sky-500 border-2 border-white ring-1 ring-sky-300 absolute -left-[5.5px] top-1" />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <StatusIndicator status={item.status} compact />
                        <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                          {formatDateTimeId(item.timestamp)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 mt-1.5 leading-relaxed">{item.note}</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Oleh: {item.updatedBy} ({item.updatedByRole === 'admin' ? 'Admin TU' : 'Mahasiswa'})
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Admin Full Edit Modal */}
      {editOpen && selectedLetter && user.role === 'admin' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <h3 className="text-base font-bold text-slate-900">Edit Lengkap Data Surat</h3>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-6 overflow-y-auto space-y-4">
              {editError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                  {editError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nomor Surat *
                  </label>
                  <input
                    type="text"
                    required
                    value={eNomorSurat}
                    onChange={(e) => setENomorSurat(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nomor Agenda
                  </label>
                  <input
                    type="text"
                    value={eNomorAgenda}
                    onChange={(e) => setENomorAgenda(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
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
                    value={eTanggalSurat}
                    onChange={(e) => setETanggalSurat(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal Diterima
                  </label>
                  <input
                    type="date"
                    value={eTanggalDiterima}
                    onChange={(e) => setETanggalDiterima(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Asal Surat / Pengirim
                  </label>
                  <input
                    type="text"
                    value={eAsalSurat}
                    onChange={(e) => setEAsalSurat(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tujuan Surat
                  </label>
                  <input
                    type="text"
                    value={eTujuanSurat}
                    onChange={(e) => setETujuanSurat(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Penerima
                  </label>
                  <input
                    type="text"
                    value={eNamaPenerima}
                    onChange={(e) => setENamaPenerima(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Penanggung Jawab
                  </label>
                  <input
                    type="text"
                    value={ePenanggungJawab}
                    onChange={(e) => setEPenanggungJawab(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                </div>
              </div>

              {selectedLetter.isStudentRequest && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">NIM</label>
                    <input
                      type="text"
                      value={eNim}
                      onChange={(e) => setENim(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Fakultas</label>
                    <input
                      type="text"
                      value={eFakultas}
                      onChange={(e) => setEFakultas(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Program Studi</label>
                    <input
                      type="text"
                      value={eProdi}
                      onChange={(e) => setEProdi(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Perihal Surat *
                  </label>
                  <input
                    type="text"
                    required
                    value={ePerihal}
                    onChange={(e) => setEPerihal(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kategori Surat *
                  </label>
                  <input
                    type="text"
                    required
                    value={eKategori}
                    onChange={(e) => setEKategori(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Keterangan</label>
                <textarea
                  rows={2}
                  value={eKeterangan}
                  onChange={(e) => setEKeterangan(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Ganti / Unggah Lampiran Dokumen
                </label>
                <label className="flex items-center gap-2.5 px-3.5 py-2.5 border border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-sky-50/50 cursor-pointer text-xs text-slate-700">
                  <FileUp className="w-4 h-4 text-sky-700" />
                  <span>
                    {eFileUpload
                      ? `Terpilih: ${eFileUpload.originalName}`
                      : selectedLetter.file
                        ? `Lampiran saat ini: ${selectedLetter.file.originalName}`
                        : 'Pilih PDF / Gambar'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp"
                    onChange={handleEditFileChange}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="px-5 py-2 text-xs font-semibold text-white bg-navy-900 rounded-lg hover:bg-navy-800 disabled:opacity-60"
                >
                  {editSaving ? 'Menyimpan...' : 'Simpan Semua Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={deleteConfirmOpen}
        title="Hapus Data Surat"
        message={`Apakah Anda yakin ingin menghapus surat "${selectedLetter?.nomorSurat} - ${selectedLetter?.perihal}"?`}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteConfirmOpen(false)}
        busy={deleting}
      />
    </div>
  );
}
