import { z } from "zod";

import type { ContestRef, ContestSummary } from "@better-judge/contract";

import type { InstanceProfile } from "./instance-profile.ts";

import { checkStatus, type Client } from "../client/ejudge-client.ts";
import { inertHtml } from "../client/inert-html.ts";
import { decode, entryUrl, malformed, numericId } from "../client/validation.ts";
import { catalogTable } from "../legacy/contest-catalog.ts";

const isInvalidContest = (doc: DocumentFragment): boolean => {
  const text = doc.querySelector("title")?.textContent ?? doc.textContent;
  return /invalid contest|неверный (?:номер )?(?:контест|турнир)/iu.test(
    text.replaceAll(/\s+/gu, " "),
  );
};

export async function probe(
  api: Client,
  instance: InstanceProfile["instance"],
  signal?: AbortSignal,
): Promise<InstanceProfile["contestList"]> {
  return await api.read(
    { action: "probe" },
    async (res) => {
      checkStatus(res.status);
      const body = await res.text();
      const doc = inertHtml(body);
      if (catalogTable(doc) !== undefined) {
        return "yes";
      }
      if (isInvalidContest(doc)) {
        return "no";
      }
      const base = entryUrl(instance);
      for (const a of doc.querySelectorAll("a[href]")) {
        const url = URL.parse(a.getAttribute("href") ?? "", base);
        if (
          url?.origin === base.origin &&
          /^[1-9]\d*$/u.test(url.searchParams.get("contest_id") ?? "")
        ) {
          return "yes";
        }
      }
      return "unknown";
    },
    signal,
  );
}

export async function contestInfo(
  api: Client,
  ref: ContestRef,
  signal?: AbortSignal,
): Promise<ContestSummary> {
  const action = "contest-info-json";
  const resultSchema = z
    .object({ contest_id: z.int().positive(), contest_name: z.string().optional() })
    .loose();
  return await api.json(
    { action, params: { contest_id: numericId(ref.contestId) } },
    (reply) => {
      const result = decode(resultSchema, reply.result);
      if (
        reply.action !== action ||
        reply.server_time === undefined ||
        String(result.contest_id) !== ref.contestId
      ) {
        throw malformed();
      }
      return { ref, title: result.contest_name ?? ref.contestId };
    },
    signal,
  );
}
