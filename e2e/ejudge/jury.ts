import { z } from "zod";

import { alice, type Contest } from "./stand-manifest";

const session = z.object({ result: z.object({ SID: z.string(), EJSID: z.string() }) });
const token = z.string().regex(/^[\da-f]{16}$/u);

/** 3.14.0 takes the second token of a page action only from the cookie. */
const post = async (url: string, params: Record<string, string>, EJSID = ""): Promise<Response> =>
  await fetch(url, {
    method: "POST",
    headers: { cookie: `EJSID=${EJSID}` },
    body: new URLSearchParams(params),
    redirect: "manual",
    signal: AbortSignal.timeout(10_000),
  });

/** Runs a task in the participant's own session on the judge, past the app and the extension. */
const asAlice = async <Result>(
  origin: string,
  { id }: Contest,
  task: (
    call: (action: string, params?: Record<string, string>) => Promise<string>,
  ) => Promise<Result>,
): Promise<Result> => {
  const { login, password } = alice;
  const url = `${origin}/cgi-bin/new-client`;
  const signedIn = await post(url, {
    action: "login-json",
    json: "1",
    contest_id: id,
    login,
    password,
  });
  const { SID, EJSID } = session.parse(await signedIn.json()).result;
  const call = async (action: string, params: Record<string, string> = {}): Promise<string> => {
    const response = await post(url, { ...params, action, SID }, EJSID);
    return await response.text();
  };
  try {
    return await task(call);
  } finally {
    await call("logout");
  }
};

const rows = (page: string): readonly string[] =>
  page.split(/<tr>/iu).filter((row) => row.includes("clar_id="));
const idOf = (row: string): string => /clar_id=(\d+)/u.exec(row)?.[1] ?? "";

/** Ids of the messages whose subject has the marker. */
export const findClars = async (
  origin: string,
  contest: Contest,
  marker: string,
): Promise<readonly string[]> =>
  await asAlice(origin, contest, async (call) => {
    const page = await call("view-clars", { all_clars: "1" });
    return rows(page)
      .filter((row) => row.includes(marker))
      .map((row) => idOf(row));
  });

/** Earlier runs of the suite can leave unread messages, which would join the notice about a new one. */
export const readAllClars = async (origin: string, contest: Contest): Promise<void> => {
  await asAlice(origin, contest, async (call) => {
    const page = await call("view-clars", { all_clars: "1" });
    const unread = rows(page).filter((row) => />\s*N\s*</u.test(row));
    for (const row of unread) {
      await call("view-clar", { clar_id: idOf(row) });
    }
  });
};

/** Signs in as the jury of a local stand. */
export const signInJury = async (origin: string, { id }: Contest) => {
  const url = `${origin}/cgi-bin/new-judge`;
  const response = await post(url, {
    login: "ejudge",
    password: "ejudge",
    contest_id: id,
    role: "6",
  });
  const text = `${response.headers.get("location") ?? ""}${await response.text()}`;
  const SID = token.parse(/\bSID=([\da-f]+)/u.exec(text)?.[1]);
  const EJSID = token.parse(
    /EJSID=([\da-f]+)/u.exec(response.headers.get("set-cookie") ?? text)?.[1],
  );
  const act = async (action: string, params: Record<string, string>): Promise<void> => {
    const reply = await post(url, { ...params, action, SID }, EJSID);
    if (reply.status !== 302) {
      throw new Error(`The jury could not finish ${action}`);
    }
  };
  return {
    answer: async (clar: string, reply: string) => {
      await act("clar-reply", { in_reply_to: clar, reply });
    },
    announce: async (subject: string, text: string) => {
      await act("priv-submit-clar", { msg_dest_login: "all", msg_subj: subject, msg_text: text });
    },
  };
};
