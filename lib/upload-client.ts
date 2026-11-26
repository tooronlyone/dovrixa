import { UPLOAD_PART_SIZE, type AttachmentPayload } from './attachments';

const STORAGE_KEY = 'dhag-resumable-uploads-v1';
type SavedUploads = Record<string, string>;
type UploadStatus = {
  id: string;
  name: string;
  mime: string;
  size: number;
  status: 'pending' | 'complete';
  partSize: number;
  receivedParts: number[];
};

function savedUploads(): SavedUploads {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

function saveUpload(fingerprint: string, id?: string) {
  try {
    const uploads = savedUploads();
    if (id) uploads[fingerprint] = id;
    else delete uploads[fingerprint];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(uploads));
  } catch { /* Uploading still works when storage is unavailable. */ }
}

async function fileFingerprint(file: File) {
  const sample = await file.slice(0, Math.min(file.size, 64 * 1024)).arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', sample);
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  return `${file.name}\u0000${file.size}\u0000${file.lastModified}\u0000${hash}`;
}

async function responseJson(response: Response) {
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(result.error || 'Upload failed'), { status: response.status });
  return result;
}

function abortError() { return new DOMException('Upload cancelled', 'AbortError'); }
function pause(signal: AbortSignal, delay: number) {
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(done, delay);
    function done() { cleanup(); resolve(); }
    function online() { cleanup(); resolve(); }
    function aborted() { cleanup(); reject(abortError()); }
    function cleanup() {
      window.clearTimeout(timer);
      window.removeEventListener('online', online);
      signal.removeEventListener('abort', aborted);
    }
    window.addEventListener('online', online, { once: true });
    signal.addEventListener('abort', aborted, { once: true });
  });
}

function sendPart(id: string, part: number, chunk: Blob, signal: AbortSignal, onBytes: (loaded: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', `/api/uploads/${id}?part=${part}`);
    xhr.timeout = 300000;
    const abort = () => xhr.abort();
    signal.addEventListener('abort', abort, { once: true });
    xhr.upload.onprogress = event => onBytes(event.loaded);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else {
        let message = 'Upload failed';
        try { message = JSON.parse(xhr.responseText).error || message; } catch {}
        reject(Object.assign(new Error(message), { status: xhr.status }));
      }
    };
    xhr.onerror = () => reject(Object.assign(new Error('Connection interrupted'), { retryable: true }));
    xhr.ontimeout = () => reject(Object.assign(new Error('Upload timed out'), { retryable: true }));
    xhr.onabort = () => reject(abortError());
    xhr.onloadend = () => signal.removeEventListener('abort', abort);
    if (signal.aborted) { reject(abortError()); return; }
    xhr.send(chunk);
  });
}

async function startOrResume(file: File, fingerprint: string, signal: AbortSignal): Promise<UploadStatus> {
  const savedId = savedUploads()[fingerprint];
  if (savedId) {
    const response = await fetch(`/api/uploads/${savedId}`, { cache: 'no-store', signal });
    if (response.ok) {
      const status = await response.json() as UploadStatus;
      if (status.name === file.name && status.size === file.size && status.partSize === UPLOAD_PART_SIZE) return status;
    } else if (response.status !== 404) await responseJson(response);
    saveUpload(fingerprint);
  }
  const started = await responseJson(await fetch('/api/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: file.name, size: file.size }),
    signal,
  }));
  saveUpload(fingerprint, started.id);
  return { id: started.id, name: file.name, mime: '', size: file.size, status: 'pending', partSize: started.partSize, receivedParts: [] };
}

export async function forgetUpload(file: File) {
  saveUpload(await fileFingerprint(file));
}

export async function uploadFile(file: File, signal: AbortSignal, progress: (percent: number) => void): Promise<AttachmentPayload> {
  const fingerprint = await fileFingerprint(file);
  let status = await startOrResume(file, fingerprint, signal);
  let received = new Set(status.receivedParts);
  const totalParts = Math.ceil(file.size / UPLOAD_PART_SIZE);
  const completedBytes = () => Array.from(received).reduce((sum, part) => sum + Math.min(UPLOAD_PART_SIZE, file.size - (part - 1) * UPLOAD_PART_SIZE), 0);
  progress(Math.min(99, Math.floor(completedBytes() / file.size * 100)));

  if (status.status === 'pending') {
    for (let part = 1; part <= totalParts; part++) {
      if (received.has(part)) continue;
      const offset = (part - 1) * UPLOAD_PART_SIZE;
      const chunk = file.slice(offset, offset + UPLOAD_PART_SIZE);
      let attempt = 0;
      while (true) {
        try {
          await sendPart(status.id, part, chunk, signal, loaded => {
            progress(Math.min(99, Math.floor((completedBytes() + loaded) / file.size * 100)));
          });
          received.add(part);
          break;
        } catch (error) {
          if (signal.aborted || error instanceof DOMException && error.name === 'AbortError') throw error;
          const code = (error as { status?: number }).status;
          if (code === 404) {
            saveUpload(fingerprint);
            status = await startOrResume(file, fingerprint, signal);
            received = new Set(status.receivedParts);
            part = 0;
            break;
          }
          if (code && code < 500 && code !== 408 && code !== 429) throw error;
          attempt += 1;
          await pause(signal, navigator.onLine ? Math.min(30_000, 1500 * attempt) : 30_000);
        }
      }
    }
  }

  const fileData = await responseJson(await fetch(`/api/uploads/${status.id}`, { method: 'POST', signal }));
  progress(100);
  return fileData;
}
