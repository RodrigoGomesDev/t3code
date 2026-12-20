import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";

/** The server's reason a call failed, such as expired cloud credentials, since it says what to fix. */
export function failureReason(
  response: Parameters<typeof squashAtomCommandFailure>[0],
): string | null {
  const error = squashAtomCommandFailure(response);
  if (error === null || typeof error !== "object" || !("message" in error)) return null;
  const message = typeof error.message === "string" ? error.message.trim() : "";
  return message === "" ? null : message;
}
