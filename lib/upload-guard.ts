// Upload quota guardrails (free Spark plan, no Blaze).
//
// Free uploads are stored as base64 chunks in Firestore: one metadata doc
// plus one doc per chunk. Every chunk is a Firestore write when uploaded
// and a read for every viewer, so chunk count is the real quota driver.
// These helpers estimate that cost BEFORE any write happens and let the
// Admin panel warn from real app-side upload records. They are estimates:
// message/presence/other writes are not counted here, so true Firebase
// usage is always higher. Firebase Console remains the source of truth.

export const UPLOAD_CHUNK_CHARS = 700000; // must match firestore.rules chunk cap
export const FREE_UPLOAD_MAX_BYTES = 5 * 1024 * 1024; // must match firestore.rules size cap
export const MAX_UPLOAD_CHUNKS = 10; // must match firestore.rules chunkCount cap

// Firestore Spark (free) daily limits, for the Admin estimate only.
export const SPARK_DAILY_WRITE_LIMIT = 20000;
export const SPARK_DAILY_READ_LIMIT = 50000;

/** Base64 expands bytes by 4/3; chunks hold UPLOAD_CHUNK_CHARS characters. */
export function estimateChunkCount(sizeBytes: number): number {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return 0;
  const base64Chars = Math.ceil(sizeBytes / 3) * 4;
  return Math.ceil(base64Chars / UPLOAD_CHUNK_CHARS);
}

/** Firestore writes one free upload costs: 1 metadata doc + 1 per chunk. */
export function estimateUploadWrites(sizeBytes: number): number {
  const chunks = estimateChunkCount(sizeBytes);
  return chunks === 0 ? 0 : 1 + chunks;
}

export type UploadQuotaLevel = "ok" | "warn" | "critical";

export type UploadQuotaEstimate = {
  uploadsToday: number;
  bytesToday: number;
  /** Estimated Firestore writes spent on today's uploads (meta + chunks). */
  writesToday: number;
  /** writesToday as a percentage of the Spark daily write limit (0-100+). */
  writeLimitPct: number;
  level: UploadQuotaLevel;
};

/**
 * Estimate today's upload write usage from real `uploads` totals
 * (count + sum of chunkCount/size, fetched with one aggregate query so
 * checking quota does not itself spend hundreds of reads). Warns at 70%
 * and 90% of the estimated daily write limit so the owner sees trouble
 * before uploads start failing, not after.
 */
export function estimateUploadQuota(totals: {
  uploadsToday: number;
  chunksToday: number;
  bytesToday: number;
}): UploadQuotaEstimate {
  const writesToday = totals.uploadsToday + totals.chunksToday;
  const writeLimitPct = Math.round((writesToday / SPARK_DAILY_WRITE_LIMIT) * 1000) / 10;
  return {
    uploadsToday: totals.uploadsToday,
    bytesToday: totals.bytesToday,
    writesToday,
    writeLimitPct,
    level: writeLimitPct >= 90 ? "critical" : writeLimitPct >= 70 ? "warn" : "ok",
  };
}

export function formatMb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
