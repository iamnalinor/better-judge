import { resolveToast, type ToastStore } from "../../src/app/toast-store.ts";
import { ru } from "../../src/i18n/messages.ts";

export const renderedToasts = (store: ToastStore) =>
  store.getSnapshot().map((item) => resolveToast(item, ru));
