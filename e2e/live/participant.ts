import {
  test as base,
  expect,
  type Frame,
  type Page,
  type Request,
  type Response,
} from "@playwright/test";
import { z } from "zod";

import { alice, type Contest, manifest, type User } from "../ejudge/stand-manifest";

const [first, second, third] = manifest.contests;
const observerUser = manifest.users.find((user) => user.contests.includes(third?.id ?? ""));
if (
  first === undefined ||
  second === undefined ||
  third === undefined ||
  observerUser === undefined
) {
  throw new Error("Missing Docker seed contests");
}
export const full = first;
export const minimal = second;
export const closed = third;
export const observer = observerUser;

export function problemA(contest: Contest) {
  const problem = contest.problems.find((p) => p.shortName === "A");
  if (problem === undefined) {
    throw new Error("Missing sum problem");
  }
  return problem;
}

export const standTag = () => z.string().parse(base.info().project.metadata["tag"]);

export function link(path: string) {
  return `${path}?provider=ejudge&target=${standTag().slice(1)}`;
}

export const workspace = (contest: Contest) =>
  link(`/contests/${contest.id}/problem/${problemA(contest).id}`);

export async function fillPassword(page: Frame | Page, password: string) {
  // Playwright embeds fill() values in HTML report step titles.
  await page.locator("input[type=password]").evaluate((field, value) => {
    if (!(field instanceof HTMLInputElement)) {
      throw new TypeError("Missing password field");
    }
    field.setRangeText(value, 0, field.value.length, "end");
    field.dispatchEvent(new InputEvent("input", { bubbles: true }));
  }, password);
}

export async function signIn(page: Frame | Page, user: User = alice, password = user.password) {
  await page.getByLabel("Логин", { exact: true }).fill(user.login);
  await fillPassword(page, password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
}

export async function enter(page: Page, contest = full) {
  await page.goto(workspace(contest));
  await signIn(page);
  await expect(page.getByRole("button", { name: `Выйти (${alice.login})` })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: problemA(contest).name, exact: true }),
  ).toBeVisible();
}

export const action = (req: Request) => {
  // Chromium omits multipart bodies with file parts. In the workspace only
  // solution submissions upload files. Count the HTTP writes themselves.
  return req.headers()["content-type"]?.startsWith("multipart/form-data") === true
    ? "submit-run"
    : new URLSearchParams(req.postData() ?? "").get("action");
};

const pair = z.object({
  SID: z.string().regex(/^[\da-f]{16}$/u),
  EJSID: z.string().regex(/^[\da-f]{16}$/u),
});
const login = z.object({ ok: z.literal(true), result: pair });
const success = z.object({ ok: z.literal(true) });

export async function expire(page: Page) {
  const raw = await page.evaluate(() => {
    const key = Object.keys(globalThis.sessionStorage).find((item) =>
      item.startsWith("bj:mock:session:"),
    );
    if (key === undefined) {
      throw new Error("Missing accepted session");
    }
    return globalThis.sessionStorage.getItem(key);
  });
  const tokens = z.object({ pair }).safeParse(JSON.parse(raw ?? "{}"));
  if (!tokens.success) {
    throw new Error("Invalid session in browser storage");
  }
  const form = new URLSearchParams({ ...tokens.data.pair, action: "logout", json: "1" });
  const endpoint = new URL(`/ejudge/${standTag().slice(1)}/cgi-bin/new-client`, page.url());
  const response = await fetch(endpoint, {
    method: "POST",
    body: form,
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  expect(success.safeParse(await response.json()).success).toBe(true);
}

async function loginSecrets(response: Response) {
  const parsed = login.safeParse(await response.json());
  return parsed.success ? Object.values(parsed.data.result) : [];
}

async function drainHeaders(headers: Promise<void>[]): Promise<void> {
  const deadline = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    deadline.reject(
      new Error("Timed out reading outgoing request headers for the credential check"),
    );
  }, 10_000);
  try {
    await Promise.race([Promise.all(headers), deadline.promise]);
  } finally {
    clearTimeout(timer);
  }
}

type Traffic = { readonly endpoint: string; readonly headers: string[] };

export const test = base.extend<{ traffic: Traffic }>({
  traffic: async ({ baseURL }, use) => {
    const endpoint = `${baseURL}/ejudge/${standTag().slice(1)}/cgi-bin/new-client`;
    await use({ endpoint, headers: [] });
  },
  page: async ({ page, traffic }, use) => {
    const samples: string[] = [];
    // allHeaders includes cookies. Drain every read before checking for leaked secrets.
    const headers: Promise<void>[] = [];
    const capture = async (request: Request) => {
      traffic.headers.push(JSON.stringify(await request.allHeaders()));
    };
    const logins: Promise<string[]>[] = [];
    page.on("console", (message) => {
      samples.push(message.text());
    });
    page.on("pageerror", (error) => {
      samples.push(error.message);
    });
    page.on("framenavigated", (frame) => {
      samples.push(frame.url());
    });
    const onRequest = (req: Request) => {
      headers.push(capture(req));
      samples.push(req.url());
      // Only a POST to this stand may carry credentials or the session pair.
      const register = traffic.endpoint.replace(/new-client$/u, "new-register");
      if (![traffic.endpoint, register].includes(req.url()) || req.method() !== "POST") {
        samples.push(req.postData() ?? "");
      }
    };
    page.on("request", onRequest);
    page.on("response", (response) => {
      if (!["login-json", "enter-contest-json"].includes(action(response.request()) ?? "")) {
        return;
      }
      logins.push(loginSecrets(response));
    });
    await use(page);
    page.off("request", onRequest);
    await drainHeaders(headers);
    samples.push(...traffic.headers);
    const secrets = (await Promise.all(logins)).flat();
    expect(secrets.length).toBeGreaterThan(0);
    secrets.push(...manifest.users.map((user) => user.password));
    expect(
      samples.some(
        (sample) =>
          secrets.some((secret) => sample.includes(secret)) || /\b(?:ej)?sid[=:]/iu.test(sample),
      ),
    ).toBe(false);
  },
});
