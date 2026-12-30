import { browser } from "@wxt-dev/browser";
import { useEffect, useState } from "react";

import { Button } from "@better-judge/ui";

import type { FoundPage } from "./active-contest.ts";

import { appSearch } from "../domain/app-address.ts";
import { diagnostic } from "../domain/diagnostic.ts";
import { hostPattern, judgeHost } from "../domain/judge-address.ts";
import { AccessButton } from "../permissions/access-button.tsx";
import { useBrowserOperation } from "../permissions/browser-operations.tsx";
import { useHostAccess } from "../permissions/use-host-access.ts";
import { readIntents } from "../storage/connection-intent.ts";
import { AutoOpenToggle } from "./auto-open-toggle.tsx";
import { CheckFailure, Checking } from "./checking.tsx";
import { Message } from "./message.tsx";
import { askToReplaceTab, finishConnection, returnToSite } from "./open-pages.ts";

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
  const [isDenied, setIsDenied] = useState<boolean | string>();
  useEffect(() => {
    const check = async (): Promise<void> => {
      const host = judgeHost(page.address.instance);
      let operation = `storage.session.get (${host})`;
      try {
        const { waiting } = await readIntents(browser);
        const denied = waiting.filter(
          (item) =>
            item.tabId === page.tabId &&
            item.token === page.token &&
            appSearch(item.address) === appSearch(page.address),
        );
        operation = `storage.session.remove (${host})`;
        await Promise.all(
          denied.map(async ({ key }) => {
            await browser.storage.session.remove(key);
          }),
        );
        setIsDenied(denied.length > 0);
      } catch (error) {
        setIsDenied(diagnostic(operation, error));
      }
    };
    void check();
  }, [page]);
  return [isDenied, setIsDenied] as const;
};

const ConnectSite = ({ page, retry }: { readonly page: FoundPage; readonly retry: () => void }) => {
  const { address } = page;
  const [isDenied, setIsDenied] = useRefusal(page);
  if (isDenied === undefined) {
    return <Checking />;
  }
  if (typeof isDenied === "string") {
    return <CheckFailure reason={isDenied} retry={retry} title="Не удалось проверить доступ" />;
  }
  const host = new URL(hostPattern(address.instance)).origin;
  return (
    <>
      {isDenied ? (
        <Message title="Доступ не выдан">
          <span role="status">Без доступа к {host} контест не откроется</span>
        </Message>
      ) : (
        <Message title={contestTitle(page)}>
          Разреши доступ к {host}, чтобы открыть контест. После первого входа контесты этого сайта
          будут открываться в Better Judge сами. Выключить это можно в любой момент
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

export const ContestFound = ({
  page,
  retry,
}: {
  readonly page: FoundPage;
  readonly retry: () => void;
}) => {
  const { address, name, isReplaced } = page;
  const run = useBrowserOperation();
  const access = useHostAccess(address.instance);
  if (access === "checking") {
    return <Checking />;
  }
  if (typeof access === "object") {
    return (
      <CheckFailure
        reason={access.failed}
        retry={retry}
        title={`Не удалось проверить доступ к ${judgeHost(address.instance)}`}
      />
    );
  }
  if (access === "denied") {
    return <ConnectSite page={page} retry={retry} />;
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
          if (isReplaced) {
            await run("return-to-site", returnToSite(page));
          } else {
            await run("open-app", askToReplaceTab(page));
          }
        }}
        variant={isReplaced ? "secondary" : "primary"}
      >
        {isReplaced ? "Вернуться на оригинальный eJudge" : "Открыть в Better Judge"}
      </Button>
      <AutoOpenToggle pattern={hostPattern(address.instance)} />
    </>
  );
};
