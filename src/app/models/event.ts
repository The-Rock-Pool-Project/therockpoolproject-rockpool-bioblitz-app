import { Timestamp } from "@angular/fire/firestore";

/**
 * A single participant entry in `events/{slug}.participants`, keyed by uid.
 * Captures the head-count declared on event join for funder reporting.
 */
export interface EventParticipant {
  email: string;
  childrenCount: number;
  joinedAt: Timestamp;
}

/**
 * Per-event Firestore membership doc at `events/{slug}`.
 * Written by `EventService.addToEvent`. Read by `getFBEvent` / `isUserAMember`.
 * firestore.rules enforces the schema: only `date`, `members`, `inatIds` and
 * the optional `participants` map.
 */
export interface FbEvent {
  date: Timestamp;
  members: string[];
  inatIds: number[];
  participants?: { [uid: string]: EventParticipant };
}
