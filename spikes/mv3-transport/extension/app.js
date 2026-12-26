const api = globalThis.browser ?? globalThis.chrome;
const HTTP = "http://127.0.0.1:9101";
const HTTPS = "https://127.0.0.1:9102";
const DENIED = "http://localhost:9101";
const results = {};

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
    return { error: `${error.name}: ${error.message}` };
  }
};
const echo = async (url, init) => {
  const result = await attempt(url, init);
  return result.body === undefined ? result : JSON.parse(result.body);
};
const formBody = () => new URLSearchParams({ action: "submit-run", json: "1" });
const multipart = () => {
  const body = new FormData();
  body.set("action", "submit-run");
  body.set("file", new Blob([new Uint8Array([0, 255, 13, 10])]), "a.bin");
  return body;
};

// Warm a pooled connection, then send a request that the server fully reads and drops without a reply.
const drop = async (origin, mode, { method = "POST", body, warm = true, init = {} }) => {
  const id = crypto.randomUUID();
  if (warm) {
    await attempt(`${origin}/echo?warm=${id}`, init.credentials ? init : {});
  }
  const result = await attempt(`${origin}/drop?id=${id}&mode=${mode}`, { method, body, ...init });
  const seen = await echo(`${origin}/seen?id=${id}`);
  return { result, ...seen };
};

const progress = async (step) => {
  await fetch(`${HTTP}/progress?step=${encodeURIComponent(step)}`, { signal: AbortSignal.timeout(3000) });
};

const run = async () => {
  results.userAgent = navigator.userAgent;
  results.hasPermission = await api.permissions.contains({ origins: ["http://127.0.0.1/*"] });
  results.get = await echo(`${HTTP}/echo`);
  results.postForm = await echo(`${HTTP}/echo`, { method: "POST", body: formBody() });
  results.postMultipart = await echo(`${HTTP}/echo`, { method: "POST", body: multipart() });

  // Put an EJSID cookie in the browser the way eJudge does, from a normal tab.
  for (const [name, origin] of [["http", HTTP], ["https", HTTPS]]) {
    const tab = await api.tabs.create({ url: `${origin}/set-cookie`, active: false });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    results[`cookie-${name}`] = {
      omit: (await echo(`${origin}/echo`)).headers?.cookie ?? null,
      include: (await echo(`${origin}/echo`, { credentials: "include" })).headers?.cookie ?? null,
    };
    await api.tabs.remove(tab.id);
  }
  results.redirect = await attempt(`${HTTP}/redirect`);
  const binary = await fetch(`${HTTP}/binary`, { credentials: "omit" });
  results.binary = [...new Uint8Array(await binary.arrayBuffer())].every((v, i) => v === i % 256);

  const deniedId = crypto.randomUUID();
  results.withoutPermission = {
    result: await attempt(`${DENIED}/seen-post?id=${deniedId}`, { method: "POST", body: formBody() }),
    ...(await echo(`${HTTP}/seen?id=${deniedId}`)),
  };

  results.drops = {};
  for (const [name, origin] of [["http", HTTP], ["https", HTTPS]]) {
    for (const mode of ["fin", "rst"]) {
      results.drops[`${name} ${mode} POST form, reused`] = await drop(origin, mode, { body: formBody() });
      results.drops[`${name} ${mode} POST multipart, reused`] = await drop(origin, mode, { body: multipart() });
      results.drops[`${name} ${mode} POST form, not warmed`] = await drop(origin, mode, { body: formBody(), warm: false });
      results.drops[`${name} ${mode} GET, reused`] = await drop(origin, mode, { method: "GET" });
    }
  }
  await progress("candidates");
  // Candidate 1: a one-shot streaming body cannot be replayed.
  const stream = new Blob(["action=submit-run"]).stream();
  results.streaming = await attempt(`${HTTPS}/echo`, { method: "POST", body: stream, duplex: "half" });

  // Candidate 2: ask the server to close every connection so that a submission never reuses one.
  await api.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [1],
    addRules: [
      {
        id: 1,
        action: {
          type: "modifyHeaders",
          requestHeaders: [{ header: "connection", operation: "set", value: "close" }],
        },
        condition: { urlFilter: "|http", resourceTypes: ["xmlhttprequest"] },
      },
    ],
  });
  await progress("rule installed");
  results.closeHeader = (await echo(`${HTTPS}/echo`)).headers?.connection;
  // Requests that were already pooled before the rule leave the pool here.
  await Promise.all(Array.from({ length: 8 }, () => echo(`${HTTPS}/echo`)));
  await Promise.all(Array.from({ length: 8 }, () => echo(`${HTTP}/echo`)));
  await progress("pool drained");
  results.dropsWithClose = {};
  for (const [name, origin] of [["http", HTTP], ["https", HTTPS]]) {
    for (const mode of ["fin", "rst"]) {
      for (const [kind, body] of [["form", formBody()], ["multipart", multipart()]]) {
        results.dropsWithClose[`${name} ${mode} POST ${kind}`] = await drop(origin, mode, { body });
      }
    }
  }
};
try {
  await run();
} catch (error) {
  results.failure = String(error?.stack ?? error);
}
await fetch(`${HTTP}/report`, { method: "POST", body: JSON.stringify(results) });
