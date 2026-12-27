/* global crypto, fetch, navigator, setTimeout -- Browser globals of the extension page. */
const api = globalThis.browser ?? globalThis.chrome;
const HTTP = "http://127.0.0.1:9101";
const HTTPS = "https://127.0.0.1:9102";
const DENIED = "http://localhost:9101";
const SERVERS = Object.entries({ http: HTTP, https: HTTPS });
const DROP_MODES = ["fin", "rst"];

/** @typedef {{ status: number, type: string, body: string }} Reply */
/** @typedef {{ error: string }} Failure */
/** @typedef {{ headers?: Record<string, string>, arrivals?: unknown[], error?: string }} Echo */
/** @typedef {{ method?: string, body?: BodyInit, isWarm?: boolean }} DropOptions */

/** @type {Record<string, unknown>} */
const results = {};

/** @type {(url: string, init?: RequestInit) => Promise<Failure | Reply>} */
const attempt = async (url, init) => {
  try {
    const response = await fetch(url, {
      credentials: "omit",
      redirect: "manual",
      signal: AbortSignal.timeout(3000),
      ...init,
    });
    return { status: response.status, type: response.type, body: await response.text() };
  } catch (error) {
    return { error: String(error) };
  }
};

/** @type {(url: string, init?: RequestInit) => Promise<Echo>} */
const echo = async (url, init) => {
  const result = await attempt(url, init);
  if ("error" in result) {
    return result;
  }
  /** @type {unknown} */
  const value = JSON.parse(result.body);
  return /** @type {Echo} */ (value);
};

const formBody = () => new URLSearchParams({ action: "submit-run", json: "1" });
const multipart = () => {
  const body = new FormData();
  body.set("action", "submit-run");
  body.set("file", new Blob([new Uint8Array([0, 255, 13, 10])]), "a.bin");
  return body;
};

// Warm a pooled connection, then send a request that the server fully reads and drops without a reply.
/** @type {(origin: string, mode: string, options: DropOptions) => Promise<unknown>} */
const drop = async (origin, mode, { method = "POST", body, isWarm = true }) => {
  const id = crypto.randomUUID();
  if (isWarm) {
    await attempt(`${origin}/echo?warm=${id}`);
  }
  const init = { method, ...(body !== undefined && { body }) };
  const result = await attempt(`${origin}/drop?id=${id}&mode=${mode}`, init);
  const seen = await echo(`${origin}/seen?id=${id}`);
  return { result, ...seen };
};

/** @type {(step: string) => Promise<void>} */
const progress = async (step) => {
  await fetch(`${HTTP}/progress?step=${encodeURIComponent(step)}`, {
    signal: AbortSignal.timeout(3000),
  });
};

const measureRequests = async () => {
  results["userAgent"] = navigator.userAgent;
  results["hasPermission"] = await api.permissions.contains({ origins: ["http://127.0.0.1/*"] });
  results["get"] = await echo(`${HTTP}/echo`);
  results["postForm"] = await echo(`${HTTP}/echo`, { method: "POST", body: formBody() });
  results["postMultipart"] = await echo(`${HTTP}/echo`, { method: "POST", body: multipart() });
};

/** @type {(reply: Echo, value: string) => Failure | { hasCookie: boolean }} */
const cookieIn = ({ error, headers }, value) =>
  error === undefined ? { hasCookie: headers?.["cookie"]?.includes(value) === true } : { error };

/** Sets a synthetic EJSID cookie from a normal tab. Real eJudge can also return EJSID in JSON. */
const measureCookies = async () => {
  for (const [name, origin] of SERVERS) {
    // Both servers share a host and so a cookie jar: its own value tells the phases apart.
    const value = crypto.randomUUID();
    const tab = await api.tabs.create({
      url: `${origin}/set-cookie?value=${value}`,
      active: false,
    });
    let included = cookieIn({}, value);
    for (
      let attempts = 0;
      attempts < 20 && !("hasCookie" in included && included.hasCookie);
      attempts += 1
    ) {
      await new Promise((resolve) => {
        setTimeout(resolve, 250);
      });
      included = cookieIn(await echo(`${origin}/echo`, { credentials: "include" }), value);
    }
    results[`cookie-${name}`] = {
      omit: cookieIn(await echo(`${origin}/echo`), value),
      include: included,
    };
    await api.tabs.remove(tab.id);
  }
};

