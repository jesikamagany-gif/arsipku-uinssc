import { useMemo, useState } from 'react';
import { FileSpreadsheet, Printer } from 'lucide-react';
import * as XLSX from 'xlsx';
import { formatTanggalId } from '../lib/api.ts';
import type { InstitutionSettings, LetterRecord, LetterStatus } from '../types.ts';
import { StatusIndicator } from './StatusIndicator.tsx';
import { UinCrest } from './UinCrest.tsx';

interface LaporanViewProps {
  letters: LetterRecord[];
  settings: InstitutionSettings | null;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

const MONTHS = [
  { val: 'Semua', label: 'Semua Bulan' },
  { val: '1', label: 'Januari' },
  { val: '2', label: 'Februari' },
  { val: '3', label: 'Maret' },
  { val: '4', label: 'April' },
  { val: '5', label: 'Mei' },
  { val: '6', label: 'Juni' },
  { val: '7', label: 'Juli' },
  { val: '8', label: 'Agustus' },
  { val: '9', label: 'September' },
  { val: '10', label: 'Oktober' },
  { val: '11', label: 'November' },
  { val: '12', label: 'Desember' },
];

export function LaporanView({ letters, settings, onNotify }: LaporanViewProps) {
  const [jenis, setJenis] = useState<'Semua' | 'masuk' | 'keluar'>('Semua');
  const [bulan, setBulan] = useState('Semua');
  const [tahun, setTahun] = useState('2026');
  const [status, setStatus] = useState<'Semua' | LetterStatus>('Semua');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const years = useMemo(() => {
    const s = new Set<string>(['2026']);
    for (const l of letters) {
      const y = new Date(l.tanggalSurat).getFullYear();
      if (!Number.isNaN(y)) s.add(String(y));
    }
    return Array.from(s).sort((a, b) => Number(b) - Number(a));
  }, [letters]);

  const filtered = useMemo(() => {
    return letters.filter((l) => {
      if (jenis !== 'Semua' && l.jenis !== jenis) return false;
      if (status !== 'Semua' && l.status !== status) return false;
      const d = new Date(l.tanggalSurat);
      if (tahun !== 'Semua' && !Number.isNaN(d.getTime()) && String(d.getFullYear()) !== tahun) {
        return false;
      }
      if (bulan !== 'Semua' && !Number.isNaN(d.getTime()) && String(d.getMonth() + 1) !== bulan) {
        return false;
      }
      if (startDate && l.tanggalSurat < startDate) return false;
      if (endDate && l.tanggalSurat > endDate) return false;
      return true;
    });
  }, [letters, jenis, status, tahun, bulan, startDate, endDate]);

  const summary = useMemo(() => {
    return {
      total: filtered.length,
      masuk: filtered.filter((l) => l.jenis === 'masuk').length,
      keluar: filtered.filter((l) => l.jenis === 'keluar').length,
      selesai: filtered.filter((l) => l.status === 'Selesai').length,
      proses: filtered.filter((l) => l.status !== 'Selesai' && l.status !== 'Ditolak').length,
      ditolak: filtered.filter((l) => l.status === 'Ditolak').length,
    };
  }, [filtered]);

  const handleExportExcel = () => {
    if (filtered.length === 0) {
      onNotify('error', 'Tidak ada data laporan untuk diekspor.');
      return;
    }
    const rows = filtered.map((l, idx) => ({
      No: idx + 1,
      'Jenis Surat': l.jenis === 'masuk' ? 'Surat Masuk' : 'Surat Keluar',
      'No. Agenda': l.nomorAgenda || '-',
      'Nomor Surat': l.nomorSurat,
      'Tanggal Surat': l.tanggalSurat,
      'Pengirim / Tujuan': l.jenis === 'masuk' ? l.asalSurat || '-' : l.tujuanSurat || '-',
      Perihal: l.perihal,
      Kategori: l.kategori,
      Status: l.status,
      Keterangan: l.keterangan || '-',
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Laporan Persuratan');
    const filename = `Laporan_ARSIPKU_${tahun === 'Semua' ? 'Semua' : tahun}.xlsx`;
    XLSX.writeFile(wb, filename);
    onNotify('success', `Laporan berhasil diekspor ke ${filename}.`);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Laporan Administrasi Surat</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Rekapitulasi otomatis surat masuk, surat keluar, dan status penyelesaian
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Ekspor Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-navy-900 rounded-lg hover:bg-navy-800 transition-colors whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
            Cetak / Ekspor PDF
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="no-print rounded-xl bg-white border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Jenis Surat</label>
          <select
            value={jenis}
            onChange={(e) => setJenis(e.target.value as 'Semua' | 'masuk' | 'keluar')}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="Semua">Semua Jenis</option>
            <option value="masuk">Rekap Surat Masuk</option>
            <option value="keluar">Rekap Surat Keluar</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Bulan</label>
          <select
            value={bulan}
            onChange={(e) => setBulan(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            {MONTHS.map((m) => (
              <option key={m.val} value={m.val}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Tahun</label>
          <select
            value={tahun}
            onChange={(e) => setTahun(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="Semua">Semua Tahun</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Status</label>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as 'Semua' | LetterStatus)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="Semua">Semua Status</option>
            <option value="Diterima">Diterima</option>
            <option value="Dalam Proses">Dalam Proses</option>
            <option value="Menunggu Tanda Tangan">Menunggu Tanda Tangan</option>
            <option value="Selesai">Selesai</option>
            <option value="Ditolak">Ditolak</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Tanggal Awal</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Tanggal Akhir</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
        </div>
      </div>

      {/* Printable Report Sheet */}
      <div className="print-full-width rounded-xl bg-white border border-slate-200 p-6 md:p-8 space-y-6">
        {/* Institutional Header (visible both on screen & print) */}
        <div className="flex items-center gap-4 pb-4 border-b-2 border-slate-900">
          <UinCrest className="w-14 h-14 shrink-0" variant="dark" logoDataUrl={settings?.logoDataUrl} />
          <div className="flex-1">
            <h3 className="text-base md:text-lg font-bold text-slate-950 uppercase">
              {settings?.namaLembaga || 'Universitas Islam Negeri Siber Syekh Nurjati Cirebon'}
            </h3>
            <p className="text-xs text-slate-600">
              {settings?.alamatLembaga || 'Jl. Perjuangan, Sunyaragi, Kec. Kesambi, Kota Cirebon'}
            </p>
            <p className="text-xs font-semibold text-navy-900 mt-1">
              LAPORAN REKAPITULASI ADMINISTRASI SURAT MENYURAT · PERIODE{' '}
              {bulan === 'Semua' ? 'TAHUN' : MONTHS.find((m) => m.val === bulan)?.label.toUpperCase()}{' '}
              {tahun === 'Semua' ? 'KESELURUHAN' : tahun}
            </p>
          </div>
        </div>

        {/* Auto-calculated Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {[
            { label: 'Total Surat', val: summary.total },
            { label: 'Surat Masuk', val: summary.masuk },
            { label: 'Surat Keluar', val: summary.keluar },
            { label: 'Selesai', val: summary.selesai },
            { label: 'Dalam Antrean', val: summary.proses },
          ].map((s) => (
            <div key={s.label} className="rounded-lg bg-slate-50 border border-slate-200 p-3">
              <p className="text-[11px] font-medium text-slate-500">{s.label}</p>
              <p className="text-xl font-bold text-navy-900 tabular-nums mt-0.5">{s.val}</p>
            </div>
          ))}
        </div>

        {/* Report Table */}
        {filtered.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            Tidak ada data surat pada periode dan filter yang dipilih.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-300 bg-slate-50 text-[11px] font-semibold text-slate-700 uppercase">
                  <th className="py-2.5 px-3">No</th>
                  <th className="py-2.5 px-3">Jenis</th>
                  <th className="py-2.5 px-3">Nomor Surat</th>
                  <th className="py-2.5 px-3">Tanggal</th>
                  <th className="py-2.5 px-3">Pengirim / Tujuan</th>
                  <th className="py-2.5 px-3">Perihal</th>
                  <th className="py-2.5 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filtered.map((ltr, idx) => (
                  <tr key={ltr.id}>
                    <td className="py-2.5 px-3 tabular-nums text-slate-500">{idx + 1}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {ltr.jenis === 'masuk' ? 'Masuk' : 'Keluar'}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {ltr.nomorSurat}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums whitespace-nowrap text-slate-600">
                      {formatTanggalId(ltr.tanggalSurat)}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 max-w-[180px] truncate">
                      {ltr.jenis === 'masuk' ? ltr.asalSurat : ltr.tujuanSurat}
                    </td>
                    <td className="py-2.5 px-3 text-slate-800">{ltr.perihal}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <StatusIndicator status={ltr.status} compact />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Signature Block */}
        <div className="pt-6 flex justify-end text-xs text-slate-800">
          <div className="w-64">
            <p>Cirebon, {formatTanggalId(new Date().toISOString().slice(0, 10))}</p>
            <p className="mt-0.5">{settings?.jabatanPimpinan || 'Kepala Bagian Tata Usaha'}</p>
            <div className="h-14" />
            <p className="font-bold underline underline-offset-4">
              {settings?.namaPimpinan || 'Dr. H. Ahmad Fauzi, M.Ag.'}
            </p>
            <p className="font-mono text-[11px] text-slate-500 mt-0.5">
              NIP. {settings?.nipPimpinan || '197604122003121002'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
