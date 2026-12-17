import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Pool as PgPool } from 'pg';
import type {
  ActivityItem,
  AttachmentFile,
  InstitutionSettings,
  LetterNumberRecord,
  LetterRecord,
  NotificationItem,
  UserPublic,
} from '../src/types';

export interface StoredUser extends UserPublic {
  passwordHash: string;
}

export interface DatabaseSchema {
  users: StoredUser[];
  letters: LetterRecord[];
  letterNumbers: LetterNumberRecord[];
  settings: InstitutionSettings;
  activities: ActivityItem[];
  notifications: NotificationItem[];
}

export type StorageDriver = 'postgres' | 'kv' | 'file';

interface SamplePdfSpec {
  title: string;
  nomor: string;
  contentLine: string;
}

const SAMPLE_PDF_SPECS: Record<string, SamplePdfSpec> = {
  'undangan-rakor-kemenag.pdf': {
    title: 'Undangan Rapat Koordinasi PTKIN Wilayah Jawa Barat',
    nomor: 'B-1420/DJ.I/PP.00.9/11/2026',
    contentLine: 'Undangan resmi dari Direktorat Jenderal Pendidikan Islam Kemenag RI.',
  },
  'izin-penelitian-mahasiswa.pdf': {
    title: 'Permohonan Surat Izin Penelitian Skripsi',
    nomor: 'AGD/2026/004',
    contentLine: 'Pengajuan surat izin observasi penelitian mahasiswa PAI semester VII.',
  },
  'surat-tugas-akreditasi.pdf': {
    title: 'Surat Tugas Tim Pendamping Akreditasi Prodi PJJ',
    nomor: '003/UINSIBER/ADM/XII/2026',
    contentLine: 'Penugasan dosen dan tenaga kependidikan untuk audit mutu internal.',
  },
  'surat-keterangan-aktif.pdf': {
    title: 'Surat Keterangan Aktif Kuliah Mahasiswa',
    nomor: '005/UINSIBER/AKD/XII/2026',
    contentLine: 'Dokumen resmi diterbitkan oleh Bagian Akademik & TU UIN Siber.',
  },
};

function resolveStoragePaths(): { dataDir: string; uploadsDir: string; dbFile: string } {
  const isVercel = Boolean(process.env.VERCEL);
  const candidateDataDir = isVercel
    ? path.join(os.tmpdir(), 'arsipku-data')
    : path.resolve(process.cwd(), 'data');
  const candidateUploadsDir = path.resolve(candidateDataDir, 'uploads');

  try {
    if (!fs.existsSync(candidateDataDir)) {
      fs.mkdirSync(candidateDataDir, { recursive: true });
    }
    if (!fs.existsSync(candidateUploadsDir)) {
      fs.mkdirSync(candidateUploadsDir, { recursive: true });
    }
    return {
      dataDir: candidateDataDir,
      uploadsDir: candidateUploadsDir,
      dbFile: path.resolve(candidateDataDir, 'arsipku-db.json'),
    };
  } catch {
    const tmpDataDir = path.join(os.tmpdir(), 'arsipku-data');
    const tmpUploadsDir = path.resolve(tmpDataDir, 'uploads');
    if (!fs.existsSync(tmpDataDir)) {
      fs.mkdirSync(tmpDataDir, { recursive: true });
    }
    if (!fs.existsSync(tmpUploadsDir)) {
      fs.mkdirSync(tmpUploadsDir, { recursive: true });
    }
    return {
      dataDir: tmpDataDir,
      uploadsDir: tmpUploadsDir,
      dbFile: path.resolve(tmpDataDir, 'arsipku-db.json'),
    };
  }
}

const STORAGE_PATHS = resolveStoragePaths();
export const DATA_DIR = STORAGE_PATHS.dataDir;
export const UPLOADS_DIR = STORAGE_PATHS.uploadsDir;
export const DB_FILE = STORAGE_PATHS.dbFile;

