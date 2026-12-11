// @vitest-environment jsdom
import { expect, it } from "vitest";

import { inertHtml } from "../src/client/inert-html.ts";

it("extracts inert data without creating active elements or resource attributes", () => {
  const page = inertHtml(`
    <link rel=stylesheet href="/style"><style>@import "/css";</style>
    <script>throw 1</script><img src="/image" onerror="throw 2"><iframe src="/frame"></iframe>
    <svg><image href="/svg"/></svg><video poster="/poster"><source src="/movie"></video>
    <a href="javascript:alert(1)">bad</a><a href="?x=1&amp;contest_id=4" onclick="throw 3">OK</a>
    <form action="/send"><input name=append><input id=querySelector><input type=image src="/button"><textarea name="text_form_input"></textarea></form>
    <div id="HideOptions"><table class="table"><tr><td> A &amp; B </td></tr></table></div>
  `);
  expect(page.ownerDocument.defaultView).toBeNull();
  expect(
    page.querySelector(
      "script,style,link,img,iframe,svg,video,source,[src],[onerror],[onclick],[action],[name=append],#querySelector",
    ),
  ).toBeNull();
  expect(page.querySelector("a[href]")?.getAttribute("href")).toBe("?x=1&contest_id=4");
  expect(page.querySelector("form")?.querySelector("[name=text_form_input]")).not.toBeNull();
  expect(
    page.querySelector("#HideOptions")?.querySelector(":scope > table.table > tbody > tr > td")
      ?.textContent,
  ).toBe(" A & B ");
});
