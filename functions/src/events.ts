import { CallableRequest, HttpsError, onCall } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";

// Mirrors src/app/models/event-domain.ts AppEvent. Kept in sync manually.
// Functions and frontend don't share a build pipeline today; if this drifts,
// frontend templates break loudly.
interface AppEvent {
  slug: string;
  title: string;
  location?: string;
  description?: string;
  headerImageUrl?: string;
  iconUrl?: string;
  inatProjectId?: string;
  startsAt: string;
  endsAt?: string;
  // Optional fields parsed from an admin [rockpool] block in the iNat
  // project description — see parseEventMeta. iNat's d1/d2 cover the whole
  // observation window (live event + verification days); these give the
  // organiser a way to declare the real live/verification timings.
  liveStartsAt?: string;
  liveEndsAt?: string;
  verifyEndsAt?: string;
  meetingPoint?: string;
  contact?: string;
  bring?: string;
  // Hub doc id from the `hubs/` collection. Set by admins via `hub: cornwall`
  // inside the [rockpool] meta block. Consumed by onEventJoin to populate
  // MailerLite hub_* merge fields.
  hub?: string;
  // iNat place id, copied straight from the iNat project. Surfaced to the
  // client so onEventJoin can resolve a hub by matching place id (falls back
  // to pilot routing when there is no match).
  placeId?: number;
  isTest?: boolean;
  isBioblitz: boolean;
  // Campaign hashtag for social sharing, WITHOUT the leading "#". Either the
  // organiser's `hashtag:` override from the [rockpool] block or, failing
  // that, derived from the title. See deriveHashtag.
  hashtag?: string;
}

// iNat shapes — only the fields we touch.
interface INatRulePreference { field: string; value: string | boolean | number; }
interface INatChildProject {
  id: number;
  slug: string;
  title: string;
  description?: string;
  header_image_url?: string;
  icon?: string;
  location?: string;
  place_id?: number;
  rule_preferences?: INatRulePreference[];
}
interface INatPlace { id: number; display_name?: string; name?: string; }
interface INatProjectRule {
  operator: string;
  operand_type: string;
  operand_id: number;
  project?: INatChildProject;
}
interface INatUmbrella {
  id: number;
  project_observation_rules?: INatProjectRule[];
}

const UMBRELLA_PROJECT_ID = 220230;
const INAT_API = "https://api.inaturalist.org/v1";

/**
 * Read a single iNat `rule_preferences` field, coercing the value to string.
 *
 * @param {INatRulePreference[] | undefined} prefs raw rule preferences array
 * @param {string} field name of the preference to look up (e.g. "d1")
 * @return {string | undefined} the preference value, or undefined if absent
 */
function findRulePref(prefs: INatRulePreference[] | undefined, field: string): string | undefined {
  const match = prefs?.find((p) => p.field === field);
  if (!match) return undefined;
  return typeof match.value === "string" ? match.value : String(match.value);
}

/**
 * Resolve a date-or-datetime string to an end-of-day ISO timestamp when the
 * input is date-only (`YYYY-MM-DD`). A string that already carries a time
 * component is parsed as-is.
 *
 * @param {string} v iNat rule_preference value
 * @return {string} ISO timestamp for the event-window end
 */
