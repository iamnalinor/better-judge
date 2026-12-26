import type { ReactNode } from "react";

import { BrandMark, BrandWordmark, ERROR_PAGE_LAYOUT, ErrorPanel } from "@better-judge/ui";

import type { ParsedAppAddress } from "../domain/app-address.ts";

import { type JudgeAddress, judgeHost } from "../domain/judge-address.ts";
import { AccessButton } from "../permissions/access-button.tsx";
import { useHostAccess } from "../permissions/use-host-access.ts";
import { JudgeScreens } from "./judge-screens.tsx";

const Notice = ({ children }: { readonly children: ReactNode }) => (
  <div className="flex min-h-dvh flex-col bg-paper text-ink">
    <header className="flex items-center gap-2 px-4 py-3 text-[18px] leading-none font-bold tracking-[-0.01em] sm:px-6">
      <BrandMark />
      <span>
        <BrandWordmark />
      </span>
    </header>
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
  return (
    <Notice>
      <ErrorPanel
        actions={<AccessButton instance={address.instance}>Разрешить доступ</AccessButton>}
        description="Без разрешения расширение не может обращаться к серверу."
        title={`Нет доступа к ${host}`}
      />
    </Notice>
  );
};

export const AppRoot = ({ parsed }: { readonly parsed: ParsedAppAddress }) =>
  parsed.kind === "ok" ? (
    <ConnectedJudge address={parsed.address} />
  ) : (
    <Notice>
      <ErrorPanel
        description="Открой контест на сайте eJudge и нажми на значок расширения."
        title={parsed.parameter === "server" ? "Неверный адрес сервера" : "Неверный номер контеста"}
      />
    </Notice>
  );
