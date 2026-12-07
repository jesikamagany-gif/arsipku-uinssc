import { useState } from 'react';
import {
  Archive,
  ArrowUpRight,
  BadgeCheck,
  Clock,
  FileInput,
  FileOutput,
  FilePlus2,
  PenTool,
} from 'lucide-react';
import { formatDateTimeId, formatTanggalId } from '../lib/api.ts';
import type { DashboardStats, LetterRecord, PageId, UserPublic } from '../types.ts';
import { StatusIndicator } from './StatusIndicator.tsx';

interface DashboardViewProps {
  user: UserPublic;
  stats: DashboardStats | null;
  loading: boolean;
  onNavigate: (page: PageId) => void;
  onInspectLetter: (letter: LetterRecord) => void;
}

export function DashboardView({
  user,
  stats,
  loading,
  onNavigate,
  onInspectLetter,
}: DashboardViewProps) {
  const [hoveredMonth, setHoveredMonth] = useState<number | null>(null);

  if (loading || !stats) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-28 rounded-xl bg-white border border-slate-200 p-5" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 h-80 rounded-xl bg-white border border-slate-200" />
          <div className="h-80 rounded-xl bg-white border border-slate-200" />
        </div>
      </div>
    );
  }

  const statCards =
    user.role === 'admin'
      ? [
          {
            label: 'Total Surat Masuk',
            value: stats.totalMasuk,
            sub: 'Surat diterima & pengajuan',
            icon: FileInput,
            accent: 'text-sky-700 bg-sky-50 border-sky-200',
            target: 'surat-masuk' as PageId,
          },
          {
            label: 'Total Surat Keluar',
            value: stats.totalKeluar,
            sub: 'Surat resmi diterbitkan',
            icon: FileOutput,
            accent: 'text-navy-800 bg-slate-100 border-slate-200',
            target: 'surat-keluar' as PageId,
          },
          {
            label: 'Total Arsip Surat',
            value: stats.totalArsip,
            sub: 'Seluruh dokumen tersimpan',
            icon: Archive,
            accent: 'text-indigo-700 bg-indigo-50 border-indigo-200',
            target: 'arsip' as PageId,
          },
          {
            label: 'Dalam Proses',
            value: stats.dalamProses,
            sub: 'Sedang disusun petugas',
            icon: Clock,
            accent: 'text-amber-700 bg-amber-50 border-amber-200',
            target: 'monitoring' as PageId,
          },
          {
            label: 'Menunggu Tanda Tangan',
            value: stats.menungguTtd,
            sub: 'Menunggu pengesahan pimpinan',
            icon: PenTool,
            accent: 'text-purple-700 bg-purple-50 border-purple-200',
            target: 'monitoring' as PageId,
          },
          {
            label: 'Surat Selesai',
            value: stats.selesai,
            sub: 'Siap diambil & diarsipkan',
            icon: BadgeCheck,
            accent: 'text-emerald-700 bg-emerald-50 border-emerald-200',
            target: 'arsip' as PageId,
          },
        ]
      : [
          {
            label: 'Total Pengajuan Saya',
            value: stats.totalArsip,
            sub: 'Seluruh surat diajukan',
            icon: Archive,
            accent: 'text-navy-800 bg-sky-50 border-sky-200',
            target: 'monitoring' as PageId,
          },
          {
            label: 'Diterima TU',
            value: stats.diterima,
            sub: 'Tercatat di Tata Usaha',
            icon: FileInput,
            accent: 'text-blue-700 bg-blue-50 border-blue-200',
            target: 'monitoring' as PageId,
          },
          {
            label: 'Dalam Proses',
            value: stats.dalamProses,
            sub: 'Sedang diproses staf TU',
            icon: Clock,
            accent: 'text-amber-700 bg-amber-50 border-amber-200',
            target: 'monitoring' as PageId,
          },
          {
            label: 'Menunggu Tanda Tangan',
            value: stats.menungguTtd,
            sub: 'Tahap pengesahan pejabat',
            icon: PenTool,
            accent: 'text-purple-700 bg-purple-50 border-purple-200',
            target: 'monitoring' as PageId,
          },
          {
            label: 'Surat Selesai',
            value: stats.selesai,
            sub: 'Siap diunduh & dicetak',
            icon: BadgeCheck,
            accent: 'text-emerald-700 bg-emerald-50 border-emerald-200',
            target: 'arsip' as PageId,
          },
          {
            label: 'Perlu Revisi / Ditolak',
            value: stats.ditolak,
            sub: 'Lihat catatan penolakan',
            icon: FileOutput,
            accent: 'text-rose-700 bg-rose-50 border-rose-200',
            target: 'monitoring' as PageId,
          },
        ];

  const activeMonths = stats.monthlyComparison.slice(6, 12); // Jul - Des for crisp visual density, or all 12
  const allMonths = stats.monthlyComparison;
  const maxBarValue = Math.max(
    4,
    ...allMonths.map((m) => Math.max(m.masuk, m.keluar))
  );
  const maxTotalValue = Math.max(
    4,
    ...allMonths.map((m) => m.masuk + m.keluar)
  );

  const statusBreakdown = [
    { label: 'Diterima', count: stats.diterima, bar: 'bg-blue-500' },
    { label: 'Dalam Proses', count: stats.dalamProses, bar: 'bg-amber-500' },
    { label: 'Menunggu Tanda Tangan', count: stats.menungguTtd, bar: 'bg-purple-500' },
    { label: 'Selesai', count: stats.selesai, bar: 'bg-emerald-500' },
    { label: 'Ditolak', count: stats.ditolak, bar: 'bg-rose-500' },
  ];

  // Build SVG polyline points for monthly total trend
  const chartW = 540;
  const chartH = 140;
  const padX = 24;
  const padY = 18;
  const points = allMonths.map((m, idx) => {
    const x = padX + (idx / Math.max(1, allMonths.length - 1)) * (chartW - padX * 2);
    const total = m.masuk + m.keluar;
    const y = chartH - padY - (total / maxTotalValue) * (chartH - padY * 2);
    return { x, y, total, month: m.month };
  });
  const linePath = points.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1].x} ${chartH - padY} L ${points[0].x} ${chartH - padY} Z`;

  return (
    <div className="space-y-6">
      {/* Welcome Banner with Navy-Baby Blue Gradient Accent */}
      <div className="rounded-xl bg-navy-baby-gradient text-white p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-sky-200">
            Selamat datang kembali, {user.nama} ·{' '}
            {user.role === 'admin' ? user.jabatan : `Mahasiswa (${user.nim || '-'})`}
          </p>
          <h2 className="text-xl md:text-2xl font-bold mt-1 tracking-tight">
            {user.role === 'admin'
              ? 'Ringkasan Administrasi Surat & Arsip Digital'
              : 'Layanan Pengajuan & Pemantauan Surat Mahasiswa'}
          </h2>
          <p className="text-xs md:text-sm text-sky-100/85 mt-1">
            {stats.belumSelesai > 0
              ? `Terdapat ${stats.belumSelesai} surat aktif yang sedang dalam antrean penyelesaian.`
              : 'Seluruh berkas surat yang masuk telah selesai diproses.'}
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {user.role === 'admin' ? (
            <>
              <button
                type="button"
                onClick={() => onNavigate('surat-masuk')}
                className="px-4 py-2.5 text-xs font-semibold text-navy-900 bg-sky-200 hover:bg-sky-100 rounded-lg transition-colors whitespace-nowrap"
              >
                + Catat Surat Masuk
              </button>
              <button
                type="button"
                onClick={() => onNavigate('surat-keluar')}
                className="px-4 py-2.5 text-xs font-semibold text-white bg-white/15 hover:bg-white/25 border border-white/20 rounded-lg transition-colors whitespace-nowrap"
              >
                + Buat Surat Keluar
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('ajukan-surat')}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-navy-900 bg-sky-200 hover:bg-sky-100 rounded-lg transition-colors whitespace-nowrap"
            >
              <FilePlus2 className="w-4 h-4" />
              Ajukan Surat Baru
            </button>
          )}
        </div>
      </div>

      {/* 6 Statistic Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => onNavigate(card.target)}
              className="text-left rounded-xl bg-white border border-slate-200 p-4 hover:border-sky-300 transition-colors group"
            >
              <div className="flex items-center justify-between gap-2">
                <div
                  className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${card.accent}`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <ArrowUpRight className="w-4 h-4 text-slate-300 group-hover:text-sky-600 transition-colors" />
              </div>
              <p className="mt-3 text-2xl font-bold text-slate-900 tabular-nums">{card.value}</p>
              <p className="text-xs font-semibold text-slate-700 mt-0.5 truncate">{card.label}</p>
              <p className="text-[11px] text-slate-400 mt-0.5 truncate">{card.sub}</p>
            </button>
          );
        })}
      </div>

      {/* Charts Row: Comparison Bar Chart + Status Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Perbandingan Surat Masuk & Surat Keluar */}
        <div className="lg:col-span-2 rounded-xl bg-white border border-slate-200 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Grafik Perbandingan Surat Masuk & Keluar (2026)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Distribusi bulanan berdasarkan tanggal surat tercatat
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-sky-400 inline-block" />
                Surat Masuk
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-navy-900 inline-block" />
                Surat Keluar
              </span>
            </div>
          </div>

          <div className="h-56 flex items-end gap-2 sm:gap-3 pt-6 pb-2 border-b border-slate-100">
            {allMonths.map((item, idx) => {
              const masukPct = Math.round((item.masuk / maxBarValue) * 100);
              const keluarPct = Math.round((item.keluar / maxBarValue) * 100);
              const isHovered = hoveredMonth === idx;
              return (
                <div
                  key={item.month}
                  onMouseEnter={() => setHoveredMonth(idx)}
                  onMouseLeave={() => setHoveredMonth(null)}
                  className="relative flex-1 h-full flex flex-col justify-end items-center group"
                >
                  {isHovered && (
                    <div className="absolute -top-8 z-10 px-2 py-1 rounded-md bg-navy-900 text-white text-[11px] font-mono whitespace-nowrap shadow-md">
                      {item.month}: {item.masuk}M / {item.keluar}K
                    </div>
                  )}
                  <div className="w-full flex items-end justify-center gap-1 h-40">
                    <div
                      style={{ height: `${Math.max(item.masuk > 0 ? 10 : 3, masukPct)}%` }}
                      className={`w-2.5 sm:w-3.5 rounded-t-sm transition-all ${
                        item.masuk > 0 ? 'bg-sky-400 group-hover:bg-sky-500' : 'bg-slate-100'
                      }`}
                    />
                    <div
                      style={{ height: `${Math.max(item.keluar > 0 ? 10 : 3, keluarPct)}%` }}
                      className={`w-2.5 sm:w-3.5 rounded-t-sm transition-all ${
                        item.keluar > 0 ? 'bg-navy-900 group-hover:bg-navy-700' : 'bg-slate-100'
                      }`}
                    />
                  </div>
                  <span className="mt-2 text-[11px] text-slate-500 font-medium">{item.month}</span>
                </div>
              );
            })}
          </div>

          {/* Monthly Volume Trend Line Chart */}
          <div className="mt-5">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-semibold text-slate-700">
                Tren Total Volume Surat per Bulan
              </p>
              <span className="text-xs text-slate-400 tabular-nums">
                Total tahun ini: {stats.totalArsip} berkas · Periode {activeMonths[0]?.month}–Des puncak aktivitas
              </span>
            </div>
            <div className="w-full overflow-hidden">
              <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-32">
                <defs>
                  <linearGradient id="babyArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                <path d={areaPath} fill="url(#babyArea)" />
                <path d={linePath} fill="none" stroke="#0B1F3A" strokeWidth="2.2" strokeLinecap="round" />
                {points.map((pt) => (
                  <g key={pt.month}>
                    <circle cx={pt.x} cy={pt.y} r="3.5" fill="#FFFFFF" stroke="#0EA5E9" strokeWidth="2" />
                    {pt.total > 0 && (
                      <text
                        x={pt.x}
                        y={pt.y - 8}
                        textAnchor="middle"
                        className="fill-slate-600 text-[10px] font-mono"
                      >
                        {pt.total}
                      </text>
                    )}
                  </g>
                ))}
              </svg>
            </div>
          </div>
        </div>

        {/* Ringkasan Status Pengerjaan */}
        <div className="rounded-xl bg-white border border-slate-200 p-6 flex flex-col justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Ringkasan Status Pengerjaan</h3>
            <p className="text-xs text-slate-500 mt-0.5 mb-5">
              Progres penyelesaian seluruh dokumen aktif
            </p>

            <div className="space-y-4">
              {statusBreakdown.map((item) => {
                const pct =
                  stats.totalArsip > 0 ? Math.round((item.count / stats.totalArsip) * 100) : 0;
                return (
                  <div key={item.label}>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-medium text-slate-700">{item.label}</span>
                      <span className="font-mono text-slate-600 tabular-nums">
                        {item.count} ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${item.bar} transition-all`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-slate-500">Belum selesai diproses</span>
            <button
              type="button"
              onClick={() => onNavigate('monitoring')}
              className="font-semibold text-sky-700 hover:text-navy-900 transition-colors tabular-nums"
            >
              Pantau {stats.belumSelesai} surat →
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Row: 5 Recent Letters + User Activity Log */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-xl bg-white border border-slate-200 overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Lima Surat Terbaru</h3>
              <p className="text-xs text-slate-500">Klik baris surat untuk memantau garis waktu proses</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('monitoring')}
              className="text-xs font-semibold text-sky-700 hover:text-navy-900 whitespace-nowrap"
            >
              Lihat Semua →
            </button>
          </div>

          {stats.recentLetters.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Belum ada surat tercatat.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    <th className="py-3 px-4">Nomor & Jenis</th>
                    <th className="py-3 px-4">Perihal</th>
                    <th className="py-3 px-4">Tanggal</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {stats.recentLetters.map((ltr) => (
                    <tr
                      key={ltr.id}
                      onClick={() => onInspectLetter(ltr)}
                      className="hover:bg-sky-50/40 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 align-top">
                        <div className="font-mono text-xs font-semibold text-slate-900">
                          {ltr.nomorSurat}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {ltr.jenis === 'masuk'
                            ? ltr.isStudentRequest
                              ? 'Pengajuan Mahasiswa'
                              : 'Surat Masuk'
                            : 'Surat Keluar'}{' '}
                          · {ltr.kategori}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top">
                        <div className="font-medium text-slate-800 line-clamp-1">{ltr.perihal}</div>
                        <div className="text-xs text-slate-500 truncate max-w-xs">
                          {ltr.asalSurat || ltr.tujuanSurat}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatTanggalId(ltr.tanggalSurat)}
                      </td>
                      <td className="py-3 px-4 align-top">
                        <StatusIndicator status={ltr.status} compact />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100">
            <h3 className="text-base font-semibold text-slate-900">Aktivitas Terakhir</h3>
            <p className="text-xs text-slate-500">Log aktivitas terbaru di sistem</p>
          </div>
          {stats.recentActivities.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">Belum ada aktivitas tercatat.</div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
              {stats.recentActivities.map((act) => (
                <div key={act.id} className="px-6 py-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800">{act.userName}</span>
                    <span className="text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                      {formatDateTimeId(act.timestamp)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5">{act.action}</p>
                  <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">{act.target}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
