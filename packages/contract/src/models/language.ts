import type { LanguageId } from "../refs.ts";

export type LanguageFamily = "c" | "cpp" | "python";

export type Toolchain = {
  readonly family: LanguageFamily;
  /** Server spelling of the compiler or interpreter, such as "gcc", "clang" or "python". */
  readonly kind: string;
  readonly version?: string;
};

export type Language = {
  readonly id: LanguageId;
  readonly shortName: string;
  readonly name: string;
  readonly sourceExtension?: string;
  /**
  Providers describe the contest toolchain from its language list so the runner can
  choose a local toolchain and flags. Omit it for languages without local execution.
  */
  readonly toolchain?: Toolchain;
};

/** Compiler options published for one language in the current contest. */
export type PublishedCompilerOptions = {
  readonly languageId: LanguageId;
  readonly text: string;
};
