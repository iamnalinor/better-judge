import type { ContestSession, HttpResponse } from "@better-judge/contract";

import { checkStatus, type Client } from "../client/ejudge-client.ts";
import { checkJsonError, checkLoginPage, unwrap } from "../client/envelope.ts";
import { malformed, numericId } from "../client/validation.ts";

const indices = { input: 0, output: 1, answer: 2, stderr: 3, checker: 4, args: 6 };
function checkLegacyPage(text: string): never {
  checkLoginPage(text);
  throw malformed();
}

type FileAction = "get-file" | "run-test-json";

const responseHeader = (headers: HttpResponse["headers"], name: string): string =>
  headers.get(name)?.trim().toLowerCase() ?? "";

function fileResponseKind(
  headers: HttpResponse["headers"],
  action: FileAction,
): "download" | "html" | "json" {
  const contentType = responseHeader(headers, "content-type");
  const disposition = responseHeader(headers, "content-disposition").split(";", 1)[0]?.trim();
  // Upstream emits HTML attachments as bare text/html and other downloads with a disposition.
  if (disposition === "attachment" || (action === "get-file" && contentType === "text/html")) {
    return "download";
  }
  const mime = contentType.split(";", 1)[0]?.trim();
  if (/^(?:application|text)\/json$|\+json$/u.test(mime ?? "")) {
    return "json";
  }
  return mime === "text/html" ? "html" : "download";
}

type Download = { bytes: Uint8Array; type: string };

// With json=1, unpriv_get_file (lib/new_server_html.c, v3.10.3 and v3.14.0)
// writes CGI headers into the response body. Decode only that prefix, never the payload.
function cgiDownload(bytes: Uint8Array): Download | undefined {
  const prefix = new TextDecoder("latin1").decode(bytes.subarray(0, 4096));
  const boundary = /\r?\n\r?\n/u.exec(prefix);
  if (boundary === null) {
    return undefined;
  }
  const header = prefix.slice(0, boundary.index);
  const [typeLine = "", disposition, extra] = header.split(/\r?\n/u, 3);
  const type = /^Content-type: ([\w.+-]+\/[\w.+-]+)$/iu.exec(typeLine)?.[1];
  return type === undefined ||
    extra !== undefined ||
    (disposition !== undefined &&
      !/^Content-Disposition: attachment; filename=".*"$/iu.test(disposition))
    ? undefined
    : { type, bytes: bytes.subarray(boundary.index + boundary[0].length) };
}

async function binary(res: HttpResponse, action: FileAction): Promise<Download> {
  const kind = fileResponseKind(res.headers, action);
  if (kind !== "json") {
    checkStatus(res.status);
  }
  const bytes = await res.bytes();
  if (kind === "html") {
    checkLegacyPage(new TextDecoder().decode(bytes));
  } else if (kind === "json") {
    const download = jsonDownload(res.status, bytes, action);
    if (download !== undefined) {
      return download;
    }
  }
  return { bytes, type: res.headers.get("content-type") ?? "application/octet-stream" };
}

function jsonDownload(status: number, bytes: Uint8Array, action: FileAction): Download | undefined {
  if (action === "get-file" && status >= 200 && status < 300) {
    const download = cgiDownload(bytes);
    if (download !== undefined) {
      return download;
    }
  }
  const text = new TextDecoder().decode(bytes);
  checkJsonError(text, action);
  checkStatus(status);
  if (action === "run-test-json") {
    unwrap(text, action);
    throw malformed();
  }
  return undefined;
}

export function files(api: Client): Pick<ContestSession, "attachment" | "runTest"> {
  return {
    attachment: async (id, file, signal) => {
      if (
        file === "" ||
        file.includes("/") ||
        file.includes("\\") ||
        /\p{Cc}/u.test(file) ||
        // Both upstream get-file handlers reject ".." anywhere in the filename.
        file.includes("..")
      ) {
        throw malformed();
      }
      const action = "get-file";
      return await api.read(
        { action, params: { prob_id: numericId(id), file } },
        async (res) => {
          const { bytes, type } = await binary(res, action);
          return new Blob([new Uint8Array(bytes)], { type });
        },
        signal,
      );
    },
    runTest: async (...args) => {
      const [id, num, kind, range, signal] = args;
      const params = {
        run_id: numericId(id, true),
        num: numericId(String(num)),
        index: String(indices[kind]),
        ...(range?.offset !== undefined && { offset: numericId(String(range.offset), true) }),
        ...(range?.length !== undefined && { length: numericId(String(range.length), true) }),
      };
      const action = "run-test-json";
      return await api.read(
        { action, params },
        async (res) => {
          const result = await binary(res, action);
          return result.bytes;
        },
        signal,
      );
    },
  };
}
