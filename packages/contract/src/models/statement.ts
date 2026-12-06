declare const htmlBrand: unique symbol;
export type SanitizedHtml = string & { readonly [htmlBrand]: true };

export const assumeSanitizedHtml = (value: string): SanitizedHtml => value as SanitizedHtml;

/** An absent expected value is ungraded. The empty string is a valid expected output. */
export type SampleTest = { readonly input: string; readonly expected?: string };

export type Statement = (
  | { readonly format: "html"; readonly body: SanitizedHtml }
  | { readonly format: "markdown"; readonly body: string }
  | { readonly format: "text"; readonly body: string }
) & { readonly samples?: readonly SampleTest[] };
