const INTERNAL_JOB_FIELDS = [
  "sourceId",
  "sourcePriority",
  "fingerprint",
  "contentHash",
] as const;

/**
 * Defense-in-depth helper ensuring internal ingestion metadata is never
 * serialized in public /api/v1/* job responses.
 */
export function sanitizePublicJob<T extends object>(job: T): T {
  const clone = { ...job } as Record<string, unknown>;
  for (const key of INTERNAL_JOB_FIELDS) {
    delete clone[key];
  }
  return clone as T;
}
