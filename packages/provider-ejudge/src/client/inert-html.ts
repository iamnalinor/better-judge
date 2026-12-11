import { type DefaultTreeAdapterTypes, parseFragment } from "parse5";

import { providerError, type ProviderError } from "@better-judge/contract";

export function domUnavailable(): ProviderError {
  return providerError({ kind: "protocol", retryable: false }, "DOM unavailable", {
    reason: "DOM_UNAVAILABLE",
    userMessage: "Для чтения страницы eJudge нужен браузер с поддержкой DOM.",
  });
}

export function browserDocument(): Document {
  if (typeof document === "undefined") {
    throw domUnavailable();
  }
  return document;
}

// Parse untrusted markup outside the browser. Only copy data used by page readers
// into the template document, which has no browsing context or custom element registry.
const dataTags = new Set(
  "a b div form h2 h4 input p pre table tbody td textarea th thead title tr".split(" "),
);
const ignored = new Set(["script", "style", "iframe", "template", "svg", "math", "noscript"]);

// Named form controls can shadow methods such as append and querySelector.
const fields = new Set([
  "login",
  "password",
  "oldpasswd",
  "newpasswd1",
  "newpasswd2",
  "file_input",
  "text_form_input",
]);
function isDataAttribute(tag: string, name: string, value: string): boolean {
  if (name === "name") {
    return fields.has(value);
  }
  if (name === "id") {
    return tag !== "input" && tag !== "textarea";
  }
  return name === "class" || name === "type";
}

function dataElement(doc: Document, node: DefaultTreeAdapterTypes.Element): Element {
  const element = doc.createElement(dataTags.has(node.tagName) ? node.tagName : "span");
  for (const { name, value } of node.attrs) {
    if (isDataAttribute(node.tagName, name, value)) {
      element.setAttribute(name, value);
    } else if (name === "href" && node.tagName === "a") {
      const url = URL.parse(value, "https://judge.invalid/");
      if (url?.protocol === "http:" || url?.protocol === "https:") {
        element.setAttribute("href", value);
      }
    }
  }
  return element;
}

export function inertHtml(markup: string): DocumentFragment {
  const fragment = browserDocument().createElement("template").content;
  const stack: {
    parent: DocumentFragment | Element;
    children: DefaultTreeAdapterTypes.ChildNode[];
  }[] = [{ parent: fragment, children: parseFragment(markup).childNodes }];
  for (let frame = stack.pop(); frame !== undefined; frame = stack.pop()) {
    for (const node of frame.children) {
      if ("value" in node) {
        frame.parent.append(fragment.ownerDocument.createTextNode(node.value));
      } else if ("tagName" in node && !ignored.has(node.tagName)) {
        const element = dataElement(fragment.ownerDocument, node);
        frame.parent.append(element);
        stack.push({ parent: element, children: node.childNodes });
      }
    }
  }
  return fragment;
}
