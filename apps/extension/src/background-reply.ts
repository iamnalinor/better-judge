/** Browser messaging may not preserve thrown errors. Read the background's explicit failure first. */
export const backgroundReply = (answer: unknown): unknown => {
  if (
    typeof answer === "object" &&
    answer !== null &&
    "error" in answer &&
    typeof answer.error === "string"
  ) {
    throw new Error(answer.error.replace(/^Error: /u, ""));
  }
  if (answer === undefined || answer === null) {
    throw new TypeError("The background could not answer");
  }
  return answer;
};

/** A negative permission check is valid. A command must be acknowledged. */
export const hasAcknowledged = (reply: unknown, requiresSuccess = false): boolean => {
  const answer = backgroundReply(reply);
  if (typeof answer !== "boolean") {
    throw new TypeError("Unexpected background reply");
  }
  if (requiresSuccess && !answer) {
    throw new TypeError("Unexpected background reply: false");
  }
  return answer;
};
