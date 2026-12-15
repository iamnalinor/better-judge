async function collect(
  reader: ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>>,
  limit: number,
  oversized: Error,
): Promise<ArrayBuffer> {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return bytes.buffer;
    }
    size += value.byteLength;
    if (size > limit) {
      throw oversized;
    }
    chunks.push(value);
  }
}

// Content-Length can be absent or describe the encoded HTTP body. Always count actual bytes.
export async function readBody(
  response: Response,
  limit: number,
  oversized: Error,
): Promise<ArrayBuffer> {
  const reader = response.body?.getReader();
  try {
    if (Number(response.headers.get("Content-Length")) > limit) {
      throw oversized;
    }
    return reader === undefined ? new ArrayBuffer(0) : await collect(reader, limit, oversized);
  } finally {
    try {
      await reader?.cancel();
    } catch {
      // Preserve the original failure when the stream has already errored.
    }
  }
}
