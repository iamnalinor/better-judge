import { browser } from "@wxt-dev/browser";
import { type RefObject, useRef, useState } from "react";

import { BrandMark, BrandWordmark, Button, Empty } from "@better-judge/ui";

import { hideBanners } from "../background/open-tabs.ts";
import { setBannerHidden } from "../domain/hidden-banners.ts";
import { type Site, useSites } from "./use-sites.ts";

/** HTTPS is the usual case, so only the other schemes stay visible. */
const siteName = (pattern: string): string =>
  pattern.replace(/\/\*$/u, "").replace(/^https:\/\//u, "");

const SiteRow = ({
  onRevoke,
  site: { hasBanner, isBuiltIn, pattern },
}: {
  readonly onRevoke: () => Promise<void>;
  readonly site: Site;
}) => {
  const name = siteName(pattern);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-rule px-4 py-3 first:border-t-0">
      <div className="min-w-0 flex-[1_1_220px]">
        <h2 className="m-0 text-subhead font-semibold wrap-anywhere text-ink">{name}</h2>
        {isBuiltIn && (
          <p className="m-0 text-footnote text-muted">Доступ выдан при установке расширения</p>
        )}
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-subhead text-ink">
        <input
          aria-label={`Показывать баннер на ${name}`}
          checked={hasBanner}
          className="size-4 cursor-pointer accent-ink"
          onChange={async (event) => {
            await setBannerHidden(browser, pattern, !event.target.checked);
          }}
          type="checkbox"
        />
        Баннер
      </label>
      {!isBuiltIn && (
        <Button aria-label={`Отозвать доступ к ${name}`} onClick={onRevoke}>
          Отозвать доступ
        </Button>
      )}
    </li>
  );
};

const useRevoke = (headingRef: RefObject<HTMLHeadingElement | null>) => {
  const [notice, setNotice] = useState("");
  const revoke = async (pattern: string): Promise<void> => {
    // Without access the extension can no longer reach the tabs of the site.
    await hideBanners(browser, pattern);
    const isRemoved = await browser.permissions.remove({ origins: [pattern] });
    if (isRemoved) {
      await setBannerHidden(browser, pattern, false);
      // The pressed button disappears with its row.
      headingRef.current?.focus();
    }
    const name = siteName(pattern);
    setNotice(isRemoved ? `Доступ к ${name} отозван` : `Браузер не дал отозвать доступ к ${name}`);
  };
  return { notice, revoke };
};

export const SettingsView = () => {
  const sites = useSites();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { notice, revoke } = useRevoke(headingRef);
  return (
    <main className="mx-auto min-h-dvh w-full max-w-[720px] px-4 py-8 text-ink sm:px-6 sm:py-12">
      <span className="flex items-center gap-2 text-[18px] leading-none font-bold tracking-[-0.01em]">
        <BrandMark />
        <span>
          <BrandWordmark />
        </span>
      </span>
      <h1
        className="m-0 mt-8 text-headline font-bold tracking-[-0.01em] outline-none"
        ref={headingRef}
        tabIndex={-1}
      >
        Сайты с доступом
      </h1>
      <p className="m-0 mt-2 text-subhead text-muted">
        На этих сайтах расширение открывает контесты. Баннер предлагает открыть контест прямо на
        странице eJudge. Чтобы добавить сайт, открой на нём контест и нажми на значок Better Judge.
      </p>
      {sites?.length === 0 && <Empty title="Пока ни одного сайта" />}
      {sites !== undefined && sites.length > 0 && (
        <ul className="m-0 mt-6 list-none rounded-lg border border-rule bg-card p-0">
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
    </main>
  );
};
