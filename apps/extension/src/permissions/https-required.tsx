import { type JudgeAddress, judgeHost } from "../domain/judge-address.ts";
import { useAppMessages } from "../messages.ts";

/** Reconstruct only the public contest URL, never the query or fragment from the judge. */
export const HttpsRequired = ({
  address: { instance, contestId },
  originalPath,
}: {
  readonly address: JudgeAddress;
  readonly originalPath?: string;
}) => {
  const m = useAppMessages();
  const page = new URL(originalPath ?? instance.entryPath, instance.origin);
  if (contestId !== undefined) {
    page.searchParams.set("contest_id", contestId);
  }
  return (
    <div className="text-center" role="alert">
      <h1 className="m-0 text-title3 font-semibold wrap-anywhere text-ink">
        {m.noHttps(judgeHost(instance))}
      </h1>
      <p className="m-0 mt-2 text-subhead text-muted">
        {m.cannotOpen}{" "}
        <a
          className="text-def underline underline-offset-2"
          href={page.href}
          rel="noreferrer"
          target={originalPath === undefined ? "_top" : "_blank"}
        >
          {m.goBack}
        </a>
      </p>
    </div>
  );
};
