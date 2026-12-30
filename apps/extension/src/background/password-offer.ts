import { parseAppAddress } from "../domain/app-address.ts";
import { parseFilledLogin } from "../domain/filled-login.ts";
import { hostPattern, isJudgeServer } from "../domain/judge-address.ts";
import { hasAccess, type OpenTabsApi } from "./open-tabs.ts";

type Source = {
  readonly url?: string;
  readonly frameId?: number;
  readonly tab?: { readonly id?: number | undefined; readonly url?: string | undefined };
};

const senderInstance = (url: string) => {
  const app = URL.parse(url);
  if (app?.pathname !== "/app.html") {
    return;
  }
  const parsed = parseAppAddress(app.search);
  return parsed.kind === "ok" ? parsed.address.instance : undefined;
};

const judgeSite = (url = "") => {
  const site = URL.parse(url);
  return site !== null && isJudgeServer(site) ? site : undefined;
};

const target = ({ url = "", frameId = 0, tab }: Source) => {
  if (frameId <= 0 || tab?.id === undefined) {
    return;
  }
  const instance = senderInstance(url);
  const site = judgeSite(tab.url);
  if (instance === undefined || site === undefined) {
    return;
  }
  return instance.origin === site.origin && instance.entryPath === site.pathname
    ? { instance, id: tab.id }
    : undefined;
};

/** A top-level extension page has no judge origin. Never store against the extension origin. */
export const hasRelayedPassword = async (
  api: OpenTabsApi,
  sender: Source,
  message: Readonly<Record<string, unknown>>,
): Promise<boolean> => {
  try {
    const destination = target(sender);
    const credentials = parseFilledLogin(message);
    const writer = message["writer"];
    if (
      destination === undefined ||
      credentials === undefined ||
      typeof writer !== "string" ||
      !(await hasAccess(api, hostPattern(destination.instance)))
    ) {
      return false;
    }
    const { origin, entryPath } = destination.instance;
    const offer = { type: "offer-password", origin, entryPath, writer, ...credentials };
    return (await api.tabs.sendMessage(destination.id, offer, { frameId: 0 })) === true;
  } catch {
    return false;
  }
};
