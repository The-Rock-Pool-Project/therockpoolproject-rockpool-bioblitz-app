import { onCall, CallableRequest, HttpsError } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { getAuth } from "firebase-admin/auth";

interface INatTokenRequest {
  code: string;
}

interface CustomTokenRequest {
  inatAccessToken: string;
}

interface INatTokenResponse {
  access_token?: string;
  token_type?: string;
  scope?: string;
  created_at?: number;
  error?: string;
  error_description?: string;
}

interface INatUserEdit {
  id?: number;
  login?: string;
}

/**
 * Exchanges an iNaturalist OAuth authorization code for an access token.
 * Intentionally unauthenticated — this is the OAuth callback step, the user
 * does not yet hold a Firebase credential. The iNat server validates our
 * client_secret + the code's single-use lifetime, so the worst a hostile
 * caller can do is burn a (single-use) OAuth code they already possessed.
 */
export const getINatToken = onCall({
  region: "europe-west2",
}, async (request: CallableRequest<INatTokenRequest>): Promise<INatTokenResponse> => {
  const code = request.data?.code;
  if (!code || typeof code !== "string") {
    throw new HttpsError("invalid-argument", "Missing OAuth code");
  }

  const payload = {
    client_id: process.env.INAT_APP_ID,
    code,
    client_secret: process.env.INAT_SECRET,
    redirect_uri: process.env.INAT_REDIRECT_URI,
    grant_type: "authorization_code",
  };

  let resp: Response;
  try {
    resp = await fetch("https://www.inaturalist.org/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    logger.error("iNat OAuth exchange network error", err);
    throw new HttpsError("unavailable", "Could not reach iNaturalist");
  }

  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    logger.warn("iNat OAuth exchange rejected", { status: resp.status, body: text.slice(0, 200) });
    throw new HttpsError("permission-denied", "iNaturalist rejected the OAuth code");
  }

  return await resp.json() as INatTokenResponse;
});

/**
 * Mints a Firebase custom token for the iNat user identified by the supplied
 * iNat access token. Previous implementation accepted an arbitrary `uid` from
 * the client, which let any caller mint a token for any user (account
 * takeover). Now the server resolves the login itself by calling iNat's
 * `/users/me` with the caller's access token, so a successful token mint
 * proves the caller controls that iNat account.
 */
export const createCustomToken = onCall({
  region: "europe-west2",
}, async (request: CallableRequest<CustomTokenRequest>): Promise<string> => {
  const accessToken = request.data?.inatAccessToken;
  if (!accessToken || typeof accessToken !== "string") {
    throw new HttpsError("invalid-argument", "Missing iNaturalist access token");
  }

  // Use the inaturalist.org site endpoint (not api.inaturalist.org/v1) — the
  // OAuth access_token works as a bearer here, whereas the v1 API requires a
  // separate JWT api_token that the client only fetches later in the flow.
  let meResp: Response;
  try {
    meResp = await fetch("https://www.inaturalist.org/users/edit.json", {
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "Accept": "application/json",
      },
    });
  } catch (err) {
    logger.error("iNat /users/edit network error", err);
    throw new HttpsError("unavailable", "Could not reach iNaturalist");
  }

  if (!meResp.ok) {
    logger.warn("iNat /users/edit rejected access token", { status: meResp.status });
    throw new HttpsError("permission-denied", "iNaturalist access token rejected");
  }

  const me = await meResp.json() as INatUserEdit;
  const login = me.login;
  if (!login) {
    logger.error("iNat /users/edit returned no login", { body: me });
    throw new HttpsError("internal", "iNaturalist returned no login for caller");
  }

  try {
    return await getAuth().createCustomToken(login);
  } catch (err) {
    logger.error("createCustomToken admin SDK failed", err);
    throw new HttpsError("internal", "Could not mint custom token");
  }
});
