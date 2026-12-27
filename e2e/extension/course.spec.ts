import { expect, type Page } from "@playwright/test";

import { full, problemA, signIn } from "../live/participant";
import { picture, test, uploadSolution } from "./browser";
import {
  type CoursePage,
  DEADLINE_STATES,
  deadlineLabel,
  DEADLINES,
  startCourseSite,
  student,
} from "./course-site";

const browserZone = async (app: Page): Promise<string> =>
  await app.evaluate(() => new Intl.DateTimeFormat().resolvedOptions().timeZone);

const visibleDeadline = (app: Page) =>
  app.locator("header span[title^='Дедлайн']").filter({ visible: true });

const openCourse = async (app: Page, extensionUrl: string, origin: string): Promise<void> => {
  const server = encodeURIComponent(`${origin}/cgi-bin/new-client`);
  await app.goto(`${extensionUrl}app.html?server=${server}&contest=${full.id}`);
  await signIn(app, student);
  await expect(app.getByRole("button", { name: `Выйти (${student.name})` })).toBeVisible();
  await expect(app.getByRole("tabpanel", { name: "Описание" })).toBeVisible();
};

for (const name of DEADLINE_STATES) {
  test(`shows the course pages: ${name}`, async ({ context, extensionUrl, judge }) => {
    const state: CoursePage = DEADLINES[name];
    const site = await startCourseSite(judge, state);
    const isUp = state.isDown !== true;
    try {
      const app = await context.newPage();
      await openCourse(app, extensionUrl, site.origin);
      const label = deadlineLabel(name, await browserZone(app));
      const header = app.locator("[data-site-header]");
      await expect(header).toContainText(isUp ? "ДЗ 2. Массивы и строки" : full.name);
      const tasks = app.getByRole("button", { name: /^(?:7|8|11|12) / });
      await expect(tasks).toHaveCount(isUp ? 2 : 4);
      for (const width of [1440, 1280, 1024, 768, 390]) {
        await app.setViewportSize({ width, height: 850 });
        await (label === undefined
          ? expect(visibleDeadline(app)).toHaveCount(0)
          : expect(visibleDeadline(app)).toHaveText(label));
        const overflow = await app.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBe(0);
        await picture(app, `course-${name}-${width}`);
      }
    } finally {
      site.close();
    }
  });
}

test("shows the group results and asks for the old ones again", async ({
  context,
  extensionUrl,
  judge,
}) => {
  const site = await startCourseSite(judge, DEADLINES["more-than-a-day"]);
  try {
    const app = await context.newPage();
    await app.clock.install();
    await openCourse(app, extensionUrl, site.origin);
    await app.getByRole("link", { name: "Результаты" }).click();
    const table = app.getByRole("main");
    await expect(table).toContainText("Примеров Х. Я.");
    await expect(table).toContainText("Образцова В. Г.");
    await expect(table).not.toContainText("Чужой");
    await picture(app, "course-results");
    const reads = site.reads();

    site.show({ ...DEADLINES["less-than-a-day"], isDown: true });
    await app.clock.fastForward("01:02:00");
    await expect.poll(site.reads).toBeGreaterThan(reads);
    const failure = app.getByRole("alert").filter({ hasText: "hse-group" });
    await expect(failure.first()).toContainText("503");
    // The known data stays while the course site is down.
    await expect(visibleDeadline(app)).toHaveText(
      deadlineLabel("more-than-a-day", await browserZone(app)) ?? "",
    );
    await expect(table).toContainText("Примеров Х. Я.");

    site.show({ ...DEADLINES["less-than-a-day"], newcomer: "Новиков Н. Н." });
    await app.clock.fastForward("00:01:30");
    await expect(visibleDeadline(app)).toHaveText(/^Осталось \d:\d\d:\d\d$/u);
    await expect(table).toContainText("Новиков Н. Н.");
    await expect(failure).toHaveCount(0);
  } finally {
    site.close();
  }
});

const submitSolution = async (app: Page): Promise<void> => {
  await app.getByRole("button", { name: `7 ${problemA(full).name}` }).click();
  const marker = await uploadSolution(app);
  await app.getByRole("button", { name: "Отправить", exact: true }).click();
  const run = app.getByRole("tabpanel", { name: /Посылки/u });
  await expect(run).toContainText(marker);
  await expect(run.locator(".bj-vtext-head").first()).toHaveAttribute("data-v", "OK", {
    timeout: 45_000,
  });
};

test("submits a solution while the course pages are down", async ({
  context,
  extensionUrl,
  judge,
}) => {
  const site = await startCourseSite(judge, DEADLINES["course-pages-down"]);
  try {
    const app = await context.newPage();
    await openCourse(app, extensionUrl, site.origin);
    await submitSolution(app);
    await app.getByRole("link", { name: "Результаты" }).click();
    await expect(app.getByRole("main")).toContainText("Повторить");
    await picture(app, "course-results-down");
  } finally {
    site.close();
  }
});

test("the first course failure recovers deadlines, title and variant without reloading", async ({
  context,
  extensionUrl,
  judge,
}) => {
  const site = await startCourseSite(judge, DEADLINES["course-pages-down"]);
  try {
    const app = await context.newPage();
    await app.clock.install();
    await openCourse(app, extensionUrl, site.origin);
    const tasks = app.getByRole("button", { name: /^(?:7|8|11|12) /u });
    await expect(tasks).toHaveCount(4);
    await expect(app.getByRole("alert").first()).toContainText("503");
    site.show(DEADLINES["more-than-a-day"]);
    await app.clock.fastForward("00:01:30");
    await expect(app.locator("[data-site-header]")).toContainText("ДЗ 2. Массивы и строки");
    await expect(visibleDeadline(app)).toBeVisible();
    await expect(tasks).toHaveCount(2);
  } finally {
    site.close();
  }
});

test("the course title leaves the choice of task to the variant", async ({
  context,
  extensionUrl,
  judge,
}) => {
  const site = await startCourseSite(judge, { ...DEADLINES["more-than-a-day"], skipFirst: true });
  try {
    const app = await context.newPage();
    await openCourse(app, extensionUrl, site.origin);
    await expect(app.getByRole("button", { name: /^8 /u })).toBeVisible();
    await app.getByRole("link", { name: "Результаты" }).click();
    const header = app.locator("[data-site-header]");
    const title = header.getByRole("link", { name: /Массивы и строки/u });
    await expect(title).toHaveAttribute("href", `#/contests/${full.id}`);
    await title.click();
    await expect(app.getByRole("tabpanel", { name: "Описание" })).toBeVisible();
    await expect(app.getByRole("button", { name: /^7 /u })).toHaveCount(0);
  } finally {
    site.close();
  }
});

test("a signed-in student can enter a number when the catalog fails", async ({
  context,
  extensionUrl,
  judge,
}) => {
  const site = await startCourseSite(judge, DEADLINES["course-pages-down"]);
  try {
    const app = await context.newPage();
    const server = encodeURIComponent(`${site.origin}/cgi-bin/new-client`);
    await app.goto(`${extensionUrl}app.html?server=${server}`);
    await signIn(app, student);
    await expect(app.getByRole("alert")).toContainText("503");
    await app.getByRole("textbox", { name: "Номер контеста" }).fill(full.id);
    await app.getByRole("button", { name: "Открыть контест" }).click();
    await expect(app.getByRole("tabpanel", { name: "Описание" })).toContainText("Память 64");
    await submitSolution(app);
  } finally {
    site.close();
  }
});
