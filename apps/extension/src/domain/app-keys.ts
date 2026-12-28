/** Keeps what the app saves apart from the settings of the extension in the same storage. */
export const APP_PREFIX = "app:";
export const ACCOUNT_KEY_PREFIX = "bj:account:";
export const accountStorageKey = (instance: {
  readonly origin: string;
  readonly entryPath: string;
}): string => `${ACCOUNT_KEY_PREFIX}${JSON.stringify([instance.origin, instance.entryPath])}`;
export { THEME_STORAGE_KEY as THEME_KEY } from "@better-judge/app-shell";
