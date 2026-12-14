import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { NextFunction, Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import type {
  ActivityItem,
  AttachmentFile,
  DashboardStats,
  InstitutionSettings,
  LetterNumberRecord,
  LetterRecord,
  LetterStatus,
  NotificationItem,
  StatusLogItem,
  UserPublic,
  UserRole,
} from './src/types.ts';

dotenv.config();

interface StoredUser extends UserPublic {
  passwordHash: string;
}

interface DatabaseSchema {
  users: StoredUser[];
  letters: LetterRecord[];
  letterNumbers: LetterNumberRecord[];
  settings: InstitutionSettings;
  activities: ActivityItem[];
  notifications: NotificationItem[];
}

const PORT = 3000;
const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const DB_FILE = path.resolve(DATA_DIR, 'arsipku-db.json');

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const ROMAN_MONTHS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const MONTH_NAMES_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const VALID_STATUSES: LetterStatus[] = [
  'Diterima',
  'Dalam Proses',
  'Menunggu Tanda Tangan',
  'Selesai',
  'Ditolak',
];

function ensureDirectories() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

function signToken(payload: { userId: string; role: UserRole; exp: number }): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token: string): { userId: string; role: UserRole; exp: number } | null {
  try {
    const [data, sig] = token.split('.');
    if (!data || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (!parsed.userId || !parsed.role || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function toPublicUser(user: StoredUser): UserPublic {
  const { passwordHash: _ph, ...rest } = user;
  return rest;
}

function createSamplePdfBuffer(title: string, nomor: string, contentLine: string): Buffer {
  const sanitizePdfText = (s: string) =>
    s.replace(/[^\x20-\x7E]/g, ' ').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const line1 = sanitizePdfText('UNIVERSITAS ISLAM NEGERI SIBER SYEKH NURJATI CIREBON');
  const line2 = sanitizePdfText('SISTEM INFORMASI SURAT MENYURAT & ARSIP DIGITAL (ARSIPKU)');
  const line3 = sanitizePdfText(`Nomor: ${nomor}`);
  const line4 = sanitizePdfText(`Perihal: ${title}`);
  const line5 = sanitizePdfText(contentLine);

  const streamContent = [
    'BT',
    '/F1 12 Tf',
    '50 760 Td',
    `(${line1}) Tj`,
    '0 -18 Td',
    '/F1 10 Tf',
    `(${line2}) Tj`,
    '0 -28 Td',
    '/F1 11 Tf',
    `(${line3}) Tj`,
    '0 -18 Td',
    `(${line4}) Tj`,
    '0 -24 Td',
    '/F1 10 Tf',
    `(${line5}) Tj`,
    'ET',
  ].join('\n');

  const objects: string[] = [];
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
  objects.push(
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n'
  );
  objects.push(
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`
  );
  objects.push('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

function seedSamplePdf(fileName: string, title: string, nomor: string, contentLine: string): AttachmentFile {
  const storedName = `${fileName}.pdf`;
  const filePath = path.resolve(UPLOADS_DIR, storedName);
  const buf = createSamplePdfBuffer(title, nomor, contentLine);
  fs.writeFileSync(filePath, buf);
  return {
    id: crypto.randomUUID(),
    originalName: storedName,
    storedName,
    mimeType: 'application/pdf',
    size: buf.length,
    uploadedAt: '2026-12-01T08:30:00.000Z',
    uploadedBy: 'Tata Usaha UIN Siber',
  };
}

function createInitialDatabase(): DatabaseSchema {
  ensureDirectories();

  const defaultSettings: InstitutionSettings = {
    namaLembaga: 'Universitas Islam Negeri Siber Syekh Nurjati Cirebon',
    singkatanLembaga: 'UIN Siber Syekh Nurjati Cirebon',
    alamatLembaga: 'Jl. Perjuangan, Sunyaragi, Kec. Kesambi, Kota Cirebon, Jawa Barat 45132',
    telepon: '(0231) 481264',
    emailLembaga: 'tu@uinsiber.ac.id',
    website: 'https://uinsiber.ac.id',
    logoDataUrl: '',
    kodeLembaga: 'UINSIBER',
    kodeBagian: 'ADM',
    kodeBagianList: ['ADM', 'AKD', 'KMH', 'KEU', 'UMM'],
    formatNomorSurat: '{NOMOR}/{LEMBAGA}/{BAGIAN}/{ROMAWI}/{TAHUN}',
    digitNomorUrut: 3,
    resetTahunan: true,
    namaPimpinan: 'Dr. H. Ahmad Fauzi, M.Ag.',
    jabatanPimpinan: 'Kepala Bagian Tata Usaha & Administrasi Umum',
    nipPimpinan: '197604122003121002',
  };

  const users: StoredUser[] = [];
  const envAdminPass = process.env.ADMIN_INITIAL_PASSWORD;
  if (envAdminPass && envAdminPass.trim().length >= 4) {
    users.push({
      id: 'usr-admin-1',
      nama: 'Staf Tata Usaha Pusat',
      email: 'admin@uinsiber.ac.id',
      role: 'admin',
      jabatan: 'Admin Tata Usaha',
      aktif: true,
      createdAt: '2026-08-01T08:00:00.000Z',
      passwordHash: hashPassword(envAdminPass.trim()),
    });
  }

  const pdf1 = seedSamplePdf(
    'undangan-rakor-kemenag',
    'Undangan Rapat Koordinasi PTKIN Wilayah Jawa Barat',
    'B-1420/DJ.I/PP.00.9/11/2026',
    'Undangan resmi dari Direktorat Jenderal Pendidikan Islam Kemenag RI.'
  );
  const pdf2 = seedSamplePdf(
    'izin-penelitian-mahasiswa',
    'Permohonan Surat Izin Penelitian Skripsi',
    'AGD/2026/004',
    'Pengajuan surat izin observasi penelitian mahasiswa PAI semester VII.'
  );
  const pdf3 = seedSamplePdf(
    'surat-tugas-akreditasi',
    'Surat Tugas Tim Pendamping Akreditasi Prodi PJJ',
    '003/UINSIBER/ADM/XII/2026',
    'Penugasan dosen dan tenaga kependidikan untuk audit mutu internal.'
  );
  const pdf4 = seedSamplePdf(
    'surat-keterangan-aktif',
    'Surat Keterangan Aktif Kuliah Mahasiswa',
    '005/UINSIBER/AKD/XII/2026',
    'Dokumen resmi diterbitkan oleh Bagian Akademik & TU UIN Siber.'
  );

  const letters: LetterRecord[] = [
    {
      id: 'ltr-in-1',
      jenis: 'masuk',
      nomorAgenda: 'AGD/2026/001',
      nomorSurat: 'B-1420/DJ.I/PP.00.9/10/2026',
      tanggalSurat: '2026-10-12',
      tanggalDiterima: '2026-10-14',
      asalSurat: 'Direktorat Jenderal Pendidikan Islam Kemenag RI',
      perihal: 'Undangan Rapat Koordinasi Transformasi Digital PTKIN',
      kategori: 'Undangan Resmi',
      keterangan: 'Disposisi ke Wakil Rektor I dan Kepala Pusat Teknologi Informasi.',
      status: 'Selesai',
      file: pdf1,
      statusHistory: [
        {
          id: 'st-1',
          status: 'Diterima',
          note: 'Surat diterima melalui loket persuratan pusat.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-10-14T08:45:00.000Z',
        },
        {
          id: 'st-2',
          status: 'Dalam Proses',
          note: 'Diteruskan untuk disposisi pimpinan.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-10-14T10:15:00.000Z',
        },
        {
          id: 'st-3',
          status: 'Menunggu Tanda Tangan',
          note: 'Lembar disposisi menunggu paraf Kepala Bagian TU.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-10-15T09:00:00.000Z',
        },
        {
          id: 'st-4',
          status: 'Selesai',
          note: 'Disposisi selesai dan diarsipkan.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-10-15T14:20:00.000Z',
        },
      ],
      createdAt: '2026-10-14T08:45:00.000Z',
      updatedAt: '2026-10-15T14:20:00.000Z',
    },
    {
      id: 'ltr-in-2',
      jenis: 'masuk',
      nomorAgenda: 'AGD/2026/002',
      nomorSurat: '089/LLDIKTI-IV/KL/XI/2026',
      tanggalSurat: '2026-11-05',
      tanggalDiterima: '2026-11-06',
      asalSurat: 'LLDIKTI Wilayah IV Jawa Barat & Banten',
      perihal: 'Sosialisasi Pelaporan PDDikti Semester Ganjil 2026/2027',
      kategori: 'Edaran',
      keterangan: 'Perlu tindak lanjut oleh operator akademik fakultas.',
      status: 'Selesai',
      file: null,
      statusHistory: [
        {
          id: 'st-5',
          status: 'Diterima',
          note: 'Surat masuk tercatat di buku agenda.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-11-06T09:10:00.000Z',
        },
        {
          id: 'st-6',
          status: 'Selesai',
          note: 'Telah diteruskan ke Bagian Akademik.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-11-07T11:30:00.000Z',
        },
      ],
      createdAt: '2026-11-06T09:10:00.000Z',
      updatedAt: '2026-11-07T11:30:00.000Z',
    },
    {
      id: 'ltr-in-3',
      jenis: 'masuk',
      isStudentRequest: true,
      submittedByName: 'Nadia Putri Rahmawati',
      nim: '2308102015',
      prodi: 'PJJ Pendidikan Agama Islam',
      fakultas: 'FITK',
      nomorAgenda: 'AGD/2026/003',
      nomorSurat: 'REQ-MHS/2026/003',
      tanggalSurat: '2026-12-02',
      tanggalDiterima: '2026-12-02',
      asalSurat: 'Nadia Putri Rahmawati (NIM: 2308102015)',
      tujuanSurat: 'MAN 1 Kota Cirebon',
      perihal: 'Pengajuan Surat Izin Observasi & Penelitian Skripsi',
      kategori: 'Surat Izin Penelitian',
      keterangan: 'Untuk pengambilan data penelitian skripsi bulan Desember 2026.',
      status: 'Menunggu Tanda Tangan',
      file: pdf2,
      statusHistory: [
        {
          id: 'st-7',
          status: 'Diterima',
          note: 'Pengajuan surat mahasiswa diterima sistem.',
          updatedBy: 'Nadia Putri Rahmawati',
          updatedByRole: 'mahasiswa',
          timestamp: '2026-12-02T10:00:00.000Z',
        },
        {
          id: 'st-8',
          status: 'Dalam Proses',
          note: 'Berkas diverifikasi dan draf surat izin penelitian sedang disusun.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-12-03T09:30:00.000Z',
        },
        {
          id: 'st-9',
          status: 'Menunggu Tanda Tangan',
          note: 'Draf surat telah selesai dan diajukan ke Dekanat/Kabag TU untuk tanda tangan.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-12-04T13:15:00.000Z',
        },
      ],
      createdAt: '2026-12-02T10:00:00.000Z',
      updatedAt: '2026-12-04T13:15:00.000Z',
    },
    {
      id: 'ltr-in-4',
      jenis: 'masuk',
      isStudentRequest: true,
      submittedByName: 'Muhammad Rizky Pratama',
      nim: '2408104088',
      prodi: 'Informatika Siber',
      fakultas: 'FST',
      nomorAgenda: 'AGD/2026/004',
      nomorSurat: 'REQ-MHS/2026/004',
      tanggalSurat: '2026-12-04',
      tanggalDiterima: '2026-12-04',
      asalSurat: 'Muhammad Rizky Pratama (NIM: 2408104088)',
      tujuanSurat: 'Diskominfo Kota Cirebon',
      perihal: 'Pengajuan Surat Pengantar Magang / Praktik Kerja Lapangan',
      kategori: 'Surat Pengantar Magang',
      keterangan: 'Pelaksanaan magang mahasiswa semester V periode Januari - Maret 2027.',
      status: 'Dalam Proses',
      file: null,
      statusHistory: [
        {
          id: 'st-10',
          status: 'Diterima',
          note: 'Permohonan pengantar magang diterima TU.',
          updatedBy: 'Muhammad Rizky Pratama',
          updatedByRole: 'mahasiswa',
          timestamp: '2026-12-04T14:20:00.000Z',
        },
        {
          id: 'st-11',
          status: 'Dalam Proses',
          note: 'Sedang diproses pembuatan surat pengantar ke instansi tujuan.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-12-05T09:05:00.000Z',
        },
      ],
      createdAt: '2026-12-04T14:20:00.000Z',
      updatedAt: '2026-12-05T09:05:00.000Z',
    },
    {
      id: 'ltr-in-5',
      jenis: 'masuk',
      isStudentRequest: true,
      submittedByName: 'Siti Aminah',
      nim: '2308103021',
      prodi: 'Hukum Ekonomi Syariah',
      fakultas: 'Fasya',
      nomorAgenda: 'AGD/2026/005',
      nomorSurat: 'REQ-MHS/2026/005',
      tanggalSurat: '2026-11-28',
      tanggalDiterima: '2026-11-28',
      asalSurat: 'Siti Aminah (NIM: 2308103021)',
      tujuanSurat: 'Kantor Beasiswa Bank Indonesia',
      perihal: 'Permohonan Surat Rekomendasi Beasiswa GenBI 2026',
      kategori: 'Surat Rekomendasi',
      keterangan: 'Lampiran transkrip nilai sementara belum terunggah pada pengajuan awal.',
      status: 'Ditolak',
      alasanPenolakan: 'Lampiran KRS semester berjalan dan transkrip nilai IPK belum dilampirkan. Silakan ajukan ulang dengan melampirkan berkas PDF lengkap.',
      file: null,
      statusHistory: [
        {
          id: 'st-12',
          status: 'Diterima',
          note: 'Pengajuan surat rekomendasi diterima.',
          updatedBy: 'Siti Aminah',
          updatedByRole: 'mahasiswa',
          timestamp: '2026-11-28T11:00:00.000Z',
        },
        {
          id: 'st-13',
          status: 'Ditolak',
          note: 'Ditolak: Lampiran KRS semester berjalan dan transkrip nilai IPK belum dilampirkan.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-11-29T10:30:00.000Z',
        },
      ],
      createdAt: '2026-11-28T11:00:00.000Z',
      updatedAt: '2026-11-29T10:30:00.000Z',
    },
    {
      id: 'ltr-in-6',
      jenis: 'masuk',
      nomorAgenda: 'AGD/2026/006',
      nomorSurat: '421.4/112/DISDIK/XII/2026',
      tanggalSurat: '2026-12-05',
      tanggalDiterima: '2026-12-06',
      asalSurat: 'Dinas Pendidikan Provinsi Jawa Barat',
      perihal: 'Permintaan Kerja Sama Program PPL Terpadu 2027',
      kategori: 'Kerja Sama',
      keterangan: 'Mohon penjadwalan audiensi dengan Dekanat FITK.',
      status: 'Diterima',
      file: null,
      statusHistory: [
        {
          id: 'st-14',
          status: 'Diterima',
          note: 'Surat diterima oleh bagian Tata Usaha hari ini.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-12-06T08:15:00.000Z',
        },
      ],
      createdAt: '2026-12-06T08:15:00.000Z',
      updatedAt: '2026-12-06T08:15:00.000Z',
    },
    {
      id: 'ltr-out-1',
      jenis: 'keluar',
      nomorSurat: '001/UINSIBER/ADM/X/2026',
      tanggalSurat: '2026-10-18',
      tujuanSurat: 'Kepala Biro AUAK UIN Siber Syekh Nurjati Cirebon',
      namaPenerima: 'Kepala Biro AUAK',
      penanggungJawab: 'Dr. H. Ahmad Fauzi, M.Ag.',
      perihal: 'Laporan Rekapitulasi Kehadiran Tenaga Kependidikan Oktober 2026',
      kategori: 'Laporan Internal',
      keterangan: 'Laporan bulanan kepegawaian.',
      status: 'Selesai',
      file: null,
      statusHistory: [
        {
          id: 'st-o1',
          status: 'Dalam Proses',
          note: 'Draf surat disusun oleh staf TU.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-10-17T10:00:00.000Z',
        },
        {
          id: 'st-o2',
          status: 'Selesai',
          note: 'Ditandatangani dan dikirim.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-10-18T15:00:00.000Z',
        },
      ],
      createdAt: '2026-10-17T10:00:00.000Z',
      updatedAt: '2026-10-18T15:00:00.000Z',
    },
    {
      id: 'ltr-out-2',
      jenis: 'keluar',
      nomorSurat: '002/UINSIBER/AKD/XI/2026',
      tanggalSurat: '2026-11-12',
      tujuanSurat: 'Seluruh Ketua Program Studi',
      namaPenerima: 'Ketua Program Studi S1 & PJJ',
      penanggungJawab: 'Wakil Rektor I Bidang Akademik',
      perihal: 'Edaran Jadwal Ujian Akhir Semester Ganjil Tahun Akademik 2026/2027',
      kategori: 'Surat Edaran',
      keterangan: 'Distribusi resmi melalui portal akademik dan persuratan.',
      status: 'Selesai',
      file: null,
      statusHistory: [
        {
          id: 'st-o3',
          status: 'Dalam Proses',
          note: 'Penyusunan edaran jadwal UAS.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-11-11T09:00:00.000Z',
        },
        {
          id: 'st-o4',
          status: 'Selesai',
          note: 'Disahkan dan didistribusikan ke seluruh prodi.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-11-12T14:00:00.000Z',
        },
      ],
      createdAt: '2026-11-11T09:00:00.000Z',
      updatedAt: '2026-11-12T14:00:00.000Z',
    },
    {
      id: 'ltr-out-3',
      jenis: 'keluar',
      nomorSurat: '003/UINSIBER/ADM/XII/2026',
      tanggalSurat: '2026-12-01',
      tujuanSurat: 'Tim Penjaminan Mutu Internal',
      namaPenerima: 'Ketua LPM UIN Siber Syekh Nurjati Cirebon',
      penanggungJawab: 'Dr. H. Ahmad Fauzi, M.Ag.',
      perihal: 'Surat Tugas Tim Pendamping Akreditasi Program Studi PJJ',
      kategori: 'Surat Tugas',
      keterangan: 'Berlaku tanggal 1 s.d. 20 Desember 2026.',
      status: 'Selesai',
      file: pdf3,
      statusHistory: [
        {
          id: 'st-o5',
          status: 'Diterima',
          note: 'Permohonan penerbitan surat tugas dicatat.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-12-01T08:00:00.000Z',
        },
        {
          id: 'st-o6',
          status: 'Dalam Proses',
          note: 'Draf surat tugas selesai disusun.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-12-01T10:30:00.000Z',
        },
        {
          id: 'st-o7',
          status: 'Menunggu Tanda Tangan',
          note: 'Menunggu tanda tangan Kepala Bagian TU.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-12-01T13:00:00.000Z',
        },
        {
          id: 'st-o8',
          status: 'Selesai',
          note: 'Surat tugas telah ditandatangani dan diarsipkan.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-12-01T15:45:00.000Z',
        },
      ],
      createdAt: '2026-12-01T08:00:00.000Z',
      updatedAt: '2026-12-01T15:45:00.000Z',
    },
    {
      id: 'ltr-out-4',
      jenis: 'keluar',
      nomorSurat: '004/UINSIBER/KMH/XII/2026',
      tanggalSurat: '2026-12-04',
      tujuanSurat: 'Pusat Layanan Pembiayaan Pendidikan Kemendikbudristek',
      namaPenerima: 'Koordinator Beasiswa KIP-Kuliah',
      penanggungJawab: 'Bagian Kemahasiswaan & Alumni',
      perihal: 'Pengantar Usulan Pencairan Beasiswa KIP-Kuliah Tahap II',
      kategori: 'Surat Pengantar',
      keterangan: 'Menunggu tanda tangan Wakil Rektor III.',
      status: 'Menunggu Tanda Tangan',
      file: null,
      statusHistory: [
        {
          id: 'st-o9',
          status: 'Dalam Proses',
          note: 'Verifikasi daftar penerima KIP-Kuliah.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-12-04T09:00:00.000Z',
        },
        {
          id: 'st-o10',
          status: 'Menunggu Tanda Tangan',
          note: 'Dokumen telah naik ke meja Wakil Rektor III.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-12-05T11:20:00.000Z',
        },
      ],
      createdAt: '2026-12-04T09:00:00.000Z',
      updatedAt: '2026-12-05T11:20:00.000Z',
    },
    {
      id: 'ltr-out-5',
      jenis: 'keluar',
      nomorSurat: '005/UINSIBER/ADM/XII/2026',
      tanggalSurat: '2026-12-05',
      tujuanSurat: 'Orang Tua / Wali Mahasiswa Penerima Beasiswa',
      namaPenerima: 'Fajar Hidayatullah (NIM: 2408101009)',
      penanggungJawab: 'Dr. H. Ahmad Fauzi, M.Ag.',
      perihal: 'Surat Keterangan Aktif Kuliah Semester Ganjil 2026/2027',
      kategori: 'Surat Keterangan',
      keterangan: 'Untuk keperluan administrasi tunjangan instansi orang tua.',
      status: 'Selesai',
      file: pdf4,
      statusHistory: [
        {
          id: 'st-o11',
          status: 'Diterima',
          note: 'Permohonan keterangan aktif diterima.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-12-05T08:30:00.000Z',
        },
        {
          id: 'st-o12',
          status: 'Selesai',
          note: 'Surat selesai dicetak dan ditandatangani.',
          updatedBy: 'Staf Tata Usaha',
          updatedByRole: 'admin',
          timestamp: '2026-12-05T16:10:00.000Z',
        },
      ],
      createdAt: '2026-12-05T08:30:00.000Z',
      updatedAt: '2026-12-05T16:10:00.000Z',
    },
  ];

  const letterNumbers: LetterNumberRecord[] = [
    {
      id: 'num-1',
      nomorSurat: '001/UINSIBER/ADM/X/2026',
      nomorUrut: 1,
      kodeLembaga: 'UINSIBER',
      kodeBagian: 'ADM',
      bulanRomawi: 'X',
      tahun: 2026,
      letterId: 'ltr-out-1',
      perihal: 'Laporan Rekapitulasi Kehadiran Tenaga Kependidikan Oktober 2026',
      createdBy: 'Staf Tata Usaha',
      createdAt: '2026-10-18T10:00:00.000Z',
    },
    {
      id: 'num-2',
      nomorSurat: '002/UINSIBER/AKD/XI/2026',
      nomorUrut: 2,
      kodeLembaga: 'UINSIBER',
      kodeBagian: 'AKD',
      bulanRomawi: 'XI',
      tahun: 2026,
      letterId: 'ltr-out-2',
      perihal: 'Edaran Jadwal Ujian Akhir Semester Ganjil Tahun Akademik 2026/2027',
      createdBy: 'Staf Tata Usaha',
      createdAt: '2026-11-12T09:00:00.000Z',
    },
    {
      id: 'num-3',
      nomorSurat: '003/UINSIBER/ADM/XII/2026',
      nomorUrut: 3,
      kodeLembaga: 'UINSIBER',
      kodeBagian: 'ADM',
      bulanRomawi: 'XII',
      tahun: 2026,
      letterId: 'ltr-out-3',
      perihal: 'Surat Tugas Tim Pendamping Akreditasi Program Studi PJJ',
      createdBy: 'Staf Tata Usaha',
      createdAt: '2026-12-01T08:00:00.000Z',
    },
    {
      id: 'num-4',
      nomorSurat: '004/UINSIBER/KMH/XII/2026',
      nomorUrut: 4,
      kodeLembaga: 'UINSIBER',
      kodeBagian: 'KMH',
      bulanRomawi: 'XII',
      tahun: 2026,
      letterId: 'ltr-out-4',
      perihal: 'Pengantar Usulan Pencairan Beasiswa KIP-Kuliah Tahap II',
      createdBy: 'Staf Tata Usaha',
      createdAt: '2026-12-04T09:00:00.000Z',
    },
    {
      id: 'num-5',
      nomorSurat: '005/UINSIBER/ADM/XII/2026',
      nomorUrut: 5,
      kodeLembaga: 'UINSIBER',
      kodeBagian: 'ADM',
      bulanRomawi: 'XII',
      tahun: 2026,
      letterId: 'ltr-out-5',
      perihal: 'Surat Keterangan Aktif Kuliah Semester Ganjil 2026/2027',
      createdBy: 'Staf Tata Usaha',
      createdAt: '2026-12-05T08:30:00.000Z',
    },
  ];

  const activities: ActivityItem[] = [
    {
      id: 'act-1',
      userId: 'usr-admin-1',
      userName: 'Staf Tata Usaha Pusat',
      userRole: 'admin',
      action: 'Mencatat surat masuk baru',
      target: '421.4/112/DISDIK/XII/2026 - Kerja Sama PPL Terpadu',
      timestamp: '2026-12-06T08:15:00.000Z',
    },
    {
      id: 'act-2',
      userId: 'usr-admin-1',
      userName: 'Staf Tata Usaha Pusat',
      userRole: 'admin',
      action: 'Menyelesaikan penerbitan surat keluar',
      target: '005/UINSIBER/ADM/XII/2026',
      timestamp: '2026-12-05T16:10:00.000Z',
    },
    {
      id: 'act-3',
      userId: 'usr-admin-1',
      userName: 'Staf Tata Usaha Pusat',
      userRole: 'admin',
      action: 'Memperbarui status ke Menunggu Tanda Tangan',
      target: '004/UINSIBER/KMH/XII/2026',
      timestamp: '2026-12-05T11:20:00.000Z',
    },
    {
      id: 'act-4',
      userId: 'usr-admin-1',
      userName: 'Staf Tata Usaha Pusat',
      userRole: 'admin',
      action: 'Memproses pengajuan surat mahasiswa',
      target: 'REQ-MHS/2026/004 - Muhammad Rizky Pratama',
      timestamp: '2026-12-05T09:05:00.000Z',
    },
  ];

  const notifications: NotificationItem[] = [
    {
      id: 'notif-1',
      title: 'Surat Masuk Baru Dicatat',
      message: 'Surat dari Dinas Pendidikan Provinsi Jawa Barat telah diterima.',
      statusType: 'Diterima',
      letterId: 'ltr-in-6',
      forRole: 'admin',
      readByUserIds: [],
      timestamp: '2026-12-06T08:15:00.000Z',
    },
    {
      id: 'notif-2',
      title: 'Menunggu Tanda Tangan',
      message: 'Surat 004/UINSIBER/KMH/XII/2026 menunggu tanda tangan pimpinan.',
      statusType: 'Menunggu Tanda Tangan',
      letterId: 'ltr-out-4',
      forRole: 'admin',
      readByUserIds: [],
      timestamp: '2026-12-05T11:20:00.000Z',
    },
    {
      id: 'notif-3',
      title: 'Surat Selesai Diterbitkan',
      message: 'Surat Keterangan Aktif Kuliah (005/UINSIBER/ADM/XII/2026) siap diunduh.',
      statusType: 'Selesai',
      letterId: 'ltr-out-5',
      forRole: 'all',
      readByUserIds: [],
      timestamp: '2026-12-05T16:10:00.000Z',
    },
  ];

  return {
    users,
    letters,
    letterNumbers,
    settings: defaultSettings,
    activities,
    notifications,
  };
}

function loadDb(): DatabaseSchema {
  ensureDirectories();
  if (!fs.existsSync(DB_FILE)) {
    const initial = createInitialDatabase();
    saveDb(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as DatabaseSchema;
    // Ensure admin env password is synced if configured and no admin exists
    const envAdminPass = process.env.ADMIN_INITIAL_PASSWORD;
    if (envAdminPass && envAdminPass.trim().length >= 4 && !parsed.users.some((u) => u.role === 'admin')) {
      parsed.users.push({
        id: 'usr-admin-1',
        nama: 'Staf Tata Usaha Pusat',
        email: 'admin@uinsiber.ac.id',
        role: 'admin',
        jabatan: 'Admin Tata Usaha',
        aktif: true,
        createdAt: new Date().toISOString(),
        passwordHash: hashPassword(envAdminPass.trim()),
      });
      saveDb(parsed);
    }
    return parsed;
  } catch {
    const initial = createInitialDatabase();
    saveDb(initial);
    return initial;
  }
}

function saveDb(db: DatabaseSchema): void {
  ensureDirectories();
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_FILE);
}

let db: DatabaseSchema = loadDb();

function generateNextLetterNumber(
  tanggalSurat: string,
  kodeBagianOverride?: string
): {
  nomorSurat: string;
  nomorUrut: number;
  kodeLembaga: string;
  kodeBagian: string;
  bulanRomawi: string;
  tahun: number;
} {
  const dateObj = new Date(tanggalSurat || new Date().toISOString().slice(0, 10));
  const validDate = Number.isNaN(dateObj.getTime()) ? new Date() : dateObj;
  const tahun = validDate.getFullYear();
  const monthIdx = validDate.getMonth();
  const bulanRomawi = ROMAN_MONTHS[monthIdx] || 'XII';

  const kodeLembaga = (db.settings.kodeLembaga || 'UINSIBER').trim().toUpperCase();
  const kodeBagian = (kodeBagianOverride || db.settings.kodeBagian || 'ADM').trim().toUpperCase();
  const digits = Math.max(2, Math.min(5, Number(db.settings.digitNomorUrut) || 3));

  const relevantNumbers = db.settings.resetTahunan
    ? db.letterNumbers.filter((n) => n.tahun === tahun)
    : db.letterNumbers;

  let nextSeq = relevantNumbers.reduce((max, item) => Math.max(max, item.nomorUrut), 0) + 1;

  const formatTemplate = db.settings.formatNomorSurat || '{NOMOR}/{LEMBAGA}/{BAGIAN}/{ROMAWI}/{TAHUN}';
  const buildCandidate = (seq: number) => {
    const padded = String(seq).padStart(digits, '0');
    return formatTemplate
      .replace('{NOMOR}', padded)
      .replace('{LEMBAGA}', kodeLembaga)
      .replace('{BAGIAN}', kodeBagian)
      .replace('{ROMAWI}', bulanRomawi)
      .replace('{TAHUN}', String(tahun));
  };

  let candidate = buildCandidate(nextSeq);
  const existingSet = new Set([
    ...db.letterNumbers.map((n) => n.nomorSurat),
    ...db.letters.map((l) => l.nomorSurat),
  ]);
  while (existingSet.has(candidate)) {
    nextSeq += 1;
    candidate = buildCandidate(nextSeq);
  }

  return {
    nomorSurat: candidate,
    nomorUrut: nextSeq,
    kodeLembaga,
    kodeBagian,
    bulanRomawi,
    tahun,
  };
}

function generateNextAgendaNumber(tahun: number): string {
  const prefix = `AGD/${tahun}/`;
  const existing = db.letters
    .filter((l) => l.nomorAgenda && l.nomorAgenda.startsWith(prefix))
    .map((l) => {
      const part = l.nomorAgenda!.slice(prefix.length);
      return Number.parseInt(part, 10) || 0;
    });
  const next = (existing.length ? Math.max(...existing) : 0) + 1;
  return `${prefix}${String(next).padStart(3, '0')}`;
}

function addActivity(user: StoredUser, action: string, target: string) {
  db.activities.unshift({
    id: crypto.randomUUID(),
    userId: user.id,
    userName: user.nama,
    userRole: user.role,
    action,
    target,
    timestamp: new Date().toISOString(),
  });
  if (db.activities.length > 80) {
    db.activities = db.activities.slice(0, 80);
  }
}

function addNotification(
  title: string,
  message: string,
  statusType: LetterStatus | 'Info',
  forRole: 'admin' | 'mahasiswa' | 'all',
  letterId?: string,
  targetUserId?: string
) {
  db.notifications.unshift({
    id: crypto.randomUUID(),
    title,
    message,
    statusType,
    letterId,
    forRole,
    targetUserId,
    readByUserIds: [],
    timestamp: new Date().toISOString(),
  });
  if (db.notifications.length > 60) {
    db.notifications = db.notifications.slice(0, 60);
  }
}

function saveBase64Upload(
  fileInput: { originalName: string; mimeType: string; base64Data: string } | null | undefined,
  uploadedBy: string
): AttachmentFile | null {
  if (!fileInput || !fileInput.base64Data) return null;

  const allowedMimes = new Set([
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/jpg',
    'image/webp',
  ]);
  const extMap: Record<string, string> = {
    'application/pdf': '.pdf',
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/webp': '.webp',
  };

  if (!allowedMimes.has(fileInput.mimeType)) {
    throw new Error('Format file tidak didukung. Gunakan PDF, PNG, JPG, atau WEBP.');
  }

  const rawBase64 = fileInput.base64Data.includes(',')
    ? fileInput.base64Data.split(',')[1]
    : fileInput.base64Data;
  const buffer = Buffer.from(rawBase64, 'base64');
  if (buffer.length === 0) {
    throw new Error('File unggahan kosong.');
  }
  if (buffer.length > 10 * 1024 * 1024) {
    throw new Error('Ukuran file maksimal 10 MB.');
  }

  const ext = extMap[fileInput.mimeType] || '.pdf';
  const storedName = `${crypto.randomUUID()}${ext}`;
  const targetPath = path.resolve(UPLOADS_DIR, storedName);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Lokasi file tidak valid.');
  }
  fs.writeFileSync(targetPath, buffer);

  const safeOriginal = path.basename(fileInput.originalName || `dokumen${ext}`).replace(/[^\w.\- ()]/g, '_');

  return {
    id: crypto.randomUUID(),
    originalName: safeOriginal,
    storedName,
    mimeType: fileInput.mimeType,
    size: buffer.length,
    uploadedAt: new Date().toISOString(),
    uploadedBy,
  };
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      result[k] = decodeURIComponent(v);
    }
  }
  return result;
}

interface AuthedRequest extends Request {
  currentUser?: StoredUser;
}

function setSessionCookie(req: Request, res: Response, token: string) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `arsipku_session=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${7 * 24 * 60 * 60}`,
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = ['arsipku_session=', 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  let token = '';
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.arsipku_session) {
      token = cookies.arsipku_session;
    }
    // Verify custom header for cookie-authenticated mutations
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const hasCustomHeader = req.headers['x-requested-with'] === 'XMLHttpRequest';
      if (!hasCustomHeader) {
        return res.status(403).json({ error: 'Header keamanan permintaan tidak valid.' });
      }
    }
  }

  if (!token) {
    return res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan masuk kembali.' });
  }

  const payload = verifyToken(token);
  if (!payload) {
    return res.status(401).json({ error: 'Sesi tidak valid atau telah kedaluwarsa.' });
  }

  const user = db.users.find((u) => u.id === payload.userId && u.aktif);
  if (!user) {
    return res.status(401).json({ error: 'Akun tidak ditemukan atau dinonaktifkan.' });
  }

  req.currentUser = user;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.currentUser || req.currentUser.role !== 'admin') {
    return res.status(403).json({ error: 'Akses ditolak. Fitur ini khusus Admin / Staf Tata Usaha.' });
  }
  next();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16mb' }));

  // Auth status (check if first-run admin setup is needed)
  app.get('/api/auth/status', (_req, res) => {
    const hasAdmin = db.users.some((u) => u.role === 'admin');
    res.json({
      needsAdminSetup: !hasAdmin,
      institutionName: db.settings.namaLembaga,
      hasUsers: db.users.length > 0,
    });
  });

  // One-time first-run Admin bootstrap (locked once an admin exists)
  app.post('/api/auth/setup-admin', (req, res) => {
    const hasAdmin = db.users.some((u) => u.role === 'admin');
    if (hasAdmin) {
      return res.status(409).json({ error: 'Akun Admin sudah terdaftar. Silakan masuk menggunakan email dan password.' });
    }
    const { nama, email, password, jabatan } = req.body || {};
    if (!nama || !email || !password || String(password).length < 6) {
      return res.status(400).json({ error: 'Nama, email, dan password (minimal 6 karakter) wajib diisi.' });
    }
    const cleanEmail = String(email).trim().toLowerCase();
    if (!cleanEmail.includes('@')) {
      return res.status(400).json({ error: 'Format email tidak valid.' });
    }
    const adminUser: StoredUser = {
      id: 'usr-admin-1',
      nama: String(nama).trim(),
      email: cleanEmail,
      role: 'admin',
      jabatan: String(jabatan || 'Admin Tata Usaha').trim(),
      aktif: true,
      createdAt: new Date().toISOString(),
      passwordHash: hashPassword(String(password)),
    };
    db.users.push(adminUser);
    addActivity(adminUser, 'Mengaktifkan akun Admin TU pertama', adminUser.email);
    saveDb(db);

    const token = signToken({ userId: adminUser.id, role: adminUser.role, exp: Date.now() + 7 * 86400 * 1000 });
    setSessionCookie(req, res, token);
    res.json({ token, user: toPublicUser(adminUser) });
  });

  // Mahasiswa self-registration
  app.post('/api/auth/register-mahasiswa', (req, res) => {
    const { nama, email, password, nim, prodi, fakultas } = req.body || {};
    if (!nama || !email || !password || !nim || !prodi) {
      return res.status(400).json({ error: 'Nama, NIM, Program Studi, Email, dan Password wajib diisi.' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password minimal 6 karakter.' });
    }
    const cleanEmail = String(email).trim().toLowerCase();
    if (!cleanEmail.includes('@')) {
      return res.status(400).json({ error: 'Format email tidak valid.' });
    }
    if (db.users.some((u) => u.email === cleanEmail)) {
      return res.status(409).json({ error: 'Email sudah terdaftar. Silakan masuk atau gunakan email lain.' });
    }
    const mhsUser: StoredUser = {
      id: `usr-mhs-${crypto.randomUUID().slice(0, 8)}`,
      nama: String(nama).trim(),
      email: cleanEmail,
      role: 'mahasiswa',
      jabatan: 'Mahasiswa',
      nim: String(nim).trim(),
      prodi: String(prodi).trim(),
      fakultas: String(fakultas || 'FITK').trim(),
      aktif: true,
      createdAt: new Date().toISOString(),
      passwordHash: hashPassword(String(password)),
    };
    db.users.push(mhsUser);
    addActivity(mhsUser, 'Mendaftar akun Mahasiswa', `${mhsUser.nama} (${mhsUser.nim})`);
    saveDb(db);

    const token = signToken({ userId: mhsUser.id, role: mhsUser.role, exp: Date.now() + 7 * 86400 * 1000 });
    setSessionCookie(req, res, token);
    res.status(201).json({ token, user: toPublicUser(mhsUser) });
  });

  // Login
  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Email dan password wajib diisi.' });
    }
    const cleanEmail = String(email).trim().toLowerCase();
    const user = db.users.find((u) => u.email === cleanEmail);
    if (!user || !verifyPassword(String(password), user.passwordHash)) {
      return res.status(401).json({ error: 'Email atau password salah.' });
    }
    if (!user.aktif) {
      return res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan oleh Admin.' });
    }
    const token = signToken({ userId: user.id, role: user.role, exp: Date.now() + 7 * 86400 * 1000 });
    setSessionCookie(req, res, token);
    addActivity(user, 'Masuk ke sistem ARSIPKU', user.role === 'admin' ? 'Portal Admin TU' : 'Portal Mahasiswa');
    saveDb(db);
    res.json({ token, user: toPublicUser(user) });
  });

  // Current user session check
  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: toPublicUser(req.currentUser!) });
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Public institution basic info for login screen
  app.get('/api/institution-public', (_req, res) => {
    res.json({
      namaLembaga: db.settings.namaLembaga,
      singkatanLembaga: db.settings.singkatanLembaga,
      alamatLembaga: db.settings.alamatLembaga,
      logoDataUrl: db.settings.logoDataUrl,
    });
  });

  // Dashboard Stats
  app.get('/api/dashboard', requireAuth, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const scopedLetters =
      user.role === 'admin'
        ? db.letters
        : db.letters.filter(
            (l) => l.submittedByUserId === user.id || (user.nim && l.nim === user.nim)
          );

    const totalMasuk = scopedLetters.filter((l) => l.jenis === 'masuk').length;
    const totalKeluar = scopedLetters.filter((l) => l.jenis === 'keluar').length;
    const totalArsip = scopedLetters.length;
    const diterima = scopedLetters.filter((l) => l.status === 'Diterima').length;
    const dalamProses = scopedLetters.filter((l) => l.status === 'Dalam Proses').length;
    const menungguTtd = scopedLetters.filter((l) => l.status === 'Menunggu Tanda Tangan').length;
    const selesai = scopedLetters.filter((l) => l.status === 'Selesai').length;
    const ditolak = scopedLetters.filter((l) => l.status === 'Ditolak').length;
    const belumSelesai = diterima + dalamProses + menungguTtd;

    const currentYear = 2026;
    const monthlyComparison = MONTH_NAMES_ID.map((month, idx) => {
      const mLetters = scopedLetters.filter((l) => {
        const d = new Date(l.tanggalSurat);
        return !Number.isNaN(d.getTime()) && d.getFullYear() === currentYear && d.getMonth() === idx;
      });
      return {
        month,
        monthIndex: idx + 1,
        masuk: mLetters.filter((l) => l.jenis === 'masuk').length,
        keluar: mLetters.filter((l) => l.jenis === 'keluar').length,
      };
    });

    const recentLetters = [...scopedLetters]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 5);

    const recentActivities = (
      user.role === 'admin'
        ? db.activities
        : db.activities.filter((a) => a.userId === user.id)
    ).slice(0, 8);

    const stats: DashboardStats = {
      totalMasuk,
      totalKeluar,
      totalArsip,
      dalamProses,
      menungguTtd,
      selesai,
      ditolak,
      diterima,
      belumSelesai,
      monthlyComparison,
      recentLetters,
      recentActivities,
    };

    res.json(stats);
  });

  // Get letters (scoped by role)
  app.get('/api/letters', requireAuth, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const { jenis, status, kategori, search, tahun, startDate, endDate } = req.query;

    let list =
      user.role === 'admin'
        ? [...db.letters]
        : db.letters.filter(
            (l) => l.submittedByUserId === user.id || (user.nim && l.nim === user.nim)
          );

    if (jenis && (jenis === 'masuk' || jenis === 'keluar')) {
      list = list.filter((l) => l.jenis === jenis);
    }
    if (status && status !== 'Semua') {
      list = list.filter((l) => l.status === status);
    }
    if (kategori && kategori !== 'Semua') {
      list = list.filter((l) => l.kategori === kategori);
    }
    if (tahun && tahun !== 'Semua') {
      list = list.filter((l) => String(new Date(l.tanggalSurat).getFullYear()) === String(tahun));
    }
    if (startDate) {
      list = list.filter((l) => l.tanggalSurat >= String(startDate));
    }
    if (endDate) {
      list = list.filter((l) => l.tanggalSurat <= String(endDate));
    }
    if (search) {
      const q = String(search).trim().toLowerCase();
      list = list.filter(
        (l) =>
          l.nomorSurat.toLowerCase().includes(q) ||
          (l.nomorAgenda || '').toLowerCase().includes(q) ||
          l.perihal.toLowerCase().includes(q) ||
          (l.asalSurat || '').toLowerCase().includes(q) ||
          (l.tujuanSurat || '').toLowerCase().includes(q) ||
          (l.namaPenerima || '').toLowerCase().includes(q) ||
          (l.submittedByName || '').toLowerCase().includes(q) ||
          (l.nim || '').toLowerCase().includes(q) ||
          l.kategori.toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    res.json({ letters: list });
  });

  // Preview next automatic letter number & agenda number
  app.get('/api/numbering/preview', requireAuth, (req: AuthedRequest, res) => {
    const tanggalSurat = String(req.query.tanggalSurat || new Date().toISOString().slice(0, 10));
    const kodeBagian = req.query.kodeBagian ? String(req.query.kodeBagian) : undefined;
    const generated = generateNextLetterNumber(tanggalSurat, kodeBagian);
    const tahun = generated.tahun;
    const nextAgenda = generateNextAgendaNumber(tahun);
    res.json({
      ...generated,
      nextAgenda,
    });
  });

  // Get letter numbering registry (Admin only)
  app.get('/api/numbering', requireAuth, requireAdmin, (_req, res) => {
    const sorted = [...db.letterNumbers].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    res.json({
      numbers: sorted,
      settings: db.settings,
    });
  });

  // Create Surat Masuk (Admin)
  app.post('/api/letters/masuk', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const {
      nomorAgenda,
      nomorSurat,
      tanggalSurat,
      tanggalDiterima,
      asalSurat,
      perihal,
      kategori,
      keterangan,
      fileUpload,
    } = req.body || {};

    if (!nomorSurat || !tanggalSurat || !tanggalDiterima || !asalSurat || !perihal || !kategori) {
      return res.status(400).json({ error: 'Mohon lengkapi seluruh kolom wajib pada formulir surat masuk.' });
    }

    let attachment: AttachmentFile | null = null;
    try {
      attachment = saveBase64Upload(fileUpload, user.nama);
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengunggah file.' });
    }

    const now = new Date().toISOString();
    const year = new Date(tanggalDiterima).getFullYear() || 2026;
    const finalAgenda = String(nomorAgenda || generateNextAgendaNumber(year)).trim();

    const record: LetterRecord = {
      id: `ltr-in-${crypto.randomUUID().slice(0, 8)}`,
      jenis: 'masuk',
      nomorAgenda: finalAgenda,
      nomorSurat: String(nomorSurat).trim(),
      tanggalSurat: String(tanggalSurat),
      tanggalDiterima: String(tanggalDiterima),
      asalSurat: String(asalSurat).trim(),
      perihal: String(perihal).trim(),
      kategori: String(kategori).trim(),
      keterangan: String(keterangan || '').trim(),
      status: 'Diterima',
      file: attachment,
      statusHistory: [
        {
          id: crypto.randomUUID(),
          status: 'Diterima',
          note: 'Surat masuk dicatat oleh bagian Tata Usaha.',
          updatedBy: user.nama,
          updatedByRole: user.role,
          timestamp: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    db.letters.unshift(record);
    addActivity(user, 'Mencatat surat masuk baru', `${record.nomorSurat} - ${record.perihal}`);
    addNotification(
      'Surat Masuk Baru Dicatat',
      `${record.nomorSurat} dari ${record.asalSurat} telah tercatat.`,
      'Diterima',
      'admin',
      record.id
    );
    saveDb(db);
    res.status(201).json({ letter: record });
  });

  // Create Surat Keluar (Admin) with guaranteed non-duplicate auto-numbering
  app.post('/api/letters/keluar', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const {
      tanggalSurat,
      tujuanSurat,
      namaPenerima,
      perihal,
      kategori,
      penanggungJawab,
      keterangan,
      kodeBagian,
      fileUpload,
    } = req.body || {};

    if (!tanggalSurat || !tujuanSurat || !namaPenerima || !perihal || !kategori || !penanggungJawab) {
      return res.status(400).json({ error: 'Mohon lengkapi seluruh kolom wajib pada formulir surat keluar.' });
    }

    let attachment: AttachmentFile | null = null;
    try {
      attachment = saveBase64Upload(fileUpload, user.nama);
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengunggah file.' });
    }

    const generated = generateNextLetterNumber(String(tanggalSurat), kodeBagian ? String(kodeBagian) : undefined);
    const now = new Date().toISOString();
    const recordId = `ltr-out-${crypto.randomUUID().slice(0, 8)}`;

    const record: LetterRecord = {
      id: recordId,
      jenis: 'keluar',
      nomorSurat: generated.nomorSurat,
      tanggalSurat: String(tanggalSurat),
      tujuanSurat: String(tujuanSurat).trim(),
      namaPenerima: String(namaPenerima).trim(),
      penanggungJawab: String(penanggungJawab).trim(),
      perihal: String(perihal).trim(),
      kategori: String(kategori).trim(),
      keterangan: String(keterangan || '').trim(),
      status: 'Dalam Proses',
      file: attachment,
      statusHistory: [
        {
          id: crypto.randomUUID(),
          status: 'Diterima',
          note: `Nomor surat otomatis diterbitkan: ${generated.nomorSurat}`,
          updatedBy: user.nama,
          updatedByRole: user.role,
          timestamp: now,
        },
        {
          id: crypto.randomUUID(),
          status: 'Dalam Proses',
          note: 'Surat keluar sedang disusun oleh petugas Tata Usaha.',
          updatedBy: user.nama,
          updatedByRole: user.role,
          timestamp: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    db.letters.unshift(record);
    db.letterNumbers.unshift({
      id: `num-${crypto.randomUUID().slice(0, 8)}`,
      nomorSurat: generated.nomorSurat,
      nomorUrut: generated.nomorUrut,
      kodeLembaga: generated.kodeLembaga,
      kodeBagian: generated.kodeBagian,
      bulanRomawi: generated.bulanRomawi,
      tahun: generated.tahun,
      letterId: recordId,
      perihal: record.perihal,
      createdBy: user.nama,
      createdAt: now,
    });

    addActivity(user, 'Membuat surat keluar baru', `${record.nomorSurat} - ${record.perihal}`);
    addNotification(
      'Surat Keluar Mulai Diproses',
      `Surat ${record.nomorSurat} (${record.perihal}) telah dibuat dan sedang diproses.`,
      'Dalam Proses',
      'admin',
      record.id
    );
    saveDb(db);
    res.status(201).json({ letter: record });
  });

  // Mahasiswa submits a letter request (Ajukan Surat)
  app.post('/api/letters/request', requireAuth, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const {
      kategori,
      perihal,
      tujuanSurat,
      keterangan,
      nim,
      prodi,
      fakultas,
      fileUpload,
    } = req.body || {};

    if (!kategori || !perihal || !tujuanSurat) {
      return res.status(400).json({ error: 'Kategori, Perihal, dan Tujuan Surat wajib diisi.' });
    }

    let attachment: AttachmentFile | null = null;
    try {
      attachment = saveBase64Upload(fileUpload, user.nama);
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengunggah file.' });
    }

    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const year = new Date().getFullYear();
    const nomorAgenda = generateNextAgendaNumber(year);
    const reqNum = `REQ-MHS/${year}/${nomorAgenda.split('/').pop()}`;
    const mhsNim = String(nim || user.nim || '-').trim();
    const mhsProdi = String(prodi || user.prodi || '-').trim();
    const mhsFakultas = String(fakultas || user.fakultas || 'UIN Siber').trim();

    const record: LetterRecord = {
      id: `ltr-req-${crypto.randomUUID().slice(0, 8)}`,
      jenis: 'masuk',
      isStudentRequest: true,
      submittedByUserId: user.id,
      submittedByName: user.nama,
      nim: mhsNim,
      prodi: mhsProdi,
      fakultas: mhsFakultas,
      nomorAgenda,
      nomorSurat: reqNum,
      tanggalSurat: today,
      tanggalDiterima: today,
      asalSurat: `${user.nama} (NIM: ${mhsNim})`,
      tujuanSurat: String(tujuanSurat).trim(),
      namaPenerima: user.nama,
      perihal: String(perihal).trim(),
      kategori: String(kategori).trim(),
      keterangan: String(keterangan || '').trim(),
      status: 'Diterima',
      file: attachment,
      statusHistory: [
        {
          id: crypto.randomUUID(),
          status: 'Diterima',
          note: `Pengajuan surat dari mahasiswa ${user.nama} (${mhsNim} · ${mhsProdi}) diterima oleh sistem.`,
          updatedBy: user.nama,
          updatedByRole: user.role,
          timestamp: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    db.letters.unshift(record);
    addActivity(user, 'Mengajukan permohonan surat baru', `${record.kategori} - ${record.perihal}`);
    addNotification(
      'Pengajuan Surat Mahasiswa Baru',
      `${user.nama} (${mhsNim}) mengajukan ${record.kategori}: ${record.perihal}.`,
      'Diterima',
      'admin',
      record.id
    );
    addNotification(
      'Pengajuan Surat Berhasil Dikirim',
      `Permohonan "${record.perihal}" telah dicatat dengan nomor ${record.nomorAgenda}.`,
      'Diterima',
      'mahasiswa',
      record.id,
      user.id
    );
    saveDb(db);
    res.status(201).json({ letter: record });
  });

  // Update letter metadata (Admin only; never overwrites issued Surat Keluar nomorSurat unless empty)
  app.put('/api/letters/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const idx = db.letters.findIndex((l) => l.id === req.params.id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Data surat tidak ditemukan.' });
    }
    const existing = db.letters[idx];
    const body = req.body || {};

    let attachment = existing.file ?? null;
    if (body.fileUpload) {
      try {
        attachment = saveBase64Upload(body.fileUpload, user.nama);
      } catch (err: unknown) {
        return res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengunggah file.' });
      }
    }

    if (body.nomorSurat !== undefined) {
      const nextNomor = String(body.nomorSurat).trim();
      if (!nextNomor) {
        return res.status(400).json({ error: 'Nomor surat tidak boleh kosong.' });
      }
      const duplicate = db.letters.some((l) => l.id !== existing.id && l.nomorSurat === nextNomor);
      if (duplicate) {
        return res.status(409).json({ error: `Nomor surat "${nextNomor}" sudah digunakan oleh surat lain.` });
      }
    }

    const updatedNomorSurat =
      body.nomorSurat !== undefined ? String(body.nomorSurat).trim() : existing.nomorSurat;
    const updatedPerihal =
      body.perihal !== undefined ? String(body.perihal).trim() : existing.perihal;

    const updated: LetterRecord = {
      ...existing,
      nomorAgenda: body.nomorAgenda !== undefined ? String(body.nomorAgenda).trim() : existing.nomorAgenda,
      nomorSurat: updatedNomorSurat,
      tanggalSurat: body.tanggalSurat !== undefined ? String(body.tanggalSurat) : existing.tanggalSurat,
      tanggalDiterima:
        body.tanggalDiterima !== undefined ? String(body.tanggalDiterima) : existing.tanggalDiterima,
      asalSurat: body.asalSurat !== undefined ? String(body.asalSurat).trim() : existing.asalSurat,
      tujuanSurat: body.tujuanSurat !== undefined ? String(body.tujuanSurat).trim() : existing.tujuanSurat,
      namaPenerima: body.namaPenerima !== undefined ? String(body.namaPenerima).trim() : existing.namaPenerima,
      penanggungJawab:
        body.penanggungJawab !== undefined ? String(body.penanggungJawab).trim() : existing.penanggungJawab,
      submittedByName:
        body.submittedByName !== undefined ? String(body.submittedByName).trim() : existing.submittedByName,
      nim: body.nim !== undefined ? String(body.nim).trim() : existing.nim,
      prodi: body.prodi !== undefined ? String(body.prodi).trim() : existing.prodi,
      fakultas: body.fakultas !== undefined ? String(body.fakultas).trim() : existing.fakultas,
      perihal: updatedPerihal,
      kategori: body.kategori !== undefined ? String(body.kategori).trim() : existing.kategori,
      keterangan: body.keterangan !== undefined ? String(body.keterangan).trim() : existing.keterangan,
      file: attachment,
      updatedAt: new Date().toISOString(),
    };

    // Sync register nomor surat if linked
    const numRec = db.letterNumbers.find((n) => n.letterId === existing.id);
    if (numRec) {
      numRec.nomorSurat = updatedNomorSurat;
      numRec.perihal = updatedPerihal;
    }

    db.letters[idx] = updated;
    addActivity(user, 'Memperbarui data surat', `${updated.nomorSurat} - ${updated.perihal}`);
    saveDb(db);
    res.json({ letter: updated });
  });

  // Update letter status + history + optional official number issuance (Admin only)
  app.patch('/api/letters/:id/status', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const idx = db.letters.findIndex((l) => l.id === req.params.id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Data surat tidak ditemukan.' });
    }

    const { status, note, alasanPenolakan, terbitkanNomorResmi, kodeBagian, fileUpload } = req.body || {};
    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Status surat tidak valid.' });
    }
    const typedStatus = status as LetterStatus;
    if (typedStatus === 'Ditolak' && !String(alasanPenolakan || note || '').trim()) {
      return res.status(400).json({ error: 'Alasan penolakan wajib diisi ketika status diubah ke Ditolak.' });
    }

    const existing = db.letters[idx];
    const now = new Date().toISOString();

    let newFile = existing.file ?? null;
    if (fileUpload) {
      try {
        newFile = saveBase64Upload(fileUpload, user.nama);
      } catch (err: unknown) {
        return res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengunggah file.' });
      }
    }

    let officialNumberIssued = '';
    let finalNomorSurat = existing.nomorSurat;
    if (
      terbitkanNomorResmi &&
      (existing.nomorSurat.startsWith('REQ-MHS/') || existing.jenis === 'masuk')
    ) {
      const gen = generateNextLetterNumber(now.slice(0, 10), kodeBagian ? String(kodeBagian) : 'AKD');
      officialNumberIssued = gen.nomorSurat;
      finalNomorSurat = gen.nomorSurat;
      db.letterNumbers.unshift({
        id: `num-${crypto.randomUUID().slice(0, 8)}`,
        nomorSurat: gen.nomorSurat,
        nomorUrut: gen.nomorUrut,
        kodeLembaga: gen.kodeLembaga,
        kodeBagian: gen.kodeBagian,
        bulanRomawi: gen.bulanRomawi,
        tahun: gen.tahun,
        letterId: existing.id,
        perihal: existing.perihal,
        createdBy: user.nama,
        createdAt: now,
      });
    }

    const rejectionText =
      typedStatus === 'Ditolak' ? String(alasanPenolakan || note || '').trim() : existing.alasanPenolakan;

    const noteFinal =
      String(note || '').trim() ||
      (officialNumberIssued
        ? `Status diperbarui ke ${typedStatus} dengan nomor surat resmi ${officialNumberIssued}.`
        : typedStatus === 'Ditolak'
          ? `Ditolak: ${rejectionText}`
          : `Status diperbarui menjadi ${typedStatus}.`);

    const logItem: StatusLogItem = {
      id: crypto.randomUUID(),
      status: typedStatus,
      note: noteFinal,
      updatedBy: user.nama,
      updatedByRole: user.role,
      timestamp: now,
    };

    const updated: LetterRecord = {
      ...existing,
      nomorSurat: finalNomorSurat,
      status: typedStatus,
      alasanPenolakan: typedStatus === 'Ditolak' ? rejectionText : undefined,
      file: newFile,
      statusHistory: [...existing.statusHistory, logItem],
      updatedAt: now,
    };

    db.letters[idx] = updated;
    addActivity(user, `Mengubah status surat ke ${typedStatus}`, `${updated.nomorSurat} - ${updated.perihal}`);

    const statusNotifMap: Record<LetterStatus, string> = {
      Diterima: 'Surat Diterima',
      'Dalam Proses': 'Surat Mulai Diproses',
      'Menunggu Tanda Tangan': 'Menunggu Tanda Tangan',
      Selesai: 'Surat Telah Selesai',
      Ditolak: 'Pengajuan Surat Ditolak',
    };

    addNotification(
      statusNotifMap[typedStatus],
      `${updated.nomorSurat} (${updated.perihal}): ${noteFinal}`,
      typedStatus,
      existing.submittedByUserId ? 'all' : 'admin',
      updated.id,
      existing.submittedByUserId
    );

    saveDb(db);
    res.json({ letter: updated });
  });

  // Delete letter (Admin only; keeps issued numbers in letterNumbers registry so numbers are never reused)
  app.delete('/api/letters/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const idx = db.letters.findIndex((l) => l.id === req.params.id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Data surat tidak ditemukan.' });
    }
    const [removed] = db.letters.splice(idx, 1);
    addActivity(user, 'Menghapus data surat', `${removed.nomorSurat} - ${removed.perihal}`);
    saveDb(db);
    res.json({ ok: true });
  });

  // Secure file download / inline preview
  app.get('/api/files/:storedName', requireAuth, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const rawName = path.basename(String(req.params.storedName));
    const resolved = path.resolve(UPLOADS_DIR, rawName);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      return res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
    }

    const ownerLetter = db.letters.find((l) => l.file?.storedName === rawName);
    if (user.role !== 'admin') {
      if (
        !ownerLetter ||
        (ownerLetter.submittedByUserId !== user.id && (!user.nim || ownerLetter.nim !== user.nim))
      ) {
        return res.status(403).json({ error: 'Anda tidak memiliki izin mengakses dokumen ini.' });
      }
    }

    const mime = ownerLetter?.file?.mimeType || (rawName.endsWith('.pdf') ? 'application/pdf' : 'image/png');
    const origName = ownerLetter?.file?.originalName || rawName;
    const downloadMode = req.query.download === '1';

    res.setHeader('Content-Type', mime);
    res.setHeader(
      'Content-Disposition',
      `${downloadMode ? 'attachment' : 'inline'}; filename="${origName.replace(/"/g, '')}"`
    );
    res.sendFile(resolved);
  });

  // Notifications
  app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const list = db.notifications
      .filter((n) => {
        if (user.role === 'admin') {
          return n.forRole === 'admin' || n.forRole === 'all';
        }
        return (
          (n.forRole === 'mahasiswa' || n.forRole === 'all') &&
          (!n.targetUserId || n.targetUserId === user.id)
        );
      })
      .slice(0, 25)
      .map((n) => ({
        ...n,
        read: n.readByUserIds.includes(user.id),
      }));
    res.json({ notifications: list });
  });

  app.post('/api/notifications/mark-read', requireAuth, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    for (const n of db.notifications) {
      if (!n.readByUserIds.includes(user.id)) {
        n.readByUserIds.push(user.id);
      }
    }
    saveDb(db);
    res.json({ ok: true });
  });

  // Settings (Admin full read/write, Mahasiswa read institution info)
  app.get('/api/settings', requireAuth, (_req, res) => {
    res.json({ settings: db.settings });
  });

  app.put('/api/settings', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const body = req.body || {};
    db.settings = {
      ...db.settings,
      namaLembaga: body.namaLembaga ? String(body.namaLembaga).trim() : db.settings.namaLembaga,
      singkatanLembaga: body.singkatanLembaga
        ? String(body.singkatanLembaga).trim()
        : db.settings.singkatanLembaga,
      alamatLembaga: body.alamatLembaga ? String(body.alamatLembaga).trim() : db.settings.alamatLembaga,
      telepon: body.telepon !== undefined ? String(body.telepon).trim() : db.settings.telepon,
      emailLembaga: body.emailLembaga !== undefined ? String(body.emailLembaga).trim() : db.settings.emailLembaga,
      website: body.website !== undefined ? String(body.website).trim() : db.settings.website,
      logoDataUrl: body.logoDataUrl !== undefined ? String(body.logoDataUrl) : db.settings.logoDataUrl,
      kodeLembaga: body.kodeLembaga
        ? String(body.kodeLembaga).trim().toUpperCase()
        : db.settings.kodeLembaga,
      kodeBagian: body.kodeBagian ? String(body.kodeBagian).trim().toUpperCase() : db.settings.kodeBagian,
      kodeBagianList: Array.isArray(body.kodeBagianList)
        ? body.kodeBagianList.map((c: string) => String(c).trim().toUpperCase()).filter(Boolean)
        : db.settings.kodeBagianList,
      formatNomorSurat: body.formatNomorSurat
        ? String(body.formatNomorSurat).trim()
        : db.settings.formatNomorSurat,
      digitNomorUrut:
        body.digitNomorUrut !== undefined
          ? Math.max(2, Math.min(5, Number(body.digitNomorUrut) || 3))
          : db.settings.digitNomorUrut,
      resetTahunan: body.resetTahunan !== undefined ? Boolean(body.resetTahunan) : db.settings.resetTahunan,
      namaPimpinan: body.namaPimpinan !== undefined ? String(body.namaPimpinan).trim() : db.settings.namaPimpinan,
      jabatanPimpinan:
        body.jabatanPimpinan !== undefined ? String(body.jabatanPimpinan).trim() : db.settings.jabatanPimpinan,
      nipPimpinan: body.nipPimpinan !== undefined ? String(body.nipPimpinan).trim() : db.settings.nipPimpinan,
    };
    addActivity(user, 'Memperbarui pengaturan lembaga & penomoran surat', db.settings.kodeLembaga);
    saveDb(db);
    res.json({ settings: db.settings });
  });

  // User profile update (Admin only - Mahasiswa cannot edit profile/system data)
  app.put('/api/profile', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const { nama, jabatan, newPassword } = req.body || {};
    if (nama) user.nama = String(nama).trim();
    if (jabatan) user.jabatan = String(jabatan).trim();
    if (newPassword) {
      if (String(newPassword).length < 6) {
        return res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
      }
      user.passwordHash = hashPassword(String(newPassword));
    }
    addActivity(user, 'Memperbarui profil akun', user.email);
    saveDb(db);
    res.json({ user: toPublicUser(user) });
  });

  // User Management (Admin only)
  app.get('/api/users', requireAuth, requireAdmin, (_req, res) => {
    res.json({ users: db.users.map(toPublicUser) });
  });

  app.post('/api/users', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const admin = req.currentUser!;
    const { nama, email, password, role, jabatan, nim, prodi, fakultas } = req.body || {};
    if (!nama || !email || !password || !role) {
      return res.status(400).json({ error: 'Nama, email, role, dan password wajib diisi.' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password minimal 6 karakter.' });
    }
    const cleanEmail = String(email).trim().toLowerCase();
    if (db.users.some((u) => u.email === cleanEmail)) {
      return res.status(409).json({ error: 'Email sudah digunakan oleh pengguna lain.' });
    }
    const validRole: UserRole = role === 'admin' ? 'admin' : 'mahasiswa';
    const created: StoredUser = {
      id: `usr-${crypto.randomUUID().slice(0, 8)}`,
      nama: String(nama).trim(),
      email: cleanEmail,
      role: validRole,
      jabatan: String(jabatan || (validRole === 'admin' ? 'Staf Tata Usaha' : 'Mahasiswa')).trim(),
      nim: nim ? String(nim).trim() : undefined,
      prodi: prodi ? String(prodi).trim() : undefined,
      fakultas: fakultas ? String(fakultas).trim() : undefined,
      aktif: true,
      createdAt: new Date().toISOString(),
      passwordHash: hashPassword(String(password)),
    };
    db.users.push(created);
    addActivity(admin, 'Menambahkan pengguna baru', `${created.nama} (${created.role})`);
    saveDb(db);
    res.status(201).json({ user: toPublicUser(created) });
  });

  app.patch('/api/users/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const admin = req.currentUser!;
    const target = db.users.find((u) => u.id === req.params.id);
    if (!target) {
      return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    }
    const { nama, role, jabatan, aktif, nim, prodi, fakultas, resetPassword } = req.body || {};
    if (nama) target.nama = String(nama).trim();
    if (role === 'admin' || role === 'mahasiswa') {
      if (target.id === admin.id && role !== 'admin') {
        return res.status(400).json({ error: 'Tidak dapat menurunkan hak akses akun sendiri.' });
      }
      target.role = role;
    }
    if (jabatan !== undefined) target.jabatan = String(jabatan).trim();
    if (aktif !== undefined) {
      if (target.id === admin.id && !aktif) {
        return res.status(400).json({ error: 'Tidak dapat menonaktifkan akun sendiri.' });
      }
      target.aktif = Boolean(aktif);
    }
    if (nim !== undefined) target.nim = String(nim).trim();
    if (prodi !== undefined) target.prodi = String(prodi).trim();
    if (fakultas !== undefined) target.fakultas = String(fakultas).trim();
    if (resetPassword) {
      if (String(resetPassword).length < 6) {
        return res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
      }
      target.passwordHash = hashPassword(String(resetPassword));
    }
    addActivity(admin, 'Memperbarui hak akses / akun pengguna', target.email);
    saveDb(db);
    res.json({ user: toPublicUser(target) });
  });

  app.delete('/api/users/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const admin = req.currentUser!;
    if (req.params.id === admin.id) {
      return res.status(400).json({ error: 'Tidak dapat menghapus akun yang sedang aktif digunakan.' });
    }
    const idx = db.users.findIndex((u) => u.id === req.params.id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    }
    const [removed] = db.users.splice(idx, 1);
    addActivity(admin, 'Menghapus akun pengguna', removed.email);
    saveDb(db);
    res.json({ ok: true });
  });

  // Mount Vite middleware in dev or serve dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ARSIPKU server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
