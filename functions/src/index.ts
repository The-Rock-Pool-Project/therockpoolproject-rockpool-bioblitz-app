/**
 * Import function triggers from their respective submodules:
 *
 * import {onCall} from "firebase-functions/v2/https";
 * import {onDocumentWritten} from "firebase-functions/v2/firestore";
 * import {onSchedule} from "firebase-functions/v2/scheduler";
 *
 * See a full list of supported triggers at https://firebase.google.com/docs/functions
 */

import { initializeApp } from "firebase-admin/app";
import { createCustomToken, getINatToken } from "./token";
import { getEvents } from "./events";
import { syncObservations, forceEventSync } from "./syncObservations";
import { sendFinalResults } from "./sendFinalResults";

import { deleteAccount } from "./deleteAccount";
import { onMemberRegistration } from "./onMemberRegistration";
import { triggerPostEventFollowUp } from "./triggerPostEventFollowUp";
import { onEventJoin } from "./onEventJoin";
import { lookupSubscriberByEmail } from "./lookupSubscriberByEmail";
import { onTeamMembersChanged } from "./onTeamMembersChanged";
import { getEventAttendees } from "./getEventAttendees";
import { shareImageProxy } from "./shareImageProxy";
import { rebuildHubStats } from "./hubStats";
import { rebuildUserBadges } from "./badges";
import { refreshHubCounts, refreshHubCountsScheduled } from "./hubInatCounts";

initializeApp();

exports.getINatToken = getINatToken;
exports.createCustomToken = createCustomToken;
exports.getEvents = getEvents;
exports.syncObservations = syncObservations;
exports.forceEventSync = forceEventSync;
exports.deleteAccount = deleteAccount;
exports.sendFinalResults = sendFinalResults;
exports.onMemberRegistration = onMemberRegistration;
exports.triggerPostEventFollowUp = triggerPostEventFollowUp;
exports.onEventJoin = onEventJoin;
exports.lookupSubscriberByEmail = lookupSubscriberByEmail;
exports.onTeamMembersChanged = onTeamMembersChanged;
exports.getEventAttendees = getEventAttendees;
exports.shareImageProxy = shareImageProxy;
exports.rebuildHubStats = rebuildHubStats;
exports.rebuildUserBadges = rebuildUserBadges;
exports.refreshHubCounts = refreshHubCounts;
exports.refreshHubCountsScheduled = refreshHubCountsScheduled;

