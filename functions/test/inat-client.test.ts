import { expect } from "chai";
import {
  getMetrics,
  inatFetch,
  recordPage,
  resetMetrics,
} from "../src/services/inat-client";

type FetchCall = { url: string; init: RequestInit | undefined };

let calls: FetchCall[] = [];
let originalFetch: typeof fetch;

function stubFetch(handler: (callIndex: number) => Response | Promise<Response>) {
  global.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const index = calls.length;
    calls.push({ url, init });
    return handler(index);
  }) as typeof fetch;
}

function response(status: number, body: unknown, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...(headers ?? {}) },
  });
}

before(() => {
  originalFetch = global.fetch;
});

after(() => {
  global.fetch = originalFetch;
});

beforeEach(() => {
  calls = [];
  resetMetrics();
});

describe("inat-client", () => {
  describe("inatFetch", () => {
    it("returns the response on 200 and counts the request", async () => {
      stubFetch(() => response(200, { results: [] }));
      const { res } = await inatFetch("https://example.test/v1/observations");
      expect(res.ok).to.be.true;
      expect(calls).to.have.length(1);
      expect(getMetrics().requestCount).to.equal(1);
    });

    it("honours the Retry-After header on 429", async () => {
      stubFetch((i) =>
        i === 0 ?
          response(429, {}, { "Retry-After": "1" }) :
          response(200, { results: [] })
      );
      const start = Date.now();
      const { res } = await inatFetch("https://example.test/v1/observations");
      const elapsed = Date.now() - start;
      expect(res.status).to.equal(200);
      expect(calls).to.have.length(2);
      // Waited ~1s (the header), not the ~2s exponential backoff.
      expect(elapsed).to.be.gte(1000);
      expect(elapsed).to.be.lt(1900);
    });

    it("caps 429 retries at 5 attempts", async () => {
      stubFetch(() => response(429, {}, { "Retry-After": "0" }));
      const { res } = await inatFetch("https://example.test/v1/observations");
      expect(res.status).to.equal(429);
      expect(calls).to.have.length(5);
    });

    it("caps 5xx retries at 3 attempts", async () => {
      stubFetch(() => response(503, {}));
      const { res } = await inatFetch("https://example.test/v1/observations");
      expect(res.status).to.equal(503);
      expect(calls).to.have.length(3);
    });

    it("retries once after a 5xx then succeeds", async () => {
      stubFetch((i) => (i === 0 ? response(503, {}) : response(200, { results: [] })));
      const { res } = await inatFetch("https://example.test/v1/observations");
      expect(res.status).to.equal(200);
      expect(calls).to.have.length(2);
    });

    it("throws after exhausting retries on network errors", async () => {
      let thrown = 0;
      global.fetch = (async () => {
        thrown++;
        throw new Error("network down");
      }) as typeof fetch;
      let caught: unknown;
      try {
        await inatFetch("https://example.test/v1/observations");
      } catch (err) {
        caught = err;
      }
      expect(caught).to.be.instanceOf(Error);
      expect(thrown).to.equal(3);
    });

    it("tracks the remaining token budget at or above zero", async () => {
      stubFetch(() => response(200, { results: [] }));
      await inatFetch("https://example.test/v1/observations");
      expect(getMetrics().minRemainingBudget).to.be.gte(0);
    });
  });

  describe("metrics", () => {
    it("counts pages and resets cleanly", async () => {
      stubFetch(() => response(200, { results: [] }));
      await inatFetch("https://example.test/v1/observations");
      recordPage();
      recordPage();
      expect(getMetrics().pageCount).to.equal(2);
      expect(getMetrics().requestCount).to.equal(1);
      resetMetrics();
      expect(getMetrics().pageCount).to.equal(0);
      expect(getMetrics().requestCount).to.equal(0);
    });
  });
});
