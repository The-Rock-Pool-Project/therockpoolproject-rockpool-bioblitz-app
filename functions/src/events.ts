import {HttpsError, onCall} from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { WebflowClient } from "webflow-api";

export const getEvents = onCall({
  region: "europe-west2",
  secrets: ["WEBFLOW_ACCESS_TOKEN"],
}, (request: any) => {
  if (!request.auth) throw new HttpsError("failed-precondition", "The function must be called while authenticated.");
  const token: string = process.env.WEBFLOW_ACCESS_TOKEN ? process.env.WEBFLOW_ACCESS_TOKEN : "";
  const webflow = new WebflowClient({ accessToken: token });

  return webflow.collections.items.listItemsLive("6761e748382f7a483dc6c354").then((resp) => {
    const events = resp.items?.filter((event) => {
      const date: Date = new Date(event.fieldData["date---helps-us-only-shows-upcoming-events-we-cant-do-this-using-the-date-and-time-field"]);
      const now = new Date();
      logger.info(date, now, date > now);
      const includeTest = process.env.ENVIRONMENT != "prod" || event.fieldData["test-event"] == false;
      const includePast = process.env.ENVIRONMENT != "prod" || date > new Date(2025, 8, 14);
      return event.fieldData["this-is-not-a-bioblitz"] == false && includeTest && includePast;
    });
    return events;
  }).catch((error) => {
    logger.error(error);
  });
});
