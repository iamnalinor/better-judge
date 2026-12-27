import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { buffer } from "node:stream/consumers";

import { alice } from "../ejudge/stand-manifest";
import { full } from "../live/participant";
import { forward, listen } from "./proxy";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MSK = 3 * HOUR;
const MONTHS =
  "января февраля марта апреля мая июня июля августа сентября октября ноября декабря".split(" ");

export type CoursePage = {
  /** Time to the deadline in milliseconds, negative once it has passed. */
  readonly untilDeadline?: number;
  readonly isDown?: boolean;
  readonly skipFirst?: boolean;
  /** Name of the homework in the list of contests. */
  readonly title?: string;
  /** Adds a student to the group. */
  readonly newcomer?: string;
};

/** Every state of the deadline in the header. */
export const DEADLINES = {
  "more-than-a-day": { untilDeadline: 5 * DAY },
  "less-than-a-day": { untilDeadline: 7 * HOUR },
  "penalty-075": { untilDeadline: -2 * DAY },
  "penalty-075-last-day": { untilDeadline: -6 * DAY - 9 * HOUR },
  "penalty-05": { untilDeadline: -8 * DAY },
  "no-deadline": {},
  "course-pages-down": { isDown: true },
} as const satisfies Record<string, CoursePage>;

export const DEADLINE_STATES = Object.keys(DEADLINES) as (keyof typeof DEADLINES)[];

/** What the header says in each state, or nothing at all. */
export const LABELS: Record<keyof typeof DEADLINES, RegExp | undefined> = {
  "more-than-a-day": /^До \d+ \p{L}+, \d\d:\d\d$/u,
  "less-than-a-day": /^Осталось \d:\d\d:\d\d$/u,
  "penalty-075": /^До \d+ \p{L}+, \d\d:\d\d со штрафом ×0,75$/u,
  "penalty-075-last-day": /^Осталось \d+:\d\d:\d\d для загрузки со штрафом ×0,75$/u,
  "penalty-05": /^Загрузка со штрафом ×0,5$/u,
  "no-deadline": undefined,
  "course-pages-down": undefined,
};

/** A synthetic student: the stand knows this login as `bj-alice`. */
export const student = { ...alice, login: "hse26101991", name: "Тестов Альфа Бета" };
const TASKS = ["02-7", "02-8", "02-11", "02-12"];

const moscowTime = (at: number): string => {
  const date = new Date(at + MSK);
  const time = date.toISOString().slice(11, 16);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()] ?? ""} ${date.getUTCFullYear()} ${time} MSK`;
};

const row = (name: string, marks: readonly (string | undefined)[], first = "7"): string => {
  const cells = [first, "11"].map((task, index) => {
    const mark = marks[index];
    const icon = mark === undefined ? "" : `<abbr><img src="/img/${mark}.svg"></abbr>`;
    return `<td>${task}</td><td class="dot">${icon}</td>`;
  });
  return `<tr><td class="student">${name}</td>${cells.join("")}</tr>`;
};

const groupPage = ({ untilDeadline }: CoursePage, rows: string): string => {
  const deadline =
    untilDeadline === undefined
      ? "Будет объявлен позже"
      : moscowTime(Math.ceil((Date.now() + untilDeadline) / 60_000) * 60_000);
  return `<a href="#hw1">ДЗ</a>
    <div class="tabcontent" id="block_hw1">
      <div class="main">
        <h1>Группа</h1>
        <a href="/cgi-bin/new-client?contest_id=${full.id}">Открыть</a>
        <h2>Крайний срок загрузки в систему</h2><p>${deadline}</p>
      </div>
      <div class="schedule"><table>${rows}</table></div>
    </div>`;
};

const coursePage = (url: string, state: CoursePage): string | undefined => {
  switch (url) {
    case "/hse/": {
      return `<a href="/cgi-bin/new-client?contest_id=${full.id}">${state.title ?? "ДЗ 2. Массивы и строки"}</a>`;
    }
    case "/hse/2610/": {
      return groupPage(
        state,
        row("Тестов А. Б.", ["ok"], state.skipFirst === true ? "8" : "7") +
          row("Примеров Х. Я.", ["ac", "rj"]) +
          row("Образцова В. Г.", ["ok", "ok"]) +
          (state.newcomer === undefined ? "" : row(state.newcomer, [])),
      );
    }
    case "/hse/261/": {
      return groupPage(state, row("Чужой Д. Е.", ["ok"]));
    }
    default: {
      return undefined;
    }
  }
};

/** The adapter of the course site takes this origin in the test build, see `manifest.ts`. */
const PORT = 8090;

/** Gives the stand the numbered tasks and the student that the course pages expect. */
const asCourse = (text: string): string => {
  const tasks = new Map(
    full.problems.map(({ shortName }, i) => [shortName, TASKS[i] ?? shortName]),
  );
  return (
    text
      // eJudge prints the name of the participant in the title of its pages.
      .replaceAll("bj-alice [", () => `${student.name} [`)
      .replaceAll(/"user_name"\s*:\s*"bj-alice"\s*,/gu, "")
      .replaceAll(
        /"user_login"\s*:\s*"bj-alice"/gu,
        () => `"user_name": "${student.name}", "user_login": "${student.login}"`,
      )
      .replaceAll(
        /"short_name"\s*:\s*"([A-Z])"/gu,
        (_match, name: string) => `"short_name": "${tasks.get(name) ?? name}"`,
      )
  );
};

/**
Serves synthetic course pages in the format of the real ones in front of a stand. `show` changes the
deadline or turns the pages off while the server runs, `reads` counts the requests for them.
*/
export const startCourseSite = async (judge: string, initial: CoursePage) => {
  let state = initial;
  let reads = 0;
  const answer = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = req.url ?? "/";
    if (url.startsWith("/hse/")) {
      reads += 1;
      const page = state.isDown === true ? undefined : coursePage(url, state);
      const status = state.isDown === true ? 503 : 404;
      res
        .writeHead(page === undefined ? status : 200, {
          "content-type": "text/html; charset=utf-8",
        })
        .end(page ?? "");
      return;
    }
    const body = (await buffer(req)).toString("latin1").replace(student.login, () => alice.login);
    const { "accept-encoding": _encoding, "content-length": _length, ...headers } = req.headers;
    const reply = await forward(
      judge,
      { method: req.method, url, headers },
      Buffer.from(body, "latin1"),
    );
    const { "content-length": _size, ...replyHeaders } = reply.headers;
    const isText = /json|html/u.test(reply.headers["content-type"] ?? "");
    res
      .writeHead(reply.status, replyHeaders)
      .end(isText ? asCourse(reply.body.toString("utf8")) : reply.body);
  };
  const server = createServer((req, res) => {
    const answerOrDrop = async (): Promise<void> => {
      try {
        await answer(req, res);
      } catch {
        req.socket.destroy();
      }
    };
    void answerOrDrop();
  });
  return {
    ...(await listen(server, PORT)),
    reads: () => reads,
    show: (next: CoursePage) => {
      state = next;
    },
  };
};
