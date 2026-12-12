import { normalizeBasePath } from "../../router/paths.ts";

export type ParsedContestRoute = {
  readonly contestId?: string;
  readonly problemId?: string;
  readonly runId?: string;
};

const safeDecode = (segment: string): string => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

const stripBasePath = (pathname: string, basePath: string): string => {
  const normalizedBase = normalizeBasePath(basePath);
  if (normalizedBase.length === 0) {
    return pathname;
  }
  if (pathname === normalizedBase) {
    return "/";
  }
  if (pathname.startsWith(`${normalizedBase}/`)) {
    return pathname.slice(normalizedBase.length);
  }
  return pathname;
};

/** Parses contest route segments from a pathname relative to the host basePath. */
export const parseContestRoute = (pathname: string, basePath: string): ParsedContestRoute => {
  const relative = stripBasePath(pathname, basePath);
  const segments = relative
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => safeDecode(segment));

  const first = segments[0];
  if (first === undefined || first === "login") {
    return {};
  }
  const second = segments[1];
  const third = segments[2];
  if (second === "runs") {
    return third === undefined ? { contestId: first } : { contestId: first, runId: third };
  }
  if (second === "standings") {
    return { contestId: first };
  }
  return second === undefined ? { contestId: first } : { contestId: first, problemId: second };
};

export const readSearchParams = (search: string): URLSearchParams => new URLSearchParams(search);

const isValidNextPath = (pathname: string, basePath: string): boolean => {
  const route = safeDecode(pathname).split("/").filter(Boolean).join("/").toLowerCase();
  const login = `${basePath}/login`.slice(1).toLowerCase();
  return (
    route !== login &&
    (basePath.length === 0 || pathname === basePath || pathname.startsWith(`${basePath}/`))
  );
};

const hasCredentialParams = (url: URL): boolean =>
  [...url.searchParams.keys(), ...new URLSearchParams(url.hash.slice(1)).keys()].some((key) =>
    /^(?:SID|EJSID|session|password|token)$/iu.test(key),
  );

/** Rejects protocol-relative or external redirect targets to prevent open redirects. */
export const sanitizeNextPath = (raw: null | string, basePath: string): null | string => {
  if (raw === null || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) {
    return null;
  }
  const origin = "https://better-judge.invalid";
  const url = URL.parse(raw, origin);
  return url?.origin === origin &&
    !url.pathname.startsWith("//") &&
    isValidNextPath(url.pathname, normalizeBasePath(basePath)) &&
    !hasCredentialParams(url)
    ? `${url.pathname}${url.search}${url.hash}`
    : null;
};

export const buildQueryHref = (pathname: string, params: URLSearchParams): string => {
  const query = params.toString();
  return query.length > 0 ? `${pathname}?${query}` : pathname;
};

const extractContestIdFromUrl = (raw: string): null | string => {
  try {
    const url = new URL(raw);
    const param = url.searchParams.get("contest_id") ?? url.searchParams.get("contestId");
    if (param !== null && param.trim().length > 0) {
      return param.trim();
    }
    const match = /\/contests\/([^/?#]+)/.exec(url.pathname);
    return match?.[1] === undefined ? null : safeDecode(match[1]);
  } catch {
    return null;
  }
};

/** Parses either a plain contest ID or a full contest URL into a contestId string. */
export const parseManualContestInput = (raw: string): null | string => {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (trimmed.includes("://")) {
    return extractContestIdFromUrl(trimmed);
  }
  const queryMatch = /(?:^|[?&])(?:contest_id|contestId)=([^&#]+)/.exec(trimmed);
  if (queryMatch?.[1] !== undefined) {
    return safeDecode(queryMatch[1]);
  }
  return /^[\w.-]+$/.test(trimmed) ? trimmed : null;
};
