import type { AccessMode } from "../domain/access-mode.ts";
import type { AppMessages } from "../messages.ts";

/** What the demo window shows now. Only the manual mode has a popup. */
export type DemoState = "open" | "popup" | "rest";

type DoneText = {
  readonly heading: string;
  readonly lead: Readonly<Record<DemoState, string>>;
  readonly modeName: string;
};

export const doneText = (m: AppMessages): Readonly<Record<AccessMode, DoneText>> => ({
  offer: {
    heading: m.offerHeading,
    modeName: m.prompt,
    lead: { rest: m.pressButton, popup: m.pressButton, open: m.opened },
  },
  manual: {
    heading: m.manualHeading,
    modeName: m.manual,
    lead: {
      rest: m.tryIcon,
      popup: m.nowAllow,
      open: m.opened,
    },
  },
  auto: {
    heading: m.autoHeading,
    modeName: m.automatic,
    lead: {
      rest: m.previous,
      popup: "",
      open: m.automaticLead,
    },
  },
});
