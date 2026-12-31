// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { problemId } from "@better-judge/contract";

import { clarTime, parseClar, parseClars } from "../src/legacy/clars.ts";
import { parseContestCatalog } from "../src/legacy/contest-catalog.ts";
import { standingsPage } from "../src/legacy/standings-page.ts";
import { parseStandings as parseTable } from "../src/legacy/standings.ts";

const base = new URL("https://judge.invalid/cgi-bin/new-client");
const problems = [
  { id: problemId("1"), shortName: "A", title: "A+B" },
  { id: problemId("2"), shortName: "B", title: "Sum" },
];
const kirov = `<table width="100%" class="standings">
  <tr><th class="st_place">Place</th><th class="st_team">User</th>
    <th class="st_prob">A</th><th class="st_prob">B</th>
    <th class="st_total">Solved</th><th class="st_score">Score</th></tr>
  <tr><td class="st_place">1-3</td><td class="st_team">alice</td>
    <td class="st_prob"><b>100</b><div>0:10:00</div></td><td class="st_prob">50<div>0:15:00</div></td>
    <td class="st_total">1</td><td class="st_score">150</td></tr>
  <tr><td class="st_place">1-3</td><td class="st_team">bob</td>
    <td class="st_prob">+2</td><td class="st_prob">-4</td>
    <td class="st_total">1</td><td class="st_score">2</td></tr>
  <tr><td class="st_place">&nbsp;</td><td class="st_team">Total:</td>
    <td class="st_prob">2</td><td class="st_prob">0</td>
    <td class="st_total">2</td><td class="st_score">152</td></tr>
</table>`;
const acm = `<table class="standings">
  <tr><th class="st_place">Place</th><th class="st_team">User</th>
    <th class="st_prob">A</th><th class="st_prob">B</th>
    <th class="st_total">Total</th><th class="st_pen">Penalty</th></tr>
  <tr><td class="st_place">1</td><td class="st_team">alice</td>
    <td class="st_prob">+</td><td class="st_prob">?7</td>
    <td class="st_total">1</td><td class="st_pen">15</td></tr>
</table>`;
const clarsPage = `<table><tr><td id="probNavTaskArea"><div><div class="h2-long"><h2>Messages (last 15)</h2></div>
<table class="table">
  <tr><th class="b1">Clar ID</th><th class="b1">Flags</th><th class="b1">Time</th>
    <th class="b1">Size</th><th class="b1">From</th><th class="b1">To</th>
    <th class="b1">Subject</th><th class="b1">View</th></tr>
  <tr><td class="b1">4</td><td class="b1">U</td><td class="b1">0:03:05</td><td class="b1">55</td>
    <td class="b1">alice</td><td class="b1"><b>judges</b></td><td class="b1">A: Long output?</td>
    <td class="b1"><a href="${base.href}?action=39&amp;clar_id=4">View</a></td></tr>
</table>
<p><a href="${base.href}?action=142&amp;all_clars=1">View all</a></p></div></td></tr></table>`;
const clarPage = `<h2>Message #4</h2>
<table class="table-14">
  <tr><td>Number:</td><td>4</td></tr>
  <tr><td>Time:</td><td>0:03:05</td></tr>
  <tr><td>Size:</td><td>55</td></tr>
  <tr><td>Sender:</td><td>alice</td></tr>
  <tr><td>To:</td><td>judges</td></tr>
  <tr><td>Subject:</td><td>A: Long output?</td></tr>
</table>
<hr/>
<pre class="message">Subject: A: Long output?

May we print extra newlines?
</pre>`;
const catalogPage = `<h2>Select one of available contests</h2>
<table class="b1"><tr><td class="b1">N</td><td class="b1">Contest name</td></tr>
<tr bgcolor="#d0d0d0"><td class="b1">1</td>
  <td class="b1"><a href="${base.href}?contest_id=1">BJ Full</a></td></tr>
<tr bgcolor="#e0e0e0"><td class="b1">2</td>
  <td class="b1"><a href="${base.href}?contest_id=2&amp;locale_id=0">BJ Minimal</a></td></tr>
</table>`;

const clarRowOf = (
  [id, flags]: readonly [string, string],
  [from, to, subject]: readonly [string, string, string],
) =>
  `<tr><td class="b1">${id}</td><td class="b1">${flags}</td><td class="b1">0:00:10</td>
      <td class="b1">9</td><td class="b1">${from}</td><td class="b1">${to}</td>
      <td class="b1">${subject}</td><td class="b1">View</td></tr>`;
