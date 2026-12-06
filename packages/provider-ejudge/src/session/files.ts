import { type ContestSession, type HttpResponse, providerError } from "@better-judge/contract";

import { checkStatus, type Client } from "../client/ejudge-client.ts";
import { checkJsonError, checkLoginPage, unwrap } from "../client/envelope.ts";
import { malformed, numericId } from "../client/validation.ts";

const indices = { input: 0, output: 1, answer: 2, stderr: 3, checker: 4, args: 6 };
const LEGACY_INVALID_SESSION = /<title>[^<]*Error: Invalid session\s*<\/title>/iu;

function checkLegacyPage(text: string): never {
  checkLoginPage(text);
  if (LEGACY_INVALID_SESSION.test(text)) {
    throw providerError({ kind: "sessionExpired", retryable: false }, "invalid legacy session");
  }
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

async function jsonFileResponse(res: HttpResponse, action: FileAction): Promise<Uint8Array> {
  const bytes = await res.bytes();
  const text = new TextDecoder().decode(bytes);
  if (res.status < 200 || res.status >= 300) {
    checkJsonError(text, action);
    checkStatus(res.status);
  }
  if (action === "run-test-json") {
    unwrap(text, action);
    throw malformed();
  }
  checkJsonError(text, action);
  return bytes;
}

async function binary(res: HttpResponse, action: FileAction): Promise<Uint8Array> {
  const kind = fileResponseKind(res.headers, action);
  if (kind === "json") {
    return await jsonFileResponse(res, action);
  }
  checkStatus(res.status);
  const bytes = await res.bytes();
  if (kind === "html") {
    checkLegacyPage(new TextDecoder().decode(bytes));
  }
  return bytes;
}
export function files(api: Client): Pick<ContestSession, "attachment" | "runTest"> {
  return {
    attachment: async (id, file, signal) => {
      if (
        file === "" ||
        file.includes("/") ||
        file.includes("\\") ||
        /\p{Cc}/u.test(file) ||
        file.includes("..")
      ) {
        throw malformed();
      }
      const action = "get-file";
      return await api.read(
        { action, params: { prob_id: numericId(id), file } },
        async (res) =>
          new Blob([new Uint8Array(await binary(res, action))], {
            type: res.headers.get("content-type") ?? "application/octet-stream",
          }),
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
      return await api.read({ action, params }, async (res) => await binary(res, action), signal);
    },
  };
}
