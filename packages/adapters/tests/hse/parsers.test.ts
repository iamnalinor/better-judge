// @vitest-environment jsdom
import { describe, expect, test } from "vitest";

import { groupCandidatesFromLogin } from "../../src/hse/group-from-login.ts";
import { parseGroupPage } from "../../src/hse/parse-group-page.ts";
import { parseStreamPage } from "../../src/hse/parse-stream-page.ts";

const pageUrl = new URL("https://contest.solutions/hse/");
const documentFrom = (html: string) => new DOMParser().parseFromString(html, "text/html");

describe("groupCandidatesFromLogin", () => {
  test.each([
    ["hse26111991", ["2611", "261"]],
    ["hse26942991", ["269"]],
    ["hse26101991", ["2610", "261"]],
    ["hse261001991", ["2610", "261"]],
    ["hse26100", null],
    ["hse2610", null],
    ["hse261", null],
    ["hse26011", null],
    ["hse269x1", null],
    ["student26111", null],
  ])("reads the confirmed course format for %s", (login, expected) => {
    expect(groupCandidatesFromLogin(login)).toEqual(expected);
  });
});

test("reads participant links and keeps conflicting names unresolved and ignores jury and external links", () => {
  const page = documentFrom(`
    <a href="/cgi-bin/new-master?contest_id=831">Жюри</a>
    <a href="/cgi-bin/new-register?contest_id=832">Регистрация</a>
    <a href="https://elsewhere.test/cgi-bin/new-client?contest_id=833">Другой сайт</a>
    <a href="/cgi-bin/new-client?contest_id=840&amp;locale_id=1"><span>Тестовое ДЗ</span></a>
    <a href="/cgi-bin/new-client?contest_id=840">Повтор</a>
    <a href="/cgi-bin/new-client?contest_id=841&amp;contest_id=842">Два ID</a>
  `);

  expect(parseStreamPage(page, pageUrl)).toEqual([{ contestId: "840", title: "" }]);
});

function homework(deadline: string, rows: string) {
  return documentFrom(`
    <nav><a href="#hw1">ДЗ</a><a href="#result">Итоги</a></nav>
    <div id="block_hw1" class="tabcontent">
      <div class="main">
        <h1>Тестовое ДЗ</h1>
        <a href="/cgi-bin/new-client?contest_id=840&amp;locale_id=1">Открыть</a>
        <h2>Крайний срок загрузки в систему</h2><p>${deadline}</p>
        <h2>Даты сдачи заданий на семинаре</h2><p>22 декабря 2026 10:00 MSK</p>
      </div>
      <div class="schedule"><table>${rows}</table></div>
    </div>
    <div id="block_result" class="tabcontent">
      <table class="result"><tr><td class="student">Тестов&nbsp;А.&nbsp;Б.</td><td>12</td></tr></table>
    </div>
  `);
}

const variantRow = `<tr><td class="student">Тестов&nbsp;А.&nbsp;Б.</td>
  <td>7</td><td class="dot"><abbr title="Решено">•</abbr></td><td>11</td><td class="dot"></td></tr>`;
const user = { login: "hse26101991", displayName: "Тестов Альфа Бета" };

test("reads Moscow time, the homework title and the named variant from the homework tab", () => {
  expect(
    parseGroupPage(homework("12 декабря 2026 10:00 MSK", variantRow), pageUrl, { user }),
  ).toEqual({
    homeworks: [
      {
        contestId: "840",
        title: "Тестовое ДЗ",
        deadlineAt: 1_797_058_800_000,
        problemNumbers: ["7", "11"],
        publishedRows: [
          {
            displayName: "Тестов А. Б.",
            isCurrentUser: true,
            problems: [{ number: "7" }, { number: "11" }],
          },
        ],
      },
    ],
    membership: "unique",
  });
});

test.each(["31 февраля 2026 10:00 MSK", "12 декабря 2026 25:00 MSK", "12 декабря 2026 10:00 UTC"])(
  "does not infer an invalid or foreign deadline %s",
  (deadline) => {
    const group = parseGroupPage(homework(deadline, variantRow), pageUrl, { user });

    expect(group?.homeworks[0]?.deadlineAt).toBeNull();
  },
);

test("detects duplicate surname and initials within the same schedule", () => {
  const group = parseGroupPage(
    homework("12 декабря 2026 10:00 MSK", variantRow.repeat(2)),
    pageUrl,
    { user },
  );

  expect(group?.membership).toBe("ambiguous");
  expect(group?.homeworks[0]?.problemNumbers).toBeNull();
});

test("does not keep a partial variant if one problem cell changes format", () => {
  const group = parseGroupPage(
    homework("12 декабря 2026 10:00 MSK", variantRow.replace("<td>11</td>", "<td>11–12</td>")),
    pageUrl,
    { user },
  );

  expect(group?.homeworks[0]?.problemNumbers).toBeNull();
});

test("keeps the public homework and deadline if no student is supplied", () => {
  const group = parseGroupPage(homework("12 декабря 2026 10:00 MSK", variantRow), pageUrl);

  expect(group?.homeworks[0]).toMatchObject({
    contestId: "840",
    deadlineAt: 1_797_058_800_000,
    problemNumbers: null,
  });
});

test.each(["Тестов&nbsp;А.&nbsp;-.", "Тестов&nbsp;А.&nbsp;.", "Тестов&nbsp;А."])(
  "matches a student without a patronymic against %s",
  (cellName) => {
    const row = variantRow.replace("Тестов&nbsp;А.&nbsp;Б.", () => cellName);
    const group = parseGroupPage(homework("12 декабря 2026 10:00 MSK", row), pageUrl, {
      user: { login: "hse26201", displayName: "Тестов Альфа" },
    });

    expect(group?.membership).toBe("unique");
    expect(group?.homeworks[0]?.problemNumbers).toEqual(["7", "11"]);
  },
);
