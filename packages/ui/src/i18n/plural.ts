const rules = new Intl.PluralRules("ru");

/** English singular/plural, or Russian one/few/many with an optional fractional form. */
export const plural = (
  count: number,
  forms: readonly [string, string, string, string?] | readonly [string, string],
): string => {
  if (forms.length === 2) {
    return Math.abs(count) === 1 ? forms[0] : forms[1];
  }
  switch (rules.select(count)) {
    case "one": {
      return forms[0];
    }
    case "few": {
      return forms[1];
    }
    case "many": {
      return forms[2];
    }
    case "two":
    case "zero":
    case "other": {
      return forms[3] ?? forms[1];
    }
  }
};
