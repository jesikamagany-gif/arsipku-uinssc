// server/app.ts
import crypto2 from "node:crypto";
import path2 from "node:path";
import express from "express";

// server/db.ts
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
var SAMPLE_PDF_SPECS = {
  "undangan-rakor-kemenag.pdf": {
    title: "Undangan Rapat Koordinasi PTKIN Wilayah Jawa Barat",
    nomor: "B-1420/DJ.I/PP.00.9/11/2026",
    contentLine: "Undangan resmi dari Direktorat Jenderal Pendidikan Islam Kemenag RI."
  },
  "izin-penelitian-mahasiswa.pdf": {
    title: "Permohonan Surat Izin Penelitian Skripsi",
    nomor: "AGD/2026/004",
    contentLine: "Pengajuan surat izin observasi penelitian mahasiswa PAI semester VII."
  },
  "surat-tugas-akreditasi.pdf": {
    title: "Surat Tugas Tim Pendamping Akreditasi Prodi PJJ",
    nomor: "003/UINSIBER/ADM/XII/2026",
    contentLine: "Penugasan dosen dan tenaga kependidikan untuk audit mutu internal."
  },
  "surat-keterangan-aktif.pdf": {
    title: "Surat Keterangan Aktif Kuliah Mahasiswa",
    nomor: "005/UINSIBER/AKD/XII/2026",
    contentLine: "Dokumen resmi diterbitkan oleh Bagian Akademik & TU UIN Siber."
  }
};
function resolveStoragePaths() {
  const isVercel = Boolean(process.env.VERCEL);
  const candidateDataDir = isVercel ? path.join(os.tmpdir(), "arsipku-data") : path.resolve(process.cwd(), "data");
  const candidateUploadsDir = path.resolve(candidateDataDir, "uploads");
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
      dbFile: path.resolve(candidateDataDir, "arsipku-db.json")
    };
  } catch {
    const tmpDataDir = path.join(os.tmpdir(), "arsipku-data");
    const tmpUploadsDir = path.resolve(tmpDataDir, "uploads");
    if (!fs.existsSync(tmpDataDir)) {
      fs.mkdirSync(tmpDataDir, { recursive: true });
    }
    if (!fs.existsSync(tmpUploadsDir)) {
      fs.mkdirSync(tmpUploadsDir, { recursive: true });
    }
    return {
      dataDir: tmpDataDir,
      uploadsDir: tmpUploadsDir,
      dbFile: path.resolve(tmpDataDir, "arsipku-db.json")
    };
  }
}
var STORAGE_PATHS = resolveStoragePaths();
var DATA_DIR = STORAGE_PATHS.dataDir;
var UPLOADS_DIR = STORAGE_PATHS.uploadsDir;
var DB_FILE = STORAGE_PATHS.dbFile;
function getPostgresUrl() {
  const directUrl = (process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.POSTGRES_PRISMA_URL || process.env.POSTGRES_URL_NON_POOLING || process.env.DATABASE_URL_UNPOOLED || process.env.STORAGE_POSTGRES_URL || process.env.STORAGE_DATABASE_URL || process.env.STORAGE_PRISMA_URL || process.env.PRISMA_DATABASE_URL || process.env.NEON_DATABASE_URL || "").trim();
  if (directUrl) return directUrl;
  const pgHost = (process.env.PGHOST || "").trim();
  const pgUser = (process.env.PGUSER || "").trim();
  const pgPassword = (process.env.PGPASSWORD || "").trim();
  const pgDatabase = (process.env.PGDATABASE || "").trim();
  const pgPort = (process.env.PGPORT || "5432").trim();
  if (pgHost && pgUser && pgPassword && pgDatabase) {
    return `postgresql://${encodeURIComponent(pgUser)}:${encodeURIComponent(pgPassword)}@${pgHost}:${pgPort}/${encodeURIComponent(pgDatabase)}`;
  }
  return "";
}
function getKvConfig() {
  const url = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "").trim();
  const token = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "").trim();
  if (url && token) {
    return { url: url.replace(/\/+$/, ""), token };
  }
  return null;
}
function getStorageDriver() {
  if (getPostgresUrl()) return "postgres";
  if (getKvConfig()) return "kv";
  return "file";
}
var pgPool = null;
var pgSchemaReady = false;
async function getPool() {
  if (pgPool) return pgPool;
  const pgMod = await import("pg");
  const PoolCtor = pgMod.Pool || pgMod.default?.Pool;
  if (!PoolCtor) {
    throw new Error("Driver PostgreSQL (pg) tidak dapat dimuat.");
  }
  const connectionString = getPostgresUrl();
  const disableSsl = connectionString.includes("localhost") || connectionString.includes("127.0.0.1") || connectionString.includes("sslmode=disable");
  pgPool = new PoolCtor({
    connectionString,
    max: 5,
    connectionTimeoutMillis: 8e3,
    idleTimeoutMillis: 1e4,
    ssl: disableSsl ? false : { rejectUnauthorized: false }
  });
  pgPool.on("error", (err) => {
    console.error("ARSIPKU PostgreSQL pool error:", err);
    pgPool = null;
    pgSchemaReady = false;
  });
  return pgPool;
}
async function ensurePgSchema() {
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
async function kvCommand(command) {
  const cfg = getKvConfig();
  if (!cfg) throw new Error("Konfigurasi KV tidak ditemukan.");
  const res = await fetch(cfg.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(command)
  });
  if (!res.ok) {
    throw new Error(`Gagal mengakses penyimpanan KV (${res.status}).`);
  }
  const json = await res.json();
  if (json.error) {
    throw new Error(json.error);
  }
  return json.result;
}
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}
function verifyPassword(password, storedHash) {
  if (!password || !storedHash || typeof storedHash !== "string") return false;
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, "hex");
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}
function createSamplePdfBuffer(title, nomor, contentLine) {
  const sanitizePdfText = (s) => s.replace(/[^\x20-\x7E]/g, " ").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const line1 = sanitizePdfText("UNIVERSITAS ISLAM NEGERI SIBER SYEKH NURJATI CIREBON");
  const line2 = sanitizePdfText("SISTEM INFORMASI SURAT MENYURAT & ARSIP DIGITAL (ARSIPKU)");
  const line3 = sanitizePdfText(`Nomor: ${nomor}`);
  const line4 = sanitizePdfText(`Perihal: ${title}`);
  const line5 = sanitizePdfText(contentLine);
  const streamContent = [
    "BT",
    "/F1 12 Tf",
    "50 760 Td",
    `(${line1}) Tj`,
    "0 -18 Td",
    "/F1 10 Tf",
    `(${line2}) Tj`,
    "0 -28 Td",
    "/F1 11 Tf",
    `(${line3}) Tj`,
    "0 -18 Td",
    `(${line4}) Tj`,
    "0 -24 Td",
    "/F1 10 Tf",
    `(${line5}) Tj`,
    "ET"
  ].join("\n");
  const objects = [];
  objects.push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  objects.push("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
  objects.push(
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n"
  );
  objects.push(
    `4 0 obj
<< /Length ${Buffer.byteLength(streamContent, "utf8")} >>
stream
${streamContent}
endstream
endobj
`
  );
  objects.push("5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n");
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, "utf8");
  pdf += `xref
0 ${objects.length + 1}
`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n 
`;
  }
  pdf += `trailer
<< /Size ${objects.length + 1} /Root 1 0 R >>
startxref
${xrefPos}
%%EOF
`;
  return Buffer.from(pdf, "utf8");
}
function seedSamplePdf(fileName) {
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
  }
  return {
    id: crypto.randomUUID(),
    originalName: storedName,
    storedName,
    mimeType: "application/pdf",
    size: buf.length,
    uploadedAt: "2026-12-01T08:30:00.000Z",
    uploadedBy: "Tata Usaha UIN Siber"
  };
}
function createInitialDatabase() {
  const defaultSettings = {
    namaLembaga: "Universitas Islam Negeri Siber Syekh Nurjati Cirebon",
    singkatanLembaga: "UIN Siber Syekh Nurjati Cirebon",
    alamatLembaga: "Jl. Perjuangan, Sunyaragi, Kec. Kesambi, Kota Cirebon, Jawa Barat 45132",
    telepon: "(0231) 481264",
    emailLembaga: "tu@uinsiber.ac.id",
    website: "https://uinsiber.ac.id",
    logoDataUrl: "",
    kodeLembaga: "UINSIBER",
    kodeBagian: "ADM",
    kodeBagianList: ["ADM", "AKD", "KMH", "KEU", "UMM"],
    formatNomorSurat: "{NOMOR}/{LEMBAGA}/{BAGIAN}/{ROMAWI}/{TAHUN}",
    digitNomorUrut: 3,
    resetTahunan: true,
    namaPimpinan: "Dr. H. Ahmad Fauzi, M.Ag.",
    jabatanPimpinan: "Kepala Bagian Tata Usaha & Administrasi Umum",
    nipPimpinan: "197604122003121002"
  };
  const users = [];
  const envAdminPass = process.env.ADMIN_INITIAL_PASSWORD;
  if (envAdminPass && envAdminPass.trim().length >= 4) {
    users.push({
      id: "usr-admin-1",
      nama: "Staf Tata Usaha Pusat",
      email: "admin@uinsiber.ac.id",
      role: "admin",
      jabatan: "Admin Tata Usaha",
      aktif: true,
      createdAt: "2026-08-01T08:00:00.000Z",
      passwordHash: hashPassword(envAdminPass.trim())
    });
  }
  const pdf1 = seedSamplePdf("undangan-rakor-kemenag");
  const pdf2 = seedSamplePdf("izin-penelitian-mahasiswa");
  const pdf3 = seedSamplePdf("surat-tugas-akreditasi");
  const pdf4 = seedSamplePdf("surat-keterangan-aktif");
  const letters = [
    {
      id: "ltr-in-1",
      jenis: "masuk",
      nomorAgenda: "AGD/2026/001",
      nomorSurat: "B-1420/DJ.I/PP.00.9/10/2026",
      tanggalSurat: "2026-10-12",
      tanggalDiterima: "2026-10-14",
      asalSurat: "Direktorat Jenderal Pendidikan Islam Kemenag RI",
      perihal: "Undangan Rapat Koordinasi Transformasi Digital PTKIN",
      kategori: "Undangan Resmi",
      keterangan: "Disposisi ke Wakil Rektor I dan Kepala Pusat Teknologi Informasi.",
      status: "Selesai",
      file: pdf1,
      statusHistory: [
        {
          id: "st-1",
          status: "Diterima",
          note: "Surat diterima melalui loket persuratan pusat.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-10-14T08:45:00.000Z"
        },
        {
          id: "st-2",
          status: "Dalam Proses",
          note: "Diteruskan untuk disposisi pimpinan.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-10-14T10:15:00.000Z"
        },
        {
          id: "st-3",
          status: "Menunggu Tanda Tangan",
          note: "Lembar disposisi menunggu paraf Kepala Bagian TU.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-10-15T09:00:00.000Z"
        },
        {
          id: "st-4",
          status: "Selesai",
          note: "Disposisi selesai dan diarsipkan.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-10-15T14:20:00.000Z"
        }
      ],
      createdAt: "2026-10-14T08:45:00.000Z",
      updatedAt: "2026-10-15T14:20:00.000Z"
    },
    {
      id: "ltr-in-2",
      jenis: "masuk",
      nomorAgenda: "AGD/2026/002",
      nomorSurat: "089/LLDIKTI-IV/KL/XI/2026",
      tanggalSurat: "2026-11-05",
      tanggalDiterima: "2026-11-06",
      asalSurat: "LLDIKTI Wilayah IV Jawa Barat & Banten",
      perihal: "Sosialisasi Pelaporan PDDikti Semester Ganjil 2026/2027",
      kategori: "Edaran",
      keterangan: "Perlu tindak lanjut oleh operator akademik fakultas.",
      status: "Selesai",
      file: null,
      statusHistory: [
        {
          id: "st-5",
          status: "Diterima",
          note: "Surat masuk tercatat di buku agenda.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-11-06T09:10:00.000Z"
        },
        {
          id: "st-6",
          status: "Selesai",
          note: "Telah diteruskan ke Bagian Akademik.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-11-07T11:30:00.000Z"
        }
      ],
      createdAt: "2026-11-06T09:10:00.000Z",
      updatedAt: "2026-11-07T11:30:00.000Z"
    },
    {
      id: "ltr-in-3",
      jenis: "masuk",
      isStudentRequest: true,
      submittedByName: "Nadia Putri Rahmawati",
      nim: "2308102015",
      prodi: "PJJ Pendidikan Agama Islam",
      fakultas: "FITK",
      nomorAgenda: "AGD/2026/003",
      nomorSurat: "REQ-MHS/2026/003",
      tanggalSurat: "2026-12-02",
      tanggalDiterima: "2026-12-02",
      asalSurat: "Nadia Putri Rahmawati (NIM: 2308102015)",
      tujuanSurat: "MAN 1 Kota Cirebon",
      perihal: "Pengajuan Surat Izin Observasi & Penelitian Skripsi",
      kategori: "Surat Izin Penelitian",
      keterangan: "Untuk pengambilan data penelitian skripsi bulan Desember 2026.",
      status: "Menunggu Tanda Tangan",
      file: pdf2,
      statusHistory: [
        {
          id: "st-7",
          status: "Diterima",
          note: "Pengajuan surat mahasiswa diterima sistem.",
          updatedBy: "Nadia Putri Rahmawati",
          updatedByRole: "mahasiswa",
          timestamp: "2026-12-02T10:00:00.000Z"
        },
        {
          id: "st-8",
          status: "Dalam Proses",
          note: "Berkas diverifikasi dan draf surat izin penelitian sedang disusun.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-12-03T09:30:00.000Z"
        },
        {
          id: "st-9",
          status: "Menunggu Tanda Tangan",
          note: "Draf surat telah selesai dan diajukan ke Dekanat/Kabag TU untuk tanda tangan.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-12-04T13:15:00.000Z"
        }
      ],
      createdAt: "2026-12-02T10:00:00.000Z",
      updatedAt: "2026-12-04T13:15:00.000Z"
    },
    {
      id: "ltr-in-4",
      jenis: "masuk",
      isStudentRequest: true,
      submittedByName: "Muhammad Rizky Pratama",
      nim: "2408104088",
      prodi: "Informatika Siber",
      fakultas: "FST",
      nomorAgenda: "AGD/2026/004",
      nomorSurat: "REQ-MHS/2026/004",
      tanggalSurat: "2026-12-04",
      tanggalDiterima: "2026-12-04",
      asalSurat: "Muhammad Rizky Pratama (NIM: 2408104088)",
      tujuanSurat: "Diskominfo Kota Cirebon",
      perihal: "Pengajuan Surat Pengantar Magang / Praktik Kerja Lapangan",
      kategori: "Surat Pengantar Magang",
      keterangan: "Pelaksanaan magang mahasiswa semester V periode Januari - Maret 2027.",
      status: "Dalam Proses",
      file: null,
      statusHistory: [
        {
          id: "st-10",
          status: "Diterima",
          note: "Permohonan pengantar magang diterima TU.",
          updatedBy: "Muhammad Rizky Pratama",
          updatedByRole: "mahasiswa",
          timestamp: "2026-12-04T14:20:00.000Z"
        },
        {
          id: "st-11",
          status: "Dalam Proses",
          note: "Sedang diproses pembuatan surat pengantar ke instansi tujuan.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-12-05T09:05:00.000Z"
        }
      ],
      createdAt: "2026-12-04T14:20:00.000Z",
      updatedAt: "2026-12-05T09:05:00.000Z"
    },
    {
      id: "ltr-in-5",
      jenis: "masuk",
      isStudentRequest: true,
      submittedByName: "Siti Aminah",
      nim: "2308103021",
      prodi: "Hukum Ekonomi Syariah",
      fakultas: "Fasya",
      nomorAgenda: "AGD/2026/005",
      nomorSurat: "REQ-MHS/2026/005",
      tanggalSurat: "2026-11-28",
      tanggalDiterima: "2026-11-28",
      asalSurat: "Siti Aminah (NIM: 2308103021)",
      tujuanSurat: "Kantor Beasiswa Bank Indonesia",
      perihal: "Permohonan Surat Rekomendasi Beasiswa GenBI 2026",
      kategori: "Surat Rekomendasi",
      keterangan: "Lampiran transkrip nilai sementara belum terunggah pada pengajuan awal.",
      status: "Ditolak",
      alasanPenolakan: "Lampiran KRS semester berjalan dan transkrip nilai IPK belum dilampirkan. Silakan ajukan ulang dengan melampirkan berkas PDF lengkap.",
      file: null,
      statusHistory: [
        {
          id: "st-12",
          status: "Diterima",
          note: "Pengajuan surat rekomendasi diterima.",
          updatedBy: "Siti Aminah",
          updatedByRole: "mahasiswa",
          timestamp: "2026-11-28T11:00:00.000Z"
        },
        {
          id: "st-13",
          status: "Ditolak",
          note: "Ditolak: Lampiran KRS semester berjalan dan transkrip nilai IPK belum dilampirkan.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-11-29T10:30:00.000Z"
        }
      ],
      createdAt: "2026-11-28T11:00:00.000Z",
      updatedAt: "2026-11-29T10:30:00.000Z"
    },
    {
      id: "ltr-in-6",
      jenis: "masuk",
      nomorAgenda: "AGD/2026/006",
      nomorSurat: "421.4/112/DISDIK/XII/2026",
      tanggalSurat: "2026-12-05",
      tanggalDiterima: "2026-12-06",
      asalSurat: "Dinas Pendidikan Provinsi Jawa Barat",
      perihal: "Permintaan Kerja Sama Program PPL Terpadu 2027",
      kategori: "Kerja Sama",
      keterangan: "Mohon penjadwalan audiensi dengan Dekanat FITK.",
      status: "Diterima",
      file: null,
      statusHistory: [
        {
          id: "st-14",
          status: "Diterima",
          note: "Surat diterima oleh bagian Tata Usaha hari ini.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-12-06T08:15:00.000Z"
        }
      ],
      createdAt: "2026-12-06T08:15:00.000Z",
      updatedAt: "2026-12-06T08:15:00.000Z"
    },
    {
      id: "ltr-out-1",
      jenis: "keluar",
      nomorSurat: "001/UINSIBER/ADM/X/2026",
      tanggalSurat: "2026-10-18",
      tujuanSurat: "Kepala Biro AUAK UIN Siber Syekh Nurjati Cirebon",
      namaPenerima: "Kepala Biro AUAK",
      penanggungJawab: "Dr. H. Ahmad Fauzi, M.Ag.",
      perihal: "Laporan Rekapitulasi Kehadiran Tenaga Kependidikan Oktober 2026",
      kategori: "Laporan Internal",
      keterangan: "Laporan bulanan kepegawaian.",
      status: "Selesai",
      file: null,
      statusHistory: [
        {
          id: "st-o1",
          status: "Dalam Proses",
          note: "Draf surat disusun oleh staf TU.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-10-17T10:00:00.000Z"
        },
        {
          id: "st-o2",
          status: "Selesai",
          note: "Ditandatangani dan dikirim.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-10-18T15:00:00.000Z"
        }
      ],
      createdAt: "2026-10-17T10:00:00.000Z",
      updatedAt: "2026-10-18T15:00:00.000Z"
    },
    {
      id: "ltr-out-2",
      jenis: "keluar",
      nomorSurat: "002/UINSIBER/AKD/XI/2026",
      tanggalSurat: "2026-11-12",
      tujuanSurat: "Seluruh Ketua Program Studi",
      namaPenerima: "Ketua Program Studi S1 & PJJ",
      penanggungJawab: "Wakil Rektor I Bidang Akademik",
      perihal: "Edaran Jadwal Ujian Akhir Semester Ganjil Tahun Akademik 2026/2027",
      kategori: "Surat Edaran",
      keterangan: "Distribusi resmi melalui portal akademik dan persuratan.",
      status: "Selesai",
      file: null,
      statusHistory: [
        {
          id: "st-o3",
          status: "Dalam Proses",
          note: "Penyusunan edaran jadwal UAS.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-11-11T09:00:00.000Z"
        },
        {
          id: "st-o4",
          status: "Selesai",
          note: "Disahkan dan didistribusikan ke seluruh prodi.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-11-12T14:00:00.000Z"
        }
      ],
      createdAt: "2026-11-11T09:00:00.000Z",
      updatedAt: "2026-11-12T14:00:00.000Z"
    },
    {
      id: "ltr-out-3",
      jenis: "keluar",
      nomorSurat: "003/UINSIBER/ADM/XII/2026",
      tanggalSurat: "2026-12-01",
      tujuanSurat: "Tim Penjaminan Mutu Internal",
      namaPenerima: "Ketua LPM UIN Siber Syekh Nurjati Cirebon",
      penanggungJawab: "Dr. H. Ahmad Fauzi, M.Ag.",
      perihal: "Surat Tugas Tim Pendamping Akreditasi Program Studi PJJ",
      kategori: "Surat Tugas",
      keterangan: "Berlaku tanggal 1 s.d. 20 Desember 2026.",
      status: "Selesai",
      file: pdf3,
      statusHistory: [
        {
          id: "st-o5",
          status: "Diterima",
          note: "Permohonan penerbitan surat tugas dicatat.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-12-01T08:00:00.000Z"
        },
        {
          id: "st-o6",
          status: "Dalam Proses",
          note: "Draf surat tugas selesai disusun.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-12-01T10:30:00.000Z"
        },
        {
          id: "st-o7",
          status: "Menunggu Tanda Tangan",
          note: "Menunggu tanda tangan Kepala Bagian TU.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-12-01T13:00:00.000Z"
        },
        {
          id: "st-o8",
          status: "Selesai",
          note: "Surat tugas telah ditandatangani dan diarsipkan.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-12-01T15:45:00.000Z"
        }
      ],
      createdAt: "2026-12-01T08:00:00.000Z",
      updatedAt: "2026-12-01T15:45:00.000Z"
    },
    {
      id: "ltr-out-4",
      jenis: "keluar",
      nomorSurat: "004/UINSIBER/KMH/XII/2026",
      tanggalSurat: "2026-12-04",
      tujuanSurat: "Pusat Layanan Pembiayaan Pendidikan Kemendikbudristek",
      namaPenerima: "Koordinator Beasiswa KIP-Kuliah",
      penanggungJawab: "Bagian Kemahasiswaan & Alumni",
      perihal: "Pengantar Usulan Pencairan Beasiswa KIP-Kuliah Tahap II",
      kategori: "Surat Pengantar",
      keterangan: "Menunggu tanda tangan Wakil Rektor III.",
      status: "Menunggu Tanda Tangan",
      file: null,
      statusHistory: [
        {
          id: "st-o9",
          status: "Dalam Proses",
          note: "Verifikasi daftar penerima KIP-Kuliah.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-12-04T09:00:00.000Z"
        },
        {
          id: "st-o10",
          status: "Menunggu Tanda Tangan",
          note: "Dokumen telah naik ke meja Wakil Rektor III.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-12-05T11:20:00.000Z"
        }
      ],
      createdAt: "2026-12-04T09:00:00.000Z",
      updatedAt: "2026-12-05T11:20:00.000Z"
    },
    {
      id: "ltr-out-5",
      jenis: "keluar",
      nomorSurat: "005/UINSIBER/ADM/XII/2026",
      tanggalSurat: "2026-12-05",
      tujuanSurat: "Orang Tua / Wali Mahasiswa Penerima Beasiswa",
      namaPenerima: "Fajar Hidayatullah (NIM: 2408101009)",
      penanggungJawab: "Dr. H. Ahmad Fauzi, M.Ag.",
      perihal: "Surat Keterangan Aktif Kuliah Semester Ganjil 2026/2027",
      kategori: "Surat Keterangan",
      keterangan: "Untuk keperluan administrasi tunjangan instansi orang tua.",
      status: "Selesai",
      file: pdf4,
      statusHistory: [
        {
          id: "st-o11",
          status: "Diterima",
          note: "Permohonan keterangan aktif diterima.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-12-05T08:30:00.000Z"
        },
        {
          id: "st-o12",
          status: "Selesai",
          note: "Surat selesai dicetak dan ditandatangani.",
          updatedBy: "Staf Tata Usaha",
          updatedByRole: "admin",
          timestamp: "2026-12-05T16:10:00.000Z"
        }
      ],
      createdAt: "2026-12-05T08:30:00.000Z",
      updatedAt: "2026-12-05T16:10:00.000Z"
    }
  ];
  const letterNumbers = [
    {
      id: "num-1",
      nomorSurat: "001/UINSIBER/ADM/X/2026",
      nomorUrut: 1,
      kodeLembaga: "UINSIBER",
      kodeBagian: "ADM",
      bulanRomawi: "X",
      tahun: 2026,
      letterId: "ltr-out-1",
      perihal: "Laporan Rekapitulasi Kehadiran Tenaga Kependidikan Oktober 2026",
      createdBy: "Staf Tata Usaha",
      createdAt: "2026-10-18T10:00:00.000Z"
    },
    {
      id: "num-2",
      nomorSurat: "002/UINSIBER/AKD/XI/2026",
      nomorUrut: 2,
      kodeLembaga: "UINSIBER",
      kodeBagian: "AKD",
      bulanRomawi: "XI",
      tahun: 2026,
      letterId: "ltr-out-2",
      perihal: "Edaran Jadwal Ujian Akhir Semester Ganjil Tahun Akademik 2026/2027",
      createdBy: "Staf Tata Usaha",
      createdAt: "2026-11-12T09:00:00.000Z"
    },
    {
      id: "num-3",
      nomorSurat: "003/UINSIBER/ADM/XII/2026",
      nomorUrut: 3,
      kodeLembaga: "UINSIBER",
      kodeBagian: "ADM",
      bulanRomawi: "XII",
      tahun: 2026,
      letterId: "ltr-out-3",
      perihal: "Surat Tugas Tim Pendamping Akreditasi Program Studi PJJ",
      createdBy: "Staf Tata Usaha",
      createdAt: "2026-12-01T08:00:00.000Z"
    },
    {
      id: "num-4",
      nomorSurat: "004/UINSIBER/KMH/XII/2026",
      nomorUrut: 4,
      kodeLembaga: "UINSIBER",
      kodeBagian: "KMH",
      bulanRomawi: "XII",
      tahun: 2026,
      letterId: "ltr-out-4",
      perihal: "Pengantar Usulan Pencairan Beasiswa KIP-Kuliah Tahap II",
      createdBy: "Staf Tata Usaha",
      createdAt: "2026-12-04T09:00:00.000Z"
    },
    {
      id: "num-5",
      nomorSurat: "005/UINSIBER/ADM/XII/2026",
      nomorUrut: 5,
      kodeLembaga: "UINSIBER",
      kodeBagian: "ADM",
      bulanRomawi: "XII",
      tahun: 2026,
      letterId: "ltr-out-5",
      perihal: "Surat Keterangan Aktif Kuliah Semester Ganjil 2026/2027",
      createdBy: "Staf Tata Usaha",
      createdAt: "2026-12-05T08:30:00.000Z"
    }
  ];
  const activities = [
    {
      id: "act-1",
      userId: "usr-admin-1",
      userName: "Staf Tata Usaha Pusat",
      userRole: "admin",
      action: "Mencatat surat masuk baru",
      target: "421.4/112/DISDIK/XII/2026 - Kerja Sama PPL Terpadu",
      timestamp: "2026-12-06T08:15:00.000Z"
    },
    {
      id: "act-2",
      userId: "usr-admin-1",
      userName: "Staf Tata Usaha Pusat",
      userRole: "admin",
      action: "Menyelesaikan penerbitan surat keluar",
      target: "005/UINSIBER/ADM/XII/2026",
      timestamp: "2026-12-05T16:10:00.000Z"
    },
    {
      id: "act-3",
      userId: "usr-admin-1",
      userName: "Staf Tata Usaha Pusat",
      userRole: "admin",
      action: "Memperbarui status ke Menunggu Tanda Tangan",
      target: "004/UINSIBER/KMH/XII/2026",
      timestamp: "2026-12-05T11:20:00.000Z"
    },
    {
      id: "act-4",
      userId: "usr-admin-1",
      userName: "Staf Tata Usaha Pusat",
      userRole: "admin",
      action: "Memproses pengajuan surat mahasiswa",
      target: "REQ-MHS/2026/004 - Muhammad Rizky Pratama",
      timestamp: "2026-12-05T09:05:00.000Z"
    }
  ];
  const notifications = [
    {
      id: "notif-1",
      title: "Surat Masuk Baru Dicatat",
      message: "Surat dari Dinas Pendidikan Provinsi Jawa Barat telah diterima.",
      statusType: "Diterima",
      letterId: "ltr-in-6",
      forRole: "admin",
      readByUserIds: [],
      timestamp: "2026-12-06T08:15:00.000Z"
    },
    {
      id: "notif-2",
      title: "Menunggu Tanda Tangan",
      message: "Surat 004/UINSIBER/KMH/XII/2026 menunggu tanda tangan pimpinan.",
      statusType: "Menunggu Tanda Tangan",
      letterId: "ltr-out-4",
      forRole: "admin",
      readByUserIds: [],
      timestamp: "2026-12-05T11:20:00.000Z"
    },
    {
      id: "notif-3",
      title: "Surat Selesai Diterbitkan",
      message: "Surat Keterangan Aktif Kuliah (005/UINSIBER/ADM/XII/2026) siap diunduh.",
      statusType: "Selesai",
      letterId: "ltr-out-5",
      forRole: "all",
      readByUserIds: [],
      timestamp: "2026-12-05T16:10:00.000Z"
    }
  ];
  return {
    users,
    letters,
    letterNumbers,
    settings: defaultSettings,
    activities,
    notifications
  };
}
function syncEnvAdmin(db) {
  const envAdminPass = process.env.ADMIN_INITIAL_PASSWORD;
  if (envAdminPass && envAdminPass.trim().length >= 4 && !db.users.some((u) => u.role === "admin")) {
    db.users.push({
      id: "usr-admin-1",
      nama: "Staf Tata Usaha Pusat",
      email: "admin@uinsiber.ac.id",
      role: "admin",
      jabatan: "Admin Tata Usaha",
      aktif: true,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      passwordHash: hashPassword(envAdminPass.trim())
    });
    return true;
  }
  return false;
}
function resolveEnvSessionSecret() {
  const raw = (process.env.SESSION_SECRET || "").trim();
  if (!raw) return null;
  if (raw.length >= 32) return raw;
  return crypto.createHash("sha256").update(raw, "utf8").digest("hex");
}
var fallbackSecret = resolveEnvSessionSecret() || crypto.randomBytes(32).toString("hex");
var cachedDb = null;
var cachedSessionSecret = null;
async function getSessionSecret() {
  const envSecret = resolveEnvSessionSecret();
  if (envSecret) {
    return envSecret;
  }
  if (cachedSessionSecret) return cachedSessionSecret;
  const driver = getStorageDriver();
  if (driver === "postgres") {
    await ensurePgSchema();
    const pool = await getPool();
    const res = await pool.query(
      "SELECT data FROM arsipku_store WHERE id = $1",
      ["session_secret"]
    );
    const existing = res.rows[0]?.data?.secret;
    if (existing && existing.length >= 32) {
      cachedSessionSecret = existing;
      return existing;
    }
    const generated = crypto.randomBytes(32).toString("hex");
    await pool.query(
      `INSERT INTO arsipku_store (id, data, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id) DO NOTHING`,
      ["session_secret", JSON.stringify({ secret: generated })]
    );
    const recheck = await pool.query(
      "SELECT data FROM arsipku_store WHERE id = $1",
      ["session_secret"]
    );
    cachedSessionSecret = recheck.rows[0]?.data?.secret || generated;
    return cachedSessionSecret;
  }
  if (driver === "kv") {
    const existing = await kvCommand(["GET", "arsipku:session_secret"]);
    if (typeof existing === "string" && existing.length >= 32) {
      cachedSessionSecret = existing;
      return existing;
    }
    const generated = crypto.randomBytes(32).toString("hex");
    await kvCommand(["SETNX", "arsipku:session_secret", generated]);
    const recheck = await kvCommand(["GET", "arsipku:session_secret"]);
    cachedSessionSecret = typeof recheck === "string" && recheck.length >= 32 ? recheck : generated;
    return cachedSessionSecret;
  }
  if (!process.env.VERCEL) {
    const secretFile = path.resolve(DATA_DIR, ".session-secret");
    try {
      if (fs.existsSync(secretFile)) {
        const stored = fs.readFileSync(secretFile, "utf8").trim();
        if (stored.length >= 32) {
          cachedSessionSecret = stored;
          return stored;
        }
      }
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(secretFile, fallbackSecret, { encoding: "utf8", mode: 384 });
    } catch {
    }
  }
  cachedSessionSecret = fallbackSecret;
  return cachedSessionSecret;
}
async function loadDb() {
  const driver = getStorageDriver();
  if (driver === "postgres") {
    await ensurePgSchema();
    const pool = await getPool();
    const res = await pool.query(
      "SELECT data FROM arsipku_store WHERE id = $1",
      ["main"]
    );
    if (res.rows.length === 0) {
      const initial = createInitialDatabase();
      await pool.query(
        `INSERT INTO arsipku_store (id, data, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (id) DO NOTHING`,
        ["main", JSON.stringify(initial)]
      );
      const inserted = await pool.query(
        "SELECT data FROM arsipku_store WHERE id = $1",
        ["main"]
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
  if (driver === "kv") {
    const raw = await kvCommand(["GET", "arsipku:db"]);
    if (typeof raw === "string" && raw.length > 0) {
      try {
        const parsed = JSON.parse(raw);
        if (syncEnvAdmin(parsed)) {
          await saveDb(parsed);
        }
        cachedDb = parsed;
        return parsed;
      } catch {
      }
    }
    const initial = createInitialDatabase();
    await saveDb(initial);
    cachedDb = initial;
    return initial;
  }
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
    const raw = fs.readFileSync(DB_FILE, "utf8");
    const parsed = JSON.parse(raw);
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
async function saveDb(db) {
  cachedDb = db;
  const driver = getStorageDriver();
  if (driver === "postgres") {
    await ensurePgSchema();
    const pool = await getPool();
    await pool.query(
      `INSERT INTO arsipku_store (id, data, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id)
       DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
      ["main", JSON.stringify(db)]
    );
    return;
  }
  if (driver === "kv") {
    await kvCommand(["SET", "arsipku:db", JSON.stringify(db)]);
    return;
  }
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), "utf8");
  fs.renameSync(tmp, DB_FILE);
}
async function saveUploadedFileBuffer(storedName, originalName, mimeType, buffer) {
  const driver = getStorageDriver();
  try {
    if (!fs.existsSync(UPLOADS_DIR)) {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    }
    const targetPath = path.resolve(UPLOADS_DIR, storedName);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
      throw new Error("Lokasi file tidak valid.");
    }
    fs.writeFileSync(targetPath, buffer);
  } catch (err) {
    if (driver === "file") {
      throw err;
    }
  }
  if (driver === "postgres") {
    await ensurePgSchema();
    const pool = await getPool();
    await pool.query(
      `INSERT INTO arsipku_files (stored_name, original_name, mime_type, data_base64, size_bytes)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (stored_name)
       DO UPDATE SET original_name = EXCLUDED.original_name, mime_type = EXCLUDED.mime_type, data_base64 = EXCLUDED.data_base64, size_bytes = EXCLUDED.size_bytes`,
      [storedName, originalName, mimeType, buffer.toString("base64"), buffer.length]
    );
  } else if (driver === "kv") {
    await kvCommand([
      "SET",
      `arsipku:file:${storedName}`,
      JSON.stringify({
        originalName,
        mimeType,
        dataBase64: buffer.toString("base64")
      })
    ]);
  }
}
async function readUploadedFileBuffer(storedName) {
  const safeName = path.basename(storedName);
  const resolved = path.resolve(UPLOADS_DIR, safeName);
  if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
    return { buffer: fs.readFileSync(resolved) };
  }
  const driver = getStorageDriver();
  if (driver === "postgres") {
    await ensurePgSchema();
    const pool = await getPool();
    const res = await pool.query(
      "SELECT original_name, mime_type, data_base64 FROM arsipku_files WHERE stored_name = $1",
      [safeName]
    );
    if (res.rows[0]) {
      return {
        buffer: Buffer.from(res.rows[0].data_base64, "base64"),
        mimeType: res.rows[0].mime_type,
        originalName: res.rows[0].original_name
      };
    }
  } else if (driver === "kv") {
    const raw = await kvCommand(["GET", `arsipku:file:${safeName}`]);
    if (typeof raw === "string" && raw.length > 0) {
      const parsed = JSON.parse(raw);
      return {
        buffer: Buffer.from(parsed.dataBase64, "base64"),
        mimeType: parsed.mimeType,
        originalName: parsed.originalName
      };
    }
  }
  const sampleSpec = SAMPLE_PDF_SPECS[safeName];
  if (sampleSpec) {
    return {
      buffer: createSamplePdfBuffer(sampleSpec.title, sampleSpec.nomor, sampleSpec.contentLine),
      mimeType: "application/pdf",
      originalName: safeName
    };
  }
  return null;
}

