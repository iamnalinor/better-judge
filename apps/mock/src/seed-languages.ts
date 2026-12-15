import type { Language } from "@better-judge/contract";

// The BJ Full seed has no -std override. Its gcc/g++ defaults were checked using
// __STDC_VERSION__ (201710L) and __cplusplus (201703L), independently of the compiler version.
const SEED_COMPILERS = new Map([
  ["2:gcc", { label: "C17", compiler: "GCC" }],
  ["3:g++", { label: "C++17", compiler: "G++" }],
]);

export const seedLanguage = (language: Language): Language => {
  const seed = SEED_COMPILERS.get(`${language.id}:${language.shortName}`);
  if (seed === undefined || /-std=|\b(?:c|gnu)(?:\+\+)?\s*\d\w\b(?!\.)/iu.test(language.name)) {
    return language;
  }
  const version = language.toolchain?.version;
  const detail = version === undefined ? seed.compiler : `${seed.compiler} ${version}`;
  return { ...language, name: `${seed.label} (${detail})` };
};
