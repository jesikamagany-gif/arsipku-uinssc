let memoryAuthToken: string | null = null;
let unauthorizedHandler: ((message: string) => void) | null = null;

export function setAuthToken(token: string | null) {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

export function setUnauthorizedHandler(handler: ((message: string) => void) | null) {
  unauthorizedHandler = handler;
}

export async function apiRequest<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await res.json().catch(() => null)
    : null;

  if (!res.ok) {
    const message = data?.error || `Terjadi kesalahan pada server (${res.status}).`;
    if (
      res.status === 401 &&
      !url.startsWith('/api/auth/me') &&
      !url.startsWith('/api/auth/login') &&
      !url.startsWith('/api/auth/setup-admin') &&
      !url.startsWith('/api/auth/register-mahasiswa')
    ) {
      memoryAuthToken = null;
      unauthorizedHandler?.(message);
    }
    throw new Error(message);
  }

  return data as T;
}

export interface UploadPayload {
  originalName: string;
  mimeType: string;
  base64Data: string;
}

export function readFileAsUploadPayload(file: File): Promise<UploadPayload> {
  const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
  if (!allowed.includes(file.type)) {
    return Promise.reject(
      new Error('Format file harus PDF, PNG, JPG, JPEG, atau WEBP.')
    );
  }
  if (file.size > 10 * 1024 * 1024) {
    return Promise.reject(new Error('Ukuran file maksimal 10 MB.'));
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve({
        originalName: file.name,
        mimeType: file.type,
        base64Data: String(reader.result || ''),
      });
    };
    reader.onerror = () => reject(new Error('Gagal membaca file yang dipilih.'));
    reader.readAsDataURL(file);
  });
}

export async function fetchProtectedFileBlobUrl(
  storedName: string,
  download = false
): Promise<{ blobUrl: string; mimeType: string }> {
  const headers = new Headers();
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }
  const res = await fetch(
    `/api/files/${encodeURIComponent(storedName)}${download ? '?download=1' : ''}`,
    {
      headers,
      credentials: 'include',
    }
  );
  if (!res.ok) {
    throw new Error('Gagal memuat dokumen lampiran.');
  }
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  return { blobUrl, mimeType: blob.type || 'application/pdf' };
}

export function formatTanggalId(dateStr?: string): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatDateTimeId(dateStr?: string): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
