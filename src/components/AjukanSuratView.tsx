import { ChangeEvent, FormEvent, useState } from 'react';
import { CheckCircle2, FilePlus2, FileUp, Send } from 'lucide-react';
import {
  apiRequest,
  formatTanggalId,
  readFileAsUploadPayload,
  UploadPayload,
} from '../lib/api.ts';
import type { LetterRecord, UserPublic } from '../types.ts';
import { StatusIndicator } from './StatusIndicator.tsx';

interface AjukanSuratViewProps {
  user: UserPublic;
  letters: LetterRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error', msg: string) => void;
  onInspectLetter: (letter: LetterRecord) => void;
}

const KATEGORI_MAHASISWA = [
  'Surat Keterangan Aktif Kuliah',
  'Surat Izin Penelitian',
  'Surat Pengantar Magang',
  'Surat Rekomendasi',
  'Surat Keterangan Lulus / Bebas Administrasi',
  'Permohonan Lainnya',
];

export function AjukanSuratView({
  user,
  letters,
  onRefresh,
  onNotify,
  onInspectLetter,
}: AjukanSuratViewProps) {
  const [kategori, setKategori] = useState(KATEGORI_MAHASISWA[0]);
  const [perihal, setPerihal] = useState('');
  const [tujuanSurat, setTujuanSurat] = useState('');
  const [nim, setNim] = useState(user.nim || '');
  const [fakultas, setFakultas] = useState(user.fakultas || 'FITK');
  const [prodi, setProdi] = useState(user.prodi || '');
  const [keterangan, setKeterangan] = useState('');
  const [fileUpload, setFileUpload] = useState<UploadPayload | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSubmitted, setLastSubmitted] = useState<LetterRecord | null>(null);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const payload = await readFileAsUploadPayload(file);
      setFileUpload(payload);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Format file tidak valid.');
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!perihal.trim() || !tujuanSurat.trim() || !nim.trim() || !prodi.trim()) {
      setError('Mohon lengkapi NIM, Program Studi, Tujuan Surat, dan Perihal permohonan.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{ letter: LetterRecord }>('/api/letters/request', {
        method: 'POST',
        body: JSON.stringify({
          kategori,
          perihal,
          tujuanSurat,
          nim,
          fakultas,
          prodi,
          keterangan,
          fileUpload,
        }),
      });
      setLastSubmitted(res.letter);
      setPerihal('');
      setTujuanSurat('');
      setKeterangan('');
      setFileUpload(null);
      onNotify('success', `Pengajuan surat berhasil dikirim (${res.letter.nomorAgenda}).`);
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim pengajuan surat.');
    } finally {
      setSubmitting(false);
    }
  };

  const myLetters = letters.slice(0, 5);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Ajukan Permohonan Surat Mahasiswa</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Isi formulir permohonan surat resmi ke Tata Usaha UIN Siber Syekh Nurjati Cirebon
        </p>
      </div>

      {lastSubmitted && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <h4 className="text-sm font-semibold text-emerald-900">
                Pengajuan Surat Berhasil Dicatat
              </h4>
              <p className="text-xs text-emerald-800 mt-0.5">
                Nomor Agenda <span className="font-mono font-semibold">{lastSubmitted.nomorAgenda}</span> ·{' '}
                {lastSubmitted.perihal}. Status awal: <strong>Diterima</strong>.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onInspectLetter(lastSubmitted)}
            className="px-3.5 py-1.5 text-xs font-semibold text-emerald-800 bg-white border border-emerald-300 rounded-lg hover:bg-emerald-100 whitespace-nowrap shrink-0"
          >
            Pantau Status →
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Form Pengajuan */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-2 rounded-xl bg-white border border-slate-200 p-6 space-y-4"
        >
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <FilePlus2 className="w-5 h-5 text-navy-800" />
            <h3 className="text-base font-semibold text-slate-900">Formulir Pengajuan Surat</h3>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Pemohon</label>
              <input
                type="text"
                disabled
                value={user.nama}
                className="w-full px-3 py-2 text-sm bg-slate-50 text-slate-600 border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">NIM *</label>
              <input
                type="text"
                required
                value={nim}
                onChange={(e) => setNim(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                placeholder="2408102015"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Fakultas *</label>
              <select
                value={fakultas}
                onChange={(e) => setFakultas(e.target.value)}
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
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Program Studi *</label>
              <input
                type="text"
                required
                value={prodi}
                onChange={(e) => setProdi(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                placeholder="Contoh: PJJ Pendidikan Agama Islam"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Jenis / Kategori Surat *
              </label>
              <select
                value={kategori}
                onChange={(e) => setKategori(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-400"
              >
                {KATEGORI_MAHASISWA.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Tujuan Surat / Instansi Penerima *
            </label>
            <input
              type="text"
              required
              value={tujuanSurat}
              onChange={(e) => setTujuanSurat(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              placeholder="Contoh: Kepala MAN 1 Kota Cirebon / Instansi Orang Tua / Bank Indonesia"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Perihal Permohonan *
            </label>
            <input
              type="text"
              required
              value={perihal}
              onChange={(e) => setPerihal(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              placeholder="Contoh: Permohonan Surat Izin Observasi & Penelitian Skripsi"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Keterangan & Keperluan Lengkap
            </label>
            <textarea
              rows={3}
              value={keterangan}
              onChange={(e) => setKeterangan(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
              placeholder="Tuliskan rincian keperluan, judul penelitian, atau periode magang..."
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Unggah Lampiran Persyaratan (Opsional — PDF / JPG / PNG, maks. 10 MB)
            </label>
            <label className="flex items-center justify-center gap-2.5 px-4 py-3 border border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-sky-50/50 cursor-pointer transition-colors">
              <FileUp className="w-4 h-4 text-sky-700" />
              <span className="text-xs font-medium text-slate-700">
                {fileUpload
                  ? `Terpilih: ${fileUpload.originalName}`
                  : 'Pilih file KTM / KRS / Proposal Pengajuan'}
              </span>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-navy-900 hover:bg-navy-800 rounded-lg transition-colors disabled:opacity-60"
            >
              <Send className="w-4 h-4" />
              <span>{submitting ? 'Mengirim Pengajuan...' : 'Kirim Pengajuan Surat'}</span>
            </button>
          </div>
        </form>

        {/* Riwayat Pengajuan Mahasiswa */}
        <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100">
            <h3 className="text-sm font-semibold text-slate-900">Pengajuan Terbaru Anda</h3>
            <p className="text-xs text-slate-500 mt-0.5">Klik untuk melihat garis waktu status</p>
          </div>
          {myLetters.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Anda belum memiliki riwayat pengajuan surat.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {myLetters.map((ltr) => (
                <button
                  key={ltr.id}
                  type="button"
                  onClick={() => onInspectLetter(ltr)}
                  className="w-full text-left px-5 py-3.5 hover:bg-sky-50/50 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-navy-900">
                      {ltr.nomorSurat}
                    </span>
                    <StatusIndicator status={ltr.status} compact />
                  </div>
                  <p className="text-xs font-medium text-slate-800 mt-1.5 line-clamp-1">
                    {ltr.perihal}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {ltr.kategori} · {formatTanggalId(ltr.tanggalSurat)}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
