import { useEffect, useState } from "react";

import { formatInlineError } from "../../parts/error-view.ts";

export type AttachmentLoader = (file: string, signal?: AbortSignal) => Promise<Blob>;

const RELATIVE_GET_FILE_RE = /^(?:\.\/)?get-file\/(.+)$/i;
const SAFE_PROTOCOL_RE = /^(?:https?:|mailto:)/i;

const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const extractQueryAttachment = (trimmed: string, pathOnly: string): null | string => {
  const queryStart = trimmed.indexOf("?");
  if (queryStart === -1) {
    return null;
  }
  const queryEnd = trimmed.indexOf("#", queryStart);
  const query =
    queryEnd === -1 ? trimmed.slice(queryStart + 1) : trimmed.slice(queryStart + 1, queryEnd);
  const params = new URLSearchParams(query);
  const isGetFile = params.get("action") === "get-file" || /(?:^|\/)get-file$/i.test(pathOnly);
  if (!isGetFile) {
    return null;
  }
  const file = params.get("file") ?? params.get("filename");
  return file !== null && file.length > 0 ? file : null;
};

/**
Extracts an attachment filename from relative or CGI `get-file` URLs inside problem statements.
Returns null for ordinary external links or unsafe schemes.
*/
export const extractAttachmentFile = (rawUrl: string): null | string => {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || /^(?:javascript|vbscript|data):/i.test(trimmed)) {
    return null;
  }
  const pathOnly = trimmed.split(/[?#]/, 1)[0] ?? "";
  const relMatch = RELATIVE_GET_FILE_RE.exec(pathOnly);
  return relMatch?.[1] !== undefined && relMatch[1].length > 0
    ? safeDecode(relMatch[1])
    : extractQueryAttachment(trimmed, pathOnly);
};

/** Allows only http/https/mailto links, anchor hashes, and root-relative paths. */
export const isSafeExternalHref = (rawUrl: string): boolean => {
  const trimmed = rawUrl.trim();
  // Browsers treat a backslash as a path separator, so `/\host` leaves the site like `//host`.
  if (trimmed.length === 0 || trimmed.includes("\\")) {
    return false;
  }
  if (trimmed.startsWith("#") || (trimmed.startsWith("/") && !trimmed.startsWith("//"))) {
    return true;
  }
  return SAFE_PROTOCOL_RE.test(trimmed);
};

export type AttachmentUrlState = {
  readonly url: null | string;
  readonly failed: boolean;
};

/** Resolves one statement attachment into an object URL and revokes it on change or unmount. */
export const useAttachmentBlobUrl = (
  file: null | string,
  loadAttachment: AttachmentLoader | undefined,
): AttachmentUrlState => {
  type LoadedRecord = AttachmentUrlState & { readonly forFile: null | string };
  const [record, setRecord] = useState<LoadedRecord>({
    forFile: null,
    url: null,
    failed: false,
  });

  useEffect(() => {
    if (file === null || loadAttachment === undefined) {
      return;
    }
    const controller = new AbortController();
    let createdUrl: null | string = null;

    const load = async (): Promise<void> => {
      try {
        const blob = await loadAttachment(file, controller.signal);
        if (controller.signal.aborted) {
          return;
        }
        createdUrl = URL.createObjectURL(blob);
        setRecord({ forFile: file, url: createdUrl, failed: false });
      } catch {
        if (!controller.signal.aborted) {
          setRecord({ forFile: file, url: null, failed: true });
        }
      }
    };
    void load();

    return () => {
      controller.abort();
      if (createdUrl !== null) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [file, loadAttachment]);

  return file === null || loadAttachment === undefined || record.forFile !== file
    ? { url: null, failed: false }
    : { url: record.url, failed: record.failed };
};

type AttachmentTarget = {
  readonly element: HTMLAnchorElement | HTMLImageElement;
  readonly file: string;
};

const collectElementTargets = (
  elements: NodeListOf<HTMLAnchorElement> | NodeListOf<HTMLImageElement>,
  attr: "href" | "src",
): readonly AttachmentTarget[] => {
  const targets: AttachmentTarget[] = [];
  for (const el of elements) {
    const raw = el.getAttribute(attr) ?? el.dataset["bjFile"] ?? "";
    const file = extractAttachmentFile(raw);
    if (file === null) {
      continue;
    }
    el.dataset["bjFile"] = file;
    el.removeAttribute(attr);
    targets.push({ element: el, file });
  }
  return targets;
};

const applyResolvedUrl = (target: AttachmentTarget, objectUrl: string): void => {
  if (target.element instanceof HTMLImageElement) {
    target.element.setAttribute("src", objectUrl);
    return;
  }
  target.element.setAttribute("href", objectUrl);
  target.element.setAttribute("download", target.file);
  target.element.setAttribute("rel", "noopener noreferrer");
};

/** Keeps the failed element inert and states the reason next to it instead of silently dropping it. */
const describeFailedAttachment = (target: AttachmentTarget, reason: string): void => {
  const message = `Не удалось загрузить ${target.file}: ${reason}`;
  const element: HTMLElement = target.element;
  element.dataset["bjAttachmentState"] = "failed";
  element.setAttribute("title", message);
  if (element instanceof HTMLImageElement && element.alt.length === 0) {
    element.alt = message;
  }
};

/**
Rewrites relative `get-file` images and links inside a sanitized HTML container to Blob URLs.
Returns a cleanup function that aborts in-flight loads and revokes all created object URLs.
*/
export const bindHtmlContainerAttachments = (
  container: ParentNode,
  loadAttachment: AttachmentLoader | undefined,
): (() => void) => {
  if (loadAttachment === undefined) {
    return () => undefined;
  }
  const targets = [
    ...collectElementTargets(container.querySelectorAll("img"), "src"),
    ...collectElementTargets(container.querySelectorAll("a"), "href"),
  ];
  if (targets.length === 0) {
    return () => undefined;
  }
  const controller = new AbortController();
  const createdUrls: string[] = [];

  for (const target of targets) {
    const loadOne = async (): Promise<void> => {
      try {
        const blob = await loadAttachment(target.file, controller.signal);
        if (controller.signal.aborted) {
          return;
        }
        const objectUrl = URL.createObjectURL(blob);
        createdUrls.push(objectUrl);
        applyResolvedUrl(target, objectUrl);
      } catch (error) {
        // The attribute stays absent, so the browser never requests the raw get-file URL.
        if (!controller.signal.aborted) {
          describeFailedAttachment(target, formatInlineError(error));
        }
      }
    };
    void loadOne();
  }

  return () => {
    controller.abort();
    for (const url of createdUrls) {
      URL.revokeObjectURL(url);
    }
  };
};