function getPostgresUrl(): string {
  const directUrl = (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    process.env.POSTGRES_URL_NON_POOLING ||
    process.env.DATABASE_URL_UNPOOLED ||
    process.env.STORAGE_POSTGRES_URL ||
    process.env.STORAGE_DATABASE_URL ||
    process.env.STORAGE_PRISMA_URL ||
    process.env.PRISMA_DATABASE_URL ||
    process.env.NEON_DATABASE_URL ||
    ''
  ).trim();
  if (directUrl) return directUrl;

  const pgHost = (process.env.PGHOST || '').trim();
  const pgUser = (process.env.PGUSER || '').trim();
  const pgPassword = (process.env.PGPASSWORD || '').trim();
  const pgDatabase = (process.env.PGDATABASE || '').trim();
  const pgPort = (process.env.PGPORT || '5432').trim();
  if (pgHost && pgUser && pgPassword && pgDatabase) {
    return `postgresql://${encodeURIComponent(pgUser)}:${encodeURIComponent(pgPassword)}@${pgHost}:${pgPort}/${encodeURIComponent(pgDatabase)}`;
  }
  return '';
}

function getKvConfig(): { url: string; token: string } | null {
  const url = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').trim();
  const token = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (url && token) {
    return { url: url.replace(/\/+$/, ''), token };
  }
  return null;
}

export function getStorageDriver(): StorageDriver {
  if (getPostgresUrl()) return 'postgres';
  if (getKvConfig()) return 'kv';
  return 'file';
}

let pgPool: PgPool | null = null;
let pgSchemaReady = false;

async function getPool(): Promise<PgPool> {
  if (pgPool) return pgPool;
  const pgMod = await import('pg');
  const PoolCtor = pgMod.Pool || pgMod.default?.Pool;
  if (!PoolCtor) {
    throw new Error('Driver PostgreSQL (pg) tidak dapat dimuat.');
  }
  const connectionString = getPostgresUrl();
  const disableSsl =
    connectionString.includes('localhost') ||
    connectionString.includes('127.0.0.1') ||
    connectionString.includes('sslmode=disable');

  pgPool = new PoolCtor({
    connectionString,
    max: 5,
    connectionTimeoutMillis: 8000,
    idleTimeoutMillis: 10000,
    ssl: disableSsl ? false : { rejectUnauthorized: false },
  });
  pgPool.on('error', (err) => {
    console.error('ARSIPKU PostgreSQL pool error:', err);
    pgPool = null;
    pgSchemaReady = false;
  });
  return pgPool;
}

