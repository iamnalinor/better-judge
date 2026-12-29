import { type SyntheticEvent, useId, useState } from "react";

import { isInsecureUrl } from "@better-judge/transport-ext";
import { Button, Field, TextInput } from "@better-judge/ui";

import {
  type AddressProblem,
  CONTEST_SOLUTIONS,
  parseParticipantPage,
  type ParticipantPage,
} from "../domain/judge-address.ts";
import { type AppMessages, useAppMessages } from "../messages.ts";
import { useBrowserOperation } from "../permissions/browser-operations.tsx";
import { HttpsRequired } from "../permissions/https-required.tsx";
import { Message } from "./message.tsx";
import { openPage } from "./open-pages.ts";

const urlProblems = (m: AppMessages): Record<AddressProblem, string> => ({
  path: m.missingClient,
  scheme: m.enterHttps,
  contest: m.checkContestId,
});

/** The page is not eJudge: only the address of one can help. Access is offered on that page. */
export const UnknownPage = ({ initialAddress = "" }: { readonly initialAddress?: string }) => {
  const m = useAppMessages();
  const [address, setAddress] = useState(initialAddress);
  const run = useBrowserOperation();
  const [failure, setFailure] = useState<ReturnType<typeof parseParticipantPage>>();
  const id = useId();
  if (failure !== undefined && "address" in failure) {
    const blocked = failure.address;
    return <HttpsRequired address={blocked} originalPath={blocked.instance.entryPath} />;
  }
  const problem = failure?.problem;
  const hasError = problem !== undefined;
  const errorId = `${id}-error`;
  const handleSubmit = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const page = parseParticipantPage(address);
    if ("problem" in page || isInsecureUrl(new URL(page.url))) {
      setFailure(page);
      return;
    }
    await run(`tabs.create (${new URL(page.url).host})`, openPage(page.url));
  };
  return (
    <>
      <Message title={m.notJudge}>{m.tryAtContest}</Message>
      <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
        <Field
          errorId={errorId}
          hint={m.exampleUrl}
          id={id}
          label={m.participantUrl}
          {...(hasError && {
            error: urlProblems(m)[problem],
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
              setFailure(undefined);
            }}
            spellCheck={false}
            value={address}
          />
        </Field>
        <Button className="w-full" disabled={address.trim() === ""} type="submit" variant="primary">
          {m.openPage}
        </Button>
      </form>
    </>
  );
};

export const LoadingPage = () => {
  const m = useAppMessages();
  return (
    <>
      <Message title={m.stillLoading}>{m.waitForPage}</Message>
      <Button
        className="w-full"
        onClick={() => {
          close();
        }}
        variant="primary"
      >
        {m.gotIt}
      </Button>
    </>
  );
};

const PageButton = ({ url, label }: { readonly url: string; readonly label: string }) => {
  const run = useBrowserOperation();
  return (
    <Button
      className="w-full"
      onClick={async () => {
        await run(`tabs.create (${new URL(url).host})`, openPage(url));
      }}
      variant="primary"
    >
      {label}
    </Button>
  );
};

export const SystemPage = () => {
  const m = useAppMessages();
  return (
    <>
      <Message title={m.noContest}>{m.openContestPage}</Message>
      <PageButton label={m.openSolutions} url={CONTEST_SOLUTIONS.origin} />
    </>
  );
};

export const JuryPage = ({ url, address }: ParticipantPage) => {
  const m = useAppMessages();
  if (isInsecureUrl(new URL(url))) {
    return <HttpsRequired address={address} originalPath={address.instance.entryPath} />;
  }
  return (
    <>
      <Message title={m.juryPage}>{m.participantsOnly}</Message>
      <PageButton label={m.openParticipant} url={url} />
    </>
  );
};
