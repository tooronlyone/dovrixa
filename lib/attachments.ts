export const MAX_FILE_SIZE = 500 * 1024 * 1024;
export const LEGACY_FILE_SIZE = 10 * 1024 * 1024;
export const UPLOAD_PART_SIZE = 8 * 1024 * 1024;
export const FILE_TYPES: Record<string, string> = {
  zip: "application/zip", rar: "application/vnd.rar", "7z": "application/x-7z-compressed",
  tar: "application/x-tar", gz: "application/gzip", tgz: "application/gzip",
  // Encrypted files have no universal magic header; transfer as download-only bytes.
  enc: "application/octet-stream",
  pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain", csv: "text/csv", json: "application/json", md: "text/plain", log: "text/plain",
  rtf: "application/rtf", odt: "application/vnd.oasis.opendocument.text", ods: "application/vnd.oasis.opendocument.spreadsheet", odp: "application/vnd.oasis.opendocument.presentation",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4", aac: "audio/aac",
  mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm",
};
export function attachmentMime(name: string) {
  if (!name || name.length > 180 || /[\x00-\x1f\x7f/\\\u202a-\u202e\u2066-\u2069]/.test(name) || name !== name.trim()) return null;
  return FILE_TYPES[name.split('.').pop()?.toLowerCase() || ''] || null;
}
export type AttachmentPayload = { name: string; mime: string; size: number; data: string; fileId?: string; caption?: string };
export function validAttachment(value: AttachmentPayload, kind: string): boolean {
  if (!value || typeof value.name !== 'string') return false;
  const mime = attachmentMime(value.name);
  if (!mime || typeof value.mime !== 'string' || !Number.isInteger(value.size) || value.size < 0 || value.size > MAX_FILE_SIZE) return false;
  if (value.caption !== undefined && (typeof value.caption !== 'string' || value.caption.length > 1000)) return false;
  if (value.fileId) return typeof value.fileId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.fileId) && value.data === `/api/files/${value.fileId}` && value.mime === mime && (kind !== 'image' || mime.startsWith('image/'));
  if (value.size > LEGACY_FILE_SIZE || typeof value.data !== 'string' || value.data.length > Math.ceil(LEGACY_FILE_SIZE / 3) * 4 + 200) return false;
  const match = /^data:([\w.+-]+\/[\w.+-]+);base64,([A-Za-z0-9+/]*={0,2})$/.exec(value.data);
  if (!match || match[2].length % 4 !== 0) return false;
  const encoded = match[2];
  if (encoded.length / 4 * 3 - (encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0) !== value.size) return false;
  // Only allow passive image formats to be rendered inline. All other files download.
  if (kind === 'image' && (!mime.startsWith('image/') || value.mime !== mime || match[1] !== mime)) return false;
  const head = atob(encoded.slice(0, 32));
  return validSignature(value.name, head);
}
export function validSignature(name: string, head: string) {
  const ext = name.split('.').pop()!.toLowerCase();
  const magic: Record<string, boolean> = {
    zip: head.startsWith('PK\x03\x04') || head.startsWith('PK\x05\x06'),
    rar: head.startsWith('Rar!\x1a\x07'), '7z': head.startsWith('7z\xbc\xaf\x27\x1c'),
    gz: head.startsWith('\x1f\x8b'), tgz: head.startsWith('\x1f\x8b'), pdf: head.startsWith('%PDF-'),
    jpg: head.startsWith('\xff\xd8\xff'), jpeg: head.startsWith('\xff\xd8\xff'),
    png: head.startsWith('\x89PNG\r\n\x1a\n'), gif: head.startsWith('GIF87a') || head.startsWith('GIF89a'),
    webp: head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP',
  };
  return !(ext in magic) || magic[ext];
}
