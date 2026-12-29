import { useEffect, useState } from "react";

import type { InstanceRef } from "@better-judge/contract";

import { type Messages, ru, useMessages } from "../../../i18n/messages.ts";
import { formatInlineError } from "../../parts/error-view.ts";

export type AttachmentLoader = (file: string, signal?: AbortSignal) => Promise<Blob>;

const SAFE_PROTOCOL_RE = /^(?:https?:|mailto:)/i;

const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

export type AttachmentOptions = {
  readonly instance?: InstanceRef;
  readonly loadAttachment?: AttachmentLoader;
};

const attachmentEntry = (instance: InstanceRef | undefined, target: string): null | URL => {
  if (instance === undefined) {
    // Standalone renderers without a trusted base can only resolve relative links.
    return /^(?:[a-z][a-z\d+.-]*:|\/\/)/iu.test(target)
      ? null
      : new URL("https://judge.invalid/new-client");
  }
  const entry = URL.parse(instance.entryPath, instance.origin);
  return entry?.origin === URL.parse(instance.origin)?.origin ? entry : null;
};

const isDownloadAction = (url: URL, entry: URL): boolean => {
  const action = url.searchParams.get("action");
  const isEntry = url.pathname === entry.pathname || entry.pathname.endsWith(url.pathname);
  return isEntry && (action === "get-file" || action === "194");
};

const readAttachmentPath = (url: URL, entry: URL): null | string => {
  const endpoint = new URL("get-file", entry).pathname;
  if (url.pathname.startsWith(`${endpoint}/`)) {
    const file = url.pathname.slice(endpoint.length + 1);
    return file.length === 0 ? null : safeDecode(file);
  }
  if (url.pathname === endpoint || isDownloadAction(url, entry)) {
    const file = url.searchParams.get("file") ?? url.searchParams.get("filename");
    return file !== null && file.length > 0 ? file : null;
  }
  return null;
};

/** The sanitizer resolves get-file against the CGI entry URL, not the UI host. */
export const extractAttachmentFile = (rawUrl: string, instance?: InstanceRef): null | string => {
  const trimmed = rawUrl.trim();
  const entry = attachmentEntry(instance, trimmed);
  if (entry === null) {
    return null;
  }
  const url = URL.parse(trimmed, entry);
  return url?.origin === entry.origin && url.username === "" && url.password === ""
    ? readAttachmentPath(url, entry)
    : null;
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
  readonly failure: null | string;
};

const NOTHING_LOADED: AttachmentUrlState = { url: null, failure: null };

/**
Resolves one statement attachment into an object URL and revokes it on change or unmount.
The answer belongs to the file and the loader that produced it: another loader for the same
file starts from nothing instead of showing the URL that was just revoked.
*/
export const useAttachmentBlobUrl = (
  file: null | string,
  loadAttachment: AttachmentLoader | undefined,
): AttachmentUrlState => {
  const m = useMessages();
  type LoadedRecord = Pick<AttachmentUrlState, "url"> & {
    failure: null | { error: unknown };
    readonly forFile: null | string;
    readonly loader: AttachmentLoader | undefined;
  };
  const [record, setRecord] = useState<LoadedRecord>({
    forFile: null,
    loader: undefined,
    url: null,
    failure: null,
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
        setRecord({ forFile: file, loader: loadAttachment, url: createdUrl, failure: null });
      } catch (error) {
        if (!controller.signal.aborted) {
          setRecord({
            forFile: file,
            loader: loadAttachment,
            url: null,
            failure: { error },
          });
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
  return isCurrent
    ? {
        url: record.url,
        failure: record.failure === null ? null : formatInlineError(record.failure.error, { m }),
      }
    : NOTHING_LOADED;
};

type AttachmentTarget = {
  readonly element: HTMLAnchorElement | HTMLImageElement;
  readonly file: string;
};

const collectElementTargets = (
  elements: NodeListOf<HTMLAnchorElement> | NodeListOf<HTMLImageElement>,
  attr: "href" | "src",
  instance: InstanceRef | undefined,
): readonly AttachmentTarget[] => {
  const targets: AttachmentTarget[] = [];
  for (const el of elements) {
    const raw = el.getAttribute(attr) ?? el.dataset["bjFile"] ?? "";
    const file = extractAttachmentFile(raw, instance);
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
const noteFailedAttachment = (
  m: Messages,
  target: AttachmentTarget,
  reason: string,
): HTMLSpanElement => {
  const element: HTMLElement = target.element;
  const note = document.createElement("span");
  note.className = "bj-attachment-failed";
  note.textContent = m.fileFailed(target.file, reason);
  element.dataset["bjAttachmentState"] = "failed";
  element.after(note);
  return note;
};

export type AttachmentBinding = {
  readonly cleanup: () => void;
  readonly updateMessages: (next: Messages) => void;
};

const EMPTY_BINDING: AttachmentBinding = {
  cleanup: () => undefined,
  updateMessages: () => undefined,
};

/**
Rewrites relative `get-file` images and links inside a sanitized HTML container to Blob URLs.
Returns a cleanup handle and an updater so switching UI language translates failure notes without refetching.
*/
export const bindHtmlContainerAttachments = (
  container: ParentNode,
  loadAttachment: AttachmentLoader | undefined,
  { instance, m = ru }: { readonly instance?: InstanceRef | undefined; readonly m?: Messages } = {},
): AttachmentBinding => {
  type FailedAttachment = {
    readonly error: unknown;
    readonly file: string;
    readonly note: HTMLSpanElement;
  };
  if (loadAttachment === undefined) {
    return EMPTY_BINDING;
  }
  const targets = [
    ...collectElementTargets(container.querySelectorAll("img"), "src", instance),
    ...collectElementTargets(container.querySelectorAll("a"), "href", instance),
  ];
  if (targets.length === 0) {
    return EMPTY_BINDING;
  }
  const controller = new AbortController();
  const createdUrls: string[] = [];
  const failedNotes: FailedAttachment[] = [];
  let currentMessages = m;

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
          const note = noteFailedAttachment(
            currentMessages,
            target,
            formatInlineError(error, { m: currentMessages }),
          );
          failedNotes.push({ error, file: target.file, note });
        }
      }
    };
    void loadOne();
  }

  return {
    cleanup: () => {
      controller.abort();
      for (const url of createdUrls) {
        URL.revokeObjectURL(url);
      }
    },
    updateMessages: (next) => {
      currentMessages = next;
      for (const { error, file, note } of failedNotes) {
        note.textContent = next.fileFailed(file, formatInlineError(error, { m: next }));
      }
    },
  };
};
