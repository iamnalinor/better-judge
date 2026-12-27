import { expect } from "@playwright/test";

import { full } from "../../live/participant";
import {
  type CoursePage,
  DEADLINE_STATES,
  deadlineLabel,
  DEADLINES,
  startCourseSite,
  student,
} from "../course-site";
import { appUrl, signIn, test } from "./browser";

const DEADLINE =
  "return [...document.querySelectorAll('header span[title^=\"Дедлайн\"]')].filter((e) => e.offsetWidth > 0).map((e) => e.innerText.trim()).join('|');";

for (const name of DEADLINE_STATES) {
  test(`shows the course pages: ${name}`, async ({ extensionUrl, firefox, judge }) => {
    const state: CoursePage = DEADLINES[name];
    const site = await startCourseSite(judge, state);
    const isUp = state.isDown !== true;
    try {
      await firefox.open(appUrl(extensionUrl, site.origin));
      await signIn(firefox, student);
      await expect.poll(firefox.text).toContain("Память 64");
      await expect.poll(firefox.text).toContain(isUp ? "ДЗ 2. Массивы и строки" : full.name);
      const zone = await firefox.run(
        "return new Intl.DateTimeFormat().resolvedOptions().timeZone;",
      );
      const label = deadlineLabel(name, String(zone)) ?? /^$/u;
      for (const width of [1440, 900, 500]) {
        await firefox.command("WebDriver:SetWindowRect", { width, height: 900 });
        const actual = expect.poll(async () => String(await firefox.run(DEADLINE)));
        await (typeof label === "string" ? actual.toBe(label) : actual.toMatch(label));
        expect(
          await firefox.run(
            "const page = document.documentElement; return page.scrollWidth - page.clientWidth;",
          ),
        ).toBe(0);
      }
      await firefox.click("header a", "Результаты");
      await expect
        .poll(firefox.text)
        .toContain(isUp ? "Примеров Х. Я." : "Неожиданный ответ сервера");
    } finally {
      site.close();
    }
  });
}
