import { useEffect, useState } from 'react';
import { Hash, Lock, RefreshCw, Settings } from 'lucide-react';
import { apiRequest, formatDateTimeId } from '../lib/api.ts';
import type { InstitutionSettings, LetterNumberRecord, PageId } from '../types.ts';

interface PenomoranViewProps {
  settings: InstitutionSettings | null;
  onNavigate: (page: PageId) => void;
}

export function PenomoranView({ settings, onNavigate }: PenomoranViewProps) {
  const [numbers, setNumbers] = useState<LetterNumberRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [simDate, setSimDate] = useState(new Date().toISOString().slice(0, 10));
  const [simBagian, setSimBagian] = useState(settings?.kodeBagian || 'ADM');
  const [simResult, setSimResult] = useState('');

  const loadNumbers = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ numbers: LetterNumberRecord[] }>('/api/numbering');
      setNumbers(res.numbers);
    } catch {
      // handled silently
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadNumbers();
  }, []);

  useEffect(() => {
    let active = true;
    async function sim() {
      try {
        const res = await apiRequest<{ nomorSurat: string }>(
          `/api/numbering/preview?tanggalSurat=${encodeURIComponent(simDate)}&kodeBagian=${encodeURIComponent(simBagian)}`
        );
        if (active) setSimResult(res.nomorSurat);
      } catch {
        // ignore
      }
    }
    sim();
    return () => {
      active = false;
    };
  }, [simDate, simBagian]);

  const bagianOptions = settings?.kodeBagianList?.length
    ? settings.kodeBagianList
    : ['ADM', 'AKD', 'KMH', 'KEU', 'UMM'];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Sistem Penomoran Surat Otomatis</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Register nomor surat resmi anti-duplikasi dengan reset otomatis setiap pergantian tahun
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('pengaturan')}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-navy-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <Settings className="w-4 h-4" />
          Ubah Format & Kode Lembaga
        </button>
      </div>

      {/* Format Explanation & Simulator */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl bg-white border border-slate-200 p-6">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 mb-3">
            <Hash className="w-4 h-4 text-sky-600" />
            Aturan & Struktur Format Aktif
          </div>
          <div className="rounded-lg bg-navy-900 text-white p-4 font-mono text-base font-bold tracking-wide">
            001/{settings?.kodeLembaga || 'UINSIBER'}/{settings?.kodeBagian || 'ADM'}/XII/2026
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
              <dt className="font-mono font-semibold text-navy-900">001</dt>
              <dd className="text-slate-600 mt-0.5">
                Nomor urut otomatis ({settings?.digitNomorUrut || 3} digit), reset ke 001 saat tahun
                berganti
              </dd>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
              <dt className="font-mono font-semibold text-navy-900">
                {settings?.kodeLembaga || 'UINSIBER'}
              </dt>
              <dd className="text-slate-600 mt-0.5">Kode resmi lembaga</dd>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
              <dt className="font-mono font-semibold text-navy-900">
                {settings?.kodeBagian || 'ADM'}
              </dt>
              <dd className="text-slate-600 mt-0.5">Kode bagian / unit penerbit</dd>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
              <dt className="font-mono font-semibold text-navy-900">XII / 2026</dt>
              <dd className="text-slate-600 mt-0.5">Bulan angka Romawi & tahun penerbitan</dd>
            </div>
          </dl>
        </div>

        <div className="rounded-xl bg-baby-white-gradient border border-sky-200 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-navy-900 mb-1">
              <RefreshCw className="w-4 h-4 text-sky-700" />
              Simulasi Nomor Surat Berikutnya
            </div>
            <p className="text-xs text-slate-600 mb-4">
              Uji perubahan bulan Romawi dan reset nomor tahun baru (misal pilih tanggal di tahun 2027).
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tanggal Penerbitan
                </label>
                <input
                  type="date"
                  value={simDate}
                  onChange={(e) => setSimDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-sky-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kode Bagian</label>
                <select
                  value={simBagian}
                  onChange={(e) => setSimBagian(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-white border border-sky-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400"
                >
                  {bagianOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="mt-5 rounded-lg bg-white border border-sky-200 p-4">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              Hasil Nomor Otomatis:
            </span>
            <p className="font-mono text-lg font-bold text-navy-900 mt-1">
              {simResult || 'Menghitung...'}
            </p>
          </div>
        </div>
      </div>

      {/* Issued Numbers Registry Table */}
      <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Buku Register Nomor Surat Terbit ({numbers.length})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Nomor yang sudah tercatat terkunci permanen dalam database agar tidak pernah terpakai ulang
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
            <Lock className="w-3.5 h-3.5" />
            Anti-Duplikasi Aktif
          </span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Memuat register nomor surat...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                  <th className="py-3 px-4 whitespace-nowrap">Urut</th>
                  <th className="py-3 px-4 whitespace-nowrap">Nomor Surat Resmi</th>
                  <th className="py-3 px-4 whitespace-nowrap">Bagian · Periode</th>
                  <th className="py-3 px-4">Perihal Surat</th>
                  <th className="py-3 px-4 whitespace-nowrap">Dicatat Oleh</th>
                  <th className="py-3 px-4 whitespace-nowrap">Waktu Terbit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {numbers.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-600 tabular-nums">
                      #{String(item.nomorUrut).padStart(3, '0')}
                    </td>
                    <td className="py-3 px-4 font-mono font-bold text-navy-900 whitespace-nowrap">
                      {item.nomorSurat}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {item.kodeBagian} · {item.bulanRomawi}/{item.tahun}
                    </td>
                    <td className="py-3 px-4 text-slate-800 max-w-xs truncate">{item.perihal}</td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{item.createdBy}</td>
                    <td className="py-3 px-4 text-slate-500 tabular-nums whitespace-nowrap">
                      {formatDateTimeId(item.createdAt)}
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
