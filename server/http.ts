import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { z } from 'zod';

/** An error whose message is safe and useful to show to the caller. */
export class Refusal extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    message: string,
  ) {
    super(message);
  }
}

export function onError(error: Error, c: Context): Response {
  if (error instanceof Refusal) return c.json({ error: error.message }, error.status);
  console.error(error);
  return c.json({ error: 'Something went wrong on our side. Try again in a moment.' }, 500);
}

/** Reads a body and stops as soon as it is too long, so that a huge one never fills the memory. */
export async function readText(request: Request, maxBytes: number): Promise<string> {
  const tooLarge = () => new Refusal(413, 'That is too large to save.');
  if (Number(request.headers.get('Content-Length')) > maxBytes) throw tooLarge();
  const reader = (request.body as ReadableStream<Uint8Array> | null)?.getReader();
  const decoder = new TextDecoder();
  let [text, size] = ['', 0];
  for (;;) {
    const part = await reader?.read();
    if (!part || part.done) return text + decoder.decode();
    size += part.value.byteLength;
    if (size > maxBytes) {
      void reader!.cancel().catch(() => {});
      throw tooLarge();
    }
    text += decoder.decode(part.value, { stream: true });
  }
}

export async function readJson<T extends z.ZodType>(request: Request, schema: T, maxBytes = 100_000): Promise<z.infer<T>> {
  // Counted in bytes, because that is how the database limits a row.
  const text = await readText(request, maxBytes);
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Refusal(400, 'The request body is not valid JSON.');
  }
  const parsed = schema.safeParse(data);
  if (parsed.success) return parsed.data;
  const [issue] = parsed.error.issues;
  const where = issue?.path.join('.');
  throw new Refusal(400, where ? `${where}: ${issue?.message}` : (issue?.message ?? 'The request is not valid.'));
}

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/** Random text without look-alike letters. 22 letters is about 127 bits. */
export function randomId(length: number): string {
  let out = '';
  while (out.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length * 2))) {
      // Skip the uneven tail so every letter is equally likely.
      if (byte < 228 && out.length < length) out += LETTERS[byte % 57];
    }
  }
  return out;
}

export async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function bearer(request: Request): string | null {
  return request.headers.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1] ?? null;
}
