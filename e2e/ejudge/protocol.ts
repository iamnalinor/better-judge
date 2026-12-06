import { expect } from "bun:test";
import { z } from "zod";

import type { Contest, User } from "./stand-manifest";

const SessionSchema = z.object({
  SID: z.string().regex(/^[0-9a-f]{16}$/),
  EJSID: z.string().regex(/^[0-9a-f]{16}$/),
  user_id: z.number(),
  user_login: z.string(),
  contest_id: z.number(),
});

export type Session = z.infer<typeof SessionSchema>;

const ErrorResponse = z.object({
  ok: z.literal(false),
  error: z.object({ symbol: z.string().regex(/^ERR_[A-Z0-9_]+$/) }),
});

const endpoint = new URL(
  "/cgi-bin/new-client",
  process.env["EJUDGE_URL"] ?? "http://127.0.0.1:8080",
);
if (
  endpoint.protocol !== "http:" ||
  !["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname)
) {
  throw new Error("The eJudge stand tests require a loopback HTTP endpoint");
}

type RequestOptions = {
  params?: FormData | Record<string, string>;
  session?: Session;
};

export async function request(action: string, { params = {}, session }: RequestOptions = {}) {
  const body = params instanceof FormData ? params : new URLSearchParams(params);
  const headers = new Headers();
  const isJsonRequest = action !== "get-file";
  body.set("action", action);
  // JSON mode wraps get-file's binary response, while legacy mode reads EJSID from Cookie.
  if (isJsonRequest) {
    body.set("json", "1");
  }
  if (session !== undefined) {
    body.set("SID", session.SID);
    if (isJsonRequest) {
      body.set("EJSID", session.EJSID);
    } else {
      headers.set("Cookie", `EJSID=${session.EJSID}`);
    }
  }
  return await fetch(endpoint, {
    body,
    headers,
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    // The parser error can quote parts of the response, including a session.
    throw new Error(`Expected an eJudge JSON reply (HTTP ${response.status})`);
  }
}

async function decode<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
  const value = await readJson(response);
  const reply = schema.safeParse(value);
  if (!reply.success) {
    const rejected = ErrorResponse.safeParse(value);
    const detail = rejected.success
      ? rejected.data.error.symbol
      : reply.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`Unexpected eJudge reply (HTTP ${response.status}): ${detail}`);
  }
  return reply.data;
}

export async function result<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
  if (!response.ok) {
    throw new Error(`eJudge returned HTTP ${response.status}`);
  }
  const reply = await decode(response, z.object({ ok: z.literal(true), result: schema }));
  return reply.result;
}

export async function errorSymbol(response: Response) {
  const reply = await decode(response, ErrorResponse);
  return reply.error.symbol;
}

export async function catalog() {
  return await fetch(endpoint, { redirect: "error", signal: AbortSignal.timeout(10_000) });
}

export function submission(
  problemId: string,
  languageId: string,
  source: string | { filename: string; text: string },
) {
  const body = new FormData();
  body.set("prob_id", problemId);
  body.set("lang_id", languageId);
  const { filename, text } =
    typeof source === "string" ? { filename: "solution.py", text: source } : source;
  body.set("file", new File([text], filename, { type: "text/plain" }));
  return body;
}

export async function login(contest: Contest, user: User) {
  const response = await request("login-json", {
    params: {
      contest_id: contest.id,
      login: user.login,
      password: user.password,
      locale_id: "0",
    },
  });
  const hasSessionCookie = response.headers
    .getSetCookie()
    .some((cookie) => cookie.startsWith("EJSID="));
  expect(hasSessionCookie).toBe(false);
  const session = await result(response, SessionSchema);
  expect(String(session.user_id)).toBe(user.id);
  expect(session.user_login).toBe(user.login);
  expect(String(session.contest_id)).toBe(contest.id);
  return session;
}
