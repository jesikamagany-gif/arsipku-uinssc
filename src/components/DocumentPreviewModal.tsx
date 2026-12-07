import { useEffect, useState } from 'react';
import { Download, FileText, Loader2, Printer, X } from 'lucide-react';
import { fetchProtectedFileBlobUrl, formatTanggalId } from '../lib/api.ts';
import type { InstitutionSettings, LetterRecord } from '../types.ts';
import { UinCrest } from './UinCrest.tsx';
import { StatusIndicator } from './StatusIndicator.tsx';

interface DocumentPreviewModalProps {
  letter: LetterRecord | null;
  settings: InstitutionSettings | null;
  mode: 'attachment' | 'official-letter';
  onClose: () => void;
}

export function DocumentPreviewModal({
  letter,
  settings,
  mode,
  onClose,
}: DocumentPreviewModalProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>('application/pdf');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    async function load() {
      if (!letter || mode !== 'attachment' || !letter.file) {
        setBlobUrl(null);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await fetchProtectedFileBlobUrl(letter.file.storedName, false);
        if (!active) {
          URL.revokeObjectURL(res.blobUrl);
          return;
        }
        createdUrl = res.blobUrl;
        setBlobUrl(res.blobUrl);
        setMimeType(res.mimeType);
      } catch (err: unknown) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Gagal memuat dokumen.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [letter, mode]);

  if (!letter) return null;

  const handleDownload = async () => {
    if (!letter.file) return;
    try {
      const res = await fetchProtectedFileBlobUrl(letter.file.storedName, true);
      const a = document.createElement('a');
      a.href = res.blobUrl;
      a.download = letter.file.originalName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(res.blobUrl), 1500);
    } catch {
      // handled silently
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="no-print flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <FileText className="w-5 h-5 text-navy-800 shrink-0" />
              <h3 className="text-base font-semibold text-slate-900 truncate">
                {mode === 'attachment'
                  ? letter.file?.originalName || 'Pratinjau Dokumen'
                  : `Draft / Lembar Surat Resmi — ${letter.nomorSurat}`}
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {letter.perihal} · {formatTanggalId(letter.tanggalSurat)}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {mode === 'attachment' && letter.file && (
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh Dokumen
              </button>
            )}
            {mode === 'official-letter' && (
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800 transition-colors whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                Cetak / Simpan PDF
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 transition-colors"
              aria-label="Tutup pratinjau"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto bg-slate-100 p-6">
          {mode === 'attachment' ? (
            loading ? (
              <div className="h-96 flex flex-col items-center justify-center text-slate-500 gap-2">
                <Loader2 className="w-6 h-6 animate-spin text-sky-600" />
                <span className="text-sm">Memuat dokumen terenkripsi...</span>
              </div>
            ) : error ? (
              <div className="h-64 flex items-center justify-center text-rose-600 text-sm">{error}</div>
            ) : blobUrl ? (
              mimeType.startsWith('image/') ? (
                <div className="flex justify-center">
                  <img
                    src={blobUrl}
                    alt={letter.file?.originalName || 'Lampiran Surat'}
                    className="max-w-full max-h-[70vh] rounded-lg border border-slate-200 shadow-sm bg-white"
                  />
                </div>
              ) : (
                <iframe
                  src={blobUrl}
                  title="Pratinjau Dokumen PDF"
                  className="w-full h-[70vh] rounded-lg border border-slate-200 bg-white"
                />
              )
            ) : (
              <div className="h-64 flex items-center justify-center text-slate-500 text-sm">
                Tidak ada dokumen yang dilampirkan pada surat ini.
              </div>
            )
          ) : (
            /* Official University Letterhead Sheet */
            <div className="print-full-width mx-auto max-w-2xl bg-white border border-slate-200 shadow-sm rounded-lg p-8 md:p-10 text-slate-900">
              {/* Kop Surat */}
              <div className="flex items-center gap-5 pb-4 border-b-2 border-slate-900">
                <UinCrest
                  className="w-16 h-16 shrink-0"
                  variant="dark"
                  logoDataUrl={settings?.logoDataUrl}
                />
                <div className="flex-1 text-center">
                  <p className="text-xs font-semibold tracking-wider text-slate-700 uppercase">
                    Kementerian Agama Republik Indonesia
                  </p>
                  <h2 className="text-base md:text-lg font-bold text-slate-950 uppercase leading-tight mt-0.5">
                    {settings?.namaLembaga || 'Universitas Islam Negeri Siber Syekh Nurjati Cirebon'}
                  </h2>
                  <p className="text-[11px] text-slate-600 mt-1">
                    {settings?.alamatLembaga || 'Jl. Perjuangan, Sunyaragi, Kec. Kesambi, Kota Cirebon'} · Telp.{' '}
                    {settings?.telepon || '(0231) 481264'}
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Laman: {settings?.website || 'https://uinsiber.ac.id'} · Email:{' '}
                    {settings?.emailLembaga || 'tu@uinsiber.ac.id'}
                  </p>
                </div>
              </div>

              {/* Meta Surat */}
              <div className="mt-6 flex flex-wrap justify-between gap-4 text-sm">
                <div className="space-y-1">
                  <div className="flex gap-2">
                    <span className="w-24 text-slate-500">Nomor</span>
                    <span className="font-mono font-medium text-slate-900">: {letter.nomorSurat}</span>
                  </div>
                  <div className="flex gap-2">
                    <span className="w-24 text-slate-500">Kategori</span>
                    <span>: {letter.kategori}</span>
                  </div>
                  <div className="flex gap-2">
                    <span className="w-24 text-slate-500">Perihal</span>
                    <span className="font-semibold">: {letter.perihal}</span>
                  </div>
                </div>
                <div className="text-right space-y-1">
                  <p className="text-slate-700">Cirebon, {formatTanggalId(letter.tanggalSurat)}</p>
                  <div className="no-print flex justify-end pt-1">
                    <StatusIndicator status={letter.status} compact />
                  </div>
                </div>
              </div>

              {/* Tujuan */}
              <div className="mt-6 text-sm space-y-1">
                <p className="text-slate-600">Kepada Yth.</p>
                <p className="font-semibold text-slate-900">
                  {letter.tujuanSurat || letter.namaPenerima || letter.asalSurat}
                </p>
                {letter.nim && (
                  <p className="text-slate-600 text-xs">
                    Pemohon: {letter.submittedByName} (NIM {letter.nim} · {letter.prodi})
                  </p>
                )}
              </div>

              {/* Isi Surat */}
              <div className="mt-6 text-sm leading-relaxed text-slate-800 space-y-3">
                <p>Assalamu&apos;alaikum Warahmatullahi Wabarakatuh,</p>
                <p>
                  Dengan hormat, sehubungan dengan pencatatan administrasi persuratan pada{' '}
                  {settings?.namaLembaga || 'Universitas Islam Negeri Siber Syekh Nurjati Cirebon'}, dengan ini
                  disampaikan keterangan perihal <strong>{letter.perihal}</strong>.
                </p>
                {letter.keterangan && <p>{letter.keterangan}</p>}
                <p>
                  Demikian surat resmi ini diterbitkan melalui Sistem Informasi Persuratan dan Arsip Digital
                  (ARSIPKU) untuk dapat dipergunakan sebagaimana mestinya.
                </p>
                <p>Wassalamu&apos;alaikum Warahmatullahi Wabarakatuh.</p>
              </div>

              {/* Tanda Tangan */}
              <div className="mt-10 flex justify-end">
                <div className="w-64 text-sm text-slate-800">
                  <p>{settings?.jabatanPimpinan || 'Kepala Bagian Tata Usaha'}</p>
                  <div className="h-16 flex items-center text-xs text-slate-400 italic">
                    {letter.status === 'Selesai'
                      ? '[Ditandatangani & Disahkan secara Resmi]'
                      : `[Status: ${letter.status}]`}
                  </div>
                  <p className="font-semibold text-slate-950 underline underline-offset-4">
                    {letter.penanggungJawab || settings?.namaPimpinan || 'Dr. H. Ahmad Fauzi, M.Ag.'}
                  </p>
                  <p className="text-xs text-slate-500 font-mono mt-0.5">
                    NIP. {settings?.nipPimpinan || '197604122003121002'}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
