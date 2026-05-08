import * as logger from "firebase-functions/logger";
import { defineSecret } from "firebase-functions/params";

const ML_BASE_URL = "https://connect.mailerlite.com/api";

/**
 * MailerLite API key, stored in Google Secret Manager. Bind into a function
 * with `secrets: [mailerliteApiKey]` so the runtime can read its value.
 * Set with: `firebase functions:secrets:set MAILERLITE_API_KEY --project <alias>`.
 */
export const mailerliteApiKey = defineSecret("MAILERLITE_API_KEY");

export const MEMBERS_GROUP_ID = "186891471893300520";
export const LEGACY_FOLLOWUP_GROUP_ID = "176396691452200328";

export interface MailerLiteSubscriber {
  id: string;
  fields: Record<string, string>;
}

/**
 * Pause execution for the given number of milliseconds. Used between
 * MailerLite API calls to respect their per-subscriber cooldown semantics
 * when rotating automations.
 *
 * @param {number} ms - Delay in milliseconds.
 * @return {Promise<void>}
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Build authenticated headers for a MailerLite API call. Reads the API
 * key from `process.env.MAILERLITE_API_KEY`.
 *
 * @return {Headers | null} Headers object, or null if the API key is missing.
 */
function authHeaders(): Headers | null {
  let apiKey: string | undefined;
  try {
    apiKey = mailerliteApiKey.value();
  } catch {
    apiKey = process.env.MAILERLITE_API_KEY;
  }
  if (!apiKey) {
    logger.error("MAILERLITE_API_KEY is not set");
    return null;
  }
  const headers = new Headers();
  headers.set("Authorization", `Bearer ${apiKey}`);
  headers.set("Content-Type", "application/json");
  headers.set("Accept", "application/json");
  return headers;
}

/**
 * Create or update a subscriber in MailerLite. Maps to the v2
 * `POST /api/subscribers` upsert endpoint.
 *
 * @param {string} email - Subscriber email address.
 * @param {Record<string, string>} fields - Custom fields keyed by MailerLite field key.
 * @param {string} [firstName] - Optional first name (mapped to MailerLite `name`).
 * @param {string} [lastName] - Optional last name (mapped to MailerLite `last_name`).
 * @return {Promise<{id: string} | null>} Subscriber id on success, null on failure.
 */
export async function upsertSubscriber(
  email: string,
  fields: Record<string, string>,
  firstName?: string,
  lastName?: string,
): Promise<{ id: string } | null> {
  const headers = authHeaders();
  if (!headers) return null;

  const body: Record<string, unknown> = { email, fields };
  if (firstName) body.fields = { ...fields, name: firstName };
  if (lastName) body.fields = { ...(body.fields as Record<string, string>), last_name: lastName };

  try {
    const res = await fetch(`${ML_BASE_URL}/subscribers`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      logger.error(`MailerLite upsertSubscriber failed: ${res.status} ${res.statusText}`);
      return null;
    }
    const json = await res.json() as { data?: { id?: string } };
    const id = json?.data?.id;
    if (!id) {
      logger.error("MailerLite upsertSubscriber returned no id", { json });
      return null;
    }
    return { id };
  } catch (err) {
    logger.error("MailerLite upsertSubscriber error", err);
    return null;
  }
}

/**
 * Look up a subscriber by email. Returns null if not found (404) or on error.
 *
 * @param {string} email - Subscriber email address.
 * @return {Promise<MailerLiteSubscriber | null>} Subscriber data or null.
 */
export async function findSubscriber(email: string): Promise<MailerLiteSubscriber | null> {
  const headers = authHeaders();
  if (!headers) return null;

  try {
    const res = await fetch(`${ML_BASE_URL}/subscribers/${encodeURIComponent(email)}`, {
      method: "GET",
      headers,
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      logger.error(`MailerLite findSubscriber failed: ${res.status} ${res.statusText}`);
      return null;
    }
    const json = await res.json() as { data?: MailerLiteSubscriber };
    return json?.data ?? null;
  } catch (err) {
    logger.error("MailerLite findSubscriber error", err);
    return null;
  }
}

/**
 * Add a subscriber to a MailerLite group. Triggers any automations that
 * are wired to that group.
 *
 * @param {string} subscriberId - MailerLite subscriber id.
 * @param {string} groupId - MailerLite group id.
 * @return {Promise<boolean>} True on success.
 */
export async function assignToGroup(subscriberId: string, groupId: string): Promise<boolean> {
  const headers = authHeaders();
  if (!headers) return false;

  try {
    const res = await fetch(`${ML_BASE_URL}/subscribers/${subscriberId}/groups/${groupId}`, {
      method: "POST",
      headers,
    });
    if (!res.ok) {
      logger.error(`MailerLite assignToGroup failed: ${res.status} ${res.statusText}`);
      return false;
    }
    return true;
  } catch (err) {
    logger.error("MailerLite assignToGroup error", err);
    return false;
  }
}

/**
 * Remove a subscriber from a MailerLite group. Used to reset the group
 * before re-assigning so a follow-up automation re-fires.
 *
 * @param {string} subscriberId - MailerLite subscriber id.
 * @param {string} groupId - MailerLite group id.
 * @return {Promise<boolean>} True on success.
 */
export async function unassignFromGroup(subscriberId: string, groupId: string): Promise<boolean> {
  const headers = authHeaders();
  if (!headers) return false;

  try {
    const res = await fetch(`${ML_BASE_URL}/subscribers/${subscriberId}/groups/${groupId}`, {
      method: "DELETE",
      headers,
    });
    if (!res.ok) {
      logger.error(`MailerLite unassignFromGroup failed: ${res.status} ${res.statusText}`);
      return false;
    }
    return true;
  } catch (err) {
    logger.error("MailerLite unassignFromGroup error", err);
    return false;
  }
}
