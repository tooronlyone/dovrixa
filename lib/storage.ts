// The binding is private; files are only served through authenticated routes.
type Part = { partNumber: number; etag: string };
type StoredObject = { size: number; body: ReadableStream<Uint8Array>; range?: { offset: number; length: number } };
type Bucket = {
  createMultipartUpload(key: string): Promise<{ uploadId: string }>;
  resumeMultipartUpload(key: string, uploadId: string): {
    uploadPart(number: number, bytes: Uint8Array): Promise<Part>;
    complete(parts: Part[]): Promise<{ size: number }>;
    abort(): Promise<void>;
  };
  get(key: string, options?: { range?: Headers | { offset: number; length: number } }): Promise<StoredObject | null>;
  head(key: string): Promise<{ size: number } | null>;
  delete(key: string): Promise<void>;
};
export async function fileBucket(): Promise<Bucket> {
  const { env } = await import('cloudflare:workers');
  const bucket = (env as unknown as { CHAT_FILES?: Bucket }).CHAT_FILES;
  if (!bucket) throw new Error('Attachment storage is not configured');
  return bucket;
}
