import type {
  CompilerOptionsFeature,
  Language,
  PublishedCompilerOptions,
} from "@better-judge/contract";

import { checkStatus, type Client, jsonReply, type SessionPair } from "../client/ejudge-client.ts";
import { checkLoginPage } from "../client/envelope.ts";
import { inertHtml } from "../client/inert-html.ts";

function parseCompilerOptions(
  html: string,
  languages: readonly Language[],
): readonly PublishedCompilerOptions[] {
  const ids = new Map(languages.map(({ id, shortName }) => [shortName, id]));
  const section = inertHtml(html).querySelector("#HideOptions");
  const rows = section?.querySelectorAll<HTMLTableRowElement>(":scope > table > tbody > tr") ?? [];
  const options = new Map<Language["id"], PublishedCompilerOptions>();
  for (const { cells } of rows) {
    const name = cells.item(0)?.textContent.trim() ?? "";
    const id = ids.get(name);
    const text = cells.item(2)?.textContent;
    if (id !== undefined && text !== undefined && !options.has(id)) {
      options.set(id, { languageId: id, text });
    }
  }
  return [...options.values()];
}

export function compilerOptions(
  api: Client,
  languages: () => readonly Language[],
  credentials: () => SessionPair,
): CompilerOptionsFeature {
  const action = "main-page";
  return {
    load: async (signal) =>
      await api.read(
        { action },
        async (response) => {
          const body = await response.text();
          if (body.trimStart().startsWith("{")) {
            jsonReply(body, response.status, action);
          }
          checkStatus(response.status, body);
          checkLoginPage(body);
          const { SID, EJSID } = credentials();
          return parseCompilerOptions(body.replaceAll(SID, "").replaceAll(EJSID, ""), languages());
        },
        signal,
      ),
  };
}
