import crypto from 'node:crypto';
import path from 'node:path';
import express, { NextFunction, Request, Response } from 'express';
import type {
  AttachmentFile,
  DashboardStats,
  LetterRecord,
  LetterStatus,
  StatusLogItem,
  UserPublic,
  UserRole,
} from '../src/types';
import {
  DatabaseSchema,
  getSessionSecret,
  getStorageDriver,
  hashPassword,
  loadDb,
  readUploadedFileBuffer,
  saveDb,
  saveUploadedFileBuffer,
  StoredUser,
  verifyPassword,
} from './db';

const ROMAN_MONTHS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const MONTH_NAMES_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const VALID_STATUSES: LetterStatus[] = [
  'Diterima',
  'Dalam Proses',
  'Menunggu Tanda Tangan',
  'Selesai',
  'Ditolak',
];

interface AuthedRequest extends Request {
  db?: DatabaseSchema;
  currentUser?: StoredUser;
}

function asyncHandler(
  fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<unknown>
) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function signToken(
  payload: { userId: string; role: UserRole; exp: number },
  secret: string
): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(
  token: string,
  secret: string
): { userId: string; role: UserRole; exp: number } | null {
  try {
    const [data, sig] = token.split('.');
    if (!data || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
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

function generateNextLetterNumber(
  db: DatabaseSchema,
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

function generateNextAgendaNumber(db: DatabaseSchema, tahun: number): string {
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

function addActivity(db: DatabaseSchema, user: StoredUser, action: string, target: string) {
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
  db: DatabaseSchema,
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

async function saveBase64Upload(
  fileInput: { originalName: string; mimeType: string; base64Data: string } | null | undefined,
  uploadedBy: string
): Promise<AttachmentFile | null> {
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
  const safeOriginal = path
    .basename(fileInput.originalName || `dokumen${ext}`)
    .replace(/[^\w.\- ()]/g, '_');

  await saveUploadedFileBuffer(storedName, safeOriginal, fileInput.mimeType, buffer);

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
      try {
        result[k] = decodeURIComponent(v);
      } catch {
        result[k] = v;
      }
    }
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (forwardedProto === 'https') return true;
  if (forwardedProto === 'http') return false;
  const socket = (req.socket || req.connection) as { encrypted?: boolean } | undefined;
  return Boolean(socket?.encrypted || process.env.VERCEL);
}

function isCrossSiteIframeContext(req: Request): boolean {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  const secFetchDest = String(req.headers['sec-fetch-dest'] || '').toLowerCase();
  return (
    host.includes('.run.app') ||
    secFetchSite === 'cross-site' ||
    secFetchDest === 'iframe'
  );
}

function setSessionCookie(req: Request, res: Response, token: string) {
  const isHttps = isHttpsRequest(req);
  const parts = [
    `arsipku_session=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${7 * 24 * 60 * 60}`,
  ];
  if (isHttps && isCrossSiteIframeContext(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else if (isHttps) {
    parts.push('Secure', 'SameSite=Lax');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response) {
  const isHttps = isHttpsRequest(req);
  const parts = ['arsipku_session=', 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttps && isCrossSiteIframeContext(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else if (isHttps) {
    parts.push('Secure', 'SameSite=Lax');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function createApiApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16mb' }));

  // Health endpoint (verifies serverless routing & active DB driver)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      storageDriver: getStorageDriver(),
      timestamp: new Date().toISOString(),
    });
  });

  // Load current database snapshot for all /api/* routes
  app.use(
    '/api',
    asyncHandler(async (req, _res, next) => {
      req.db = await loadDb();
      next();
    })
  );

  function extractTokenFromRequest(req: Request): { token: string; usedCookie: boolean } {
    const authHeader = String(req.headers.authorization || '');
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (bearerMatch && bearerMatch[1]) {
      return { token: bearerMatch[1].trim(), usedCookie: false };
    }
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.arsipku_session) {
      return { token: cookies.arsipku_session.trim(), usedCookie: true };
    }
    return { token: '', usedCookie: false };
  }

  const requireAuth = asyncHandler(async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const db = req.db!;
    const { token, usedCookie } = extractTokenFromRequest(req);
    if (usedCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const hasCustomHeader = req.headers['x-requested-with'] === 'XMLHttpRequest';
      if (!hasCustomHeader) {
        return res.status(403).json({ error: 'Header keamanan permintaan tidak valid.' });
      }
    }

    if (!token) {
      return res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan masuk kembali.' });
    }

    const secret = await getSessionSecret();
    const payload = verifyToken(token, secret);
    if (!payload) {
      if (usedCookie || req.headers.cookie?.includes('arsipku_session=')) {
        clearSessionCookie(req, res);
      }
      return res.status(401).json({ error: 'Sesi tidak valid atau telah kedaluwarsa.' });
    }

    const user = db.users.find((u) => u.id === payload.userId && u.aktif);
    if (!user) {
      if (usedCookie || req.headers.cookie?.includes('arsipku_session=')) {
        clearSessionCookie(req, res);
      }
      return res.status(401).json({ error: 'Akun tidak ditemukan atau dinonaktifkan.' });
    }

    req.currentUser = user;
    next();
  });

  function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
    if (!req.currentUser || req.currentUser.role !== 'admin') {
      return res.status(403).json({ error: 'Akses ditolak. Fitur ini khusus Admin / Staf Tata Usaha.' });
    }
    next();
  }

  // Auth status (check first-run admin setup & validate active session if present)
  app.get(
    '/api/auth/status',
    asyncHandler(async (req: AuthedRequest, res) => {
      const db = req.db!;
      const hasAdmin = db.users.some((u) => u.role === 'admin');
      let activeUser: UserPublic | null = null;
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
        user: activeUser,
      });
    })
  );

  // One-time first-run Admin bootstrap (locked once an admin exists)
  app.post(
    '/api/auth/setup-admin',
    asyncHandler(async (req: AuthedRequest, res) => {
      const db = req.db!;
      const hasAdmin = db.users.some((u) => u.role === 'admin');
      if (hasAdmin) {
        return res
          .status(409)
          .json({ error: 'Akun Admin sudah terdaftar. Silakan masuk menggunakan email dan password.' });
      }
      const { nama, email, password, jabatan } = req.body || {};
      if (!nama || !email || !password || String(password).length < 6) {
        return res
          .status(400)
          .json({ error: 'Nama, email, dan password (minimal 6 karakter) wajib diisi.' });
      }
      const cleanEmail = String(email).trim().toLowerCase();
      if (!cleanEmail.includes('@')) {
        return res.status(400).json({ error: 'Format email tidak valid.' });
      }
      if (db.users.some((u) => u.email === cleanEmail)) {
        return res.status(409).json({ error: 'Email sudah digunakan oleh pengguna lain.' });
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
      addActivity(db, adminUser, 'Mengaktifkan akun Admin TU pertama', adminUser.email);
      await saveDb(db);

      const secret = await getSessionSecret();
      const token = signToken(
        { userId: adminUser.id, role: adminUser.role, exp: Date.now() + 7 * 86400 * 1000 },
        secret
      );
      setSessionCookie(req, res, token);
      res.json({ token, user: toPublicUser(adminUser) });
    })
  );

  // Mahasiswa self-registration
  app.post(
    '/api/auth/register-mahasiswa',
    asyncHandler(async (req: AuthedRequest, res) => {
      const db = req.db!;
      const { nama, email, password, nim, prodi, fakultas } = req.body || {};
      if (!nama || !email || !password || !nim || !prodi) {
        return res
          .status(400)
          .json({ error: 'Nama, NIM, Program Studi, Email, dan Password wajib diisi.' });
      }
      if (String(password).length < 6) {
        return res.status(400).json({ error: 'Password minimal 6 karakter.' });
      }
      const cleanEmail = String(email).trim().toLowerCase();
      if (!cleanEmail.includes('@')) {
        return res.status(400).json({ error: 'Format email tidak valid.' });
      }
      if (db.users.some((u) => u.email === cleanEmail)) {
        return res
          .status(409)
          .json({ error: 'Email sudah terdaftar. Silakan masuk atau gunakan email lain.' });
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
      addActivity(db, mhsUser, 'Mendaftar akun Mahasiswa', `${mhsUser.nama} (${mhsUser.nim})`);
      await saveDb(db);

      const secret = await getSessionSecret();
      const token = signToken(
        { userId: mhsUser.id, role: mhsUser.role, exp: Date.now() + 7 * 86400 * 1000 },
        secret
      );
      setSessionCookie(req, res, token);
      res.status(201).json({ token, user: toPublicUser(mhsUser) });
    })
  );

  // Login (Admin TU & Mahasiswa)
  app.post(
    '/api/auth/login',
    asyncHandler(async (req: AuthedRequest, res) => {
      const db = req.db!;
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
      const secret = await getSessionSecret();
      const token = signToken(
        { userId: user.id, role: user.role, exp: Date.now() + 7 * 86400 * 1000 },
        secret
      );
      setSessionCookie(req, res, token);
      addActivity(
        db,
        user,
        'Masuk ke sistem ARSIPKU',
        user.role === 'admin' ? 'Portal Admin TU' : 'Portal Mahasiswa'
      );
      await saveDb(db);
      res.json({ token, user: toPublicUser(user) });
    })
  );

  // Current user session check
  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: toPublicUser(req.currentUser!) });
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Public institution basic info for login screen
  app.get('/api/institution-public', (req: AuthedRequest, res) => {
    const db = req.db!;
    res.json({
      namaLembaga: db.settings.namaLembaga,
      singkatanLembaga: db.settings.singkatanLembaga,
      alamatLembaga: db.settings.alamatLembaga,
      logoDataUrl: db.settings.logoDataUrl,
    });
  });

  // Dashboard Stats
  app.get('/api/dashboard', requireAuth, (req: AuthedRequest, res) => {
    const db = req.db!;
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
    const db = req.db!;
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
    const db = req.db!;
    const tanggalSurat = String(req.query.tanggalSurat || new Date().toISOString().slice(0, 10));
    const kodeBagian = req.query.kodeBagian ? String(req.query.kodeBagian) : undefined;
    const generated = generateNextLetterNumber(db, tanggalSurat, kodeBagian);
    const tahun = generated.tahun;
    const nextAgenda = generateNextAgendaNumber(db, tahun);
    res.json({
      ...generated,
      nextAgenda,
    });
  });

  // Get letter numbering registry (Admin only)
  app.get('/api/numbering', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const db = req.db!;
    const sorted = [...db.letterNumbers].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    res.json({
      numbers: sorted,
      settings: db.settings,
    });
  });

  // Create Surat Masuk (Admin)
  app.post(
    '/api/letters/masuk',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthedRequest, res) => {
      const db = req.db!;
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
        return res
          .status(400)
          .json({ error: 'Mohon lengkapi seluruh kolom wajib pada formulir surat masuk.' });
      }

      let attachment: AttachmentFile | null = null;
      try {
        attachment = await saveBase64Upload(fileUpload, user.nama);
      } catch (err: unknown) {
        return res
          .status(400)
          .json({ error: err instanceof Error ? err.message : 'Gagal mengunggah file.' });
      }

      const now = new Date().toISOString();
      const year = new Date(tanggalDiterima).getFullYear() || 2026;
      const finalAgenda = String(nomorAgenda || generateNextAgendaNumber(db, year)).trim();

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
      addActivity(db, user, 'Mencatat surat masuk baru', `${record.nomorSurat} - ${record.perihal}`);
      addNotification(
        db,
        'Surat Masuk Baru Dicatat',
        `${record.nomorSurat} dari ${record.asalSurat} telah tercatat.`,
        'Diterima',
        'admin',
        record.id
      );
      await saveDb(db);
      res.status(201).json({ letter: record });
    })
  );

  // Create Surat Keluar (Admin) with guaranteed non-duplicate auto-numbering
  app.post(
    '/api/letters/keluar',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthedRequest, res) => {
      const db = req.db!;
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
        return res
          .status(400)
          .json({ error: 'Mohon lengkapi seluruh kolom wajib pada formulir surat keluar.' });
      }

      let attachment: AttachmentFile | null = null;
      try {
        attachment = await saveBase64Upload(fileUpload, user.nama);
      } catch (err: unknown) {
        return res
          .status(400)
          .json({ error: err instanceof Error ? err.message : 'Gagal mengunggah file.' });
      }

      const generated = generateNextLetterNumber(
        db,
        String(tanggalSurat),
        kodeBagian ? String(kodeBagian) : undefined
      );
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

      addActivity(db, user, 'Membuat surat keluar baru', `${record.nomorSurat} - ${record.perihal}`);
      addNotification(
        db,
        'Surat Keluar Mulai Diproses',
        `Surat ${record.nomorSurat} (${record.perihal}) telah dibuat dan sedang diproses.`,
        'Dalam Proses',
        'admin',
        record.id
      );
      await saveDb(db);
      res.status(201).json({ letter: record });
    })
  );

  // Mahasiswa submits a letter request (Ajukan Surat)
  app.post(
    '/api/letters/request',
    requireAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const db = req.db!;
      const user = req.currentUser!;
      const { kategori, perihal, tujuanSurat, keterangan, nim, prodi, fakultas, fileUpload } =
        req.body || {};

      if (!kategori || !perihal || !tujuanSurat) {
        return res.status(400).json({ error: 'Kategori, Perihal, dan Tujuan Surat wajib diisi.' });
      }

      let attachment: AttachmentFile | null = null;
      try {
        attachment = await saveBase64Upload(fileUpload, user.nama);
      } catch (err: unknown) {
        return res
          .status(400)
          .json({ error: err instanceof Error ? err.message : 'Gagal mengunggah file.' });
      }

      const now = new Date().toISOString();
      const today = now.slice(0, 10);
      const year = new Date().getFullYear();
      const nomorAgenda = generateNextAgendaNumber(db, year);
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
      addActivity(
        db,
        user,
        'Mengajukan permohonan surat baru',
        `${record.kategori} - ${record.perihal}`
      );
      addNotification(
        db,
        'Pengajuan Surat Mahasiswa Baru',
        `${user.nama} (${mhsNim}) mengajukan ${record.kategori}: ${record.perihal}.`,
        'Diterima',
        'admin',
        record.id
      );
      addNotification(
        db,
        'Pengajuan Surat Berhasil Dikirim',
        `Permohonan "${record.perihal}" telah dicatat dengan nomor ${record.nomorAgenda}.`,
        'Diterima',
        'mahasiswa',
        record.id,
        user.id
      );
      await saveDb(db);
      res.status(201).json({ letter: record });
    })
  );

  // Update letter metadata (Admin only)
  app.put(
    '/api/letters/:id',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthedRequest, res) => {
      const db = req.db!;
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
          attachment = await saveBase64Upload(body.fileUpload, user.nama);
        } catch (err: unknown) {
          return res
            .status(400)
            .json({ error: err instanceof Error ? err.message : 'Gagal mengunggah file.' });
        }
      }

      if (body.nomorSurat !== undefined) {
        const nextNomor = String(body.nomorSurat).trim();
        if (!nextNomor) {
          return res.status(400).json({ error: 'Nomor surat tidak boleh kosong.' });
        }
        const duplicate = db.letters.some((l) => l.id !== existing.id && l.nomorSurat === nextNomor);
        if (duplicate) {
          return res
            .status(409)
            .json({ error: `Nomor surat "${nextNomor}" sudah digunakan oleh surat lain.` });
        }
      }

      const updatedNomorSurat =
        body.nomorSurat !== undefined ? String(body.nomorSurat).trim() : existing.nomorSurat;
      const updatedPerihal =
        body.perihal !== undefined ? String(body.perihal).trim() : existing.perihal;

      const updated: LetterRecord = {
        ...existing,
        nomorAgenda:
          body.nomorAgenda !== undefined ? String(body.nomorAgenda).trim() : existing.nomorAgenda,
        nomorSurat: updatedNomorSurat,
        tanggalSurat:
          body.tanggalSurat !== undefined ? String(body.tanggalSurat) : existing.tanggalSurat,
        tanggalDiterima:
          body.tanggalDiterima !== undefined
            ? String(body.tanggalDiterima)
            : existing.tanggalDiterima,
        asalSurat: body.asalSurat !== undefined ? String(body.asalSurat).trim() : existing.asalSurat,
        tujuanSurat:
          body.tujuanSurat !== undefined ? String(body.tujuanSurat).trim() : existing.tujuanSurat,
        namaPenerima:
          body.namaPenerima !== undefined ? String(body.namaPenerima).trim() : existing.namaPenerima,
        penanggungJawab:
          body.penanggungJawab !== undefined
            ? String(body.penanggungJawab).trim()
            : existing.penanggungJawab,
        submittedByName:
          body.submittedByName !== undefined
            ? String(body.submittedByName).trim()
            : existing.submittedByName,
        nim: body.nim !== undefined ? String(body.nim).trim() : existing.nim,
        prodi: body.prodi !== undefined ? String(body.prodi).trim() : existing.prodi,
        fakultas: body.fakultas !== undefined ? String(body.fakultas).trim() : existing.fakultas,
        perihal: updatedPerihal,
        kategori: body.kategori !== undefined ? String(body.kategori).trim() : existing.kategori,
        keterangan:
          body.keterangan !== undefined ? String(body.keterangan).trim() : existing.keterangan,
        file: attachment,
        updatedAt: new Date().toISOString(),
      };

      const numRec = db.letterNumbers.find((n) => n.letterId === existing.id);
      if (numRec) {
        numRec.nomorSurat = updatedNomorSurat;
        numRec.perihal = updatedPerihal;
      }

      db.letters[idx] = updated;
      addActivity(db, user, 'Memperbarui data surat', `${updated.nomorSurat} - ${updated.perihal}`);
      await saveDb(db);
      res.json({ letter: updated });
    })
  );

  // Update letter status + history + optional official number issuance (Admin only)
  app.patch(
    '/api/letters/:id/status',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthedRequest, res) => {
      const db = req.db!;
      const user = req.currentUser!;
      const idx = db.letters.findIndex((l) => l.id === req.params.id);
      if (idx === -1) {
        return res.status(404).json({ error: 'Data surat tidak ditemukan.' });
      }

      const { status, note, alasanPenolakan, terbitkanNomorResmi, kodeBagian, fileUpload } =
        req.body || {};
      if (!VALID_STATUSES.includes(status)) {
        return res.status(400).json({ error: 'Status surat tidak valid.' });
      }
      const typedStatus = status as LetterStatus;
      if (typedStatus === 'Ditolak' && !String(alasanPenolakan || note || '').trim()) {
        return res
          .status(400)
          .json({ error: 'Alasan penolakan wajib diisi ketika status diubah ke Ditolak.' });
      }

      const existing = db.letters[idx];
      const now = new Date().toISOString();

      let newFile = existing.file ?? null;
      if (fileUpload) {
        try {
          newFile = await saveBase64Upload(fileUpload, user.nama);
        } catch (err: unknown) {
          return res
            .status(400)
            .json({ error: err instanceof Error ? err.message : 'Gagal mengunggah file.' });
        }
      }

      let officialNumberIssued = '';
      let finalNomorSurat = existing.nomorSurat;
      if (
        terbitkanNomorResmi &&
        (existing.nomorSurat.startsWith('REQ-MHS/') || existing.jenis === 'masuk')
      ) {
        const gen = generateNextLetterNumber(
          db,
          now.slice(0, 10),
          kodeBagian ? String(kodeBagian) : 'AKD'
        );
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
        typedStatus === 'Ditolak'
          ? String(alasanPenolakan || note || '').trim()
          : existing.alasanPenolakan;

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
      addActivity(
        db,
        user,
        `Mengubah status surat ke ${typedStatus}`,
        `${updated.nomorSurat} - ${updated.perihal}`
      );

      const statusNotifMap: Record<LetterStatus, string> = {
        Diterima: 'Surat Diterima',
        'Dalam Proses': 'Surat Mulai Diproses',
        'Menunggu Tanda Tangan': 'Menunggu Tanda Tangan',
        Selesai: 'Surat Telah Selesai',
        Ditolak: 'Pengajuan Surat Ditolak',
      };

      addNotification(
        db,
        statusNotifMap[typedStatus],
        `${updated.nomorSurat} (${updated.perihal}): ${noteFinal}`,
        typedStatus,
        existing.submittedByUserId ? 'all' : 'admin',
        updated.id,
        existing.submittedByUserId
      );

      await saveDb(db);
      res.json({ letter: updated });
    })
  );

  // Delete letter (Admin only)
  app.delete(
    '/api/letters/:id',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthedRequest, res) => {
      const db = req.db!;
      const user = req.currentUser!;
      const idx = db.letters.findIndex((l) => l.id === req.params.id);
      if (idx === -1) {
        return res.status(404).json({ error: 'Data surat tidak ditemukan.' });
      }
      const [removed] = db.letters.splice(idx, 1);
      addActivity(db, user, 'Menghapus data surat', `${removed.nomorSurat} - ${removed.perihal}`);
      await saveDb(db);
      res.json({ ok: true });
    })
  );

  // Secure file download / inline preview
  app.get(
    '/api/files/:storedName',
    requireAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const db = req.db!;
      const user = req.currentUser!;
      const rawName = path.basename(String(req.params.storedName));

      const ownerLetter = db.letters.find((l) => l.file?.storedName === rawName);
      if (user.role !== 'admin') {
        if (
          !ownerLetter ||
          (ownerLetter.submittedByUserId !== user.id && (!user.nim || ownerLetter.nim !== user.nim))
        ) {
          return res.status(403).json({ error: 'Anda tidak memiliki izin mengakses dokumen ini.' });
        }
      }

      const fileData = await readUploadedFileBuffer(rawName);
      if (!fileData) {
        return res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
      }

      const mime =
        ownerLetter?.file?.mimeType ||
        fileData.mimeType ||
        (rawName.endsWith('.pdf') ? 'application/pdf' : 'image/png');
      const origName = ownerLetter?.file?.originalName || fileData.originalName || rawName;
      const downloadMode = req.query.download === '1';

      res.setHeader('Content-Type', mime);
      res.setHeader(
        'Content-Disposition',
        `${downloadMode ? 'attachment' : 'inline'}; filename="${origName.replace(/"/g, '')}"`
      );
      res.send(fileData.buffer);
    })
  );

  // Notifications
  app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
    const db = req.db!;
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

  app.post(
    '/api/notifications/mark-read',
    requireAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const db = req.db!;
      const user = req.currentUser!;
      for (const n of db.notifications) {
        if (!n.readByUserIds.includes(user.id)) {
          n.readByUserIds.push(user.id);
        }
      }
      await saveDb(db);
      res.json({ ok: true });
    })
  );

  // Settings
  app.get('/api/settings', requireAuth, (req: AuthedRequest, res) => {
    res.json({ settings: req.db!.settings });
  });

  app.put(
    '/api/settings',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthedRequest, res) => {
      const db = req.db!;
      const user = req.currentUser!;
      const body = req.body || {};
      db.settings = {
        ...db.settings,
        namaLembaga: body.namaLembaga ? String(body.namaLembaga).trim() : db.settings.namaLembaga,
        singkatanLembaga: body.singkatanLembaga
          ? String(body.singkatanLembaga).trim()
          : db.settings.singkatanLembaga,
        alamatLembaga: body.alamatLembaga
          ? String(body.alamatLembaga).trim()
          : db.settings.alamatLembaga,
        telepon: body.telepon !== undefined ? String(body.telepon).trim() : db.settings.telepon,
        emailLembaga:
          body.emailLembaga !== undefined ? String(body.emailLembaga).trim() : db.settings.emailLembaga,
        website: body.website !== undefined ? String(body.website).trim() : db.settings.website,
        logoDataUrl:
          body.logoDataUrl !== undefined ? String(body.logoDataUrl) : db.settings.logoDataUrl,
        kodeLembaga: body.kodeLembaga
          ? String(body.kodeLembaga).trim().toUpperCase()
          : db.settings.kodeLembaga,
        kodeBagian: body.kodeBagian
          ? String(body.kodeBagian).trim().toUpperCase()
          : db.settings.kodeBagian,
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
        resetTahunan:
          body.resetTahunan !== undefined ? Boolean(body.resetTahunan) : db.settings.resetTahunan,
        namaPimpinan:
          body.namaPimpinan !== undefined ? String(body.namaPimpinan).trim() : db.settings.namaPimpinan,
        jabatanPimpinan:
          body.jabatanPimpinan !== undefined
            ? String(body.jabatanPimpinan).trim()
            : db.settings.jabatanPimpinan,
        nipPimpinan:
          body.nipPimpinan !== undefined ? String(body.nipPimpinan).trim() : db.settings.nipPimpinan,
      };
      addActivity(db, user, 'Memperbarui pengaturan lembaga & penomoran surat', db.settings.kodeLembaga);
      await saveDb(db);
      res.json({ settings: db.settings });
    })
  );

  // User profile update (Admin only)
  app.put(
    '/api/profile',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthedRequest, res) => {
      const db = req.db!;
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
      addActivity(db, user, 'Memperbarui profil akun', user.email);
      await saveDb(db);
      res.json({ user: toPublicUser(user) });
    })
  );

  // User Management (Admin only)
  app.get('/api/users', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    res.json({ users: req.db!.users.map(toPublicUser) });
  });

  app.post(
    '/api/users',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthedRequest, res) => {
      const db = req.db!;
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
      addActivity(db, admin, 'Menambahkan pengguna baru', `${created.nama} (${created.role})`);
      await saveDb(db);
      res.status(201).json({ user: toPublicUser(created) });
    })
  );

  app.patch(
    '/api/users/:id',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthedRequest, res) => {
      const db = req.db!;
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
      addActivity(db, admin, 'Memperbarui hak akses / akun pengguna', target.email);
      await saveDb(db);
      res.json({ user: toPublicUser(target) });
    })
  );

  app.delete(
    '/api/users/:id',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req: AuthedRequest, res) => {
      const db = req.db!;
      const admin = req.currentUser!;
      if (req.params.id === admin.id) {
        return res.status(400).json({ error: 'Tidak dapat menghapus akun yang sedang aktif digunakan.' });
      }
      const idx = db.users.findIndex((u) => u.id === req.params.id);
      if (idx === -1) {
        return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      }
      const [removed] = db.users.splice(idx, 1);
      addActivity(db, admin, 'Menghapus akun pengguna', removed.email);
      await saveDb(db);
      res.json({ ok: true });
    })
  );

  // Catch unmatched /api/* endpoints with structured JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  // Global error handler for API routes
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      return next(err);
    }
    console.error('ARSIPKU API Error:', err);
    if (req.url.startsWith('/api')) {
      let message = 'Terjadi kesalahan internal pada server database.';
      if (err instanceof AggregateError && err.errors.length > 0 && err.errors[0] instanceof Error) {
        message = err.errors[0].message || message;
      } else if (err instanceof Error && err.message) {
        message = err.message;
      }
      return res.status(500).json({ error: message });
    }
    next(err);
  });

  return app;
}
