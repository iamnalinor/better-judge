/* global atob, btoa, document, fetch, navigator -- Browser globals of the page. */
// Sends one request. Runs in the judge tab and, for comparison, in the application page.

/** @type {(base64: string) => Uint8Array<ArrayBuffer>} */
const decode = (base64) =>
  Uint8Array.from(atob(base64), (character) => character.codePointAt(0) ?? 0);

/** @type {(bytes: Uint8Array) => string} */
const encode = (bytes) => btoa(Array.from(bytes, (value) => String.fromCodePoint(value)).join(""));

/** @type {(fields: readonly SpikeField[]) => FormData | URLSearchParams} */
const createBody = (fields) => {
  const hasFile = fields.some(([, value]) => typeof value !== "string");
  const body = hasFile ? new FormData() : new URLSearchParams();
  for (const [name, value] of fields) {
    if (typeof value === "string") {
      body.set(name, value);
    } else if (body instanceof FormData) {
      body.set(name, new File([decode(value.base64)], value.filename, { type: "text/plain" }));
    }
  }
  return body;
};

/** In Firefox a service worker of the judge's origin receives the requests of the relay. */
const describePage = () => ({
  visibility: document.visibilityState,
  hasWorker: "serviceWorker" in navigator && navigator.serviceWorker.controller !== null,
});

/** The older API, in case a browser treats it differently. */
/** @type {(url: string, body: FormData | URLSearchParams) => Promise<SpikeReply>} */
const exchangeByXhr = async (url, body) => {
  /** @type {PromiseWithResolvers<SpikeReply>} */
  const { promise, resolve } = Promise.withResolvers();
  const request = new XMLHttpRequest();
  request.responseType = "arraybuffer";
  request.addEventListener("load", () => {
    /** @type {unknown} */
    const content = request.response;
    resolve({
      type: "reply",
      status: request.status,
      contentType: request.getResponseHeader("content-type") ?? "",
      base64: encode(content instanceof ArrayBuffer ? new Uint8Array(content) : new Uint8Array()),
      ...describePage(),
    });
  });
  request.addEventListener("error", () => {
    resolve({ type: "error", message: "XMLHttpRequest failed" });
  });
  request.open("POST", url);
  request.send(body);
  return await promise;
};

/** @type {(request: SpikeRequest, signal: AbortSignal) => Promise<SpikeReply>} */
// eslint-disable-next-line unicorn/no-global-object-property-assignment -- Injected files share only globals.
globalThis.exchangeWithJudge = async (
  { url, fields, credentials = "omit", isXhr = false },
  signal,
) => {
  if (isXhr) {
    return await exchangeByXhr(url, createBody(fields));
  }
  try {
    const response = await fetch(url, {
      method: "POST",
      body: createBody(fields),
      credentials,
      redirect: "manual",
      referrerPolicy: "no-referrer",
      signal,
    });
    return {
      type: "reply",
      status: response.status,
      contentType: response.headers.get("content-type") ?? "",
      base64: encode(new Uint8Array(await response.arrayBuffer())),
      ...describePage(),
    };
  } catch (error) {
    return { type: "error", message: String(error) };
  }
};