async function ensurePgSchema(): Promise<void> {
  if (pgSchemaReady) return;
  const pool = await getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS arsipku_store (
      id TEXT PRIMARY KEY,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS arsipku_files (
      stored_name TEXT PRIMARY KEY,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      data_base64 TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  pgSchemaReady = true;
}

async function kvCommand(command: (string | number)[]): Promise<unknown> {
  const cfg = getKvConfig();
  if (!cfg) throw new Error('Konfigurasi KV tidak ditemukan.');
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
  });
  if (!res.ok) {
    throw new Error(`Gagal mengakses penyimpanan KV (${res.status}).`);
  }
  const json = (await res.json()) as { result?: unknown; error?: string };
  if (json.error) {
    throw new Error(json.error);
  }
  return json.result;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function createSamplePdfBuffer(title: string, nomor: string, contentLine: string): Buffer {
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

function seedSamplePdf(fileName: string): AttachmentFile {
  const storedName = `${fileName}.pdf`;
  const spec = SAMPLE_PDF_SPECS[storedName];
  const buf = createSamplePdfBuffer(spec.title, spec.nomor, spec.contentLine);
  try {
    if (!fs.existsSync(UPLOADS_DIR)) {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    }
    const filePath = path.resolve(UPLOADS_DIR, storedName);
    if (filePath.startsWith(UPLOADS_DIR + path.sep)) {
      fs.writeFileSync(filePath, buf);
    }
  } catch {
    // Regenerated dynamically if needed
  }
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

export function createInitialDatabase(): DatabaseSchema {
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

  const pdf1 = seedSamplePdf('undangan-rakor-kemenag');
  const pdf2 = seedSamplePdf('izin-penelitian-mahasiswa');
  const pdf3 = seedSamplePdf('surat-tugas-akreditasi');
  const pdf4 = seedSamplePdf('surat-keterangan-aktif');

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
      alasanPenolakan:
        'Lampiran KRS semester berjalan dan transkrip nilai IPK belum dilampirkan. Silakan ajukan ulang dengan melampirkan berkas PDF lengkap.',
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

function syncEnvAdmin(db: DatabaseSchema): boolean {
  const envAdminPass = process.env.ADMIN_INITIAL_PASSWORD;
  if (envAdminPass && envAdminPass.trim().length >= 4 && !db.users.some((u) => u.role === 'admin')) {
    db.users.push({
      id: 'usr-admin-1',
      nama: 'Staf Tata Usaha Pusat',
      email: 'admin@uinsiber.ac.id',
      role: 'admin',
      jabatan: 'Admin Tata Usaha',
      aktif: true,
      createdAt: new Date().toISOString(),
      passwordHash: hashPassword(envAdminPass.trim()),
    });
    return true;
  }
  return false;
}

function resolveEnvSessionSecret(): string | null {
  const raw = (process.env.SESSION_SECRET || '').trim();
  if (!raw) return null;
  if (raw.length >= 32) return raw;
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

const fallbackSecret =
  resolveEnvSessionSecret() || crypto.randomBytes(32).toString('hex');

let cachedDb: DatabaseSchema | null = null;
let cachedSessionSecret: string | null = null;

export async function getSessionSecret(): Promise<string> {
  const envSecret = resolveEnvSessionSecret();
  if (envSecret) {
    return envSecret;
  }
  if (cachedSessionSecret) return cachedSessionSecret;

  const driver = getStorageDriver();
  if (driver === 'postgres') {
    await ensurePgSchema();
    const pool = await getPool();
    const res = await pool.query<{ data: { secret?: string } }>(
      'SELECT data FROM arsipku_store WHERE id = $1',
      ['session_secret']
    );
    const existing = res.rows[0]?.data?.secret;
    if (existing && existing.length >= 32) {
      cachedSessionSecret = existing;
      return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    await pool.query(
      `INSERT INTO arsipku_store (id, data, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id) DO NOTHING`,
      ['session_secret', JSON.stringify({ secret: generated })]
    );
    const recheck = await pool.query<{ data: { secret?: string } }>(
      'SELECT data FROM arsipku_store WHERE id = $1',
      ['session_secret']
    );
    cachedSessionSecret = recheck.rows[0]?.data?.secret || generated;
    return cachedSessionSecret;
  }

  if (driver === 'kv') {
    const existing = await kvCommand(['GET', 'arsipku:session_secret']);
    if (typeof existing === 'string' && existing.length >= 32) {
      cachedSessionSecret = existing;
      return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    await kvCommand(['SETNX', 'arsipku:session_secret', generated]);
    const recheck = await kvCommand(['GET', 'arsipku:session_secret']);
    cachedSessionSecret = typeof recheck === 'string' && recheck.length >= 32 ? recheck : generated;
    return cachedSessionSecret;
  }

  if (!process.env.VERCEL) {
    const secretFile = path.resolve(DATA_DIR, '.session-secret');
    try {
      if (fs.existsSync(secretFile)) {
        const stored = fs.readFileSync(secretFile, 'utf8').trim();
        if (stored.length >= 32) {
          cachedSessionSecret = stored;
          return stored;
        }
      }
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(secretFile, fallbackSecret, { encoding: 'utf8', mode: 0o600 });
    } catch {
      // Fall back to in-memory secret if disk is read-only
    }
  }

  cachedSessionSecret = fallbackSecret;
  return cachedSessionSecret;
}

export async function loadDb(): Promise<DatabaseSchema> {
  const driver = getStorageDriver();

  if (driver === 'postgres') {
    await ensurePgSchema();
    const pool = await getPool();
    const res = await pool.query<{ data: DatabaseSchema }>(
      'SELECT data FROM arsipku_store WHERE id = $1',
      ['main']
    );
    if (res.rows.length === 0) {
      const initial = createInitialDatabase();
      await pool.query(
        `INSERT INTO arsipku_store (id, data, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (id) DO NOTHING`,
        ['main', JSON.stringify(initial)]
      );
      const inserted = await pool.query<{ data: DatabaseSchema }>(
        'SELECT data FROM arsipku_store WHERE id = $1',
        ['main']
      );
      const active = inserted.rows[0]?.data || initial;
      if (syncEnvAdmin(active)) {
        await saveDb(active);
      }
      cachedDb = active;
      return active;
    }
    const parsed = res.rows[0].data;
    if (syncEnvAdmin(parsed)) {
      await saveDb(parsed);
    }
    cachedDb = parsed;
    return parsed;
  }

  if (driver === 'kv') {
    const raw = await kvCommand(['GET', 'arsipku:db']);
    if (typeof raw === 'string' && raw.length > 0) {
      try {
        const parsed = JSON.parse(raw) as DatabaseSchema;
        if (syncEnvAdmin(parsed)) {
          await saveDb(parsed);
        }
        cachedDb = parsed;
        return parsed;
      } catch {
        // Fall through to re-seed
      }
    }
    const initial = createInitialDatabase();
    await saveDb(initial);
    cachedDb = initial;
    return initial;
  }

  // Local /tmp file driver
  if (cachedDb && !process.env.VERCEL) {
    return cachedDb;
  }

  if (!fs.existsSync(DB_FILE)) {
    const initial = createInitialDatabase();
    await saveDb(initial);
    cachedDb = initial;
    return initial;
  }

  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as DatabaseSchema;
    if (syncEnvAdmin(parsed)) {
      await saveDb(parsed);
    }
    cachedDb = parsed;
    return parsed;
  } catch {
    const initial = createInitialDatabase();
    await saveDb(initial);
    cachedDb = initial;
    return initial;
  }
}

export async function saveDb(db: DatabaseSchema): Promise<void> {
  cachedDb = db;
  const driver = getStorageDriver();

  if (driver === 'postgres') {
    await ensurePgSchema();
    const pool = await getPool();
    await pool.query(
      `INSERT INTO arsipku_store (id, data, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id)
       DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
      ['main', JSON.stringify(db)]
    );
    return;
  }

  if (driver === 'kv') {
    await kvCommand(['SET', 'arsipku:db', JSON.stringify(db)]);
    return;
  }

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_FILE);
}

export async function saveUploadedFileBuffer(
  storedName: string,
  originalName: string,
  mimeType: string,
  buffer: Buffer
): Promise<void> {
  const driver = getStorageDriver();

  try {
    if (!fs.existsSync(UPLOADS_DIR)) {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    }
    const targetPath = path.resolve(UPLOADS_DIR, storedName);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
      throw new Error('Lokasi file tidak valid.');
    }
    fs.writeFileSync(targetPath, buffer);
  } catch (err) {
    if (driver === 'file') {
      throw err;
    }
  }

  if (driver === 'postgres') {
    await ensurePgSchema();
    const pool = await getPool();
    await pool.query(
      `INSERT INTO arsipku_files (stored_name, original_name, mime_type, data_base64, size_bytes)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (stored_name)
       DO UPDATE SET original_name = EXCLUDED.original_name, mime_type = EXCLUDED.mime_type, data_base64 = EXCLUDED.data_base64, size_bytes = EXCLUDED.size_bytes`,
      [storedName, originalName, mimeType, buffer.toString('base64'), buffer.length]
    );
  } else if (driver === 'kv') {
    await kvCommand([
      'SET',
      `arsipku:file:${storedName}`,
      JSON.stringify({
        originalName,
        mimeType,
        dataBase64: buffer.toString('base64'),
      }),
    ]);
  }
}

export async function readUploadedFileBuffer(
  storedName: string
): Promise<{ buffer: Buffer; mimeType?: string; originalName?: string } | null> {
  const safeName = path.basename(storedName);
  const resolved = path.resolve(UPLOADS_DIR, safeName);
  if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
    return { buffer: fs.readFileSync(resolved) };
  }

  const driver = getStorageDriver();
  if (driver === 'postgres') {
    await ensurePgSchema();
    const pool = await getPool();
    const res = await pool.query<{
      original_name: string;
      mime_type: string;
      data_base64: string;
    }>(
      'SELECT original_name, mime_type, data_base64 FROM arsipku_files WHERE stored_name = $1',
      [safeName]
    );
    if (res.rows[0]) {
      return {
        buffer: Buffer.from(res.rows[0].data_base64, 'base64'),
        mimeType: res.rows[0].mime_type,
        originalName: res.rows[0].original_name,
      };
    }
  } else if (driver === 'kv') {
    const raw = await kvCommand(['GET', `arsipku:file:${safeName}`]);
    if (typeof raw === 'string' && raw.length > 0) {
      const parsed = JSON.parse(raw) as {
        originalName?: string;
        mimeType?: string;
        dataBase64: string;
      };
      return {
        buffer: Buffer.from(parsed.dataBase64, 'base64'),
        mimeType: parsed.mimeType,
        originalName: parsed.originalName,
      };
    }
  }

  // Deterministic regeneration for seeded sample PDFs across serverless cold starts
  const sampleSpec = SAMPLE_PDF_SPECS[safeName];
  if (sampleSpec) {
    return {
      buffer: createSamplePdfBuffer(sampleSpec.title, sampleSpec.nomor, sampleSpec.contentLine),
      mimeType: 'application/pdf',
      originalName: safeName,
    };
  }

  return null;
}
