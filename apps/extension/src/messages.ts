import { useMessages } from "@better-judge/ui";

import { en } from "./messages-en.ts";
import { type AppMessages, ru } from "./messages-ru.ts";

export { type AppMessages, ru } from "./messages-ru.ts";
export const useAppMessages = (): AppMessages => (useMessages().locale === "en" ? en : ru);