const readReply = (text: string) =>
  parseClar(
    clarPage
      .replace(">alice<", "><b>judges</b><")
      .replace("May we print extra newlines?\n", () => text),
    "4",
  );

describe("legacy contest catalog markup", () => {
  it("lists contests from selection page rows, skipping the header", () => {
    expect(parseContestCatalog(catalogPage, base)).toEqual([
      { contestId: "1", name: "BJ Full" },
      { contestId: "2", name: "BJ Minimal" },
    ]);
  });
  it("rejects a page without the catalog table", () => {
    expect(() => parseContestCatalog("<main>Nothing here</main>", base)).toThrow();
  });
});

describe("legacy standings markup", () => {
  it("parses Kirov rows with score cells and skips summary footers", () => {
    const standings = parseStandings({
      markup: kirov,
      problems,
      selfName: "alice",
      frozen: false,
      virtual: false,
    });
    expect(standings.problems.map((problem) => problem.id)).toEqual(["1", "2"]);
    expect(standings.rows).toHaveLength(2);
    expect(standings.rows[0]).toEqual({
      displayName: "alice",
      isCurrentUser: true,
      place: "1-3",
      solved: 1,
      score: 150,
      cells: [
        { problemId: "1", verdict: { kind: "OK" }, score: 100 },
        { problemId: "2", score: 50 },
      ],
    });
    expect(standings.rows[1]?.cells).toEqual([{ problemId: "1", verdict: { kind: "OK" } }]);
    expect(standings.rows[1]?.isCurrentUser).toBe(false);
    expect(standings.frozen).toBe(false);
  });
  it.each([
    { marker: "cell_attr_rj", value: "0", kind: "RJ", score: 0 },
    { marker: "cell_attr_dq", value: "&nbsp;", kind: "DQ", score: undefined },
    { marker: "cell_attr_pr", value: "0", kind: "PR", score: 0 },
    { marker: "cell_attr_sm", value: "&nbsp;", kind: "SM", score: undefined },
    { marker: "cell_attr_cf", value: "&nbsp;", kind: "CF", score: undefined },
    { marker: "cell_attr_tr", value: "0", kind: "PENDING", score: 0 },
    { marker: "cell_attr_tr", value: "<b>1</b>", kind: "PENDING", score: 1 },
    { marker: "", value: "0", kind: "WA", score: 0 },
    { marker: "cell_attr_first", value: "<b>1</b>", kind: "OK", score: 1 },
  ])("reads Kirov class $marker and visible markup $value", ({ marker, value, kind, score }) => {
    const markup = kirov.replace(
      '<td class="st_prob">50<div>0:15:00</div></td>',
      () => `<td class="st_prob ${marker}">${value}<div>0:15:00</div></td>`,
    );
    const standings = parseStandings({ ...self, markup, scoreSystem: "points" });
    expect(standings.rows[0]?.cells[1]).toEqual({
      problemId: "2",
      verdict: { kind },
      ...(score !== undefined && { score }),
    });
  });

  it("leaves blank and frozen-hidden Kirov cells without a verdict and keeps ACM decoding", () => {
    const markup = kirov.replace(
      '<td class="st_prob"><b>100</b><div>0:10:00</div></td><td class="st_prob">50<div>0:15:00</div></td>',
      '<td class="st_prob">&nbsp;</td><td class="st_prob cell_attr_rj">?7</td>',
    );
    expect(
      parseStandings({ ...self, markup, scoreSystem: "points", frozen: true }).rows[0]?.cells,
    ).toEqual([]);
    expect(parseStandings({ ...self, markup: acm, scoreSystem: "binary" }).rows[0]?.cells).toEqual([
      { problemId: "1", verdict: { kind: "OK" } },
    ]);
  });

  it("marks the self row only when the display name is unique", () => {
    const standings = parseStandings({
      markup: kirov.replace("bob", "alice"),
      problems,
      selfName: "alice",
      frozen: false,
      virtual: false,
    });
    expect(standings.rows.some((row) => row.isCurrentUser)).toBe(false);
  });
  it("keeps optional-column offsets and ignores short footers", () => {
    const markup = kirov
      .replace('<th class="st_prob">A', '<th class="st_avatar"></th><th class="st_prob">A')
      .replace(
        '<th class="st_score">Score</th>',
        '<th class="st_score">Score</th><th class="st_pen">Penalty</th>',
      )
      .replaceAll('<td class="st_prob"><b>', '<td class="st_avatar"></td><td class="st_prob"><b>')
      .replaceAll('<td class="st_prob">+', '<td class="st_avatar"></td><td class="st_prob">+')
      .replace(
        '<td class="st_score">150</td>',
        '<td class="st_score">150</td><td class="st_pen">10</td>',
      )
      .replace(
        '<td class="st_score">2</td>',
        '<td class="st_score">2</td><td class="st_pen">12</td>',
      );
    expect(parseStandings({ ...self, markup }).rows.map((row) => row.penalty)).toEqual([10, 12]);
  });

  it("does not interpret another display name as the current login", () => {
    const aliased = { ...self, selfName: "Alice Example", selfLogin: "alice" };
    expect(parseStandings({ ...aliased, markup: kirov }).rows[0]?.isCurrentUser).toBe(false);
    const markup = kirov.replace(">bob<", ">Alice Example<");
    expect(parseStandings({ ...aliased, markup }).rows.some((row) => row.isCurrentUser)).toBe(
      false,
    );
  });

  it("parses ACM totals, dropping failed attempts and frozen-hidden results", () => {
    const standings = parseStandings({
      markup: acm,
      problems,
      selfName: "nobody",
      frozen: true,
      virtual: false,
    });
    expect(standings.rows[0]?.cells).toEqual([{ problemId: "1", verdict: { kind: "OK" } }]);
    expect(standings.rows[0]?.penalty).toBe(15);
    expect(standings.frozen).toBe(true);
  });
  it("keeps an unmatched column label as a display-only id", () => {
    const standings = parseStandings({
      markup: kirov.replaceAll('class="st_prob">B', 'class="st_prob">X'),
      problems,
      selfName: "alice",
      frozen: false,
      virtual: false,
    });
    expect(standings.problems[1]).toEqual({ id: "X", shortName: "X" });
  });
  it.each(["User", "Участник"])("reads a custom team column headed %s", (title) => {
    const markup = kirov
      .replace('<th class="st_team">User</th>', () => `<th class="team">${title}</th>`)
      .replaceAll('<td class="st_team">', '<td class="team">');
    expect(parseStandings({ ...self, markup })).toEqual(parseStandings({ ...self, markup: kirov }));
  });

  it("rejects ambiguous team headings without a standard class", () => {
    const markup = kirov.replace(
      '<th class="st_team">User</th>',
      '<th class="team">User</th><th class="custom">Участник</th>',
    );
    expect(() => parseStandings({ ...self, markup })).toThrow();
  });

  it("rejects unknown column classes", () => {
    expect(() =>
      parseStandings({
        ...self,
        markup: kirov.replace('<th class="st_score">Score</th>', "<th>Score</th>"),
      }),
    ).toThrow();
  });
});

