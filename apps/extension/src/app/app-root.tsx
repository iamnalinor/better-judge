import type { ReactNode } from "react";

import type { Credentials } from "@better-judge/contract";

import { isInsecureUrl } from "@better-judge/transport-ext";
import { ERROR_PAGE_LAYOUT, ErrorPanel } from "@better-judge/ui";

import type { ParsedAppAddress } from "../domain/app-address.ts";
import type { SiteParticipant } from "../domain/filled-login.ts";

import { type JudgeAddress, judgeHost } from "../domain/judge-address.ts";
import { HttpsRequired } from "../permissions/https-required.tsx";
import { useHostAccess } from "../permissions/use-host-access.ts";
import { isEmbedded } from "./embedding.ts";
import { JudgeScreens } from "./judge-screens.tsx";

const Notice = ({ children }: { readonly children: ReactNode }) => (
  <div className="flex min-h-dvh flex-col bg-paper text-ink">
    <main className={ERROR_PAGE_LAYOUT}>{children}</main>
  </div>
);

const ConnectedJudge = ({ address }: { readonly address: JudgeAddress }) => {
  const access = useHostAccess(address.instance);
  if (access === "granted") {
    return <JudgeScreens address={address} />;
  }
  if (access === "checking") {
    return null;
  }
  const host = judgeHost(address.instance);
  if (typeof access === "object") {
    return (
      <Notice>
        <ErrorPanel summary={access.failed} title={`Не удалось проверить доступ к ${host}`} />
      </Notice>
    );
  }
  return (
    <Notice>
      <ErrorPanel
        description="Открой контест на сайте eJudge и нажми на значок расширения."
        title={`Нет доступа к ${host}`}
      />
    </Notice>
  );
};

/** The page around the frame is not trusted, so there is nothing to press here. */
export const ForeignPage = () => (
  <Notice>
    <ErrorPanel
      description="Открой страницу контеста и нажми на значок расширения."
      title="Better Judge здесь не открывается"
    />
  </Notice>
);

const noLogin = () => undefined;

export const AppRoot = ({
  parsed,
  siteParticipant,
  takeLogin = noLogin,
}: {
  readonly parsed: ParsedAppAddress;
  readonly siteParticipant?: SiteParticipant;
  readonly takeLogin?: () => Credentials | undefined;
}) => {
  if (parsed.kind === "ok") {
    if (isInsecureUrl(new URL(parsed.address.instance.origin))) {
      return (
        <Notice>
          <HttpsRequired address={parsed.address} />
        </Notice>
      );
    }
    return isEmbedded ? (
      <JudgeScreens
        address={parsed.address}
        takeLogin={takeLogin}
        {...(siteParticipant !== undefined && { siteParticipant })}
      />
    ) : (
      <ConnectedJudge address={parsed.address} />
    );
  }
  return (
    <Notice>
      <ErrorPanel
        description="Открой контест на сайте eJudge и нажми на значок расширения."
        title={parsed.parameter === "server" ? "Неверный адрес сервера" : "Неверный номер контеста"}
      />
    </Notice>
  );
};
