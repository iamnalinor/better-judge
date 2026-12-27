import { browser } from "@wxt-dev/browser";
import { type ReactNode, useEffect, useState } from "react";

import { isInsecureUrl, safeDiagnostic } from "@better-judge/transport-ext";
import { BrandMark, BrandWordmark, Button, ErrorPanel } from "@better-judge/ui";

import type { ExtensionMessage } from "../domain/messages.ts";
import type { AccessDecision } from "../permissions/request-access.ts";

import { backgroundReply } from "../background-reply.ts";
import { appSearch } from "../domain/app-address.ts";
import { CONTEST_SOLUTIONS, type JudgeAddress, judgeHost } from "../domain/judge-address.ts";
import { AccessButton } from "../permissions/access-button.tsx";
import { HttpsRequired } from "../permissions/https-required.tsx";
import { useHostAccess } from "../permissions/use-host-access.ts";
import { type Intent, saveIntent } from "../storage/connection-intent.ts";
import { type ActiveContest, findActiveContest } from "./active-contest.ts";

const openApp = async (address: JudgeAddress): Promise<void> => {
  const message: ExtensionMessage = { type: "open-app", search: appSearch(address) };
  backgroundReply(await browser.runtime.sendMessage(message));
  window.close();
};

/** Start the write in the same click. The background observes both the write and the grant. */
const finishConnection = async (
  intent: Intent,
  decision: Promise<AccessDecision>,
): Promise<AccessDecision> => {
  const saved = saveIntent(browser, intent);
  const [answer, key] = await Promise.allSettled([decision, saved]);
  if (key.status === "rejected") {
    throw key.reason instanceof Error ? key.reason : new Error(safeDiagnostic(key.reason));
  }
  if (answer.status === "fulfilled" && answer.value === "granted") {
    window.close();
    return "granted";
  }
  await browser.storage.session.remove(key.value);
  if (answer.status === "rejected") {
    throw answer.reason instanceof Error ? answer.reason : new Error(safeDiagnostic(answer.reason));
  }
  return "denied";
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
}) => {
  const [failure, setFailure] = useState<string>();
  return (
    <>
      <Button
        className="w-full"
        onClick={async () => {
          try {
            await openApp(address);
          } catch (error) {
            setFailure(safeDiagnostic(error));
          }
        }}
        variant="primary"
      >
        {children}
      </Button>
      {failure !== undefined && (
        <ErrorPanel
          compact
          summary={failure}
          title={`Не удалось открыть ${judgeHost(address.instance)}`}
        />
      )}
    </>
  );
};

const FoundContest = ({ page }: { readonly page: Intent }) => {
  const { address } = page;
  const [isDenied, setIsDenied] = useState(false);
  const access = useHostAccess(address.instance);
  if (access === "checking") {
    return null;
  }
  const host = judgeHost(address.instance);
  if (typeof access === "object") {
    return (
      <ErrorPanel compact summary={access.failed} title={`Не удалось проверить доступ к ${host}`} />
    );
  }
  const title = address.contestId === undefined ? "eJudge" : `Контест ${address.contestId}`;
  return access === "granted" ? (
    <>
      <Message title={title}>{host}</Message>
      <OpenButton address={address}>Открыть в Better Judge</OpenButton>
    </>
  ) : (
    <>
      <Message title={isDenied ? "Доступ не выдан" : title}>
        Чтобы открыть контест, разреши расширению доступ к {host}
      </Message>
      <AccessButton
        className="w-full"
        instance={address.instance}
        onDecision={async (decision) => {
          setIsDenied((await finishConnection(page, decision)) === "denied");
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
  const [backgroundFailure, setBackgroundFailure] = useState<string>();
  const [found, setFound] = useState<
    "searching" | ActiveContest | undefined | { readonly failed: string }
  >("searching");
  useEffect(() => {
    const search = async (): Promise<void> => {
      try {
        setFound(await findActiveContest(browser));
      } catch (error) {
        setFound({ failed: safeDiagnostic(error) });
      }
    };
    const readFailure = async (): Promise<void> => {
      try {
        backgroundReply(await browser.runtime.sendMessage("take-background-error"));
      } catch (error) {
        setBackgroundFailure(safeDiagnostic(error));
      }
    };
    void readFailure();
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
      {backgroundFailure !== undefined && (
        <ErrorPanel compact summary={backgroundFailure} title="Ошибка расширения" />
      )}
      {found === undefined && <NoContest />}
      {typeof found === "object" && "failed" in found && (
        <ErrorPanel compact summary={found.failed} title="Не удалось проверить страницу" />
      )}
      {typeof found === "object" &&
        "address" in found &&
        (isInsecureUrl(new URL(found.address.instance.origin)) ? (
          <HttpsRequired address={found.address} originalPath={found.originalPath} />
        ) : (
          <FoundContest page={found} />
        ))}
    </main>
  );
};