describe("legacy clarification markup", () => {
  const startedAt = Date.UTC(2000, 0, 1);
  it("lists messages with ids from the first cell and anchored relative times", () => {
    expect(
      parseClars(clarsPage.replace("clar_id=4", "run_id=19"), { base, startedAt })?.messages,
    ).toEqual([
      {
        id: "4",
        kind: "question",
        isAnswered: false,
        isUnread: false,
        subject: "A: Long output?",
        sentAt: startedAt + 185_000,
      },
    ]);
  });
  it("tells questions, answers and announcements apart in any locale", () => {
    const rows = [
      clarRowOf(["9", "N"], ["<b>судьи</b>", "<b>всем</b>", "Продление"]),
      clarRowOf(["8", "&nbsp;"], ["<b>судьи</b>", "judges", "B: (no subject)"]),
      clarRowOf(["7", "A"], ["judges", "<b>судьи</b>", "B: (no subject)"]),
    ].join("");
    const start = clarsPage.indexOf('<tr><td class="b1">4');
    const end = clarsPage.indexOf("</table>", start);
    const page = clarsPage.slice(0, start) + rows + clarsPage.slice(end);
    expect(parseClars(page, { base, problems })).toMatchObject({
      canAsk: false,
      messages: [
        { id: "9", kind: "announcement", isUnread: true, isAnswered: false, subject: "Продление" },
        { id: "8", kind: "personal", isUnread: false, subject: "", problemId: "2" },
        { id: "7", kind: "question", isUnread: false, isAnswered: true, subject: "" },
      ],
    });
  });
  it("reads the right to ask from the link in the menu", () => {
    const menu = `<a class="menu" href="${base.href}?action=141">Задать вопрос</a>`;
    expect(parseClars(`${menu}${clarsPage}`, { base })?.canAsk).toBe(true);
  });
  it("separates the quoted question from the answer", () => {
    expect(readReply("&gt; Первая\r\n&gt;\n&gt; третья\n\nДа, &gt; 0.\n")).toMatchObject({
      quote: "Первая\n\nтретья",
      body: "Да, > 0.\n",
    });
    const plain = readReply("&gt; 5 баллов\nне цитата\n");
    expect(plain.body).toBe("> 5 баллов\nне цитата\n");
    expect(plain.quote).toBeUndefined();
  });
  it("uses the page subject and strips the stored subject line from the body", () => {
    const clar = parseClar(clarPage.replace("Subject: A: Long output?", "Subject: Outdated"), "4", {
      problems,
      startedAt,
    });
    expect(clar).toEqual({
      id: "4",
      problemId: "1",
      subject: "Long output?",
      sentAt: startedAt + 185_000,
      body: "May we print extra newlines?\n",
    });
  });
  it("keeps the whole text as the body when the subject header is missing", () => {
    const clar = parseClar(clarPage.replace("Subject: A: Long output?\n\n", ""), "4", {
      startedAt,
    });
    expect(clar.subject).toBe("A: Long output?");
    expect(clar.body).toBe("May we print extra newlines?\n");
  });
  it("rejects unknown formats and keeps relative times without a start as serverTime", () => {
    expect(() => clarTime("soon", startedAt)).toThrow();
    expect(clarTime("1:02:03")).toEqual({ serverTime: { text: "1:02:03" } });
    expect(clarTime("-0:05:00", startedAt)).toEqual({ sentAt: startedAt - 300_000 });
  });
});

