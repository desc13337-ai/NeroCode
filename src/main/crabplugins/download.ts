







import { get as httpGet } from "node:http";
import { get as httpsGet } from "node:https";
import type { IncomingMessage } from "node:http";

export const DEFAULT_DOWNLOAD_TIMEOUT_MS = 60_000;
export const DEFAULT_MAX_DOWNLOAD_BYTES = 128 * 1024 * 1024;
const MAX_REDIRECTS = 5;

export interface DownloadOptions {
  timeoutMs?: number;
  maxBytes?: number;
  headers?: Record<string, string>;
}

export interface DownloadResult {
  ok: boolean;
  status: number;
  body: Buffer;
  contentType: string | null;
  finalUrl: string;
  error?: string;
}

function isHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

 
export async function fetchToBuffer(
  url: string,
  options: DownloadOptions = {},
): Promise<DownloadResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_DOWNLOAD_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_DOWNLOAD_BYTES;

  const empty: DownloadResult = {
    ok: false,
    status: 0,
    body: Buffer.alloc(0),
    contentType: null,
    finalUrl: url,
  };

  if (!isHttpUrl(url)) {
    return { ...empty, error: "Only http and https URLs can be downloaded." };
  }

  let current = url;
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect += 1) {
    const result = await requestOnce(current, timeoutMs, maxBytes, options.headers);
    if (result.redirectTo) {
      if (!isHttpUrl(result.redirectTo)) {
        return {
          ...empty,
          finalUrl: current,
          error: "Refusing to follow a redirect to a non-HTTP location.",
        };
      }
      current = result.redirectTo;
      continue;
    }
    return result.response;
  }

  return { ...empty, finalUrl: current, error: "Too many redirects." };
}

function requestOnce(
  url: string,
  timeoutMs: number,
  maxBytes: number,
  headers?: Record<string, string>,
): Promise<{ response: DownloadResult; redirectTo?: string }> {
  return new Promise((resolve) => {
    const parsed = new URL(url);
    const getter = parsed.protocol === "http:" ? httpGet : httpsGet;
    let settled = false;

    const finish = (
      response: DownloadResult,
      redirectTo?: string,
    ): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(redirectTo ? { response, redirectTo } : { response });
    };

    const request = getter(
      url,
      {
        headers: {
          "User-Agent": "CrabCode-Plugins",
          Accept: "*/*",
          ...headers,
        },
      },
      (incoming: IncomingMessage) => {
        const status = incoming.statusCode ?? 0;
        const location = incoming.headers.location;

        if (status >= 300 && status < 400 && typeof location === "string") {
          incoming.resume();
          finish(
            {
              ok: false,
              status,
              body: Buffer.alloc(0),
              contentType: null,
              finalUrl: url,
            },
            new URL(location, url).toString(),
          );
          return;
        }

        const chunks: Buffer[] = [];
        let size = 0;

        incoming.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            incoming.destroy();
            finish({
              ok: false,
              status,
              body: Buffer.alloc(0),
              contentType: null,
              finalUrl: url,
              error: `Download exceeded ${Math.round(maxBytes / 1024 / 1024)} MB.`,
            });
            return;
          }
          chunks.push(chunk);
        });

        incoming.on("end", () => {
          const body = Buffer.concat(chunks);
          finish({
            ok: status >= 200 && status < 300,
            status,
            body,
            contentType:
              typeof incoming.headers["content-type"] === "string"
                ? (incoming.headers["content-type"] as string)
                : null,
            finalUrl: url,
            error:
              status >= 200 && status < 300
                ? undefined
                : `Request failed with HTTP ${status}.`,
          });
        });

        incoming.on("error", (error: Error) => {
          finish({
            ok: false,
            status,
            body: Buffer.alloc(0),
            contentType: null,
            finalUrl: url,
            error: error.message,
          });
        });
      },
    );

    const timer = setTimeout(() => {
      request.destroy();
      finish({
        ok: false,
        status: 0,
        body: Buffer.alloc(0),
        contentType: null,
        finalUrl: url,
        error: `Download timed out after ${Math.round(timeoutMs / 1000)}s.`,
      });
    }, timeoutMs);

    request.on("error", (error: Error) => {
      finish({
        ok: false,
        status: 0,
        body: Buffer.alloc(0),
        contentType: null,
        finalUrl: url,
        error: error.message,
      });
    });
  });
}

 
export async function fetchToText(
  url: string,
  options: DownloadOptions = {},
): Promise<{ ok: boolean; text: string; error?: string }> {
  const result = await fetchToBuffer(url, {
    ...options,
    maxBytes: options.maxBytes ?? 4 * 1024 * 1024,
  });
  return {
    ok: result.ok,
    text: result.ok ? result.body.toString("utf-8") : "",
    error: result.error,
  };
}
