/** Browser messaging may not preserve thrown errors. Read the background's explicit failure first. */
export const backgroundReply = (answer: unknown, requiresSuccess = false): boolean => {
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
  if (typeof answer !== "boolean" || (requiresSuccess && !answer)) {
    throw new TypeError(`Unexpected background reply: ${String(answer)}`);
  }
  return answer;
};
