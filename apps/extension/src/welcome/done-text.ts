import type { AccessMode } from "../domain/access-mode.ts";

/** What the demo window shows now. Only the manual mode has a popup. */
export type DemoState = "open" | "popup" | "rest";

type DoneText = {
  readonly heading: string;
  readonly lead: Readonly<Record<DemoState, string>>;
  readonly modeName: string;
};

const OPENED = "Вот так. Можно вернуться обратно в любой момент";
const PRESS_BUTTON = "Нажми на неё — и увидишь новый интерфейс.";

export const DONE_TEXT: Readonly<Record<AccessMode, DoneText>> = {
  offer: {
    heading: "Открой eJudge — там будет эта кнопка",
    modeName: "Предлагать",
    lead: { rest: PRESS_BUTTON, popup: PRESS_BUTTON, open: OPENED },
  },
  manual: {
    heading: "Открой eJudge и нажми на значок расширения",
    modeName: "Вручную",
    lead: {
      rest: "Попробуй: значок справа вверху.",
      popup: "Теперь «Разрешить и открыть».",
      open: OPENED,
    },
  },
  auto: {
    heading: "Готово. Открывай eJudge как обычно",
    modeName: "Открывать",
    lead: {
      rest: "Так было раньше.",
      popup: "",
      open: "Теперь любой eJudge будет сразу в новом интерфейсе",
    },
  },
};
