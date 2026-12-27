import { assumeSanitizedHtml, type SanitizedHtml } from "@better-judge/contract";

/** Marks fixed HTML written in a test as sanitized. Never pass it data from a server. */
export const fixtureHtml = (html: string): SanitizedHtml => assumeSanitizedHtml(html);
