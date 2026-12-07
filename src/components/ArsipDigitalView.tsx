import { useMemo, useState } from 'react';
import { Archive, Download, Eye, FileText, History, Search } from 'lucide-react';
import { fetchProtectedFileBlobUrl, formatFileSize, formatTanggalId } from '../lib/api.ts';
import type { LetterRecord, UserPublic } from '../types.ts';
import { StatusIndicator } from './StatusIndicator.tsx';

interface ArsipDigitalViewProps {
  user: UserPublic;
  letters: LetterRecord[];
  loading: boolean;
  onPreviewAttachment: (letter: LetterRecord) => void;
  onPreviewOfficialLetter: (letter: LetterRecord) => void;
  onInspectLetter: (letter: LetterRecord) => void;
}

export function ArsipDigitalView({
  user,
  letters,
  loading,
  onPreviewAttachment,
  onPreviewOfficialLetter,
  onInspectLetter,
}: ArsipDigitalViewProps) {
  const [search, setSearch] = useState('');
  const [groupTab, setGroupTab] = useState<'semua' | 'final' | 'proses' | 'masuk' | 'keluar'>('semua');
  const [filterTahun, setFilterTahun] = useState('Semua');
  const [filterJenis, setFilterJenis] = useState<'Semua' | 'masuk' | 'keluar'>('Semua');

  const years = useMemo(() => {
    const set = new Set<string>();
    for (const l of letters) {
      const y = new Date(l.tanggalSurat).getFullYear();
      if (!Number.isNaN(y)) set.add(String(y));
    }
    return Array.from(set).sort((a, b) => Number(b) - Number(a));
  }, [letters]);

  const filtered = useMemo(() => {
    return letters.filter((l) => {
      if (groupTab === 'final' && l.status !== 'Selesai') return false;
      if (groupTab === 'proses' && (l.status === 'Selesai' || l.status === 'Ditolak')) return false;
      if (groupTab === 'masuk' && l.jenis !== 'masuk') return false;
      if (groupTab === 'keluar' && l.jenis !== 'keluar') return false;
      if (filterJenis !== 'Semua' && l.jenis !== filterJenis) return false;
      if (filterTahun !== 'Semua') {
        const y = String(new Date(l.tanggalSurat).getFullYear());
        if (y !== filterTahun) return false;
      }
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const match =
          l.nomorSurat.toLowerCase().includes(q) ||
          l.perihal.toLowerCase().includes(q) ||
          (l.asalSurat || '').toLowerCase().includes(q) ||
          (l.tujuanSurat || '').toLowerCase().includes(q) ||
          l.kategori.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [letters, groupTab, filterJenis, filterTahun, search]);

  const handleDirectDownload = async (ltr: LetterRecord) => {
    if (!ltr.file) return;
    try {
      const res = await fetchProtectedFileBlobUrl(ltr.file.storedName, true);
      const a = document.createElement('a');
      a.href = res.blobUrl;
      a.download = ltr.file.originalName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(res.blobUrl), 1500);
    } catch {
      // handled silently
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-slate-900">
          {user.role === 'admin' ? 'Arsip Digital Terpadu' : 'Arsip & Unduh Dokumen Surat Saya'}
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Penyimpanan permanen seluruh dokumen surat masuk dan surat keluar lengkap dengan riwayat proses
        </p>
      </div>

      {/* Grouping Segmented Control */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {[
            { id: 'semua', label: 'Semua Berkas' },
            { id: 'final', label: 'Arsip Final (Selesai)' },
            { id: 'proses', label: 'Data Pengerjaan' },
            { id: 'masuk', label: 'Surat Masuk' },
            { id: 'keluar', label: 'Surat Keluar' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setGroupTab(tab.id as typeof groupTab)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                groupTab === tab.id
                  ? 'bg-white text-navy-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <span className="text-xs text-slate-500 tabular-nums">
          Menampilkan <strong>{filtered.length}</strong> dokumen
        </span>
      </div>

      {/* Search & Filters */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="md:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari arsip berdasarkan nomor surat, pengirim/penerima, atau perihal..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
          />
        </div>
        <div>
          <select
            value={filterTahun}
            onChange={(e) => setFilterTahun(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-400"
          >
            <option value="Semua">Semua Tahun</option>
            {years.map((y) => (
              <option key={y} value={y}>
                Tahun {y}
              </option>
            ))}
          </select>
        </div>
        <div>
          <select
            value={filterJenis}
            onChange={(e) => setFilterJenis(e.target.value as 'Semua' | 'masuk' | 'keluar')}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-400"
          >
            <option value="Semua">Semua Jenis Surat</option>
            <option value="masuk">Surat Masuk / Pengajuan</option>
            <option value="keluar">Surat Keluar</option>
          </select>
        </div>
      </div>

      {/* Archive Table */}
      <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="p-8 space-y-3 animate-pulse">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-12 bg-slate-100 rounded-lg" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <Archive className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <h3 className="text-sm font-semibold text-slate-800">Arsip tidak ditemukan</h3>
            <p className="text-xs text-slate-500 mt-1">
              Ubah kata kunci pencarian atau filter tahun/jenis untuk melihat berkas arsip lain.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                  <th className="py-3 px-4 whitespace-nowrap">Nomor Surat</th>
                  <th className="py-3 px-4 whitespace-nowrap">Jenis</th>
                  <th className="py-3 px-4 whitespace-nowrap">Tanggal</th>
                  <th className="py-3 px-4">Pengirim / Penerima</th>
                  <th className="py-3 px-4">Perihal</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4">Dokumen</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((ltr) => (
                  <tr key={ltr.id} className="hover:bg-sky-50/40 transition-colors">
                    <td className="py-3 px-4 font-mono font-semibold text-navy-900 whitespace-nowrap">
                      {ltr.nomorSurat}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-slate-700">
                      {ltr.jenis === 'masuk' ? 'Surat Masuk' : 'Surat Keluar'}
                    </td>
                    <td className="py-3 px-4 text-slate-600 tabular-nums whitespace-nowrap">
                      {formatTanggalId(ltr.tanggalSurat)}
                    </td>
                    <td className="py-3 px-4 text-slate-800 max-w-[180px] truncate">
                      {ltr.jenis === 'masuk' ? ltr.asalSurat : ltr.tujuanSurat}
                    </td>
                    <td className="py-3 px-4 text-slate-800 max-w-[220px]">
                      <div className="font-medium line-clamp-1">{ltr.perihal}</div>
                      <div className="text-[11px] text-slate-400">
                        {ltr.status === 'Selesai' ? 'Arsip Final' : 'Data Pengerjaan'}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusIndicator status={ltr.status} compact />
                    </td>
                    <td className="py-3 px-4 text-slate-600 max-w-[160px]">
                      {ltr.file ? (
                        <div className="truncate text-[11px]">
                          <span className="font-medium text-sky-800">{ltr.file.originalName}</span>
                          <span className="text-slate-400 block">
                            {formatFileSize(ltr.file.size)}
                          </span>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">Surat digital / tanpa lampiran</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {ltr.file && (
                          <>
                            <button
                              type="button"
                              onClick={() => onPreviewAttachment(ltr)}
                              className="p-1.5 rounded-md text-sky-700 hover:bg-sky-100 transition-colors"
                              title="Buka File PDF / Gambar"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDirectDownload(ltr)}
                              className="p-1.5 rounded-md text-emerald-700 hover:bg-emerald-50 transition-colors"
                              title="Unduh Dokumen"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        {(ltr.jenis === 'keluar' || ltr.status === 'Selesai') && (
                          <button
                            type="button"
                            onClick={() => onPreviewOfficialLetter(ltr)}
                            className="p-1.5 rounded-md text-navy-800 hover:bg-sky-100 transition-colors"
                            title="Lihat / Cetak Surat Resmi"
                          >
                            <FileText className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onInspectLetter(ltr)}
                          className="p-1.5 rounded-md text-slate-600 hover:text-navy-900 hover:bg-slate-100 transition-colors"
                          title="Riwayat Status Surat"
                        >
                          <History className="w-3.5 h-3.5" />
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
    </div>
  );
}
