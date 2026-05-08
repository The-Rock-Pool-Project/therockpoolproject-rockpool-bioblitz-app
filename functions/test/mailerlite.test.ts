import { expect } from "chai";
import {
  assignToGroup,
  findSubscriber,
  sleep,
  unassignFromGroup,
  upsertSubscriber,
} from "../src/services/mailerlite";

type FetchCall = { url: string; init: RequestInit | undefined };

let calls: FetchCall[] = [];
let originalFetch: typeof fetch;
let originalApiKey: string | undefined;

function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  global.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

before(() => {
  originalFetch = global.fetch;
  originalApiKey = process.env.MAILERLITE_API_KEY;
  process.env.MAILERLITE_API_KEY = "test-key";
});

after(() => {
  global.fetch = originalFetch;
  if (originalApiKey === undefined) {
    delete process.env.MAILERLITE_API_KEY;
  } else {
    process.env.MAILERLITE_API_KEY = originalApiKey;
  }
});

beforeEach(() => {
  calls = [];
  process.env.MAILERLITE_API_KEY = "test-key";
});

describe("mailerlite service", () => {
  describe("upsertSubscriber", () => {
    it("returns subscriber id on 200", async () => {
      stubFetch(() => jsonResponse(200, { data: { id: "sub-123" } }));
      const result = await upsertSubscriber("a@example.com", { home_hub: "Cornwall", z_i_p: "EX1 1AA" }, "Ada", "Lovelace");
      expect(result).to.deep.equal({ id: "sub-123" });
      expect(calls).to.have.length(1);
      expect(calls[0].url).to.equal("https://connect.mailerlite.com/api/subscribers");
      expect(calls[0].init?.method).to.equal("POST");
      const body = JSON.parse((calls[0].init?.body as string) ?? "{}");
      expect(body.email).to.equal("a@example.com");
      expect(body.fields).to.deep.equal({
        home_hub: "Cornwall",
        z_i_p: "EX1 1AA",
        name: "Ada",
        last_name: "Lovelace",
      });
    });

    it("returns null when API key is missing", async () => {
      delete process.env.MAILERLITE_API_KEY;
      stubFetch(() => jsonResponse(200, { data: { id: "x" } }));
      const result = await upsertSubscriber("a@example.com", {});
      expect(result).to.be.null;
      expect(calls).to.be.empty;
    });

    it("returns null on 5xx", async () => {
      stubFetch(() => jsonResponse(503, { error: "boom" }));
      const result = await upsertSubscriber("a@example.com", {});
      expect(result).to.be.null;
    });

    it("returns null on network error", async () => {
      global.fetch = (async () => {
        throw new Error("network down");
      }) as typeof fetch;
      const result = await upsertSubscriber("a@example.com", {});
      expect(result).to.be.null;
    });
  });

  describe("findSubscriber", () => {
    it("returns subscriber data on 200", async () => {
      stubFetch(() => jsonResponse(200, { data: { id: "sub-9", fields: { home_hub: "Cornwall" } } }));
      const result = await findSubscriber("a@example.com");
      expect(result).to.deep.equal({ id: "sub-9", fields: { home_hub: "Cornwall" } });
      expect(calls[0].url).to.equal("https://connect.mailerlite.com/api/subscribers/a%40example.com");
    });

    it("returns null on 404", async () => {
      stubFetch(() => jsonResponse(404, {}));
      const result = await findSubscriber("missing@example.com");
      expect(result).to.be.null;
    });

    it("returns null on 5xx", async () => {
      stubFetch(() => jsonResponse(500, {}));
      const result = await findSubscriber("a@example.com");
      expect(result).to.be.null;
    });
  });

  describe("assignToGroup", () => {
    it("returns true on success", async () => {
      stubFetch(() => jsonResponse(200, {}));
      const ok = await assignToGroup("sub-1", "group-9");
      expect(ok).to.be.true;
      expect(calls[0].url).to.equal("https://connect.mailerlite.com/api/subscribers/sub-1/groups/group-9");
      expect(calls[0].init?.method).to.equal("POST");
    });

    it("returns false on failure", async () => {
      stubFetch(() => jsonResponse(404, {}));
      const ok = await assignToGroup("sub-1", "group-9");
      expect(ok).to.be.false;
    });
  });

  describe("unassignFromGroup", () => {
    it("returns true on success", async () => {
      stubFetch(() => jsonResponse(200, {}));
      const ok = await unassignFromGroup("sub-1", "group-9");
      expect(ok).to.be.true;
      expect(calls[0].init?.method).to.equal("DELETE");
    });

    it("returns false on failure", async () => {
      stubFetch(() => jsonResponse(500, {}));
      const ok = await unassignFromGroup("sub-1", "group-9");
      expect(ok).to.be.false;
    });
  });

  describe("sleep", () => {
    it("waits for at least the requested duration", async () => {
      const start = Date.now();
      await sleep(20);
      expect(Date.now() - start).to.be.gte(15);
    });
  });
});
