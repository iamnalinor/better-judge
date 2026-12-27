export function normalizeHomeworkStudentName(value: string): string {
  return value.trim().replaceAll(/\s+/gu, " ").toLowerCase();
}

/** A schedule row contains pairs of problem numbers and status cells after the student. */
export function readHomeworkProblems<Cell>(
  cells: readonly Cell[],
  readNumber: (cell: Cell) => null | string,
  isStatusCell: (cell: Cell) => boolean,
): null | readonly { readonly number: string; readonly marker: Cell }[] {
  if (cells.length === 0 || cells.length % 2 !== 0) {
    return null;
  }
  const problems = cells
    .filter((_, index) => index % 2 === 0)
    .map((cell, index) => {
      const marker = cells[index * 2 + 1];
      const number = readNumber(cell);
      return marker === undefined ||
        number === null ||
        !isStatusCell(marker) ||
        !/^[1-9]\d*$/u.test(number)
        ? null
        : { number, marker };
    });
  return problems.every((problem) => problem !== null) &&
    new Set(problems.map(({ number }) => number)).size === problems.length
    ? problems
    : null;
}

export type HomeworkStatus = "AC" | "DQ" | "OK" | "RJ";

export function readHomeworkStatus(src: string): HomeworkStatus | null {
  const icon = src.replace(/_\d+(?=\.svg$)/u, "");
  const code = /^\/img\/(ac|ok|rj|dq)\.svg$/u.exec(icon)?.[1]?.toUpperCase();
  return code === "AC" || code === "DQ" || code === "OK" || code === "RJ" ? code : null;
}
