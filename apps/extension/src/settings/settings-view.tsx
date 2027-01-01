import { browser } from "@wxt-dev/browser";
import { type RefObject, useEffect, useId, useRef, useState } from "react";

import { LanguageSwitcher } from "@better-judge/app-shell";
import { Button, Empty } from "@better-judge/ui";

import { Brand } from "../brand.tsx";
import { siteName } from "../domain/sites.ts";
import { type AppMessages, useAppMessages } from "../messages.ts";
import { PageFooter } from "../page-footer.tsx";
import { BrowserOperations, useBrowserOperation } from "../permissions/browser-operations.tsx";
import { AccessModeSection } from "./access-mode-section.tsx";
import { SiteCheckbox } from "./site-checkbox.tsx";
import { defaultAccessModeState, type Site, useSettingsSnapshot } from "./use-sites.ts";

const SiteRow = ({
  onRevoke,
  site: { hasBanner, isAutoOpen, isBuiltIn, isCovered, pattern },
}: {
  readonly onRevoke: () => Promise<void>;
  readonly site: Site;
}) => {
  const m = useAppMessages();
  const [busy, setBusy] = useState(false);
  const name = siteName(pattern);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-rule px-4 py-3 first:border-t-0">
      <div className="min-w-0 flex-[1_1_220px]">
        <h3 className="m-0 text-subhead font-semibold wrap-anywhere text-ink">{name}</h3>
        {isBuiltIn && <p className="m-0 text-footnote text-muted">{m.included}</p>}
      </div>
      {!isBuiltIn && isCovered && <p className="m-0 text-footnote text-muted">{m.allSites}</p>}
      {!isBuiltIn && !isCovered && (
        <Button
          aria-label={m.revokeSite(name)}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await onRevoke();
            setBusy(false);
          }}
        >
          {m.revoke}
        </Button>
      )}
      <div className="flex w-full flex-wrap gap-x-5">
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-subhead text-ink">
          <SiteCheckbox
            isOn={isAutoOpen}
            label={m.autoOpenSite(name)}
            pattern={pattern}
            setting="auto-open"
          />
          {m.autoOpen}
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-subhead text-ink">
          <SiteCheckbox
            isOn={hasBanner}
            label={m.showOnSite(name)}
            pattern={pattern}
            setting="banner"
          />
          {m.showButton}
        </label>
      </div>
    </li>
  );
};

type StepResult<T> = { readonly ok: false } | { readonly ok: true; readonly value: T };

const runResult = async <T,>(
  run: ReturnType<typeof useBrowserOperation>,
  operation: string,
  task: () => Promise<T>,
): Promise<StepResult<T>> => {
  let result: StepResult<T> = { ok: false };
  await run(
    operation,
    (async () => {
      result = { ok: true, value: await task() };
    })(),
  );
  return result;
};

type RevokeNotice =
  | { readonly key: "cannotRevoke" | "revoked"; readonly name: string }
  | { readonly key: "checkPermissions" };
const renderRevokeNotice = (m: AppMessages, notice?: RevokeNotice): string => {
  if (notice === undefined) {
    return "";
  }
  return notice.key === "checkPermissions" ? m.checkPermissions : m[notice.key](notice.name);
};
const useRevoke = (headingRef: RefObject<HTMLHeadingElement | null>) => {
  const m = useAppMessages();
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState<RevokeNotice>();
  const run = useBrowserOperation();
  const reportRemaining = async (name: string, isRemoved: boolean): Promise<void> => {
    if (isRemoved) {
      setNotice({ key: "checkPermissions" });
      setRevision((value) => value + 1);
      return;
    }
    setNotice({ key: "cannotRevoke", name });
    await run(`permissions.remove(${name})`, Promise.reject(new Error("false")));
  };
  const revoke = async (pattern: string): Promise<void> => {
    setNotice(undefined);
    const name = siteName(pattern);
    const removed = await runResult(
      run,
      `permissions.remove(${name})`,
      async () => await browser.permissions.remove({ origins: [pattern] }),
    );
    if (!removed.ok) {
      return;
    }
    const checked = await runResult(
      run,
      `permissions.contains(${name})`,
      async () => await browser.permissions.contains({ origins: [pattern] }),
    );
    if (!checked.ok) {
      return;
    }
    if (checked.value) {
      await reportRemaining(name, removed.value);
      return;
    }
    if (!removed.value) {
      // Another window removed the grant before this request.
      setRevision((value) => value + 1);
    }
    headingRef.current?.focus();
    setNotice({ key: "revoked", name });
  };
  return { notice: renderRevokeNotice(m, notice), revoke, revision };
};

const Settings = () => {
  const m = useAppMessages();
  useEffect(() => {
    document.title = `${m.settings} · Better Judge`;
  }, [m]);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const sitesHeadingId = useId();
  const { notice, revoke, revision } = useRevoke(headingRef);
  const [changingMode, setChangingMode] = useState(false);
  const snapshot = useSettingsSnapshot(revision, changingMode);
  const sites = snapshot?.sites;
  const accessState = snapshot?.access ?? defaultAccessModeState();
  return (
    <main className="mx-auto min-h-dvh w-full max-w-[784px] px-4 py-8 text-ink sm:px-6 sm:py-12">
      <Brand />
      <div className="mt-8 flex items-center justify-between gap-3">
        <h1
          className="m-0 text-headline font-bold tracking-[-0.01em] outline-none"
          ref={headingRef}
          tabIndex={-1}
        >
          {m.settings}
        </h1>
        <LanguageSwitcher />
      </div>
      <AccessModeSection accessState={accessState} onBusyChange={setChangingMode} />
      <section aria-labelledby={sitesHeadingId} className="mt-10">
        <h2 className="m-0 text-title2 font-semibold text-ink" id={sitesHeadingId}>
          {m.sites}
        </h2>
        {sites?.length === 0 && (
          <div className="mt-4">
            <Empty title={m.noSites} />
          </div>
        )}
        {sites !== undefined && sites.length > 0 && (
          <ul className="m-0 mt-4 list-none rounded-lg border border-rule bg-card p-0">
            {sites.map((site) => (
              <SiteRow
                key={site.pattern}
                onRevoke={async () => {
                  await revoke(site.pattern);
                }}
                site={site}
              />
            ))}
          </ul>
        )}
        <p className="m-0 mt-3 min-h-5 text-footnote text-muted" role="status">
          {notice}
        </p>
      </section>
      <PageFooter showWelcome />
    </main>
  );
};

export const SettingsView = () => (
  <BrowserOperations>
    <Settings />
  </BrowserOperations>
);
