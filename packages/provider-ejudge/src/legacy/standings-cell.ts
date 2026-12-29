import type { ProblemSummary, StandingCell, Verdict } from "@better-judge/contract";

import { optional } from "../client/validation.ts";
import { cellText } from "./html-document.ts";

function directCellText(cell: Element): string {
  return [...cell.childNodes]
    .filter((node) => node.nodeType === node.TEXT_NODE)
    .map((node) => node.textContent)
    .join("")
    .trim();
}

const kirovClasses = [
  ["cell_attr_rj", "RJ"],
  ["cell_attr_dq", "DQ"],
  ["cell_attr_pr", "PR"],
  ["cell_attr_sm", "SM"],
  ["cell_attr_cf", "CF"],
  ["cell_attr_tr", "PENDING"],
] as const satisfies readonly (readonly [string, Verdict["kind"]])[];

const scoreOf = (text: string): number | undefined => {
  const digits = /^(?:\d+[.,]\d+|\d+)(?![\d.,])/u.exec(text)?.[0];
  return digits === undefined ? undefined : Number(digits.replace(",", "."));
};

const unmarkedVerdict = (text: string, isBold: boolean, isWrong: boolean): undefined | Verdict => {
  if (text === "" || text.startsWith("-")) {
    return undefined;
  }
  if (isBold || text.startsWith("+")) {
    return { kind: "OK" };
  }
  return isWrong ? { kind: "WA" } : undefined;
};

/** Kirov can print a status as a class even when the cell has no visible score. */
export function standingCell(
  cell: Element,
  problem: ProblemSummary,
  isKirov: boolean,
): StandingCell | undefined {
  const bold = cell.querySelector(":scope > b");
  // Upstream renders the attempt/time details in a sibling div.
  const text = bold === null ? directCellText(cell) : cellText(bold);
  if (text.startsWith("?")) {
    return undefined;
  }
  const marked = isKirov
    ? kirovClasses.find(([name]) => cell.classList.contains(name))?.[1]
    : undefined;
  const score = scoreOf(text);
  const verdict =
    marked === undefined
      ? unmarkedVerdict(text, bold !== null, isKirov && score === 0)
      : { kind: marked };
  return verdict === undefined && score === undefined
    ? undefined
    : {
        problemId: problem.id,
        ...optional("verdict", verdict),
        ...optional("score", score),
      };
}
