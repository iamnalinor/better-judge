import { expect, test } from "vitest";

// eslint-disable-next-line import-x/no-relative-packages -- The browser tests own this check and cannot run unit tests.
import { hasStoredSession } from "../../../e2e/extension/stored-secrets.ts";

test.each([
  '{"SID":"demo"}',
  '{"sid":"demo"}',
  '{"EJSID":"demo"}',
  JSON.stringify({ nested: JSON.stringify({ sId: "demo" }) }),
  JSON.stringify([["SID", "demo"]]),
  "https://judge.example/?SID=demo",
  "SID%3Ddemo",
  encodeURIComponent('{"ejSid":"demo"}'),
])("detects a stored session in %s", (value) => {
  expect(hasStoredSession(value)).toBe(true);
});

test("does not mistake an unrelated key for a session", () => {
  expect(hasStoredSession('{"outside":"demo","contest_id":4}')).toBe(false);
});
