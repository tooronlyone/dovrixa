import assert from 'node:assert/strict';
import { uploadFile } from '../lib/upload-client';
import { UPLOAD_PART_SIZE } from '../lib/attachments';

const values = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { values.set(key, value); },
} });
Object.defineProperty(globalThis, 'window', { value: Object.assign(new EventTarget(), { setTimeout, clearTimeout }) });
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true } });

const sentParts: number[] = [];
let firstPartSaved = false;
class FakeXhr {
  status = 0;
  responseText = '';
  timeout = 0;
  upload: { onprogress?: (event: { loaded: number }) => void } = {};
  onload?: () => void;
  onerror?: () => void;
  ontimeout?: () => void;
  onabort?: () => void;
  onloadend?: () => void;
  private url = '';
  open(_method: string, url: string) { this.url = url; }
  abort() { this.onabort?.(); this.onloadend?.(); }
  send(chunk: Blob) {
    const part = Number(new URL(this.url, 'https://test.invalid').searchParams.get('part'));
    sentParts.push(part);
    this.upload.onprogress?.({ loaded: chunk.size });
    queueMicrotask(() => {
      this.status = 200;
      if (part === 1) firstPartSaved = true;
      this.onload?.();
      this.onloadend?.();
    });
  }
}
Object.defineProperty(globalThis, 'XMLHttpRequest', { value: FakeXhr as unknown as typeof XMLHttpRequest });

let createCalls = 0;
Object.defineProperty(globalThis, 'fetch', { value: async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input);
  if (url === '/api/uploads') {
    createCalls += 1;
    return Response.json({ id: '11111111-1111-4111-8111-111111111111', partSize: UPLOAD_PART_SIZE }, { status: 201 });
  }
  if (url === '/api/uploads/11111111-1111-4111-8111-111111111111' && (!init?.method || init.method === 'GET')) {
    return Response.json({ id: '11111111-1111-4111-8111-111111111111', name: 'resume.enc', mime: 'application/octet-stream', size: UPLOAD_PART_SIZE + 10, status: 'pending', partSize: UPLOAD_PART_SIZE, receivedParts: firstPartSaved ? [1] : [] });
  }
  if (url === '/api/uploads/11111111-1111-4111-8111-111111111111' && init?.method === 'POST') {
    return Response.json({ fileId: '11111111-1111-4111-8111-111111111111', name: 'resume.enc', mime: 'application/octet-stream', size: UPLOAD_PART_SIZE + 10, data: '/api/files/11111111-1111-4111-8111-111111111111' });
  }
  throw new Error(`Unexpected fetch ${init?.method || 'GET'} ${url}`);
} });

const file = new File([new Uint8Array(UPLOAD_PART_SIZE + 10)], 'resume.enc', { lastModified: 1234 });
const stopped = new AbortController();
await assert.rejects(uploadFile(file, stopped.signal, percent => { if (percent >= 99 && sentParts.at(-1) === 1) stopped.abort(); }));
assert.deepEqual(sentParts, [1]);

const completed = await uploadFile(file, new AbortController().signal, () => {});
assert.equal(completed.fileId, '11111111-1111-4111-8111-111111111111');
assert.deepEqual(sentParts, [1, 2], 'The saved first part must not be uploaded again');
assert.equal(createCalls, 1, 'Resume must reuse the existing multipart upload');
console.log('Interrupted upload resumed from the first missing part without re-uploading saved bytes.');
