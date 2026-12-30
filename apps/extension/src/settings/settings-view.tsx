import { browser } from "@wxt-dev/browser";
import { type RefObject, useId, useRef, useState } from "react";

import { Button, Empty } from "@better-judge/ui";

import { Brand } from "../brand.tsx";
import { siteName } from "../domain/sites.ts";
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
  const [busy, setBusy] = useState(false);
  const name = siteName(pattern);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-rule px-4 py-3 first:border-t-0">
      <div className="min-w-0 flex-[1_1_220px]">
        <h3 className="m-0 text-subhead font-semibold wrap-anywhere text-ink">{name}</h3>
        {isBuiltIn && <p className="m-0 text-footnote text-muted">Встроено в расширение</p>}
      </div>
      {!isBuiltIn && isCovered && (
        <p className="m-0 text-footnote text-muted">
          Действует общий доступ. Выбери «Вручную», затем отзови отдельный доступ, если он остался.
        </p>
      )}
      {!isBuiltIn && !isCovered && (
        <Button
          aria-label={`Отозвать доступ к ${name}`}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await onRevoke();
            setBusy(false);
          }}
        >
          Отозвать доступ
        </Button>
      )}
      <div className="flex w-full flex-wrap gap-x-5">
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-subhead text-ink">
          <SiteCheckbox
            isOn={isAutoOpen}
            label={`Открывать автоматически контесты на ${name}`}
            pattern={pattern}
            setting="auto-open"
          />
          Открывать автоматически
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-subhead text-ink">
          <SiteCheckbox
            isOn={hasBanner}
            label={`Показывать кнопку открытия на сайте ${name}`}
            pattern={pattern}
            setting="banner"
          />
          Показывать кнопку открытия на сайте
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

const useRevoke = (headingRef: RefObject<HTMLHeadingElement | null>) => {
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState("");
  const run = useBrowserOperation();
  const reportRemaining = async (name: string, isRemoved: boolean): Promise<void> => {
    if (isRemoved) {
      setNotice("Доступ сохраняется. Проверь общие разрешения в настройках браузера.");
      setRevision((value) => value + 1);
      return;
    }
    setNotice(`Браузер не дал отозвать доступ к ${name}`);
    await run(`permissions.remove(${name})`, Promise.reject(new Error("false")));
  };
  const revoke = async (pattern: string): Promise<void> => {
    setNotice("");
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
    setNotice(`Доступ к ${name} отозван`);
  };
  return { notice, revoke, revision };
};

const Settings = () => {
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
      <h1
        className="m-0 mt-8 text-headline font-bold tracking-[-0.01em] outline-none"
        ref={headingRef}
        tabIndex={-1}
      >
        Настройки
      </h1>
      <AccessModeSection accessState={accessState} onBusyChange={setChangingMode} />
      <section aria-labelledby={sitesHeadingId} className="mt-10">
        <h2 className="m-0 text-title2 font-semibold text-ink" id={sitesHeadingId}>
          Сайты с доступом
        </h2>
        {sites?.length === 0 && (
          <div className="mt-4">
            <Empty title="Пока ни одного сайта" />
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
