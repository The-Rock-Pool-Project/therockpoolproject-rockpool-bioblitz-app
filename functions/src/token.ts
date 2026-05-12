import { onCall, CallableRequest } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { getAuth } from "firebase-admin/auth";

interface INatTokenRequest {
  code: string;
}

interface CustomTokenRequest {
  uid: string;
}

export const getINatToken = onCall({
  region: "europe-west2",
}, (request: CallableRequest<INatTokenRequest>) => {
  // if (!request.auth) throw new HttpsError("permission-denied", "The caller must be authenticated.");

  const payload = {
    "client_id": process.env.INAT_APP_ID,
    "code": request.data.code,
    "client_secret": process.env.INAT_SECRET,
    "redirect_uri": process.env.INAT_REDIRECT_URI,
    "grant_type": "authorization_code",
  };
  const headers: Headers = new Headers();
  headers.set("Content-Type", "application/json");
  headers.set("Accept", "application/json");
  const apiReq = new Request("https://www.inaturalist.org/oauth/token", {
    method: "POST",
    headers: headers,
    body: JSON.stringify(payload),
  });

  return fetch(apiReq).then((resp) => {
    return resp.json();
  }).catch((err) => {
    logger.error(err);
  });
});

export const createCustomToken = onCall({
  region: "europe-west2",
}, (request: CallableRequest<CustomTokenRequest>) => {
  logger.log(request.data);
  return getAuth().createCustomToken(request.data.uid).then((customToken) => {
    return customToken;
  }).catch((error) => {
    console.log("Error creating custom token:", error);
  });
});
