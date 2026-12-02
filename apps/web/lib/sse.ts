// Minimal Server-Sent Events parser for fetch() responses. The browser's
// EventSource only does GET, but our chat turn is a POST, so we read the
// ReadableStream ourselves. Frames are `event: x\ndata: {...}\n\n`; a frame can
// be split across network chunks, so we buffer until we see a blank line.

export interface SSEFrame {
  event: string; // defaults to "message" per the SSE spec when no event: line
  data: string; // raw data (multi-line data: fields are joined with "\n")
  id?: string;
}

/**
 * Turns a streaming Response body into an async iterator of SSE frames.
 *
 *   for await (const frame of parseSSE(res.body)) { ... }
 *
 * Handles: frames split across chunks, CRLF line endings, comment lines
 * (starting with ":"), multiple data: lines, and a trailing frame without a
 * final blank line when the stream closes.
 */
export async function* parseSSE(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<SSEFrame, void, undefined> {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      // stream: true keeps multi-byte characters split across chunks intact.
      buffer += decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n/g, "\n");

      // A frame ends at a blank line. Emit every complete frame in the buffer
      // and keep whatever is left (an incomplete frame) for the next chunk.
      let sep: number;
      while ((sep = buffer.indexOf("\n\n")) !== -1) {
        const raw = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        const frame = parseFrame(raw);
        if (frame) yield frame;
      }
    }
    // Flush any remaining bytes from the decoder and a final unterminated frame.
    buffer += decoder.decode();
    if (buffer.trim()) {
      const frame = parseFrame(buffer);
      if (frame) yield frame;
    }
  } finally {
    reader.releaseLock();
  }
}

/** Parses one frame's lines into {event, data}. Returns null for comment-only frames. */
function parseFrame(raw: string): SSEFrame | null {
  let event = "message";
  let id: string | undefined;
  const dataLines: string[] = [];

  for (const line of raw.split("\n")) {
    if (!line || line.startsWith(":")) continue; // empty or comment
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    // Spec: a single space after the colon is stripped.
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);

    if (field === "event") event = value;
    else if (field === "data") dataLines.push(value);
    else if (field === "id") id = value;
    // "retry" and unknown fields are ignored.
  }

  if (dataLines.length === 0 && event === "message") return null;
  return { event, data: dataLines.join("\n"), id };
}

/** Convenience: JSON.parse the data, returning undefined for empty/invalid payloads. */
export function parseData<T = unknown>(frame: SSEFrame): T | undefined {
  if (!frame.data) return undefined;
  try {
    return JSON.parse(frame.data) as T;
  } catch {
    return undefined;
  }
}
