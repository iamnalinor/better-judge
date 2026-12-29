import { type Context, createContext, useContext } from "react";

import { type Messages, ru } from "./ru.ts";

export const MessagesContext: Context<Messages> = createContext<Messages>(ru);
export const useMessages = (): Messages => useContext(MessagesContext);

export { type Messages, ru } from "./ru.ts";