// server/app.ts
var ROMAN_MONTHS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
var MONTH_NAMES_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
var VALID_STATUSES = [
  "Diterima",
  "Dalam Proses",
  "Menunggu Tanda Tangan",
  "Selesai",
  "Ditolak"
];
function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
function signToken(payload, secret) {
  const data = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto2.createHmac("sha256", secret).update(data).digest("base64url");
  return `${data}.${sig}`;
}
function verifyToken(token, secret) {
  try {
    const [data, sig] = token.split(".");
    if (!data || !sig) return null;
    const expectedSig = crypto2.createHmac("sha256", secret).update(data).digest("base64url");
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto2.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
    if (!parsed.userId || !parsed.role || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
function toPublicUser(user) {
  const { passwordHash: _ph, ...rest } = user;
  return rest;
}
function generateNextLetterNumber(db, tanggalSurat, kodeBagianOverride) {
  const dateObj = new Date(tanggalSurat || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10));
  const validDate = Number.isNaN(dateObj.getTime()) ? /* @__PURE__ */ new Date() : dateObj;
  const tahun = validDate.getFullYear();
  const monthIdx = validDate.getMonth();
  const bulanRomawi = ROMAN_MONTHS[monthIdx] || "XII";
  const kodeLembaga = (db.settings.kodeLembaga || "UINSIBER").trim().toUpperCase();
  const kodeBagian = (kodeBagianOverride || db.settings.kodeBagian || "ADM").trim().toUpperCase();
  const digits = Math.max(2, Math.min(5, Number(db.settings.digitNomorUrut) || 3));
  const relevantNumbers = db.settings.resetTahunan ? db.letterNumbers.filter((n) => n.tahun === tahun) : db.letterNumbers;
  let nextSeq = relevantNumbers.reduce((max, item) => Math.max(max, item.nomorUrut), 0) + 1;
  const formatTemplate = db.settings.formatNomorSurat || "{NOMOR}/{LEMBAGA}/{BAGIAN}/{ROMAWI}/{TAHUN}";
  const buildCandidate = (seq) => {
    const padded = String(seq).padStart(digits, "0");
    return formatTemplate.replace("{NOMOR}", padded).replace("{LEMBAGA}", kodeLembaga).replace("{BAGIAN}", kodeBagian).replace("{ROMAWI}", bulanRomawi).replace("{TAHUN}", String(tahun));
  };
  let candidate = buildCandidate(nextSeq);
  const existingSet = /* @__PURE__ */ new Set([
    ...db.letterNumbers.map((n) => n.nomorSurat),
    ...db.letters.map((l) => l.nomorSurat)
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
    tahun
  };
}
function generateNextAgendaNumber(db, tahun) {
  const prefix = `AGD/${tahun}/`;
  const existing = db.letters.filter((l) => l.nomorAgenda && l.nomorAgenda.startsWith(prefix)).map((l) => {
    const part = l.nomorAgenda.slice(prefix.length);
    return Number.parseInt(part, 10) || 0;
  });
  const next = (existing.length ? Math.max(...existing) : 0) + 1;
  return `${prefix}${String(next).padStart(3, "0")}`;
}
function addActivity(db, user, action, target) {
  db.activities.unshift({
    id: crypto2.randomUUID(),
    userId: user.id,
    userName: user.nama,
    userRole: user.role,
    action,
    target,
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  });
  if (db.activities.length > 80) {
    db.activities = db.activities.slice(0, 80);
  }
}
function addNotification(db, title, message, statusType, forRole, letterId, targetUserId) {
  db.notifications.unshift({
    id: crypto2.randomUUID(),
    title,
    message,
    statusType,
    letterId,
    forRole,
    targetUserId,
    readByUserIds: [],
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  });
  if (db.notifications.length > 60) {
    db.notifications = db.notifications.slice(0, 60);
  }
}
async function saveBase64Upload(fileInput, uploadedBy) {
  if (!fileInput || !fileInput.base64Data) return null;
  const allowedMimes = /* @__PURE__ */ new Set([
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/jpg",
    "image/webp"
  ]);
  const extMap = {
    "application/pdf": ".pdf",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/webp": ".webp"
  };
  if (!allowedMimes.has(fileInput.mimeType)) {
    throw new Error("Format file tidak didukung. Gunakan PDF, PNG, JPG, atau WEBP.");
  }
  const rawBase64 = fileInput.base64Data.includes(",") ? fileInput.base64Data.split(",")[1] : fileInput.base64Data;
  const buffer = Buffer.from(rawBase64, "base64");
  if (buffer.length === 0) {
    throw new Error("File unggahan kosong.");
  }
  if (buffer.length > 10 * 1024 * 1024) {
    throw new Error("Ukuran file maksimal 10 MB.");
  }
  const ext = extMap[fileInput.mimeType] || ".pdf";
  const storedName = `${crypto2.randomUUID()}${ext}`;
  const safeOriginal = path2.basename(fileInput.originalName || `dokumen${ext}`).replace(/[^\w.\- ()]/g, "_");
  await saveUploadedFileBuffer(storedName, safeOriginal, fileInput.mimeType, buffer);
  return {
    id: crypto2.randomUUID(),
    originalName: safeOriginal,
    storedName,
    mimeType: fileInput.mimeType,
    size: buffer.length,
    uploadedAt: (/* @__PURE__ */ new Date()).toISOString(),
    uploadedBy
  };
}
function parseCookies(cookieHeader) {
  if (!cookieHeader) return {};
  const result = {};
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try {
        result[k] = decodeURIComponent(v);
      } catch {
        result[k] = v;
      }
    }
  }
  return result;
}
function isHttpsRequest(req) {
  const forwardedProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
  if (forwardedProto === "https") return true;
  if (forwardedProto === "http") return false;
  const socket = req.socket || req.connection;
  return Boolean(socket?.encrypted || process.env.VERCEL);
}
function isCrossSiteIframeContext(req) {
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").toLowerCase();
  const secFetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();
  const secFetchDest = String(req.headers["sec-fetch-dest"] || "").toLowerCase();
  return host.includes(".run.app") || secFetchSite === "cross-site" || secFetchDest === "iframe";
}
function setSessionCookie(req, res, token) {
  const isHttps = isHttpsRequest(req);
  const parts = [
    `arsipku_session=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    `Max-Age=${7 * 24 * 60 * 60}`
  ];
  if (isHttps && isCrossSiteIframeContext(req)) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else if (isHttps) {
    parts.push("Secure", "SameSite=Lax");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}
function clearSessionCookie(req, res) {
  const isHttps = isHttpsRequest(req);
  const parts = ["arsipku_session=", "Path=/", "HttpOnly", "Max-Age=0"];
  if (isHttps && isCrossSiteIframeContext(req)) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else if (isHttps) {
    parts.push("Secure", "SameSite=Lax");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}
function createApiApp() {
  const app2 = express();
  app2.set("trust proxy", 1);
  app2.use(express.json({ limit: "16mb" }));
  app2.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      storageDriver: getStorageDriver(),
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  app2.use(
    "/api",
    asyncHandler(async (req, _res, next) => {
      req.db = await loadDb();
      next();
    })
  );
  function extractTokenFromRequest(req) {
    const authHeader = String(req.headers.authorization || "");
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (bearerMatch && bearerMatch[1]) {
      return { token: bearerMatch[1].trim(), usedCookie: false };
    }
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.arsipku_session) {
      return { token: cookies.arsipku_session.trim(), usedCookie: true };
    }
    return { token: "", usedCookie: false };
  }
  const requireAuth = asyncHandler(async (req, res, next) => {
    const db = req.db;
    const { token, usedCookie } = extractTokenFromRequest(req);
    if (usedCookie && ["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
      const hasCustomHeader = req.headers["x-requested-with"] === "XMLHttpRequest";
      if (!hasCustomHeader) {
        return res.status(403).json({ error: "Header keamanan permintaan tidak valid." });
      }
    }
    if (!token) {
      return res.status(401).json({ error: "Sesi tidak ditemukan. Silakan masuk kembali." });
    }
    const secret = await getSessionSecret();
    const payload = verifyToken(token, secret);
    if (!payload) {
      if (usedCookie || req.headers.cookie?.includes("arsipku_session=")) {
        clearSessionCookie(req, res);
      }
      return res.status(401).json({ error: "Sesi tidak valid atau telah kedaluwarsa." });
    }
    const user = db.users.find((u) => u.id === payload.userId && u.aktif);
    if (!user) {
      if (usedCookie || req.headers.cookie?.includes("arsipku_session=")) {
        clearSessionCookie(req, res);
      }
      return res.status(401).json({ error: "Akun tidak ditemukan atau dinonaktifkan." });
    }
    req.currentUser = user;
    next();
  });
  function requireAdmin(req, res, next) {
    if (!req.currentUser || req.currentUser.role !== "admin") {
      return res.status(403).json({ error: "Akses ditolak. Fitur ini khusus Admin / Staf Tata Usaha." });
    }
    next();
  }
  app2.get(
    "/api/auth/status",
    asyncHandler(async (req, res) => {
      const db = req.db;
      const hasAdmin = db.users.some((u) => u.role === "admin");
      let activeUser = null;
      const { token, usedCookie } = extractTokenFromRequest(req);
      if (token) {
        const secret = await getSessionSecret();
        const payload = verifyToken(token, secret);
        if (payload) {
          const found = db.users.find((u) => u.id === payload.userId && u.aktif);
          if (found) {
            activeUser = toPublicUser(found);
          }
        }
        if (usedCookie && !activeUser) {
          clearSessionCookie(req, res);
        }
      }
      res.json({
        needsAdminSetup: !hasAdmin,
        institutionName: db.settings.namaLembaga,
        hasUsers: db.users.length > 0,
        storageDriver: getStorageDriver(),
        authenticated: Boolean(activeUser),
        user: activeUser
      });
    })
  );
  app2.post(
    "/api/auth/setup-admin",
    asyncHandler(async (req, res) => {
      const db = req.db;
      const hasAdmin = db.users.some((u) => u.role === "admin");
      if (hasAdmin) {
        return res.status(409).json({ error: "Akun Admin sudah terdaftar. Silakan masuk menggunakan email dan password." });
      }
      const { nama, email, password, jabatan } = req.body || {};
      if (!nama || !email || !password || String(password).length < 6) {
        return res.status(400).json({ error: "Nama, email, dan password (minimal 6 karakter) wajib diisi." });
      }
      const cleanEmail = String(email).trim().toLowerCase();
      if (!cleanEmail.includes("@")) {
        return res.status(400).json({ error: "Format email tidak valid." });
      }
      if (db.users.some((u) => u.email === cleanEmail)) {
        return res.status(409).json({ error: "Email sudah digunakan oleh pengguna lain." });
      }
      const adminUser = {
        id: "usr-admin-1",
        nama: String(nama).trim(),
        email: cleanEmail,
        role: "admin",
        jabatan: String(jabatan || "Admin Tata Usaha").trim(),
        aktif: true,
        createdAt: (/* @__PURE__ */ new Date()).toISOString(),
        passwordHash: hashPassword(String(password))
      };
      db.users.push(adminUser);
      addActivity(db, adminUser, "Mengaktifkan akun Admin TU pertama", adminUser.email);
      await saveDb(db);
      const secret = await getSessionSecret();
      const token = signToken(
        { userId: adminUser.id, role: adminUser.role, exp: Date.now() + 7 * 86400 * 1e3 },
        secret
      );
      setSessionCookie(req, res, token);
      res.json({ token, user: toPublicUser(adminUser) });
    })
  );
  app2.post(
    "/api/auth/register-mahasiswa",
    asyncHandler(async (req, res) => {
      const db = req.db;
      const { nama, email, password, nim, prodi, fakultas } = req.body || {};
      if (!nama || !email || !password || !nim || !prodi) {
        return res.status(400).json({ error: "Nama, NIM, Program Studi, Email, dan Password wajib diisi." });
      }
      if (String(password).length < 6) {
        return res.status(400).json({ error: "Password minimal 6 karakter." });
      }
      const cleanEmail = String(email).trim().toLowerCase();
      if (!cleanEmail.includes("@")) {
        return res.status(400).json({ error: "Format email tidak valid." });
      }
      if (db.users.some((u) => u.email === cleanEmail)) {
        return res.status(409).json({ error: "Email sudah terdaftar. Silakan masuk atau gunakan email lain." });
      }
      const mhsUser = {
        id: `usr-mhs-${crypto2.randomUUID().slice(0, 8)}`,
        nama: String(nama).trim(),
        email: cleanEmail,
        role: "mahasiswa",
        jabatan: "Mahasiswa",
        nim: String(nim).trim(),
        prodi: String(prodi).trim(),
        fakultas: String(fakultas || "FITK").trim(),
        aktif: true,
        createdAt: (/* @__PURE__ */ new Date()).toISOString(),
        passwordHash: hashPassword(String(password))
      };
      db.users.push(mhsUser);
      addActivity(db, mhsUser, "Mendaftar akun Mahasiswa", `${mhsUser.nama} (${mhsUser.nim})`);
      await saveDb(db);
      const secret = await getSessionSecret();
      const token = signToken(
        { userId: mhsUser.id, role: mhsUser.role, exp: Date.now() + 7 * 86400 * 1e3 },
        secret
      );
      setSessionCookie(req, res, token);
      res.status(201).json({ token, user: toPublicUser(mhsUser) });
    })
  );
  app2.post(
    "/api/auth/login",
    asyncHandler(async (req, res) => {
      const db = req.db;
      const { email, password } = req.body || {};
      if (!email || !password) {
        return res.status(400).json({ error: "Email dan password wajib diisi." });
      }
      const cleanEmail = String(email).trim().toLowerCase();
      const user = db.users.find((u) => u.email === cleanEmail);
      if (!user || !verifyPassword(String(password), user.passwordHash)) {
        return res.status(401).json({ error: "Email atau password salah." });
      }
      if (!user.aktif) {
        return res.status(403).json({ error: "Akun Anda sedang dinonaktifkan oleh Admin." });
      }
      const secret = await getSessionSecret();
      const token = signToken(
        { userId: user.id, role: user.role, exp: Date.now() + 7 * 86400 * 1e3 },
        secret
      );
      setSessionCookie(req, res, token);
      addActivity(
        db,
        user,
        "Masuk ke sistem ARSIPKU",
        user.role === "admin" ? "Portal Admin TU" : "Portal Mahasiswa"
      );
      await saveDb(db);
      res.json({ token, user: toPublicUser(user) });
    })
  );
  app2.get("/api/auth/me", requireAuth, (req, res) => {
    res.json({ user: toPublicUser(req.currentUser) });
  });
  app2.post("/api/auth/logout", (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });
  app2.get("/api/institution-public", (req, res) => {
    const db = req.db;
    res.json({
      namaLembaga: db.settings.namaLembaga,
      singkatanLembaga: db.settings.singkatanLembaga,
      alamatLembaga: db.settings.alamatLembaga,
      logoDataUrl: db.settings.logoDataUrl
    });
  });
  app2.get("/api/dashboard", requireAuth, (req, res) => {
    const db = req.db;
    const user = req.currentUser;
    const scopedLetters = user.role === "admin" ? db.letters : db.letters.filter(
      (l) => l.submittedByUserId === user.id || user.nim && l.nim === user.nim
    );
    const totalMasuk = scopedLetters.filter((l) => l.jenis === "masuk").length;
    const totalKeluar = scopedLetters.filter((l) => l.jenis === "keluar").length;
    const totalArsip = scopedLetters.length;
    const diterima = scopedLetters.filter((l) => l.status === "Diterima").length;
    const dalamProses = scopedLetters.filter((l) => l.status === "Dalam Proses").length;
    const menungguTtd = scopedLetters.filter((l) => l.status === "Menunggu Tanda Tangan").length;
    const selesai = scopedLetters.filter((l) => l.status === "Selesai").length;
    const ditolak = scopedLetters.filter((l) => l.status === "Ditolak").length;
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
        masuk: mLetters.filter((l) => l.jenis === "masuk").length,
        keluar: mLetters.filter((l) => l.jenis === "keluar").length
      };
    });
    const recentLetters = [...scopedLetters].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()).slice(0, 5);
    const recentActivities = (user.role === "admin" ? db.activities : db.activities.filter((a) => a.userId === user.id)).slice(0, 8);
    const stats = {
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
      recentActivities
    };
    res.json(stats);
  });
  app2.get("/api/letters", requireAuth, (req, res) => {
    const db = req.db;
    const user = req.currentUser;
    const { jenis, status, kategori, search, tahun, startDate, endDate } = req.query;
    let list = user.role === "admin" ? [...db.letters] : db.letters.filter(
      (l) => l.submittedByUserId === user.id || user.nim && l.nim === user.nim
    );
    if (jenis && (jenis === "masuk" || jenis === "keluar")) {
      list = list.filter((l) => l.jenis === jenis);
    }
    if (status && status !== "Semua") {
      list = list.filter((l) => l.status === status);
    }
    if (kategori && kategori !== "Semua") {
      list = list.filter((l) => l.kategori === kategori);
    }
    if (tahun && tahun !== "Semua") {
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
        (l) => l.nomorSurat.toLowerCase().includes(q) || (l.nomorAgenda || "").toLowerCase().includes(q) || l.perihal.toLowerCase().includes(q) || (l.asalSurat || "").toLowerCase().includes(q) || (l.tujuanSurat || "").toLowerCase().includes(q) || (l.namaPenerima || "").toLowerCase().includes(q) || (l.submittedByName || "").toLowerCase().includes(q) || (l.nim || "").toLowerCase().includes(q) || l.kategori.toLowerCase().includes(q)
      );
    }
    list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    res.json({ letters: list });
  });
  app2.get("/api/numbering/preview", requireAuth, (req, res) => {
    const db = req.db;
    const tanggalSurat = String(req.query.tanggalSurat || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10));
    const kodeBagian = req.query.kodeBagian ? String(req.query.kodeBagian) : void 0;
    const generated = generateNextLetterNumber(db, tanggalSurat, kodeBagian);
    const tahun = generated.tahun;
    const nextAgenda = generateNextAgendaNumber(db, tahun);
    res.json({
      ...generated,
      nextAgenda
    });
  });
  app2.get("/api/numbering", requireAuth, requireAdmin, (req, res) => {
    const db = req.db;
    const sorted = [...db.letterNumbers].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    res.json({
      numbers: sorted,
      settings: db.settings
    });
  });
  app2.post(
    "/api/letters/masuk",
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const db = req.db;
      const user = req.currentUser;
      const {
        nomorAgenda,
        nomorSurat,
        tanggalSurat,
        tanggalDiterima,
        asalSurat,
        perihal,
        kategori,
        keterangan,
        fileUpload
      } = req.body || {};
      if (!nomorSurat || !tanggalSurat || !tanggalDiterima || !asalSurat || !perihal || !kategori) {
        return res.status(400).json({ error: "Mohon lengkapi seluruh kolom wajib pada formulir surat masuk." });
      }
      let attachment = null;
      try {
        attachment = await saveBase64Upload(fileUpload, user.nama);
      } catch (err) {
        return res.status(400).json({ error: err instanceof Error ? err.message : "Gagal mengunggah file." });
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const year = new Date(tanggalDiterima).getFullYear() || 2026;
      const finalAgenda = String(nomorAgenda || generateNextAgendaNumber(db, year)).trim();
      const record = {
        id: `ltr-in-${crypto2.randomUUID().slice(0, 8)}`,
        jenis: "masuk",
        nomorAgenda: finalAgenda,
        nomorSurat: String(nomorSurat).trim(),
        tanggalSurat: String(tanggalSurat),
        tanggalDiterima: String(tanggalDiterima),
        asalSurat: String(asalSurat).trim(),
        perihal: String(perihal).trim(),
        kategori: String(kategori).trim(),
        keterangan: String(keterangan || "").trim(),
        status: "Diterima",
        file: attachment,
        statusHistory: [
          {
            id: crypto2.randomUUID(),
            status: "Diterima",
            note: "Surat masuk dicatat oleh bagian Tata Usaha.",
            updatedBy: user.nama,
            updatedByRole: user.role,
            timestamp: now
          }
        ],
        createdAt: now,
        updatedAt: now
      };
      db.letters.unshift(record);
      addActivity(db, user, "Mencatat surat masuk baru", `${record.nomorSurat} - ${record.perihal}`);
      addNotification(
        db,
        "Surat Masuk Baru Dicatat",
        `${record.nomorSurat} dari ${record.asalSurat} telah tercatat.`,
        "Diterima",
        "admin",
        record.id
      );
      await saveDb(db);
      res.status(201).json({ letter: record });
    })
  );
  app2.post(
    "/api/letters/keluar",
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const db = req.db;
      const user = req.currentUser;
      const {
        tanggalSurat,
        tujuanSurat,
        namaPenerima,
        perihal,
        kategori,
        penanggungJawab,
        keterangan,
        kodeBagian,
        fileUpload
      } = req.body || {};
      if (!tanggalSurat || !tujuanSurat || !namaPenerima || !perihal || !kategori || !penanggungJawab) {
        return res.status(400).json({ error: "Mohon lengkapi seluruh kolom wajib pada formulir surat keluar." });
      }
      let attachment = null;
      try {
        attachment = await saveBase64Upload(fileUpload, user.nama);
      } catch (err) {
        return res.status(400).json({ error: err instanceof Error ? err.message : "Gagal mengunggah file." });
      }
      const generated = generateNextLetterNumber(
        db,
        String(tanggalSurat),
        kodeBagian ? String(kodeBagian) : void 0
      );
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const recordId = `ltr-out-${crypto2.randomUUID().slice(0, 8)}`;
      const record = {
        id: recordId,
        jenis: "keluar",
        nomorSurat: generated.nomorSurat,
        tanggalSurat: String(tanggalSurat),
        tujuanSurat: String(tujuanSurat).trim(),
        namaPenerima: String(namaPenerima).trim(),
        penanggungJawab: String(penanggungJawab).trim(),
        perihal: String(perihal).trim(),
        kategori: String(kategori).trim(),
        keterangan: String(keterangan || "").trim(),
        status: "Dalam Proses",
        file: attachment,
        statusHistory: [
          {
            id: crypto2.randomUUID(),
            status: "Diterima",
            note: `Nomor surat otomatis diterbitkan: ${generated.nomorSurat}`,
            updatedBy: user.nama,
            updatedByRole: user.role,
            timestamp: now
          },
          {
            id: crypto2.randomUUID(),
            status: "Dalam Proses",
            note: "Surat keluar sedang disusun oleh petugas Tata Usaha.",
            updatedBy: user.nama,
            updatedByRole: user.role,
            timestamp: now
          }
        ],
        createdAt: now,
        updatedAt: now
      };
      db.letters.unshift(record);
      db.letterNumbers.unshift({
        id: `num-${crypto2.randomUUID().slice(0, 8)}`,
        nomorSurat: generated.nomorSurat,
        nomorUrut: generated.nomorUrut,
        kodeLembaga: generated.kodeLembaga,
        kodeBagian: generated.kodeBagian,
        bulanRomawi: generated.bulanRomawi,
        tahun: generated.tahun,
        letterId: recordId,
        perihal: record.perihal,
        createdBy: user.nama,
        createdAt: now
      });
      addActivity(db, user, "Membuat surat keluar baru", `${record.nomorSurat} - ${record.perihal}`);
      addNotification(
        db,
        "Surat Keluar Mulai Diproses",
        `Surat ${record.nomorSurat} (${record.perihal}) telah dibuat dan sedang diproses.`,
        "Dalam Proses",
        "admin",
        record.id
      );
      await saveDb(db);
      res.status(201).json({ letter: record });
    })
  );
  app2.post(
    "/api/letters/request",
    requireAuth,
    asyncHandler(async (req, res) => {
      const db = req.db;
      const user = req.currentUser;
      const { kategori, perihal, tujuanSurat, keterangan, nim, prodi, fakultas, fileUpload } = req.body || {};
      if (!kategori || !perihal || !tujuanSurat) {
        return res.status(400).json({ error: "Kategori, Perihal, dan Tujuan Surat wajib diisi." });
      }
      let attachment = null;
      try {
        attachment = await saveBase64Upload(fileUpload, user.nama);
      } catch (err) {
        return res.status(400).json({ error: err instanceof Error ? err.message : "Gagal mengunggah file." });
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const today = now.slice(0, 10);
      const year = (/* @__PURE__ */ new Date()).getFullYear();
      const nomorAgenda = generateNextAgendaNumber(db, year);
      const reqNum = `REQ-MHS/${year}/${nomorAgenda.split("/").pop()}`;
      const mhsNim = String(nim || user.nim || "-").trim();
      const mhsProdi = String(prodi || user.prodi || "-").trim();
      const mhsFakultas = String(fakultas || user.fakultas || "UIN Siber").trim();
      const record = {
        id: `ltr-req-${crypto2.randomUUID().slice(0, 8)}`,
        jenis: "masuk",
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
        keterangan: String(keterangan || "").trim(),
        status: "Diterima",
        file: attachment,
        statusHistory: [
          {
            id: crypto2.randomUUID(),
            status: "Diterima",
            note: `Pengajuan surat dari mahasiswa ${user.nama} (${mhsNim} \xB7 ${mhsProdi}) diterima oleh sistem.`,
            updatedBy: user.nama,
            updatedByRole: user.role,
            timestamp: now
          }
        ],
        createdAt: now,
        updatedAt: now
      };
      db.letters.unshift(record);
      addActivity(
        db,
        user,
        "Mengajukan permohonan surat baru",
        `${record.kategori} - ${record.perihal}`
      );
      addNotification(
        db,
        "Pengajuan Surat Mahasiswa Baru",
        `${user.nama} (${mhsNim}) mengajukan ${record.kategori}: ${record.perihal}.`,
        "Diterima",
        "admin",
        record.id
      );
      addNotification(
        db,
        "Pengajuan Surat Berhasil Dikirim",
        `Permohonan "${record.perihal}" telah dicatat dengan nomor ${record.nomorAgenda}.`,
        "Diterima",
        "mahasiswa",
        record.id,
        user.id
      );
      await saveDb(db);
      res.status(201).json({ letter: record });
    })
  );
  app2.put(
    "/api/letters/:id",
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const db = req.db;
      const user = req.currentUser;
      const idx = db.letters.findIndex((l) => l.id === req.params.id);
      if (idx === -1) {
        return res.status(404).json({ error: "Data surat tidak ditemukan." });
      }
      const existing = db.letters[idx];
      const body = req.body || {};
      let attachment = existing.file ?? null;
      if (body.fileUpload) {
        try {
          attachment = await saveBase64Upload(body.fileUpload, user.nama);
        } catch (err) {
          return res.status(400).json({ error: err instanceof Error ? err.message : "Gagal mengunggah file." });
        }
      }
      if (body.nomorSurat !== void 0) {
        const nextNomor = String(body.nomorSurat).trim();
        if (!nextNomor) {
          return res.status(400).json({ error: "Nomor surat tidak boleh kosong." });
        }
        const duplicate = db.letters.some((l) => l.id !== existing.id && l.nomorSurat === nextNomor);
        if (duplicate) {
          return res.status(409).json({ error: `Nomor surat "${nextNomor}" sudah digunakan oleh surat lain.` });
        }
      }
      const updatedNomorSurat = body.nomorSurat !== void 0 ? String(body.nomorSurat).trim() : existing.nomorSurat;
      const updatedPerihal = body.perihal !== void 0 ? String(body.perihal).trim() : existing.perihal;
      const updated = {
        ...existing,
        nomorAgenda: body.nomorAgenda !== void 0 ? String(body.nomorAgenda).trim() : existing.nomorAgenda,
        nomorSurat: updatedNomorSurat,
        tanggalSurat: body.tanggalSurat !== void 0 ? String(body.tanggalSurat) : existing.tanggalSurat,
        tanggalDiterima: body.tanggalDiterima !== void 0 ? String(body.tanggalDiterima) : existing.tanggalDiterima,
        asalSurat: body.asalSurat !== void 0 ? String(body.asalSurat).trim() : existing.asalSurat,
        tujuanSurat: body.tujuanSurat !== void 0 ? String(body.tujuanSurat).trim() : existing.tujuanSurat,
        namaPenerima: body.namaPenerima !== void 0 ? String(body.namaPenerima).trim() : existing.namaPenerima,
        penanggungJawab: body.penanggungJawab !== void 0 ? String(body.penanggungJawab).trim() : existing.penanggungJawab,
        submittedByName: body.submittedByName !== void 0 ? String(body.submittedByName).trim() : existing.submittedByName,
        nim: body.nim !== void 0 ? String(body.nim).trim() : existing.nim,
        prodi: body.prodi !== void 0 ? String(body.prodi).trim() : existing.prodi,
        fakultas: body.fakultas !== void 0 ? String(body.fakultas).trim() : existing.fakultas,
        perihal: updatedPerihal,
        kategori: body.kategori !== void 0 ? String(body.kategori).trim() : existing.kategori,
        keterangan: body.keterangan !== void 0 ? String(body.keterangan).trim() : existing.keterangan,
        file: attachment,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      const numRec = db.letterNumbers.find((n) => n.letterId === existing.id);
      if (numRec) {
        numRec.nomorSurat = updatedNomorSurat;
        numRec.perihal = updatedPerihal;
      }
      db.letters[idx] = updated;
      addActivity(db, user, "Memperbarui data surat", `${updated.nomorSurat} - ${updated.perihal}`);
      await saveDb(db);
      res.json({ letter: updated });
    })
  );
  app2.patch(
    "/api/letters/:id/status",
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const db = req.db;
      const user = req.currentUser;
      const idx = db.letters.findIndex((l) => l.id === req.params.id);
      if (idx === -1) {
        return res.status(404).json({ error: "Data surat tidak ditemukan." });
      }
      const { status, note, alasanPenolakan, terbitkanNomorResmi, kodeBagian, fileUpload } = req.body || {};
      if (!VALID_STATUSES.includes(status)) {
        return res.status(400).json({ error: "Status surat tidak valid." });
      }
      const typedStatus = status;
      if (typedStatus === "Ditolak" && !String(alasanPenolakan || note || "").trim()) {
        return res.status(400).json({ error: "Alasan penolakan wajib diisi ketika status diubah ke Ditolak." });
      }
      const existing = db.letters[idx];
      const now = (/* @__PURE__ */ new Date()).toISOString();
      let newFile = existing.file ?? null;
      if (fileUpload) {
        try {
          newFile = await saveBase64Upload(fileUpload, user.nama);
        } catch (err) {
          return res.status(400).json({ error: err instanceof Error ? err.message : "Gagal mengunggah file." });
        }
      }
      let officialNumberIssued = "";
      let finalNomorSurat = existing.nomorSurat;
      if (terbitkanNomorResmi && (existing.nomorSurat.startsWith("REQ-MHS/") || existing.jenis === "masuk")) {
        const gen = generateNextLetterNumber(
          db,
          now.slice(0, 10),
          kodeBagian ? String(kodeBagian) : "AKD"
        );
        officialNumberIssued = gen.nomorSurat;
        finalNomorSurat = gen.nomorSurat;
        db.letterNumbers.unshift({
          id: `num-${crypto2.randomUUID().slice(0, 8)}`,
          nomorSurat: gen.nomorSurat,
          nomorUrut: gen.nomorUrut,
          kodeLembaga: gen.kodeLembaga,
          kodeBagian: gen.kodeBagian,
          bulanRomawi: gen.bulanRomawi,
          tahun: gen.tahun,
          letterId: existing.id,
          perihal: existing.perihal,
          createdBy: user.nama,
          createdAt: now
        });
      }
      const rejectionText = typedStatus === "Ditolak" ? String(alasanPenolakan || note || "").trim() : existing.alasanPenolakan;
      const noteFinal = String(note || "").trim() || (officialNumberIssued ? `Status diperbarui ke ${typedStatus} dengan nomor surat resmi ${officialNumberIssued}.` : typedStatus === "Ditolak" ? `Ditolak: ${rejectionText}` : `Status diperbarui menjadi ${typedStatus}.`);
      const logItem = {
        id: crypto2.randomUUID(),
        status: typedStatus,
        note: noteFinal,
        updatedBy: user.nama,
        updatedByRole: user.role,
        timestamp: now
      };
      const updated = {
        ...existing,
        nomorSurat: finalNomorSurat,
        status: typedStatus,
        alasanPenolakan: typedStatus === "Ditolak" ? rejectionText : void 0,
        file: newFile,
        statusHistory: [...existing.statusHistory, logItem],
        updatedAt: now
      };
      db.letters[idx] = updated;
      addActivity(
        db,
        user,
        `Mengubah status surat ke ${typedStatus}`,
        `${updated.nomorSurat} - ${updated.perihal}`
      );
      const statusNotifMap = {
        Diterima: "Surat Diterima",
        "Dalam Proses": "Surat Mulai Diproses",
        "Menunggu Tanda Tangan": "Menunggu Tanda Tangan",
        Selesai: "Surat Telah Selesai",
        Ditolak: "Pengajuan Surat Ditolak"
      };
      addNotification(
        db,
        statusNotifMap[typedStatus],
        `${updated.nomorSurat} (${updated.perihal}): ${noteFinal}`,
        typedStatus,
        existing.submittedByUserId ? "all" : "admin",
        updated.id,
        existing.submittedByUserId
      );
      await saveDb(db);
      res.json({ letter: updated });
    })
  );
  app2.delete(
    "/api/letters/:id",
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const db = req.db;
      const user = req.currentUser;
      const idx = db.letters.findIndex((l) => l.id === req.params.id);
      if (idx === -1) {
        return res.status(404).json({ error: "Data surat tidak ditemukan." });
      }
      const [removed] = db.letters.splice(idx, 1);
      addActivity(db, user, "Menghapus data surat", `${removed.nomorSurat} - ${removed.perihal}`);
      await saveDb(db);
      res.json({ ok: true });
    })
  );
  app2.get(
    "/api/files/:storedName",
    requireAuth,
    asyncHandler(async (req, res) => {
      const db = req.db;
      const user = req.currentUser;
      const rawName = path2.basename(String(req.params.storedName));
      const ownerLetter = db.letters.find((l) => l.file?.storedName === rawName);
      if (user.role !== "admin") {
        if (!ownerLetter || ownerLetter.submittedByUserId !== user.id && (!user.nim || ownerLetter.nim !== user.nim)) {
          return res.status(403).json({ error: "Anda tidak memiliki izin mengakses dokumen ini." });
        }
      }
      const fileData = await readUploadedFileBuffer(rawName);
      if (!fileData) {
        return res.status(404).json({ error: "Dokumen tidak ditemukan." });
      }
      const mime = ownerLetter?.file?.mimeType || fileData.mimeType || (rawName.endsWith(".pdf") ? "application/pdf" : "image/png");
      const origName = ownerLetter?.file?.originalName || fileData.originalName || rawName;
      const downloadMode = req.query.download === "1";
      res.setHeader("Content-Type", mime);
      res.setHeader(
        "Content-Disposition",
        `${downloadMode ? "attachment" : "inline"}; filename="${origName.replace(/"/g, "")}"`
      );
      res.send(fileData.buffer);
    })
  );
  app2.get("/api/notifications", requireAuth, (req, res) => {
    const db = req.db;
    const user = req.currentUser;
    const list = db.notifications.filter((n) => {
      if (user.role === "admin") {
        return n.forRole === "admin" || n.forRole === "all";
      }
      return (n.forRole === "mahasiswa" || n.forRole === "all") && (!n.targetUserId || n.targetUserId === user.id);
    }).slice(0, 25).map((n) => ({
      ...n,
      read: n.readByUserIds.includes(user.id)
    }));
    res.json({ notifications: list });
  });
  app2.post(
    "/api/notifications/mark-read",
    requireAuth,
    asyncHandler(async (req, res) => {
      const db = req.db;
      const user = req.currentUser;
      for (const n of db.notifications) {
        if (!n.readByUserIds.includes(user.id)) {
          n.readByUserIds.push(user.id);
        }
      }
      await saveDb(db);
      res.json({ ok: true });
    })
  );
  app2.get("/api/settings", requireAuth, (req, res) => {
    res.json({ settings: req.db.settings });
  });
  app2.put(
    "/api/settings",
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const db = req.db;
      const user = req.currentUser;
      const body = req.body || {};
      db.settings = {
        ...db.settings,
        namaLembaga: body.namaLembaga ? String(body.namaLembaga).trim() : db.settings.namaLembaga,
        singkatanLembaga: body.singkatanLembaga ? String(body.singkatanLembaga).trim() : db.settings.singkatanLembaga,
        alamatLembaga: body.alamatLembaga ? String(body.alamatLembaga).trim() : db.settings.alamatLembaga,
        telepon: body.telepon !== void 0 ? String(body.telepon).trim() : db.settings.telepon,
        emailLembaga: body.emailLembaga !== void 0 ? String(body.emailLembaga).trim() : db.settings.emailLembaga,
        website: body.website !== void 0 ? String(body.website).trim() : db.settings.website,
        logoDataUrl: body.logoDataUrl !== void 0 ? String(body.logoDataUrl) : db.settings.logoDataUrl,
        kodeLembaga: body.kodeLembaga ? String(body.kodeLembaga).trim().toUpperCase() : db.settings.kodeLembaga,
        kodeBagian: body.kodeBagian ? String(body.kodeBagian).trim().toUpperCase() : db.settings.kodeBagian,
        kodeBagianList: Array.isArray(body.kodeBagianList) ? body.kodeBagianList.map((c) => String(c).trim().toUpperCase()).filter(Boolean) : db.settings.kodeBagianList,
        formatNomorSurat: body.formatNomorSurat ? String(body.formatNomorSurat).trim() : db.settings.formatNomorSurat,
        digitNomorUrut: body.digitNomorUrut !== void 0 ? Math.max(2, Math.min(5, Number(body.digitNomorUrut) || 3)) : db.settings.digitNomorUrut,
        resetTahunan: body.resetTahunan !== void 0 ? Boolean(body.resetTahunan) : db.settings.resetTahunan,
        namaPimpinan: body.namaPimpinan !== void 0 ? String(body.namaPimpinan).trim() : db.settings.namaPimpinan,
        jabatanPimpinan: body.jabatanPimpinan !== void 0 ? String(body.jabatanPimpinan).trim() : db.settings.jabatanPimpinan,
        nipPimpinan: body.nipPimpinan !== void 0 ? String(body.nipPimpinan).trim() : db.settings.nipPimpinan
      };
      addActivity(db, user, "Memperbarui pengaturan lembaga & penomoran surat", db.settings.kodeLembaga);
      await saveDb(db);
      res.json({ settings: db.settings });
    })
  );
  app2.put(
    "/api/profile",
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const db = req.db;
      const user = req.currentUser;
      const { nama, jabatan, newPassword } = req.body || {};
      if (nama) user.nama = String(nama).trim();
      if (jabatan) user.jabatan = String(jabatan).trim();
      if (newPassword) {
        if (String(newPassword).length < 6) {
          return res.status(400).json({ error: "Password baru minimal 6 karakter." });
        }
        user.passwordHash = hashPassword(String(newPassword));
      }
      addActivity(db, user, "Memperbarui profil akun", user.email);
      await saveDb(db);
      res.json({ user: toPublicUser(user) });
    })
  );
  app2.get("/api/users", requireAuth, requireAdmin, (req, res) => {
    res.json({ users: req.db.users.map(toPublicUser) });
  });
  app2.post(
    "/api/users",
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const db = req.db;
      const admin = req.currentUser;
      const { nama, email, password, role, jabatan, nim, prodi, fakultas } = req.body || {};
      if (!nama || !email || !password || !role) {
        return res.status(400).json({ error: "Nama, email, role, dan password wajib diisi." });
      }
      if (String(password).length < 6) {
        return res.status(400).json({ error: "Password minimal 6 karakter." });
      }
      const cleanEmail = String(email).trim().toLowerCase();
      if (db.users.some((u) => u.email === cleanEmail)) {
        return res.status(409).json({ error: "Email sudah digunakan oleh pengguna lain." });
      }
      const validRole = role === "admin" ? "admin" : "mahasiswa";
      const created = {
        id: `usr-${crypto2.randomUUID().slice(0, 8)}`,
        nama: String(nama).trim(),
        email: cleanEmail,
        role: validRole,
        jabatan: String(jabatan || (validRole === "admin" ? "Staf Tata Usaha" : "Mahasiswa")).trim(),
        nim: nim ? String(nim).trim() : void 0,
        prodi: prodi ? String(prodi).trim() : void 0,
        fakultas: fakultas ? String(fakultas).trim() : void 0,
        aktif: true,
        createdAt: (/* @__PURE__ */ new Date()).toISOString(),
        passwordHash: hashPassword(String(password))
      };
      db.users.push(created);
      addActivity(db, admin, "Menambahkan pengguna baru", `${created.nama} (${created.role})`);
      await saveDb(db);
      res.status(201).json({ user: toPublicUser(created) });
    })
  );
  app2.patch(
    "/api/users/:id",
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const db = req.db;
      const admin = req.currentUser;
      const target = db.users.find((u) => u.id === req.params.id);
      if (!target) {
        return res.status(404).json({ error: "Pengguna tidak ditemukan." });
      }
      const { nama, role, jabatan, aktif, nim, prodi, fakultas, resetPassword } = req.body || {};
      if (nama) target.nama = String(nama).trim();
      if (role === "admin" || role === "mahasiswa") {
        if (target.id === admin.id && role !== "admin") {
          return res.status(400).json({ error: "Tidak dapat menurunkan hak akses akun sendiri." });
        }
        target.role = role;
      }
      if (jabatan !== void 0) target.jabatan = String(jabatan).trim();
      if (aktif !== void 0) {
        if (target.id === admin.id && !aktif) {
          return res.status(400).json({ error: "Tidak dapat menonaktifkan akun sendiri." });
        }
        target.aktif = Boolean(aktif);
      }
      if (nim !== void 0) target.nim = String(nim).trim();
      if (prodi !== void 0) target.prodi = String(prodi).trim();
      if (fakultas !== void 0) target.fakultas = String(fakultas).trim();
      if (resetPassword) {
        if (String(resetPassword).length < 6) {
          return res.status(400).json({ error: "Password baru minimal 6 karakter." });
        }
        target.passwordHash = hashPassword(String(resetPassword));
      }
      addActivity(db, admin, "Memperbarui hak akses / akun pengguna", target.email);
      await saveDb(db);
      res.json({ user: toPublicUser(target) });
    })
  );
  app2.delete(
    "/api/users/:id",
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const db = req.db;
      const admin = req.currentUser;
      if (req.params.id === admin.id) {
        return res.status(400).json({ error: "Tidak dapat menghapus akun yang sedang aktif digunakan." });
      }
      const idx = db.users.findIndex((u) => u.id === req.params.id);
      if (idx === -1) {
        return res.status(404).json({ error: "Pengguna tidak ditemukan." });
      }
      const [removed] = db.users.splice(idx, 1);
      addActivity(db, admin, "Menghapus akun pengguna", removed.email);
      await saveDb(db);
      res.json({ ok: true });
    })
  );
  app2.use("/api", (_req, res) => {
    res.status(404).json({ error: "Endpoint API tidak ditemukan." });
  });
  app2.use((err, req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }
    console.error("ARSIPKU API Error:", err);
    if (req.url.startsWith("/api")) {
      let message = "Terjadi kesalahan internal pada server database.";
      if (err instanceof AggregateError && err.errors.length > 0 && err.errors[0] instanceof Error) {
        message = err.errors[0].message || message;
      } else if (err instanceof Error && err.message) {
        message = err.message;
      }
      return res.status(500).json({ error: message });
    }
    next(err);
  });
  return app2;
}