const measureResponses = async () => {
  results["redirect"] = await attempt(`${HTTP}/redirect`);
  const binary = await fetch(`${HTTP}/binary`, { credentials: "omit" });
  const bytes = new Uint8Array(await binary.arrayBuffer());
  results["binary"] =
    binary.ok && bytes.length === 4096 && bytes.every((value, index) => value === index % 256);

  const deniedId = crypto.randomUUID();
  results["withoutPermission"] = {
    result: await attempt(`${DENIED}/seen-post?id=${deniedId}`, {
      method: "POST",
      body: formBody(),
    }),
    ...(await echo(`${HTTP}/seen?id=${deniedId}`)),
  };
};

const measureDrops = async () => {
  /** @type {Record<string, unknown>} */
  const drops = {};
  results["drops"] = drops;
  for (const [name, origin] of SERVERS) {
    for (const mode of DROP_MODES) {
      const label = `${name} ${mode}`;
      drops[`${label} POST form, reused`] = await drop(origin, mode, { body: formBody() });
      drops[`${label} POST multipart, reused`] = await drop(origin, mode, { body: multipart() });
      drops[`${label} POST form, not warmed`] = await drop(origin, mode, {
        body: formBody(),
        isWarm: false,
      });
      drops[`${label} GET, reused`] = await drop(origin, mode, { method: "GET" });
    }
  }
};

/** Candidate 1: a one-shot streaming body cannot be replayed. */
const measureStreaming = async () => {
  const init = {
    method: "POST",
    body: new Blob(["action=submit-run"]).stream(),
    duplex: "half",
  };
  results["streaming"] = await attempt(`${HTTPS}/echo`, init);
};

const CLOSE_RULE = {
  id: 1,
  action: {
    type: "modifyHeaders",
    requestHeaders: [{ header: "connection", operation: "set", value: "close" }],
  },
  condition: { urlFilter: "|http", resourceTypes: ["xmlhttprequest"] },
};

/** Candidate 2: ask the server to close every connection so that a submission never reuses one. */
const measureCloseHeader = async () => {
  await api.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [1],
    addRules: [CLOSE_RULE],
  });
  await progress("rule installed");
  const reply = await echo(`${HTTPS}/echo`);
  results["closeHeader"] = reply.headers?.["connection"];
  // Requests that were already pooled before the rule leave the pool here.
  await Promise.all(Array.from({ length: 8 }, async () => await echo(`${HTTPS}/echo`)));
  await Promise.all(Array.from({ length: 8 }, async () => await echo(`${HTTP}/echo`)));
  await progress("pool drained");
};

const measureDropsWithClose = async () => {
  /** @type {Record<string, unknown>} */
  const drops = {};
  results["dropsWithClose"] = drops;
  for (const [name, origin] of SERVERS) {
    for (const mode of DROP_MODES) {
      drops[`${name} ${mode} POST form`] = await drop(origin, mode, { body: formBody() });
      drops[`${name} ${mode} POST multipart`] = await drop(origin, mode, { body: multipart() });
    }
  }
};

try {
  await measureRequests();
  await measureCookies();
  await measureResponses();
  await measureDrops();
  await progress("candidates");
  await measureStreaming();
  await measureCloseHeader();
  await measureDropsWithClose();
} catch (error) {
  results["failure"] = error instanceof Error ? (error.stack ?? error.message) : String(error);
}
const tokenResponse = await fetch(`${HTTP}/token`);
await fetch(`${HTTP}/report?token=${await tokenResponse.text()}`, {
  method: "POST",
  body: JSON.stringify(results),
});
