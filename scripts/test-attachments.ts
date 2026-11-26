import assert from 'node:assert/strict';
import { attachmentMime, validAttachment, MAX_FILE_SIZE } from '../lib/attachments';
function file(name: string, bytes: Buffer) {
  const mime = attachmentMime(name)!;
  return { name, mime, size: bytes.length, data: `data:${mime};base64,${bytes.toString('base64')}` };
}
// A valid empty ZIP end-of-central-directory record.
const zip = file('Archive.ZIP', Buffer.concat([Buffer.from('PK\x05\x06', 'binary'), Buffer.alloc(18)]));
assert.ok(validAttachment(zip, 'file'));
assert.ok(validAttachment(file('notes.txt', Buffer.from('hello')), 'file'));
assert.ok(validAttachment(file('bundle.7z', Buffer.from('7z\xbc\xaf\x27\x1c', 'binary')), 'file'));
assert.equal(validAttachment({ ...zip, size: 1 }, 'file'), false);
assert.equal(validAttachment({ ...zip, size: MAX_FILE_SIZE + 1 }, 'file'), false);
assert.equal(validAttachment(file('fake.zip', Buffer.from('not a zip')), 'file'), false);
assert.equal(validAttachment({ ...zip, data: 'javascript:alert(1)' }, 'file'), false);
assert.equal(validAttachment({ ...zip, data: zip.data + '!!!!' }, 'file'), false);
assert.equal(validAttachment(zip, 'image'), false);
assert.equal(attachmentMime('run.exe'), null);
assert.equal(attachmentMime('../archive.zip'), null);
assert.equal(attachmentMime('hidden\u202ezip.exe'), null);
assert.equal(attachmentMime('page.svg'), null);
const encrypted = file('Digi_TransX_ignored_transfer_2026-11-03.zip.enc', Buffer.from([0x91, 0x34, 0xdf, 0x00, 0xaa, 0x72]));
assert.equal(attachmentMime('Archive.ZIP.ENC'), 'application/octet-stream');
assert.ok(validAttachment(encrypted, 'file'));
assert.equal(validAttachment(encrypted, 'image'), false);
const fileId = '01234567-89ab-4def-8123-456789abcdef';
assert.ok(validAttachment({ ...encrypted, size: 285325008, fileId, data: `/api/files/${fileId}` }, 'file'));
console.log('Attachment validation: 17 checks passed');