const self = {
  problems,
  selfName: "alice",
  frozen: false,
  virtual: true,
};

function parseStandings({
  markup,
  ...input
}: Omit<Parameters<typeof parseTable>[0], "table"> & {
  markup: string;
}) {
  const page = standingsPage(markup, "running");
  if (page.kind !== "available") {
    throw new Error("Missing standings table");
  }
  return parseTable({ ...input, table: page.table });
}

it.each([
  {
    heading: "Standings",
    unavailable: "Information is not available",
    pending: "Not started",
    frozen: "Frozen",
    user: "User",
    separator: ".",
  },
  {
    heading: "Положение участников",
    unavailable: "Информация недоступна",
    pending: "Не начат",
    frozen: "Заморожено",
    user: "Участник",
    separator: ",",
  },
])(
  "reads $heading with translated headers and fractional points",
  ({ heading, unavailable, pending, frozen, user, separator }) => {
    const page = (text: string, content = "") =>
      `<div class="l14"><h2>${heading}${text}</h2>${content}</div>`;
    expect(standingsPage(page("", `<p>${unavailable}.</p>`), "running").kind).toBe("disabled");
    expect(standingsPage(page(` [${pending}]`), "notStarted").kind).toBe("notStarted");
    const table = kirov
      .replace(' class="st_team">User', () => `>${user}`)
      .replace(">50<div>", () => `>50${separator}5<div>`)
      .replace(">150<", () => `>150${separator}5<`);
    const markup = page(` [1:30, ${frozen}]`, table);
    expect(standingsPage(markup, "running")).toMatchObject({ kind: "available", frozen: true });
    const result = parseStandings({ ...self, markup, scoreSystem: "points" });
    expect(result.rows[0]?.cells[1]?.score).toBe(50.5);
    expect(result.rows[0]?.score).toBe(150.5);
  },
);

it("preserves original heading whitespace for .main_phrase matching while detecting frozen status", () => {
  const rawHeading = "Standings  \n[1:30, Frozen]";
  const markup = `<div class="main_phrase">Alex Smith [Warm-up]: ${rawHeading}</div><div class="l14"><h2>${rawHeading}</h2>${kirov}</div>`;
  const page = standingsPage(markup, "running");
  expect(page.kind).toBe("available");
  if (page.kind !== "available") {
    throw new Error("Expected available standings page");
  }
  expect(page.frozen).toBe(true);
  expect(page.heading).toBe(rawHeading);
  const suffix = ` [Warm-up]: ${page.heading}`;
  expect(page.title.endsWith(suffix)).toBe(true);
  expect(page.title.slice(0, -suffix.length)).toBe("Alex Smith");
});
