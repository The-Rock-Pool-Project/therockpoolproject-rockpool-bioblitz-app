import { Timestamp } from "@angular/fire/firestore";

/**
 * Per-event Firestore membership doc at `events/{slug}`.
 * Written by `EventService.addToEvent`. Read by `getFBEvent` / `isUserAMember`.
 * Schema is enforced by firestore.rules — keep these three fields only.
 */
export interface FbEvent {
  date: Timestamp;
  members: string[];
  inatIds: number[];
}
