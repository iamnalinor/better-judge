// @vitest-environment jsdom
import { expect, it } from "vitest";

import { decodeStatement } from "../src/statement/statement.ts";

const base = new URL("https://judge.example/cgi-bin/client");
it("keeps math, enforces link and image origins and drops active markup", () => {
  const markup =
    '<math><mrow><mi>x</mi></mrow></math><span class="katex">a</span><img src="?action=get-file&amp;SID=private" onerror="unused"><img src="https://other.example/test"><a href="javascript:void(0)">bad</a><a href="/docs">docs</a><svg><use href="#x"></use></svg><iframe srcdoc="unused"></iframe><p style="background:url(example)">p</p>';
  const s = decodeStatement(markup, "text/json", base);
  const fragment = document.createElement("template");
  fragment.innerHTML = s.body;
  expect(fragment.content.querySelector("math")?.querySelector("mi")?.textContent).toBe("x");
  expect(fragment.content.querySelector("span.katex")).not.toBeNull();
  expect(fragment.content.querySelectorAll("img[src]")).toHaveLength(1);
  expect(fragment.content.querySelector("a[target=_blank]")?.getAttribute("rel")).toBe("noopener");
  expect(s.body).not.toMatch(
    /onerror|javascript:|<svg|<use|srcdoc|<iframe|style=|SID=|other\.example/iu,
  );
});
it("keeps reparsed mixed HTML and MathML free of executable elements", () => {
  const s = decodeStatement(
    '<math><mtext><table><tr><td><img onerror="unused"></table></math><style>unused</style>',
    "text/html",
    base,
  );
  const doc = new DOMParser().parseFromString(s.body, "text/html");
  expect(doc.querySelector("[onerror],script,style")).toBeNull();
});
it("extracts paired XML samples without losing whitespace or empty output", () => {
  const s = decodeStatement(
    "<problem><examples><example><input>  1\n</input><output></output></example></examples></problem>",
    "application/xml",
    base,
  );
  expect(s.samples).toEqual([{ input: "  1\n", expected: "" }]);
  expect(decodeStatement("# Title\n", "text/markdown", base)).toEqual({
    format: "markdown",
    body: "# Title\n",
  });
});

it.each([
  ["TEXT/MARKDOWN; charset=utf-8", "markdown"],
  ["TeXt/PLAIN; charset=UTF-8", "text"],
])("preserves the literal body for %s", (type, format) => {
  expect(decodeStatement("<p>literal</p>", type, base)).toEqual({ format, body: "<p>literal</p>" });
});

it.each([
  ["Задача", "Входные данные", "Результат работы"],
  ["Problem", "Input", "Output"],
  ["Задача", "Входные данные", "Выходные данные"],
])(
  "extracts localized %s samples, leaving the problem's language and sample bytes intact",
  (label, input, output) => {
    const body = `<h2>${label} A: Графы</h2><p>Find путь</p><h4>${input}</h4><pre>  1 2\n</pre><h4>${output}</h4><pre> 3\n</pre>`;
    const parsed = decodeStatement(body, "text/html", {
      base,
      problem: { shortName: "A", title: "Графы" },
    });
    expect(parsed.samples).toEqual([{ input: "  1 2\n", expected: " 3\n" }]);
    expect(parsed.body).toContain("<p>Find путь</p>");
    expect(parsed.body).not.toContain("<h2>");
  },
);

it.each([
  ["Input", "Output"],
  ["Входные данные", "Результат работы"],
])("preserves an intentional leading blank line in HTML %s/%s <pre> samples", (input, output) => {
  const body = `<h4>${input}</h4><pre>\n\nabc\n</pre><h4>${output}</h4><pre>\n\nxyz\n</pre>`;
  const parsed = decodeStatement(body, "text/html", base);
  expect(parsed.samples).toEqual([{ input: "\nabc\n", expected: "\nxyz\n" }]);
  const container = document.createElement("div");
  container.innerHTML = parsed.body;
  const blocks = [...container.querySelectorAll("pre")].map((node) => node.textContent);
  expect(blocks).toEqual(["\nabc\n", "\nxyz\n"]);
});