function endOfDayIfDateOnly(v: string): string {
  const trimmed = v.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}T23:59:59Z`).toISOString();
  }
  return new Date(trimmed).toISOString();
}

/**
 * Map iNat rule_preferences date fields to ISO start/end strings.
 * Two schemas in use:
 *   - d1/d2: ISO timestamp range (most events) — used directly
 *   - observed_on: single date (legacy) — expanded to full-day range
 *
 * @param {INatRulePreference[] | undefined} prefs raw rule preferences array
 * @return {object} derived ISO date range with startsAt + optional endsAt
 */
function deriveDates(prefs: INatRulePreference[] | undefined): { startsAt: string; endsAt?: string } {
  const d1 = findRulePref(prefs, "d1");
  const d2 = findRulePref(prefs, "d2");
  if (d1) {
    return {
      startsAt: new Date(d1).toISOString(),
      // Bare-date d2 values (e.g. "2026-05-31") need padding to end-of-day,
      // otherwise `new Date(...)` parses as midnight UTC and trims the final
      // calendar day off the event window — diverging from the iNat project
      // page. Same fix lives in syncObservations.ts:endOfDayIfDateOnly.
      endsAt: d2 ? endOfDayIfDateOnly(d2) : undefined,
    };
  }
  const observedOn = findRulePref(prefs, "observed_on");
  if (observedOn) {
    return {
      startsAt: new Date(`${observedOn}T00:00:00Z`).toISOString(),
      endsAt: new Date(`${observedOn}T23:59:59Z`).toISOString(),
    };
  }
  return { startsAt: "" };
}

/** Fields recognised inside an admin [rockpool] metadata block. */
interface EventMeta {
  liveStartsAt?: string;
  liveEndsAt?: string;
  verifyEndsAt?: string;
  meetingPoint?: string;
  contact?: string;
  bring?: string;
  location?: string;
  hashtag?: string;
  // `hub` is the id of a doc in the `hubs/` Firestore collection. When set,
  // the join-confirmation Cloud Function populates MailerLite `hub_name`,
  // `hub_url`, `hub_email` from that doc so confirmation emails render the
  // hub-specific copy. Omit for events that aren't tied to a single hub —
  // the standard 5-lane confirmation still fires, just with blank hub_*.
  hub?: string;
}

const ROCKPOOL_BLOCK = /\[rockpool\]([\s\S]*?)\[\/rockpool\]/i;

/**
 * Resolve an admin-supplied date/datetime string to a UTC ISO timestamp.
 * Accepts: a full ISO string with Z or a numeric offset (trusted as-is); a
 * naive datetime (no offset, interpreted as Europe/London); or a date-only
 * value (resolved to start- or end-of-day in Europe/London).
 *
 * @param {string} value raw admin-supplied date string
 * @param {boolean} endOfDay when value is date-only, resolve to 23:59:59
 * @return {string | undefined} UTC ISO timestamp, or undefined if unparseable
 */
function parseZoned(value: string, endOfDay: boolean): string | undefined {
  let naive = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(naive)) {
    naive = `${naive}T${endOfDay ? "23:59:59" : "00:00:00"}`;
  }
  // Explicit Z or +/-hh:mm offset — trust it.
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(naive)) {
    const d = new Date(naive);
    return isNaN(d.getTime()) ? undefined : d.toISOString();
  }
  // Naive datetime — interpret the wall-clock time as Europe/London.
  const probe = new Date(`${naive}Z`);
  if (isNaN(probe.getTime())) return undefined;
  const londonWall = new Date(probe.toLocaleString("en-US", { timeZone: "Europe/London" }));
  const offset = probe.getTime() - londonWall.getTime();
  return new Date(probe.getTime() + offset).toISOString();
}

/**
 * Parse an admin [rockpool]...[/rockpool] block out of an iNat project
 * description. Recognised `key: value` lines populate EventMeta; unknown keys
 * are ignored. The block itself is stripped from the returned description.
 *
 * @param {string | undefined} description raw iNat project description
 * @return {object} parsed meta plus the description with the block removed
 */
export function parseEventMeta(description?: string): { meta: EventMeta; cleanedDescription?: string } {
  if (!description) return { meta: {}, cleanedDescription: description };
  const match = description.match(ROCKPOOL_BLOCK);
  if (!match) return { meta: {}, cleanedDescription: description };

  const meta: EventMeta = {};
  for (const line of match[1].split("\n")) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (!value) continue;
    switch (key) {
    case "live-start": meta.liveStartsAt = parseZoned(value, false); break;
    case "live-end": meta.liveEndsAt = parseZoned(value, false); break;
    case "verify-end": meta.verifyEndsAt = parseZoned(value, true); break;
    case "meeting-point": meta.meetingPoint = value; break;
    case "contact": meta.contact = value; break;
    case "bring": meta.bring = value; break;
    case "location": meta.location = value; break;
    case "hub": meta.hub = value; break;
    // Tolerate an organiser writing "#SomeTag" — we store the bare tag and
    // the client renders the "#".
    case "hashtag": meta.hashtag = value.replace(/^#/, "") || undefined; break;
    default: break; // unknown key — ignored, forward-compatible
    }
  }
  const cleaned = description.replace(ROCKPOOL_BLOCK, "").trim();
  return { meta, cleanedDescription: cleaned || undefined };
}

// Boilerplate the organisation prefixes onto most child project titles.
// Left in, "The Rock Pool Project - Changing Tides Bioblitz - Falmouth"
// derives a 47-character tag; stripped, it gives a usable one.
const ORG_TITLE_PREFIX = /^the\s+rock\s+pool\s+project\s*[-–—:]\s*/i;

// Long enough to stay readable, short enough that people will actually type
// it. Truncation is at a word boundary so we never emit a severed word.
const MAX_HASHTAG_LENGTH = 30;

/**
 * Derive a campaign hashtag from an event title. Returns the bare tag with no
 * leading "#", or undefined when nothing usable survives — the caller then
 * falls back to the project-wide tag.
 *
 * @param {string} title iNat project title
 * @return {string | undefined} PascalCase tag, or undefined
 */
function deriveHashtag(title?: string): string | undefined {
  if (!title) return undefined;

  const words = title
    .replace(ORG_TITLE_PREFIX, "")
    // Anything that isn't a letter or digit is a word break — this drops the
    // "!" in "The Big Rock Pool Challenge!" and the " - " separators.
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 0)
    // Preserve words that already carry internal capitals ("BioBlitz", "CBF")
    // rather than flattening them to "Bioblitz" / "Cbf".
    .map((w) => (/[A-Z]/.test(w.slice(1)) ? w : w.charAt(0).toUpperCase() + w.slice(1)));

  if (words.length === 0) return undefined;

  let tag = "";
  for (const word of words) {
    if (tag.length + word.length > MAX_HASHTAG_LENGTH) break;
    tag += word;
  }
  // A single first word longer than the cap leaves tag empty. There is no
  // word boundary to truncate at, so cut it — better a clipped tag than none.
  return tag || words[0].slice(0, MAX_HASHTAG_LENGTH);
}

/**
 * Convert an iNat child project payload into the app's AppEvent shape.
 *
 * @param {INatChildProject} p iNat sub-project from the umbrella response
 * @param {Map<number, string>} placeNames resolved iNat place display names keyed by place_id
 * @return {AppEvent} domain event used by the frontend
 */
function toAppEvent(p: INatChildProject, placeNames: Map<number, string>): AppEvent {
  const { startsAt, endsAt } = deriveDates(p.rule_preferences);
  const { meta, cleanedDescription } = parseEventMeta(p.description || undefined);
  // Preferred location source order: admin override in [rockpool] block,
  // iNat place name resolved from place_id, then iNat project location field
  // (typically a "lat,lng" string — last-resort fallback).
  const placeName = p.place_id ? placeNames.get(p.place_id) : undefined;
  const location = meta.location || placeName || p.location || undefined;
  return {
    slug: p.slug,
    title: p.title,
    location,
    description: cleanedDescription,
    headerImageUrl: p.header_image_url || undefined,
    iconUrl: p.icon || undefined,
    inatProjectId: String(p.id),
    startsAt,
    endsAt,
    liveStartsAt: meta.liveStartsAt,
    liveEndsAt: meta.liveEndsAt,
    verifyEndsAt: meta.verifyEndsAt,
    meetingPoint: meta.meetingPoint,
    contact: meta.contact,
    bring: meta.bring,
    hub: meta.hub,
    hashtag: meta.hashtag || deriveHashtag(p.title),
    placeId: p.place_id,
    isTest: false,
    isBioblitz: true,
  };
}

export const getEvents = onCall({ region: "europe-west2" }, async (request: CallableRequest) => {
  if (!request.auth) {
    throw new HttpsError("failed-precondition", "The function must be called while authenticated.");
  }

  const url = `${INAT_API}/projects/${UMBRELLA_PROJECT_ID}?rule_details=true`;
  let payload: { results?: INatUmbrella[] };
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`iNat HTTP ${res.status}`);
    payload = (await res.json()) as { results?: INatUmbrella[] };
  } catch (err) {
    logger.error("Failed to fetch iNat umbrella project", err);
    throw new HttpsError("internal", "Failed to fetch events from iNaturalist.");
  }

  const umbrella = payload.results?.[0];
  if (!umbrella) {
    logger.warn("Umbrella project response had no results", { url });
    return [];
  }

  const rules = umbrella.project_observation_rules ?? [];

  const placeIds = new Set<number>();
  for (const rule of rules) {
    const pid = rule.project?.place_id;
    if (typeof pid === "number") placeIds.add(pid);
  }
  const placeNames = await fetchPlaceNames([...placeIds]);

  const events: AppEvent[] = [];
  for (const rule of rules) {
    if (rule.operator !== "in_project?" || !rule.project) continue;
    const event = toAppEvent(rule.project, placeNames);
    if (event.startsAt) events.push(event);
  }

  logger.info(`Returning ${events.length} events from umbrella ${UMBRELLA_PROJECT_ID}`);
  return events;
});

/**
 * Batch-resolve iNat place IDs to their display names. Returns an empty map
 * on failure or when no IDs are supplied — callers fall back to the project's
 * own `location` field. iNat's batch endpoint accepts a comma-separated list.
 *
 * @param {number[]} ids unique iNat place IDs to resolve
 * @return {Promise<Map<number, string>>} display name keyed by place ID
 */
export async function fetchPlaceNames(ids: number[]): Promise<Map<number, string>> {
  const map = new Map<number, string>();
  if (ids.length === 0) return map;
  try {
    const res = await fetch(`${INAT_API}/places/${ids.join(",")}`);
    if (!res.ok) {
      logger.warn(`fetchPlaceNames HTTP ${res.status}`);
      return map;
    }
    const payload = (await res.json()) as { results?: INatPlace[] };
    for (const place of payload.results ?? []) {
      const name = place.display_name || place.name;
      if (typeof place.id === "number" && name) map.set(place.id, name);
    }
  } catch (err) {
    logger.warn("fetchPlaceNames failed", err);
  }
  return map;
}
