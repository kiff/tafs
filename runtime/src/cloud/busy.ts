/**
 * A burst of requests that one of tafs cloud's own Amazon services refused for its rate: a wait, and one more try, never
 * a page that failed. The SDK already tries again a few times; what's still refused after that is answered 503 with a
 * Retry-After, which every app takes as "try again in a moment", and never shown as an error of the person's.
 *
 * Told by the error's own class name from the SDK, and by its cause: names of AWS's, never words of a person's.
 */
const RATE_REFUSALS = new Set(["ThrottlingException", "ProvisionedThroughputExceededException", "RequestLimitExceeded",
  "TooManyRequestsException", "ThrottledException"]);

/** How long an app waits before it asks again, in seconds. */
export const BUSY_RETRY_AFTER_S = 2;

export function rateRefused(err: unknown, depth = 0): boolean {
  if (depth > 4 || err === null || typeof err !== "object") return false;
  const e = err as { name?: unknown; cause?: unknown; $metadata?: unknown };
  if (typeof e.name === "string" && RATE_REFUSALS.has(e.name) && e.$metadata !== undefined) return true;
  return rateRefused(e.cause, depth + 1);
}
