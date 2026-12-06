import type { ContestSession, HttpResponse } from "@better-judge/contract";

import { checkStatus, type Client } from "../client/ejudge-client.ts";
import { checkLoginPage, unwrap } from "../client/envelope.ts";
import { malformed, numericId } from "../client/validation.ts";

const indices = { input: 0, output: 1, answer: 2, stderr: 3, checker: 4, args: 6 };
async function binary(res: HttpResponse, action: string): Promise<Uint8Array> {
  const mime = res.headers.get("content-type") ?? "";
  if (mime.includes("json") || mime.includes("text/html")) {
    const text = await res.text();
    if (text.trimStart().startsWith("{")) {
      unwrap(text, action);
    }
    checkLoginPage(text);
    throw malformed();
  }
  checkStatus(res.status);
  return await res.bytes();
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
