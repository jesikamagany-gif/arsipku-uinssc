export type UserRole = 'admin' | 'mahasiswa';

export type LetterStatus =
  | 'Diterima'
  | 'Dalam Proses'
  | 'Menunggu Tanda Tangan'
  | 'Selesai'
  | 'Ditolak';

export type LetterType = 'masuk' | 'keluar';

export interface UserPublic {
  id: string;
  nama: string;
  email: string;
  role: UserRole;
  jabatan: string;
  nim?: string;
  prodi?: string;
  fakultas?: string;
  aktif: boolean;
  createdAt: string;
}

export interface AttachmentFile {
  id: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  uploadedBy: string;
}

export interface StatusLogItem {
  id: string;
  status: LetterStatus;
  note: string;
  updatedBy: string;
  updatedByRole: UserRole;
  timestamp: string;
}

export interface LetterRecord {
  id: string;
  jenis: LetterType;
  isStudentRequest?: boolean;
  submittedByUserId?: string;
  submittedByName?: string;
  nim?: string;
  prodi?: string;
  fakultas?: string;
  nomorAgenda?: string;
  nomorSurat: string;
  tanggalSurat: string;
  tanggalDiterima?: string;
  asalSurat?: string;
  tujuanSurat?: string;
  namaPenerima?: string;
  penanggungJawab?: string;
  perihal: string;
  kategori: string;
  keterangan: string;
  status: LetterStatus;
  alasanPenolakan?: string;
  file?: AttachmentFile | null;
  statusHistory: StatusLogItem[];
  createdAt: string;
  updatedAt: string;
}

export interface LetterNumberRecord {
  id: string;
  nomorSurat: string;
  nomorUrut: number;
  kodeLembaga: string;
  kodeBagian: string;
  bulanRomawi: string;
  tahun: number;
  letterId: string;
  perihal: string;
  createdBy: string;
  createdAt: string;
}

export interface InstitutionSettings {
  namaLembaga: string;
  singkatanLembaga: string;
  alamatLembaga: string;
  telepon: string;
  emailLembaga: string;
  website: string;
  logoDataUrl: string;
  kodeLembaga: string;
  kodeBagian: string;
  kodeBagianList: string[];
  formatNomorSurat: string;
  digitNomorUrut: number;
  resetTahunan: boolean;
  namaPimpinan: string;
  jabatanPimpinan: string;
  nipPimpinan: string;
}

export interface ActivityItem {
  id: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  action: string;
  target: string;
  timestamp: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  statusType: LetterStatus | 'Info';
  letterId?: string;
  forRole: 'admin' | 'mahasiswa' | 'all';
  targetUserId?: string;
  readByUserIds: string[];
  timestamp: string;
}

export interface DashboardStats {
  totalMasuk: number;
  totalKeluar: number;
  totalArsip: number;
  dalamProses: number;
  menungguTtd: number;
  selesai: number;
  ditolak: number;
  diterima: number;
  belumSelesai: number;
  monthlyComparison: {
    month: string;
    monthIndex: number;
    masuk: number;
    keluar: number;
  }[];
  recentLetters: LetterRecord[];
  recentActivities: ActivityItem[];
}

export type PageId =
  | 'dashboard'
  | 'surat-masuk'
  | 'surat-keluar'
  | 'ajukan-surat'
  | 'monitoring'
  | 'arsip'
  | 'penomoran'
  | 'laporan'
  | 'pengaturan';
