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
  const action = params.get("action");
  const isGetFile =
    action === "get-file" || action === "194" || /(?:^|\/)get-file$/i.test(pathOnly);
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

const NOTHING_LOADED: AttachmentUrlState = { url: null, failed: false };

/**
Resolves one statement attachment into an object URL and revokes it on change or unmount.
The answer belongs to the file and the loader that produced it: another loader for the same
file starts from nothing instead of showing the URL that was just revoked.
*/
export const useAttachmentBlobUrl = (
  file: null | string,
  loadAttachment: AttachmentLoader | undefined,
): AttachmentUrlState => {
  type LoadedRecord = AttachmentUrlState & {
    readonly forFile: null | string;
    readonly loader: AttachmentLoader | undefined;
  };
  const [record, setRecord] = useState<LoadedRecord>({
    forFile: null,
    loader: undefined,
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
        setRecord({ forFile: file, loader: loadAttachment, url: createdUrl, failed: false });
      } catch {
        if (!controller.signal.aborted) {
          setRecord({ forFile: file, loader: loadAttachment, url: null, failed: true });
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

  const isCurrent =
    file !== null &&
    loadAttachment !== undefined &&
    record.forFile === file &&
    record.loader === loadAttachment;
  return isCurrent ? { url: record.url, failed: record.failed } : NOTHING_LOADED;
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

/** States the reason as visible text right after the element; its alt and title stay as written. */
const noteFailedAttachment = (target: AttachmentTarget, reason: string): void => {
  const element: HTMLElement = target.element;
  const note = document.createElement("span");
  note.className = "bj-attachment-failed";
  note.textContent = `Не удалось загрузить ${target.file}: ${reason}`;
  element.dataset["bjAttachmentState"] = "failed";
  element.after(note);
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
          noteFailedAttachment(target, formatInlineError(error));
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
