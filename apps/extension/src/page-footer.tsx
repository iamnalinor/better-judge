import { browser } from "@wxt-dev/browser";

import { useAppMessages } from "./messages.ts";

const PRIVACY_URL = "https://github.com/iamnalinor/better-judge/blob/main/docs/privacy.md";

const linkClass =
  "underline decoration-rule2 underline-offset-4 hover:text-ink focus-visible:text-ink";

export const PageFooter = ({ showWelcome = false }: { readonly showWelcome?: boolean }) => {
  const m = useAppMessages();
  return (
    <footer className="mt-10 flex flex-wrap items-baseline gap-x-6 gap-y-3 text-left text-caption text-muted">
      <a className={linkClass} href={PRIVACY_URL} rel="noopener noreferrer" target="_blank">
        {m.privacy}
      </a>
      {showWelcome && (
        <a className={linkClass} href={browser.runtime.getURL("/welcome.html")}>
          {m.openWelcome}
        </a>
      )}
    </footer>
  );
};
