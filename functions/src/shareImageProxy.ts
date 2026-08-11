import { onRequest } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";

/**
 * Re-serves an iNaturalist photo with permissive CORS so the share-image
 * canvas can export it.
 *
 * Measured 2026-08-05: inaturalist-open-data.s3.amazonaws.com sends
 * `Access-Control-Allow-Origin: *`, but static.inaturalist.org — which hosts
 * the all-rights-reserved photos, roughly 15% of records — sends no such
 * header on any variant. Drawing one of those on a canvas taints it, and
 * `toBlob` then throws, so the participant gets no share image at all. There
 * is no client-side way round a missing response header; the bytes have to
 * come back through something we control.
 *
 * This is an `onRequest` rather than the `onCall` used everywhere else in
 * this codebase because the browser loads it via `<img src>`, not the
 * Firebase SDK.
 */

/**
 * The only hosts this will fetch from. Without this the function is an open
 * proxy — anyone could point it at arbitrary URLs, including cloud metadata
 * endpoints, on this project's billing.
 */
const ALLOWED_HOSTS = new Set([
  "static.inaturalist.org",
  "inaturalist-open-data.s3.amazonaws.com",
]);

/** Comfortably above iNat's `original` variant (~3.5MB observed). */
const MAX_BYTES = 12 * 1024 * 1024;

/** Photo URLs are content-addressed by photo id, so they never change meaning. */
const CACHE_CONTROL = "public, max-age=31536000, immutable";

export const shareImageProxy = onRequest(
  { region: "europe-west2", cors: true, memory: "256MiB", timeoutSeconds: 30 },
  async (req, res) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.status(405).send("Method not allowed");
      return;
    }

    const raw = req.query.url;
    if (typeof raw !== "string" || !raw) {
      res.status(400).send("Missing url parameter");
      return;
    }

    let target: URL;
    try {
      target = new URL(raw);
    } catch {
      res.status(400).send("Malformed url parameter");
      return;
    }

    // Exact hostname match against the allow-list. Never a substring or regex
    // test, which https://evil.example/static.inaturalist.org/x.jpg defeats.
    if (target.protocol !== "https:" || !ALLOWED_HOSTS.has(target.hostname)) {
      logger.warn("[shareImageProxy] rejected host", { host: target.hostname });
      res.status(403).send("Host not allowed");
      return;
    }

    let upstream: Response;
    try {
      upstream = await fetch(target.toString());
    } catch (err) {
      logger.error("[shareImageProxy] upstream fetch failed", { url: target.toString(), err });
      res.status(502).send("Upstream fetch failed");
      return;
    }

    if (!upstream.ok) {
      res.status(upstream.status === 404 ? 404 : 502).send("Upstream error");
      return;
    }

    const contentType = upstream.headers.get("content-type") ?? "";
    if (!contentType.startsWith("image/")) {
      logger.warn("[shareImageProxy] non-image content type", { contentType });
      res.status(415).send("Not an image");
      return;
    }

    const declaredLength = Number(upstream.headers.get("content-length") ?? 0);
    if (declaredLength > MAX_BYTES) {
      res.status(413).send("Image too large");
      return;
    }

    const buffer = Buffer.from(await upstream.arrayBuffer());
    // Re-check after reading: content-length is advisory and may be absent.
    if (buffer.byteLength > MAX_BYTES) {
      res.status(413).send("Image too large");
      return;
    }

    res.set("Content-Type", contentType);
    res.set("Cache-Control", CACHE_CONTROL);
    res.set("Access-Control-Allow-Origin", "*");
    res.status(200).send(buffer);
  },
);
