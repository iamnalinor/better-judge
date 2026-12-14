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
