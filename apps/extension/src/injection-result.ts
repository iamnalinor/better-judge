export type Injections = readonly (null | {
  readonly documentId?: string | undefined;
  readonly result?: unknown;
  readonly error?: unknown;
})[];

/** The error crosses from the page, so it can arrive as a plain object with a message. */
const injectionError = (error: unknown): Error => {
  if (error instanceof Error) {
    return error;
  }
  const reason =
    typeof error === "object" && error !== null && "message" in error ? error.message : error;
  return new Error(typeof reason === "string" ? reason : "Unknown error");
};

/** Firefox may report a failed injection as a fulfilled request. */
export const checkInjection = ([injection]: Injections) => {
  if (injection?.error !== undefined) {
    throw injectionError(injection.error);
  }
  return injection;
};
