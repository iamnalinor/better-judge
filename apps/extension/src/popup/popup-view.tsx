import { browser } from "@wxt-dev/browser";
import { type ReactNode, useEffect, useState } from "react";

import { isInsecureUrl } from "@better-judge/transport-ext";
import { BrandMark, BrandWordmark, Button } from "@better-judge/ui";

import type { ExtensionMessage } from "../domain/messages.ts";
import type { AccessDecision } from "../permissions/request-access.ts";

import { clearIntent, saveIntent } from "../background/connection-intent.ts";
import { appSearch } from "../domain/app-address.ts";
import { CONTEST_SOLUTIONS, type JudgeAddress, judgeHost } from "../domain/judge-address.ts";
import { AccessButton } from "../permissions/access-button.tsx";
import { HttpsRequired } from "../permissions/https-required.tsx";
import { useHostAccess } from "../permissions/use-host-access.ts";
import { findActiveContest } from "./active-contest.ts";

const send = async (message: ExtensionMessage): Promise<void> => {
  await browser.runtime.sendMessage(message);
};

const openApp = async (address: JudgeAddress): Promise<void> => {
  await send({ type: "open-app", search: appSearch(address) });
  window.close();
};

/** The prompt can close the popup at any moment, so the background opens the contest. */
const finishConnection = async (
  address: JudgeAddress,
  decision: Promise<AccessDecision>,
): Promise<void> => {
  const saved = saveIntent(browser, address);
  const [answer] = await Promise.all([decision, saved]);
  if (answer === "granted") {
    await send({ type: "finish-connection" });
    window.close();
  } else {
    await clearIntent(browser);
  }
};

const Message = ({ children, title }: { readonly children: ReactNode; readonly title: string }) => (
  <div>
    <h1 className="m-0 text-subhead font-semibold text-ink">{title}</h1>
    <p className="m-0 mt-1 text-footnote text-muted">{children}</p>
  </div>
);

const OpenButton = ({
  address,
  children,
}: {
  readonly address: JudgeAddress;
  readonly children: ReactNode;
}) => (
  <Button
    className="w-full"
    onClick={async () => {
      await openApp(address);
    }}
    variant="primary"
  >
    {children}
  </Button>
);

const FoundContest = ({ address }: { readonly address: JudgeAddress }) => {
  const access = useHostAccess(address.instance);
  if (access === "checking") {
    return null;
  }
  const host = judgeHost(address.instance);
  const title = address.contestId === undefined ? "eJudge" : `Контест ${address.contestId}`;
  return access === "granted" ? (
    <>
      <Message title={title}>{host}</Message>
      <OpenButton address={address}>Открыть в Better Judge</OpenButton>
    </>
  ) : (
    <>
      <Message title={title}>Чтобы открыть контест, разреши расширению доступ к {host}</Message>
      <AccessButton
        className="w-full"
        instance={address.instance}
        onDecision={async (decision) => {
          await finishConnection(address, decision);
        }}
      >
        Разрешить и открыть
      </AccessButton>
    </>
  );
};

const NoContest = () => (
  <>
    <Message title="Контест не найден">Открой страницу контеста на сайте eJudge</Message>
    <OpenButton address={{ instance: CONTEST_SOLUTIONS }}>Открыть contest.solutions</OpenButton>
  </>
);

export const PopupView = () => {
  const [found, setFound] = useState<"searching" | JudgeAddress | undefined>("searching");
  useEffect(() => {
    const search = async (): Promise<void> => {
      setFound(await findActiveContest(browser));
    };
    void search();
  }, []);
  return (
    <main className="flex min-h-40 w-80 flex-col gap-4 bg-paper p-4 text-ink">
      <span className="flex items-center gap-2 text-[16px] leading-none font-bold tracking-[-0.01em]">
        <BrandMark />
        <span>
          <BrandWordmark />
        </span>
      </span>
      {found === undefined && <NoContest />}
      {typeof found === "object" &&
        (isInsecureUrl(new URL(found.instance.origin)) ? (
          <HttpsRequired address={found} target="_blank" />
        ) : (
          <FoundContest address={found} />
        ))}
    </main>
  );
};