// server/vercel-entry.ts
var app = createApiApp();
function normalizeVercelApiUrl(req) {
  const rawUrl = req.url || "/";
  const parsed = new URL(rawUrl, "https://arsipku.internal");
  const routeParam = parsed.searchParams.get("route") || parsed.searchParams.get("__route");
  parsed.searchParams.delete("route");
  parsed.searchParams.delete("__route");
  let pathname = parsed.pathname;
  if (pathname === "/" || pathname === "/api" || pathname === "/api/" || pathname === "/api/index" || pathname === "/api/index.mjs" || pathname === "/api/[...route]" || pathname === "/api/%5B...route%5D") {
    if (routeParam !== null) {
      const cleanRoute = routeParam.replace(/^\/+/, "").replace(/^api(?:\/+|$)/, "");
      pathname = cleanRoute ? `/api/${cleanRoute}` : "/api/health";
    } else {
      const originalUri = req.headers["x-vercel-original-uri"] || req.headers["x-forwarded-uri"];
      if (originalUri && originalUri.startsWith("/api/") && originalUri !== "/api/" && !originalUri.startsWith("/api/index")) {
        const origParsed = new URL(originalUri, "https://arsipku.internal");
        pathname = origParsed.pathname;
      } else {
        pathname = "/api/health";
      }
    }
  } else if (!pathname.startsWith("/api")) {
    pathname = `/api${pathname.startsWith("/") ? "" : "/"}${pathname}`;
  }
  const qs = parsed.searchParams.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}
async function handler(req, res) {
  try {
    const mutableReq = req;
    const normalizedUrl = normalizeVercelApiUrl(mutableReq);
    mutableReq.url = normalizedUrl;
    mutableReq.originalUrl = normalizedUrl;
    const streamAlreadyDrained = mutableReq.readable === false || mutableReq.readableEnded === true;
    if (streamAlreadyDrained && !mutableReq._body) {
      const existingBody = mutableReq.body;
      if (existingBody !== void 0) {
        if (typeof existingBody === "string" && existingBody.trim()) {
          try {
            mutableReq.body = JSON.parse(existingBody);
          } catch {
          }
        }
        mutableReq._body = true;
      }
    }
    await new Promise((resolve) => {
      res.on("finish", resolve);
      res.on("close", resolve);
      app(mutableReq, res);
    });
  } catch (err) {
    console.error("ARSIPKU Serverless Handler Error:", err);
    if (!res.headersSent) {
      const message = err instanceof Error && err.message ? err.message : "Terjadi kesalahan internal pada server.";
      res.status(500).json({ error: message });
    }
  }
}
export {
  handler as default
};
