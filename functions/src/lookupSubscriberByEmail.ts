import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { findSubscriber, mailerliteApiKey } from "./services/mailerlite";

export interface PrefillResult {
  firstName: string | null;
  lastName: string | null;
  postcode: string | null;
  hub: string | null;
}

/**
 * HTTPS callable that looks up the calling user's MailerLite subscriber
 * record and returns pre-fill values for the registration form. The email
 * is read from the auth token — any client-supplied email in the payload
 * is ignored to prevent attackers from probing other users' details.
 * Returns null when the user has no MailerLite record or the lookup fails.
 */
export const lookupSubscriberByEmail = onCall(
  {
    region: "europe-west2",
    secrets: [mailerliteApiKey],
  },
  async (request): Promise<PrefillResult | null> => {
    if (!request.auth) {
      throw new HttpsError("failed-precondition", "Authentication required");
    }
    const email = request.auth.token.email;
    if (!email) {
      logger.warn(
        `lookupSubscriberByEmail: uid ${request.auth.uid} has no email claim`,
      );
      return null;
    }

    const subscriber = await findSubscriber(email);
    if (!subscriber) return null;

    const f = subscriber.fields ?? {};
    return {
      firstName: f.name ?? null,
      lastName: f.last_name ?? null,
      postcode: f.z_i_p ?? null,
      hub: f.home_hub ?? null,
    };
  },
);
