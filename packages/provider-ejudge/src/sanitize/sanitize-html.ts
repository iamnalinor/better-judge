import createDOMPurify from "dompurify";

import { assumeSanitizedHtml, type SanitizedHtml } from "@better-judge/contract";

import { browserDocument, domUnavailable } from "../client/inert-html.ts";
import { malformed } from "../client/validation.ts";

const tags =
  "a abbr b blockquote br caption code col colgroup dd del details div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 hr i img kbd li mark ol p pre s samp small span strong sub summary sup table tbody td th thead tr u ul var math semantics annotation mrow mi mn mo mtext mspace ms mfrac msqrt mroot mstyle merror mpadded mphantom mfenced menclose msub msup msubsup munder mover munderover mmultiscripts mprescripts none mtable mtr mtd".split(
    " ",
  );
const attrs =
  "alt class colspan display encoding height href mathvariant rowspan scope src title width".split(
    " ",
  );
function link(raw: string, base: URL): undefined | URL {
  const url = URL.parse(raw, base);
  if (
    url === null ||
    !["http:", "https:"].includes(url.protocol) ||
    url.username !== "" ||
    url.password !== ""
  ) {
    return undefined;
  }
  const keys = [...url.searchParams.keys()];
  for (const key of keys) {
    if (["sid", "ejsid"].includes(key.toLowerCase())) {
      url.searchParams.delete(key);
    }
  }
  return url;
}

const DATA_IMAGE_PREFIX = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,/iu;
const BASE64_PAYLOAD = /^[\da-z+/]+=*$/iu;

function isSafeDataImage(raw: string): boolean {
  const prefix = DATA_IMAGE_PREFIX.exec(raw);
  if (prefix === null) {
    return false;
  }
  const compact = raw.slice(prefix[0].length).replaceAll(/\s+/gu, "");
  return compact !== "" && !compact.startsWith("=") && BASE64_PAYLOAD.test(compact);
}

function cleanImage(img: Element, base: URL): void {
  const raw = img.getAttribute("src") ?? "";
  if (isSafeDataImage(raw)) {
    return;
  }
  const url = link(raw, base);
  if (raw === "" || url?.origin !== base.origin) {
    img.removeAttribute("src");
    return;
  }
  img.setAttribute("src", url.href);
}

function cleanUrls(fragment: DocumentFragment, base: URL): void {
  for (const element of fragment.querySelectorAll("[href]:not(a)")) {
    element.removeAttribute("href");
  }
  for (const element of fragment.querySelectorAll("[src]:not(img)")) {
    element.removeAttribute("src");
  }
  for (const a of fragment.querySelectorAll("a[href]")) {
    const url = link(a.getAttribute("href") ?? "", base);
    if (url === undefined) {
      a.removeAttribute("href");
    } else {
      a.setAttribute("href", url.href);
      a.setAttribute("rel", "noopener");
      a.setAttribute("target", "_blank");
    }
  }
  for (const img of fragment.querySelectorAll("img")) {
    cleanImage(img, base);
  }
}

export function sanitizeHtml(markup: string, base: URL): SanitizedHtml {
  const view = browserDocument().defaultView;
  if (view === null) {
    throw domUnavailable();
  }
  const fragment = createDOMPurify(view).sanitize(markup, {
    ALLOWED_TAGS: tags,
    ALLOWED_ATTR: attrs,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  });
  if (fragment === null) {
    throw malformed();
  }
  cleanUrls(fragment, base);
  // HTML parsing drops one leading newline right after `<pre>`. Preserve an
  // intentional blank first line so subsequent DOM parsing keeps the exact text.
  for (const pre of fragment.querySelectorAll("pre")) {
    const first = pre.firstChild;
    if (first?.nodeType === 3 && first.nodeValue !== null && /^\r?\n/u.test(first.nodeValue)) {
      first.nodeValue = `\n${first.nodeValue}`;
    }
  }
  const template = document.createElement("template");
  template.content.append(fragment);
  // eslint-disable-next-line unicorn/prefer-dom-node-html-methods -- HTMLTemplateElement.getHTML is unavailable in some supported DOMs.
  return assumeSanitizedHtml(template.innerHTML);
}
