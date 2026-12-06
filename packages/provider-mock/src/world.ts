import { type Language, languageId, problemId, type ProblemSummary } from "@better-judge/contract";

import type { Tweaks } from "./tweaks.ts";

import { genericProblem, mainProblems, type MockProblem } from "./contest-problems.ts";
import { type SeedRun, seedRuns } from "./seed-runs.ts";

export type MockContest = {
  readonly id: string;
  readonly title: string;
  readonly endsAt: number;
  readonly problems: readonly MockProblem[];
  readonly allProblemNos?: readonly number[];
  readonly unavailable?: boolean;
  readonly runs?: readonly SeedRun[];
};

export type MockWorld = {
  /** Dates in this fixture are rebased from referenceTime to the clock when the provider is created. */
  readonly referenceTime: number;
  readonly contests: readonly MockContest[];
  readonly languages: readonly Language[];
  readonly displayName: string;
};

const LANGUAGES: readonly Language[] = [
  {
    id: languageId("c"),
    shortName: "c",
    name: "C99",
    sourceExtension: ".c",
    toolchain: { family: "c", kind: "gcc", version: "4.4.3" },
  },
  {
    id: languageId("cpp"),
    shortName: "cpp",
    name: "C++03",
    sourceExtension: ".cpp",
    toolchain: { family: "cpp", kind: "gcc", version: "4.4.3" },
  },
  {
    id: languageId("py"),
    shortName: "py",
    name: "Python 3.12",
    sourceExtension: ".py",
    toolchain: { family: "python", kind: "python", version: "3.12" },
  },
];

const at = (date: string): number => Date.parse(`${date}T10:00:00+03:00`);

const CONTESTS: readonly MockContest[] = [
  {
    id: "2401",
    title: "Циклы и битовые операции",
    endsAt: at("2026-12-12"),
    problems: mainProblems,
    allProblemNos: Array.from({ length: 22 }, (_, index) => index + 1),
  },
  {
    id: "2402",
    title: "Массивы и указатели",
    endsAt: at("2026-12-26"),
    problems: [
      "Разворот массива",
      "Циклический сдвиг",
      "Слияние отсортированных",
      "Поиск пика",
      "Сумма на отрезке",
      "Указатель на минимум",
      "Матрица по спирали",
    ].map((title, index) => genericProblem(title, index)),
  },
  {
    id: "2403",
    title: "Строки и динамическая память",
    endsAt: at("2027-01-16"),
    problems: [
      "Длина строки",
      "Палиндром",
      "Слова в строке",
      "Лишние пробелы",
      "Динамический стек",
      "Конкатенация",
    ].map((title, index) => genericProblem(title, index)),
  },
  {
    id: "2404",
    title: "Рекурсия и графы",
    endsAt: at("2027-01-23"),
    problems: [
      "Факториал",
      "Ханойские башни",
      "Поиск в глубину",
      "Поиск в ширину",
      "Компоненты связности",
      "Кратчайший путь",
      "Цикл в графе",
      "Топологическая сортировка",
      "Двудольность",
    ].map((title, index) => genericProblem(title, index)),
  },
  {
    id: "2405",
    title: "Тестовый контест (экран ошибки)",
    endsAt: at("2027-01-30"),
    problems: [genericProblem("Краш-тест", 0)],
    unavailable: true,
  },
  {
    id: "2400",
    title: "Ввод, вывод и ветвления",
    endsAt: at("2026-11-21"),
    problems: [
      "Сумма двух чисел",
      "Максимум из трёх",
      "Високосный год",
      "Квадратное уравнение",
      "Шахматная клетка",
      "Время суток",
      "Треугольник",
    ].map((title, index) => genericProblem(title, index)),
  },
  {
    id: "2399",
    title: "Типы и выражения",
    endsAt: at("2026-11-07"),
    problems: [
      "Размеры типов",
      "Целочисленное деление",
      "Среднее арифметическое",
      "Приведение типов",
      "Округление",
    ].map((title, index) => genericProblem(title, index)),
  },
  {
    id: "2398",
    title: "Первая программа",
    endsAt: at("2026-10-24"),
    problems: ["Hello, world", "Эхо", "A + B"].map((title, index) => genericProblem(title, index)),
  },
];

export const createMockWorld = (): MockWorld => ({
  referenceTime: Date.parse("2026-12-01T12:00:00+03:00"),
  languages: LANGUAGES,
  displayName: "Петров И.А.",
  contests: CONTESTS.map((contest) => ({ ...contest, runs: seedRuns(contest.id) })),
});

const letters = (no: number): string => {
  const offset = (no - 1) % 26;
  const prefix = Math.floor((no - 1) / 26);
  return (prefix > 0 ? letters(prefix) : "") + String.fromCodePoint(65 + offset);
};

export const summarizeProblem = (
  no: number,
  title: string | undefined,
  numbering: Tweaks["numbering"],
): ProblemSummary => ({
  id: problemId(String(no)),
  shortName: numbering === "digits" ? String(no) : letters(no),
  ...(title !== undefined && { title }),
});
