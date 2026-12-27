import { type SyntheticEvent, useId, useState } from "react";

import { isInsecureUrl } from "@better-judge/transport-ext";
import { Button, Field, TextInput } from "@better-judge/ui";

import {
  type AddressProblem,
  CONTEST_SOLUTIONS,
  type JudgeAddress,
  parseParticipantPage,
} from "../domain/judge-address.ts";
import { useBrowserOperation } from "../permissions/browser-operations.tsx";
import { HttpsRequired } from "../permissions/https-required.tsx";
import { Message } from "./message.tsx";
import { openPage } from "./open-pages.ts";

const problems: Record<AddressProblem, string> = {
  path: "В адресе должно быть new-client. Скопируй его со страницы входа в контест",
  scheme: "Укажи адрес страницы eJudge с https://",
  contest: "Проверь номер контеста в адресе. Нужен один целый номер от 1 до 999999999",
};

/** The page is not eJudge: only the address of one can help. Access is offered on that page. */
export const UnknownPage = () => {
  const [address, setAddress] = useState("");
  const run = useBrowserOperation();
  const [problem, setProblem] = useState<AddressProblem>();
  const [blocked, setBlocked] = useState<JudgeAddress>();
  const hasError = problem !== undefined;
  const id = useId();
  if (blocked !== undefined) {
    return <HttpsRequired address={blocked} originalPath={blocked.instance.entryPath} />;
  }
  const errorId = `${id}-error`;
  const handleSubmit = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const page = parseParticipantPage(address);
    if ("problem" in page) {
      setProblem(page.problem);
      return;
    }
    if (isInsecureUrl(new URL(page.url))) {
      setBlocked(page.address);
      return;
    }
    await run("tabs.create", openPage(page.url));
  };
  return (
    <>
      <Message title="Страница не похожа на eJudge">
        Открой свой контест и там снова нажми на значок Better Judge
      </Message>
      <form className="gap-3 flex flex-col" onSubmit={handleSubmit}>
        <Field
          errorId={errorId}
          hint="Например, judge.example/cgi-bin/new-client?contest_id=1"
          id={id}
          label="Адрес страницы участника"
          {...(hasError && {
            error: problems[problem],
          })}
        >
          <TextInput
            aria-describedby={hasError ? errorId : undefined}
            autoCapitalize="off"
            autoComplete="off"
            className="text-subhead!"
            id={id}
            inputMode="url"
            invalid={hasError}
            onChange={(event) => {
              setAddress(event.target.value);
              setProblem(undefined);
            }}
            spellCheck={false}
            value={address}
          />
        </Field>
        <Button className="w-full" disabled={address.trim() === ""} type="submit" variant="primary">
          Открыть страницу
        </Button>
      </form>
    </>
  );
};

export const LoadingPage = () => (
  <>
    <Message title="Страница ещё загружается">
      Дождись загрузки и нажми на значок Better Judge ещё раз
    </Message>
    <Button
      className="w-full"
      onClick={() => {
        close();
      }}
      variant="primary"
    >
      Понятно
    </Button>
  </>
);

const PageButton = ({ url, label }: { readonly url: string; readonly label: string }) => {
  const run = useBrowserOperation();
  return (
    <Button
      className="w-full"
      onClick={async () => {
        await run("tabs.create", openPage(url));
      }}
      variant="primary"
    >
      {label}
    </Button>
  );
};

export const SystemPage = () => (
  <>
    <Message title="Здесь нет контеста">
      Открой страницу контеста на сайте eJudge и нажми на значок ещё раз
    </Message>
    <PageButton label="Открыть contest.solutions" url={CONTEST_SOLUTIONS.origin} />
  </>
);

export const JuryPage = ({ url }: { readonly url: string }) => {
  const page = parseParticipantPage(url);
  if ("problem" in page) {
    return <UnknownPage />;
  }
  if (isInsecureUrl(new URL(url))) {
    return <HttpsRequired address={page.address} originalPath={page.address.instance.entryPath} />;
  }
  return (
    <>
      <Message title="Это страница жюри">
        Better Judge открывает контесты только для участников
      </Message>
      <PageButton label="Открыть страницу участника" url={url} />
    </>
  );
};
