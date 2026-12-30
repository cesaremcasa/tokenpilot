import type { TelemetryDatabase } from "../database.js";
import type { CollectionUnavailableReason } from "../types.js";

/** Persist a durable incomplete marker without throwing into the provider session. */
export function markTelemetryIncomplete(
  database: TelemetryDatabase,
  runId: string,
  reason: CollectionUnavailableReason
): void {
  try {
    database.markIncomplete(runId, reason);
  } catch {
    // The sidecar write inside markIncomplete is attempted first; a later
    // database error must not hide the original export or persistence failure.
  }
}
