// functions/src/services/inat-client.ts
//
// Shared, rate-limited HTTP client for all iNaturalist API calls made by
// Cloud Functions. Wraps `fetch` with a token bucket (60 req/min), honours
// 429 `Retry-After`, applies exponential backoff with jitter on 429/5xx, and
// accumulates per-run metrics for structured Cloud Logging.

import * as logger from "firebase-functions/logger";

/** Token bucket capacity — iNat allows < 60 requests per minute. */
const BUCKET_CAPACITY = 60;
/** Continuous refill rate: 60 tokens spread evenly over 60 seconds. */
const REFILL_PER_MS = BUCKET_CAPACITY / 60000;
/** Max attempts for a request that keeps returning 429. */
const MAX_429_ATTEMPTS = 5;
/** Max attempts for a request that keeps returning 5xx / network errors. */
const MAX_5XX_ATTEMPTS = 3;

let tokens = BUCKET_CAPACITY;
let lastRefill = Date.now();

interface SyncMetrics {
  requestCount: number;
  pageCount: number;
  minRemainingBudget: number;
  retryCount: number;
}

let metrics: SyncMetrics = {
  requestCount: 0,
  pageCount: 0,
  minRemainingBudget: BUCKET_CAPACITY,
  retryCount: 0,
};

/**
 * Result of an `inatFetch` call. `headers` is exposed separately so callers
 * can read response headers (e.g. `X-Deleted-Observations`) without holding
 * the `Response` after its body is consumed.
 */
export interface INatFetchResult {
  res: Response;
  headers: Headers;
}

/**
 * Pause execution for the given number of milliseconds.
 *
 * @param {number} ms - Delay in milliseconds.
 * @return {Promise<void>}
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Reset the per-run metrics accumulator. Call once at the start of a sync run.
 *
 * @return {void}
 */
export function resetMetrics(): void {
  metrics = {
    requestCount: 0,
    pageCount: 0,
    minRemainingBudget: BUCKET_CAPACITY,
    retryCount: 0,
  };
}

/**
 * Read a snapshot of the current per-run metrics.
 *
 * @return {SyncMetrics} Copy of the accumulated metrics.
 */
export function getMetrics(): SyncMetrics {
  return { ...metrics };
}

/**
 * Increment the page counter — call once per page of paginated results.
 *
 * @return {void}
 */
export function recordPage(): void {
  metrics.pageCount += 1;
}

/**
 * Refill the token bucket based on elapsed wall-clock time.
 *
 * @return {void}
 */
function refill(): void {
  const now = Date.now();
  const elapsed = now - lastRefill;
  if (elapsed > 0) {
    tokens = Math.min(BUCKET_CAPACITY, tokens + elapsed * REFILL_PER_MS);
    lastRefill = now;
  }
}

/**
 * Acquire a single token from the bucket, waiting if the bucket is empty.
 *
 * @return {Promise<void>}
 */
async function acquireToken(): Promise<void> {
  refill();
  while (tokens < 1) {
    const waitMs = Math.ceil((1 - tokens) / REFILL_PER_MS);
    await sleep(waitMs);
    refill();
  }
  tokens -= 1;
}

/**
 * Random integer in the range [0, maxMs).
 *
 * @param {number} maxMs - Exclusive upper bound.
 * @return {number} Jitter in milliseconds.
 */
function jitter(maxMs: number): number {
  return Math.floor(Math.random() * maxMs);
}

/**
 * Exponential backoff delay with jitter: 2^attempt * 1000ms + jitter(0,1000).
 *
 * @param {number} attempt - 1-based retry attempt number.
 * @return {number} Backoff delay in milliseconds.
 */
function backoffMs(attempt: number): number {
  return Math.pow(2, attempt) * 1000 + jitter(1000);
}

/**
 * Rate-limited `fetch` for iNaturalist API calls. Every call passes through
 * the token bucket; 429 responses honour `Retry-After` then fall back to
 * exponential backoff (max 5 attempts); 5xx responses and network errors use
 * exponential backoff (max 3 attempts). Each request is logged with the
 * remaining token budget for post-event analysis.
 *
 * @param {string} url - Absolute request URL.
 * @param {RequestInit} [opts] - Optional fetch options.
 * @return {Promise<INatFetchResult>} The response and its headers.
 */
export async function inatFetch(url: string, opts?: RequestInit): Promise<INatFetchResult> {
  // 429 and 5xx are tracked separately so a burst of rate-limit responses
  // does not consume the (smaller) server-error retry budget.
  let attempts429 = 0;
  let attempts5xx = 0;

  for (;;) {
    await acquireToken();
    metrics.requestCount += 1;
    const remaining = Math.floor(tokens);
    metrics.minRemainingBudget = Math.min(metrics.minRemainingBudget, remaining);

    let res: Response;
    try {
      res = await fetch(url, opts);
    } catch (err) {
      attempts5xx += 1;
      if (attempts5xx >= MAX_5XX_ATTEMPTS) {
        logger.error("[inat-client] network error, max attempts reached", { url, attempts5xx });
        throw err;
      }
      metrics.retryCount += 1;
      const wait = backoffMs(attempts5xx);
      logger.warn("[inat-client] network error, backing off", { url, attempts5xx, wait });
      await sleep(wait);
      continue;
    }

    logger.info("[inat-client] request", {
      url,
      status: res.status,
      remainingBudget: remaining,
    });

    if (res.status === 429) {
      attempts429 += 1;
      if (attempts429 >= MAX_429_ATTEMPTS) {
        logger.error("[inat-client] 429 max attempts reached", { url, attempts429 });
        return { res, headers: res.headers };
      }
      metrics.retryCount += 1;
      const retryAfter = res.headers.get("Retry-After");
      const wait = retryAfter ? Number(retryAfter) * 1000 : backoffMs(attempts429);
      logger.warn("[inat-client] 429, backing off", { url, attempts429, wait });
      await sleep(wait);
      continue;
    }

    if (res.status >= 500) {
      attempts5xx += 1;
      if (attempts5xx >= MAX_5XX_ATTEMPTS) {
        logger.error("[inat-client] 5xx max attempts reached", { url, status: res.status });
        return { res, headers: res.headers };
      }
      metrics.retryCount += 1;
      const wait = backoffMs(attempts5xx);
      logger.warn("[inat-client] 5xx, backing off", { url, status: res.status, attempts5xx, wait });
      await sleep(wait);
      continue;
    }

    return { res, headers: res.headers };
  }
}
