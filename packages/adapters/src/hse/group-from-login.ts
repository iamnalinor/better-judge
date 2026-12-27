const studentNumber = /^0*[1-9]\d*$/u;

export function groupCandidatesFromLogin(login: string): null | readonly string[] {
  const match = /^hse(\d{2}[1-9])(\d+)$/u.exec(login);
  const group = match?.[1];
  const number = match?.[2];
  if (group === undefined || number === undefined || !studentNumber.test(number)) {
    return null;
  }

  // Two-digit group numbers (e.g. 2610, 2611, 2710) share a prefix with x1 groups (e.g. 261, 271).
  if (group.endsWith("1") && number.length >= 2 && studentNumber.test(number.slice(1))) {
    return [`${group}${number[0] ?? ""}`, group];
  }
  return [group];
}
