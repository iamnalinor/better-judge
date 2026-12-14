const params = new URLSearchParams(
  typeof location === "undefined" ? "" : globalThis.location.search,
);
const target = params.get("target");

export const liveTarget =
  typeof isBjLiveEnabled !== "undefined" &&
  isBjLiveEnabled &&
  params.get("provider") === "ejudge" &&
  (target === "3.10.3" || target === "3.14.0")
    ? target
    : undefined;

// Keep the selected stand across navigation, reloads and opening a link in another tab.
export const onSelectedStand = (path: string): string => {
  if (liveTarget === undefined) {
    return path;
  }
  const url = new URL(path, globalThis.location.origin);
  url.searchParams.set("provider", "ejudge");
  url.searchParams.set("target", liveTarget);
  return url.pathname + url.search + url.hash;
};
