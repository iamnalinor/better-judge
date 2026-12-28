import {
  createServer,
  type IncomingMessage,
  type RequestListener,
  type ServerResponse,
} from "node:http";
import { buffer } from "node:stream/consumers";
import { z } from "zod";

import { alice } from "../ejudge/stand-manifest";
import { full, problemA } from "../live/participant";
import { forward, listen } from "./proxy";

type Loss = {
  /** Whether the front server answers `Expect: 100-continue`. */
  readonly hasInterimReply: boolean;
  readonly lost: "every reply" | "first reply";
};

/**
Stands in front of the judge and loses its replies to `submit-run` and `submit-clar`: the judge has
accepted the solution or the question, but the browser sees a dropped connection. `copies` counts what arrived.
*/
export const startLossyJudge = async (judge: string, { hasInterimReply, lost }: Loss) => {
  let copies = 0;
  const relay = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const body = await buffer(req);
    const reply = await forward(judge, req, body);
    if (body.includes("submit-run") || body.includes("submit-clar")) {
      copies += 1;
      if (lost === "every reply" || copies === 1) {
        req.socket.destroy();
        return;
      }
    }
    res.writeHead(reply.status, { ...reply.headers }).end(reply.body);
  };
  const answer: RequestListener = (req, res) => {
    const relayOrDrop = async (): Promise<void> => {
      try {
        await relay(req, res);
      } catch {
        req.socket.destroy();
      }
    };
    void relayOrDrop();
  };
  const server = createServer(answer);
  server.on("checkContinue", (req: IncomingMessage, res: ServerResponse) => {
    if (hasInterimReply) {
      res.writeContinue();
    }
    answer(req, res);
  });
  return { ...(await listen(server)), copies: () => copies };
};

const session = z.object({ result: z.object({ SID: z.string(), EJSID: z.string() }) });
const run = z.object({ run_id: z.number() });
const runList = z.object({ result: z.object({ runs: z.array(run) }) });

/** Asks the judge itself, past the proxy and the extension, for the runs on the first problem. */
export const listRunIds = async (judge: string): Promise<readonly number[]> => {
  const call = async (params: Record<string, string>): Promise<unknown> => {
    const response = await fetch(`${judge}/cgi-bin/new-client`, {
      method: "POST",
      body: new URLSearchParams({ ...params, json: "1" }),
      signal: AbortSignal.timeout(10_000),
    });
    return await response.json();
  };
  const { login, password } = alice;
  const signedIn = await call({ action: "login-json", login, password, contest_id: full.id });
  const { SID, EJSID } = session.parse(signedIn).result;
  const listed = await call({
    action: "list-runs-json",
    prob_id: problemA(full).id,
    SID,
    EJSID,
  });
  await call({ action: "logout", SID, EJSID });
  return runList.parse(listed).result.runs.map(({ run_id: id }) => id);
};
