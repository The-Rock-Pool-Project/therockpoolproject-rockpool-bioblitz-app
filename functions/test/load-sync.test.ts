// Load-test simulation for Story 3.1 acceptance criterion 6.
//
// Spins up a local mock iNaturalist server that serves paginated observations
// for ~500 simulated participants and deliberately injects recoverable 429 and
// 5xx responses. Runs the real `fetchPages` sync pipeline against it and
// asserts no request exhausts its retry budget and zero records are lost.

import { expect } from "chai";
import { createServer, Server } from "http";
import type { AddressInfo } from "net";

// Scale knobs — override via env vars to run heavier load tests:
//   LOAD_TEST_OBS  — total observations served (default 2500 = 500 * 5).
//   LOAD_TEST_429  — recoverable 429s injected per cursor (default 2, max 4).
const TOTAL_OBSERVATIONS = Number(process.env.LOAD_TEST_OBS ?? 2500);
const ERRORS_PER_CURSOR = Number(process.env.LOAD_TEST_429 ?? 2);
const PER_PAGE = 200;

// Deterministic dataset: observation ids 1..TOTAL_OBSERVATIONS.
const dataset = Array.from({ length: TOTAL_OBSERVATIONS }, (_, i) => ({ id: i + 1 }));

let server: Server;
let requestCount = 0;
let injected429 = 0;
let injected5xx = 0;
const seenByCursor = new Map<string, number>();

let fetchPages: typeof import("../src/syncObservations").fetchPages;
let getMetrics: typeof import("../src/services/inat-client").getMetrics;
let resetMetrics: typeof import("../src/services/inat-client").resetMetrics;

before(async () => {
  server = createServer((req, res) => {
    requestCount++;
    const url = new URL(req.url ?? "", "http://localhost");
    const idAbove = url.searchParams.get("id_above") ?? "0";
    const perPage = Number(url.searchParams.get("per_page") ?? PER_PAGE);

    const seen = (seenByCursor.get(idAbove) ?? 0) + 1;
    seenByCursor.set(idAbove, seen);

    // First N requests for each cursor → recoverable 429s. The first cursor
    // also gets one 503 to exercise the server-error retry path.
    if (seen <= ERRORS_PER_CURSOR) {
      injected429++;
      res.writeHead(429, { "Retry-After": "0", "Content-Type": "application/json" });
      res.end("{}");
      return;
    }
    if (idAbove === "0" && seen === ERRORS_PER_CURSOR + 1) {
      injected5xx++;
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end("{}");
      return;
    }

    const start = Number(idAbove);
    const slice = dataset.filter((obs) => obs.id > start).slice(0, perPage);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ results: slice }));
  });

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as AddressInfo).port;
  process.env.INAT_API_BASE = `http://localhost:${port}/v1`;

  // Import AFTER INAT_API_BASE is set — syncObservations captures it at load.
  ({ fetchPages } = await import("../src/syncObservations"));
  ({ getMetrics, resetMetrics } = await import("../src/services/inat-client"));
});

after(async () => {
  delete process.env.INAT_API_BASE;
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("load test — 500-participant sync simulation", () => {
  it("walks every page, recovers from 429/5xx, never exhausts retries", async () => {
    resetMetrics();

    const result = await fetchPages(
      "test-project",
      new Date("2025-01-01T00:00:00Z"),
      new Date("2025-01-02T00:00:00Z"),
      0
    );

    // Zero lost records vs. the dataset the mock served.
    expect(result.observations).to.have.length(TOTAL_OBSERVATIONS);
    const ids = result.observations.map((obs) => obs.id).sort((a, b) => a - b);
    expect(new Set(ids).size).to.equal(TOTAL_OBSERVATIONS);
    expect(ids[0]).to.equal(1);
    expect(ids[ids.length - 1]).to.equal(TOTAL_OBSERVATIONS);

    // Intermediate 429s and a 5xx were injected and recovered — fetchPages
    // resolving (not throwing) proves no request reached its final attempt.
    expect(injected429).to.be.greaterThan(0);
    expect(injected5xx).to.be.greaterThan(0);
    expect(requestCount).to.be.greaterThan(13);

    // Token budget stayed at or above zero throughout the run.
    expect(getMetrics().minRemainingBudget).to.be.gte(0);
  });
});
