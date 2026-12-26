import { browser } from "@wxt-dev/browser";
import { useEffect, useState } from "react";

import { Button, ErrorPanel } from "@better-judge/ui";

import type { FoundPage } from "./active-contest.ts";

import {readIntents} from "../storage/connection-intent.ts";
import { judgeHost } from "../domain/judge-address.ts";
import { AccessButton } from "../permissions/access-button.tsx";
import { useHostAccess } from "../permissions/use-host-access.ts";
import { Message } from "./message.tsx";
import { finishConnection, openApp } from "./open-pages.ts";



const contestTitle = ({ address, name }: FoundPage): string => {
  if (name !== "") {
    return name;
  }
  return address.contestId === undefined ? "Контест eJudge" : `Контест ${address.contestId}`;
};

/**
Chrome closes the popup over its prompt, so a refusal is seen only next time: the contest is still
waiting for access that nobody gave.
*/
const useRefusal = (page: FoundPage) => {
  const [isDenied, setIsDenied] = useState<boolean>();
  useEffect(() => {
    const check = async (): Promise<void> => {
      const waiting = await readIntents(browser);
      setIsDenied(waiting.some(item=>item.tabId===page.tabId && item.address.instance.origin===page.address.instance.origin));
    };
    void check();
  }, [page]);
  return [isDenied, setIsDenied] as const;
};

const ConnectSite = ({ page }: { readonly page: FoundPage }) => {
  const { address } = page;
  const [isDenied, setIsDenied] = useRefusal(page);
  if (isDenied === undefined) {
    return null;
  }
  const host = judgeHost(address.instance);
  return (
    <>
      {isDenied ? (
        <Message title="Доступ не выдан">Без доступа к {host} контест не откроется</Message>
      ) : (
        <Message title={contestTitle(page)}>
          Чтобы открыть контест, разреши расширению доступ к {host}
        </Message>
      )}
      <AccessButton
        className="w-full"
        instance={address.instance}
        onDecision={async (decision) => {
          setIsDenied((await finishConnection(page, decision)) === "denied");
        }}
      >
        {isDenied ? "Попробовать снова" : "Разрешить и открыть"}
      </AccessButton>
    </>
  );
};

export const ContestFound = ({ page }: { readonly page: FoundPage }) => {
  const { address, name } = page;
  const access = useHostAccess(address.instance);
  if (access === "checking") {
    return null;
  }
  if(typeof access === "object") return <ErrorPanel compact summary={access.failed} title={`Не удалось проверить доступ к ${judgeHost(address.instance)}`} />;
  if (access === "denied") {
    return <ConnectSite page={page} />;
  }
  const host = judgeHost(address.instance);
  return (
    <>
      <Message title={contestTitle(page)}>
        {name === "" || address.contestId === undefined
          ? host
          : `Контест ${address.contestId} на ${host}`}
      </Message>
      <Button
        className="w-full"
        onClick={async () => {
          await openApp(address);
        }}
        variant="primary"
      >
        Открыть в Better Judge
      </Button>
    </>
  );
};
