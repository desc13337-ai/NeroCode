export interface ThinkingRouter {
  /** Feeds a content chunk in, returns the part that belongs to the answer. */
  route: (chunk: string) => string;
  /** Drains whatever is still buffered when the stream ends. */
  flush: () => string;
}

const OPEN = "<thinking>";
const CLOSE = "</thinking>";

/** Length of the longest suffix of `text` that could still grow into `tag`. */
function partialTail(text: string, tag: string): number {
  const max = Math.min(text.length, tag.length - 1);
  for (let len = max; len > 0; len--) {
    if (text.endsWith(tag.slice(0, len))) return len;
  }
  return 0;
}

/**
 * Splits a `<thinking>…</thinking>` prelude out of a streamed answer and feeds
 * it to the reasoning channel, so models without native reasoning still show
 * their analysis in the Thinking panel.
 *
 * Providers cut the stream at arbitrary token boundaries, so a tag can arrive as
 * `<think` + `ing>`. Any suffix that could still grow into a tag is held back
 * until the next chunk resolves it, which keeps tags out of the visible answer.
 */
export function createThinkingRouter(
  onReasoning: (text: string) => void,
): ThinkingRouter {
  let inThinking = false;
  let buffer = "";

  const emit = (text: string): void => {
    if (text) onReasoning(text);
  };

  const route = (chunk: string): string => {
    buffer += chunk;
    let visible = "";
    for (;;) {
      if (inThinking) {
        const end = buffer.indexOf(CLOSE);
        if (end < 0) {
          const keep = partialTail(buffer, CLOSE);
          emit(buffer.slice(0, buffer.length - keep));
          buffer = buffer.slice(buffer.length - keep);
          return visible;
        }
        emit(buffer.slice(0, end));
        inThinking = false;
        buffer = buffer.slice(end + CLOSE.length).replace(/^\n+/u, "");
        continue;
      }
      const start = buffer.indexOf(OPEN);
      if (start < 0) {
        const keep = partialTail(buffer, OPEN);
        visible += buffer.slice(0, buffer.length - keep);
        buffer = buffer.slice(buffer.length - keep);
        return visible;
      }
      visible += buffer.slice(0, start);
      buffer = buffer.slice(start + OPEN.length);
      inThinking = true;
    }
  };

  const flush = (): string => {
    const rest = buffer;
    buffer = "";
    if (!rest) return "";
    // An unclosed block stays reasoning; anything else is plain answer text.
    if (inThinking) {
      emit(rest);
      return "";
    }
    return rest;
  };

  return { route, flush };
}
