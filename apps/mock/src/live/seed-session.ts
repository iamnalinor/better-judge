import type { ContestSession } from "@better-judge/contract";

import { seedLanguage } from "../seed-languages.ts";

// Keep the provider's feature getters live when applying the seed compiler labels.
export const seedSession = (session: ContestSession): ContestSession => {
  const status: ContestSession["status"] = async (request) => {
    const data = await session.status(request);
    return data.title === "BJ Full"
      ? { ...data, languages: data.languages.map((language) => seedLanguage(language)) }
      : data;
  };
  return new Proxy(session, {
    get: (target, key): unknown => (key === "status" ? status : Reflect.get(target, key)),
  });
};
