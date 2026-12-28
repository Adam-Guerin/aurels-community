import { err } from "@/lib/respond";

export interface ParsedJsonBody {
  body: unknown;
}

/**
 * Consume a request stream with a hard byte ceiling. Unlike `request.text()`,
 * this stops reading as soon as the limit is crossed, including for chunked
 * requests that omit Content-Length.
 */
export async function readBoundedTextBody(
  req: Pick<Request, "body" | "headers">,
  maxBytes: number
): Promise<string | Response> {
  const contentLength = req.headers.get("content-length");
  if (contentLength) {
    const declaredLength = Number(contentLength);
    if (!Number.isFinite(declaredLength) || declaredLength < 0) {
      return err("Invalid content-length", 400);
    }
    if (declaredLength > maxBytes) {
      return err("Request body too large", 413);
    }
  }

  if (!req.body) return "";

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel("Request body too large");
        return err("Request body too large", 413);
      }
      chunks.push(value);
    }
  } catch {
    return err("Unable to read request body", 400);
  } finally {
    reader.releaseLock();
  }

  const joined = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(joined);
}

export async function readBoundedJsonBody(
  req: Pick<Request, "body" | "headers">,
  maxBytes: number
): Promise<ParsedJsonBody | Response> {
  const raw = await readBoundedTextBody(req, maxBytes);
  if (raw instanceof Response) return raw;

  try {
    return { body: JSON.parse(raw) };
  } catch {
    return err("Invalid JSON body", 400);
  }
}
