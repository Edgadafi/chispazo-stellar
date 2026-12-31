/**
 * Retrasa la respuesta HTTP hasta que SQLite quede guardado en Blob.
 * Así el cliente no recibe éxito si la persistencia falla.
 */
import type { OutgoingHttpHeaders, ServerResponse } from "node:http";

type HeaderValue = string | number | readonly string[];

export function holdHttpResponse(res: ServerResponse) {
  const chunks: Buffer[] = [];
  let statusCode = 200;
  let statusMessage: string | undefined;
  const headerBag: Record<string, HeaderValue> = {};
  let wroteHead = false;

  const originalWriteHead = res.writeHead.bind(res);
  const originalWrite = res.write.bind(res);
  const originalEnd = res.end.bind(res);
  const originalSetHeader = res.setHeader.bind(res);

  function captureHeaders(headers: unknown) {
    if (!headers || typeof headers !== "object") return;
    if (Array.isArray(headers)) {
      for (let i = 0; i < headers.length; i += 2) {
        const name = headers[i];
        const value = headers[i + 1];
        if (typeof name === "string" && value !== undefined) headerBag[name.toLowerCase()] = value as HeaderValue;
      }
      return;
    }
    for (const [name, value] of Object.entries(headers as Record<string, HeaderValue | undefined>)) {
      if (value !== undefined) headerBag[name.toLowerCase()] = value;
    }
  }

  function pushChunk(chunk: unknown, encoding?: unknown) {
    if (chunk == null || typeof chunk === "function") return;
    if (Buffer.isBuffer(chunk)) {
      chunks.push(chunk);
      return;
    }
    if (chunk instanceof Uint8Array) {
      chunks.push(Buffer.from(chunk));
      return;
    }
    const enc = typeof encoding === "string" ? (encoding as BufferEncoding) : "utf8";
    chunks.push(Buffer.from(String(chunk), enc));
  }

  res.setHeader = ((name: string, value: HeaderValue) => {
    headerBag[name.toLowerCase()] = value;
    return res;
  }) as typeof res.setHeader;

  res.writeHead = ((code: number, reasonOrHeaders?: unknown, maybeHeaders?: unknown) => {
    statusCode = code;
    wroteHead = true;
    if (typeof reasonOrHeaders === "string") {
      statusMessage = reasonOrHeaders;
      captureHeaders(maybeHeaders);
    } else {
      captureHeaders(reasonOrHeaders);
    }
    return res;
  }) as typeof res.writeHead;

  res.write = ((chunk: unknown, encoding?: unknown, cb?: unknown) => {
    pushChunk(chunk, encoding);
    const done = typeof encoding === "function" ? encoding : cb;
    if (typeof done === "function") done();
    return true;
  }) as typeof res.write;

  res.end = ((chunk?: unknown, encoding?: unknown, cb?: unknown) => {
    pushChunk(chunk, encoding);
    const done = typeof chunk === "function" ? chunk : typeof encoding === "function" ? encoding : cb;
    if (typeof done === "function") done();
    return res;
  }) as typeof res.end;

  function restore() {
    res.writeHead = originalWriteHead;
    res.write = originalWrite;
    res.end = originalEnd;
    res.setHeader = originalSetHeader;
  }

  return {
    flush() {
      restore();
      for (const [name, value] of Object.entries(headerBag)) originalSetHeader(name, value);
      if (wroteHead || Object.keys(headerBag).length > 0) {
        const headers = headerBag as OutgoingHttpHeaders;
        if (statusMessage) originalWriteHead(statusCode, statusMessage, headers);
        else originalWriteHead(statusCode, headers);
      }
      originalEnd(chunks.length ? Buffer.concat(chunks) : undefined);
    },
    discard() {
      restore();
    },
  };
}
