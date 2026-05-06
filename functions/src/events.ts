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
  isTest?: boolean;
  isBioblitz: boolean;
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
  rule_preferences?: INatRulePreference[];
}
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
    return { startsAt: new Date(d1).toISOString(), endsAt: d2 ? new Date(d2).toISOString() : undefined };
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

/**
 * Convert an iNat child project payload into the app's AppEvent shape.
 *
 * @param {INatChildProject} p iNat sub-project from the umbrella response
 * @return {AppEvent} domain event used by the frontend
 */
function toAppEvent(p: INatChildProject): AppEvent {
  const { startsAt, endsAt } = deriveDates(p.rule_preferences);
  return {
    slug: p.slug,
    title: p.title,
    location: p.location || undefined,
    description: p.description || undefined,
    headerImageUrl: p.header_image_url || undefined,
    iconUrl: p.icon || undefined,
    inatProjectId: String(p.id),
    startsAt,
    endsAt,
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
  const events: AppEvent[] = [];
  for (const rule of rules) {
    if (rule.operator !== "in_project?" || !rule.project) continue;
    const event = toAppEvent(rule.project);
    if (event.startsAt) events.push(event);
  }

  logger.info(`Returning ${events.length} events from umbrella ${UMBRELLA_PROJECT_ID}`);
  return events;
});
