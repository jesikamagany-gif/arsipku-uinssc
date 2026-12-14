import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from 'react';
import {
  Edit3,
  Eye,
  FileOutput,
  FileText,
  FileUp,
  Filter,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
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

interface SuratKeluarViewProps {
  letters: LetterRecord[];
  settings: InstitutionSettings | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error', msg: string) => void;
  onInspectLetter: (letter: LetterRecord) => void;
  onPreviewAttachment: (letter: LetterRecord) => void;
  onPreviewOfficialLetter: (letter: LetterRecord) => void;
}

const CATEGORIES_KELUAR = [
  'Surat Keterangan',
  'Surat Tugas',
  'Surat Edaran',
  'Surat Pengantar',
  'Surat Izin Penelitian',
  'Surat Rekomendasi',
  'Laporan Internal',
  'Undangan Resmi',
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

export function SuratKeluarView({
  letters,
  settings,
  loading,
  onRefresh,
  onNotify,
  onInspectLetter,
  onPreviewAttachment,
  onPreviewOfficialLetter,
}: SuratKeluarViewProps) {
  const [search, setSearch] = useState('');
  const [filterKategori, setFilterKategori] = useState('Semua');
  const [filterStatus, setFilterStatus] = useState<'Semua' | LetterStatus>('Semua');
  const [filterDateStart, setFilterDateStart] = useState('');
  const [filterDateEnd, setFilterDateEnd] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingLetter, setEditingLetter] = useState<LetterRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [previewNomor, setPreviewNomor] = useState('');
  const [kodeBagian, setKodeBagian] = useState(settings?.kodeBagian || 'ADM');
  const [tanggalSurat, setTanggalSurat] = useState(new Date().toISOString().slice(0, 10));
  const [tujuanSurat, setTujuanSurat] = useState('');
  const [namaPenerima, setNamaPenerima] = useState('');
  const [perihal, setPerihal] = useState('');
  const [kategori, setKategori] = useState('Surat Keterangan');
  const [penanggungJawab, setPenanggungJawab] = useState(
    settings?.namaPimpinan || 'Dr. H. Ahmad Fauzi, M.Ag.'
  );
  const [keterangan, setKeterangan] = useState('');
  const [fileUpload, setFileUpload] = useState<UploadPayload | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<LetterRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const keluarList = useMemo(() => {
    return letters.filter((l) => {
      if (l.jenis !== 'keluar') return false;
      if (filterKategori !== 'Semua' && l.kategori !== filterKategori) return false;
      if (filterStatus !== 'Semua' && l.status !== filterStatus) return false;
      if (filterDateStart && l.tanggalSurat < filterDateStart) return false;
      if (filterDateEnd && l.tanggalSurat > filterDateEnd) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const match =
          l.nomorSurat.toLowerCase().includes(q) ||
          (l.tujuanSurat || '').toLowerCase().includes(q) ||
          (l.namaPenerima || '').toLowerCase().includes(q) ||
          (l.penanggungJawab || '').toLowerCase().includes(q) ||
          l.perihal.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [letters, filterKategori, filterStatus, filterDateStart, filterDateEnd, search]);

  useEffect(() => {
    if (!formOpen || editingLetter) return;
    let active = true;
    async function loadPreview() {
      try {
        const res = await apiRequest<{ nomorSurat: string }>(
          `/api/numbering/preview?tanggalSurat=${encodeURIComponent(tanggalSurat)}&kodeBagian=${encodeURIComponent(kodeBagian)}`
        );
        if (active) setPreviewNomor(res.nomorSurat);
      } catch {
        // ignore
      }
    }
    loadPreview();
    return () => {
      active = false;
    };
  }, [formOpen, editingLetter, tanggalSurat, kodeBagian]);

  const openCreateForm = () => {
    setEditingLetter(null);
    setFormError(null);
    const today = new Date().toISOString().slice(0, 10);
    setKodeBagian(settings?.kodeBagian || 'ADM');
    setTanggalSurat(today);
    setTujuanSurat('');
    setNamaPenerima('');
    setPerihal('');
    setKategori('Surat Keterangan');
    setPenanggungJawab(settings?.namaPimpinan || 'Dr. H. Ahmad Fauzi, M.Ag.');
    setKeterangan('');
    setFileUpload(null);
    setFormOpen(true);
  };

  const openEditForm = (ltr: LetterRecord) => {
    setEditingLetter(ltr);
    setFormError(null);
    setPreviewNomor(ltr.nomorSurat);
    setTanggalSurat(ltr.tanggalSurat);
    setTujuanSurat(ltr.tujuanSurat || '');
    setNamaPenerima(ltr.namaPenerima || '');
    setPerihal(ltr.perihal);
    setKategori(ltr.kategori);
    setPenanggungJawab(ltr.penanggungJawab || '');
    setKeterangan(ltr.keterangan || '');
    setFileUpload(null);
    setFormOpen(true);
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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!tanggalSurat || !tujuanSurat.trim() || !namaPenerima.trim() || !perihal.trim() || !penanggungJawab.trim()) {
      setFormError('Seluruh kolom bertanda bintang wajib diisi.');
      return;
    }
    setSubmitting(true);
    try {
      if (editingLetter) {
        await apiRequest(`/api/letters/${editingLetter.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            nomorSurat: previewNomor,
            tanggalSurat,
            tujuanSurat,
            namaPenerima,
            perihal,
            kategori,
            penanggungJawab,
            keterangan,
            fileUpload,
          }),
        });
        onNotify('success', 'Data surat keluar berhasil diperbarui.');
      } else {
        const res = await apiRequest<{ letter: LetterRecord }>('/api/letters/keluar', {
          method: 'POST',
          body: JSON.stringify({
            tanggalSurat,
            kodeBagian,
            tujuanSurat,
            namaPenerima,
            perihal,
            kategori,
            penanggungJawab,
            keterangan,
            fileUpload,
          }),
        });
        onNotify('success', `Surat keluar ${res.letter.nomorSurat} berhasil dibuat.`);
      }
      setFormOpen(false);
      await onRefresh();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan surat keluar.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/letters/${deleteTarget.id}`, { method: 'DELETE' });
      onNotify(
        'success',
        'Surat keluar dihapus. Nomor surat yang pernah terbit tetap terkunci agar tidak duplikat.'
      );
      setDeleteTarget(null);
      await onRefresh();
    } catch (err: unknown) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus surat keluar.');
    } finally {
      setDeleting(false);
    }
  };

  const bagianOptions = settings?.kodeBagianList?.length
    ? settings.kodeBagianList
    : ['ADM', 'AKD', 'KMH', 'KEU', 'UMM'];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Surat Keluar & Penomoran Otomatis</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Penerbitan surat resmi lembaga dengan nomor urut otomatis anti-duplikasi ({keluarList.length} surat)
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Tambah Surat Keluar
        </button>
      </div>

      {/* Filters */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
        <div className="xl:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nomor surat, tujuan, penerima, penanggung jawab..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
          />
        </div>
        <div>
          <select
            value={filterKategori}
            onChange={(e) => setFilterKategori(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-400"
          >
            <option value="Semua">Semua Kategori</option>
            {CATEGORIES_KELUAR.map((c) => (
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

      {/* Table */}
      <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="p-8 space-y-3 animate-pulse">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-12 bg-slate-100 rounded-lg" />
            ))}
          </div>
        ) : keluarList.length === 0 ? (
          <div className="p-12 text-center">
            <FileOutput className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <h3 className="text-sm font-semibold text-slate-800">Belum ada surat keluar ditemukan</h3>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              Buat surat keluar baru untuk menghasilkan nomor surat resmi secara otomatis.
            </p>
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-navy-900 rounded-lg hover:bg-navy-800"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Surat Keluar
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                  <th className="py-3 px-4 whitespace-nowrap">Nomor Surat</th>
                  <th className="py-3 px-4 whitespace-nowrap">Tanggal</th>
                  <th className="py-3 px-4">Tujuan</th>
                  <th className="py-3 px-4">Perihal</th>
                  <th className="py-3 px-4">Penanggung Jawab</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status Pengerjaan</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {keluarList.map((ltr) => (
                  <tr key={ltr.id} className="hover:bg-sky-50/40 transition-colors">
                    <td className="py-3 px-4 font-mono font-semibold text-navy-900 whitespace-nowrap">
                      {ltr.nomorSurat}
                    </td>
                    <td className="py-3 px-4 text-slate-600 tabular-nums whitespace-nowrap">
                      {formatTanggalId(ltr.tanggalSurat)}
                    </td>
                    <td className="py-3 px-4 text-slate-800 max-w-[180px]">
                      <div className="font-medium truncate">{ltr.tujuanSurat}</div>
                      <div className="text-[11px] text-slate-500 truncate">{ltr.namaPenerima}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-800 max-w-[230px]">
                      <div className="font-medium line-clamp-2">{ltr.perihal}</div>
                      <div className="text-[11px] text-slate-400">{ltr.kategori}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 max-w-[160px] truncate">
                      {ltr.penanggungJawab}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusIndicator status={ltr.status} compact />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onInspectLetter(ltr)}
                          className="p-1.5 rounded-md text-slate-600 hover:text-navy-900 hover:bg-sky-100 transition-colors"
                          title="Detail & Update Status"
                        >
                          <Filter className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onPreviewOfficialLetter(ltr)}
                          className="p-1.5 rounded-md text-navy-800 hover:bg-sky-100 transition-colors"
                          title="Cetak Lembar Surat Resmi (Kop UIN Siber)"
                        >
                          <FileText className="w-3.5 h-3.5" />
                        </button>
                        {ltr.file && (
                          <button
                            type="button"
                            onClick={() => onPreviewAttachment(ltr)}
                            className="p-1.5 rounded-md text-sky-700 hover:bg-sky-100 transition-colors"
                            title="Lihat File Unggahan"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditForm(ltr)}
                          className="p-1.5 rounded-md text-slate-600 hover:text-amber-700 hover:bg-amber-50 transition-colors"
                          title="Edit Surat Keluar"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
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

      {/* Form Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <h3 className="text-base font-bold text-slate-900">
                {editingLetter ? 'Edit Surat Keluar' : 'Buat Surat Keluar Baru'}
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

              {/* Automatic Number Preview Box */}
              <div className="rounded-lg bg-baby-white-gradient border border-sky-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-800 uppercase tracking-wider">
                    <Sparkles className="w-3.5 h-3.5" />
                    {editingLetter ? 'Nomor Surat Resmi (Dapat Diedit Admin)' : 'Nomor Surat Otomatis Berikutnya'}
                  </div>
                  {editingLetter ? (
                    <input
                      type="text"
                      required
                      value={previewNomor}
                      onChange={(e) => setPreviewNomor(e.target.value)}
                      className="mt-1.5 w-full px-3 py-1.5 font-mono text-sm font-bold text-navy-900 bg-white border border-sky-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-400"
                    />
                  ) : (
                    <div className="font-mono text-base font-bold text-navy-900 mt-0.5">
                      {previewNomor || 'Memuat nomor...'}
                    </div>
                  )}
                </div>
                {!editingLetter && (
                  <div className="shrink-0">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Kode Bagian
                    </label>
                    <select
                      value={kodeBagian}
                      onChange={(e) => setKodeBagian(e.target.value)}
                      className="px-3 py-1.5 text-xs font-mono font-semibold border border-sky-300 rounded-md bg-white text-navy-900 focus:outline-none focus:ring-2 focus:ring-sky-400"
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
                    Kategori Surat *
                  </label>
                  <select
                    value={kategori}
                    onChange={(e) => setKategori(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-400"
                  >
                    {CATEGORIES_KELUAR.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tujuan Surat (Instansi / Unit) *
                  </label>
                  <input
                    type="text"
                    required
                    value={tujuanSurat}
                    onChange={(e) => setTujuanSurat(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                    placeholder="Contoh: Dinas Pendidikan Kota Cirebon"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Penerima / Pejabat Dituju *
                  </label>
                  <input
                    type="text"
                    required
                    value={namaPenerima}
                    onChange={(e) => setNamaPenerima(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                    placeholder="Contoh: Kepala Dinas Pendidikan"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                    placeholder="Perihal surat resmi"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Penanggung Jawab *
                  </label>
                  <input
                    type="text"
                    required
                    value={penanggungJawab}
                    onChange={(e) => setPenanggungJawab(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                    placeholder="Pejabat penandatangan / penanggung jawab"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Keterangan</label>
                <textarea
                  rows={2}
                  value={keterangan}
                  onChange={(e) => setKeterangan(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                  placeholder="Isi ringkas atau keterangan tambahan surat..."
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Upload File Surat (PDF / JPG / PNG / WEBP, maks. 10 MB)
                </label>
                <label className="flex items-center justify-center gap-2.5 px-4 py-3 border border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-sky-50/50 cursor-pointer transition-colors">
                  <FileUp className="w-4 h-4 text-sky-700" />
                  <span className="text-xs font-medium text-slate-700">
                    {fileUpload
                      ? `Terpilih: ${fileUpload.originalName}`
                      : editingLetter?.file
                        ? `File saat ini: ${editingLetter.file.originalName} (${formatFileSize(editingLetter.file.size)})`
                        : 'Pilih dokumen surat keluar yang akan diarsipkan'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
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
                      ? 'Simpan Perubahan'
                      : 'Terbitkan Surat Keluar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Data Surat Keluar"
        message={`Hapus surat "${deleteTarget?.nomorSurat}"? Nomor surat yang sudah diterbitkan tetap tercatat dalam buku register agar tidak pernah terpakai ulang.`}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
        busy={deleting}
      />
    </div>
  );
}
