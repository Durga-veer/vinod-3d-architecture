/**
 * A second way to call the 10-minute automation job: an outside scheduler (for example the
 * free cron-job.org) sends `Authorization: Bearer <AUTOMATION_CRON_KEY>`. The key lives in
 * Cloudflare secrets, never in the repo. Short keys are refused so a weak key can't be guessed.
 */
export const MIN_KEY_LENGTH = 32;

export function matchesCronKey(authorization: string | null, key: string | undefined): boolean {
  const expected = key?.trim() ?? "";
  if (expected.length < MIN_KEY_LENGTH) return false;
  const match = /^Bearer ([^\s,]+)$/.exec(authorization?.trim() ?? "");
  const given = match?.[1] ?? "";
  // constant-time compare (length is not secret)
  let diff = given.length ^ expected.length;
  for (let i = 0; i < expected.length; i++)
    diff |= (given.charCodeAt(i) || 0) ^ expected.charCodeAt(i);
  return diff === 0;
}
