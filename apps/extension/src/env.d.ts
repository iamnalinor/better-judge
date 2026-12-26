/// <reference types="vite/client" />
declare module "*.css";

// Set by WXT for the browser being built.
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- Only an interface merges with the one from Vite.
interface ImportMetaEnv {
  readonly CHROME: boolean;
}
