import { z } from "zod";

// eslint-disable-next-line import-x/no-relative-packages -- The image build and live tests share this JSON fixture.
import seed from "../../docker/ejudge/seed/manifest.json" with { type: "json" };

// eslint-disable-next-line import-x/no-relative-packages -- The schema must be the one checked in alongside the image fixture.
export { default as schema } from "../../docker/ejudge/seed/manifest.schema.json" with {
  type: "json",
};

export const manifest = seed;

const aliceUser = manifest.users.find((user) => user.login === "bj-alice");
const pythonLanguage = manifest.languages.find((language) => language.shortName === "python3");
if (aliceUser === undefined || pythonLanguage === undefined) {
  throw new Error("The stand requires bj-alice and python3");
}

export type Contest = (typeof manifest.contests)[number];
export type User = (typeof manifest.users)[number];
export type Problem = Contest["problems"][number];
export type Capabilities = ReturnType<typeof capabilities>;

export const alice = aliceUser;
export const python = pythonLanguage;

export function capabilities(
  contest: Contest,
  version = z.string().parse(process.env["EJUDGE_TAG"]),
) {
  const expected = Object.entries(contest.expected).find(([tag]) => tag === version);
  if (expected === undefined) {
    throw new Error(`No expected stand capabilities for ${version}`);
  }
  return expected[1];
}
