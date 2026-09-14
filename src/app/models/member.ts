import { Timestamp } from '@angular/fire/firestore';

/**
 * Stored at `members/{uid}` in Firestore. Owner-create + owner-read only;
 * client cannot update or delete (rules enforce immutability). The
 * `deleteAccount` Cloud Function uses Admin SDK to anonymise on deletion.
 */
export interface Member {
  /** 1-50 chars, required. */
  firstName: string;
  /** 1-50 chars, required. */
  lastName: string;
  /** Copied from iNat profile at registration. */
  email: string;
  /** UK postcode, uppercased + trimmed. Validated via UK regex on form. */
  postcode: string;
  /** `hubs/{hubId}` doc ID. */
  hub: string;
  /** When the user accepted T&Cs. */
  tncsAcceptedAt: Timestamp;
  /** When the member doc was first written. */
  createdAt: Timestamp;
  /** Numeric iNat user ID, for cross-app member lookups. */
  inatUserId: number;
}

/** Form payload before Firestore-side timestamps are stamped. */
export type MemberInput = Omit<Member, 'createdAt' | 'tncsAcceptedAt'>;

export interface Hub {
  /** Doc ID, slugified from name. */
  id: string;
  /** Display name shown in form dropdown. */
  name: string;
  /** Lower number = higher in dropdown. */
  displayOrder: number;
  /** Inactive hubs are filtered out by HubService. */
  active: boolean;
  /** Optional public URL for the hub. */
  url?: string;
  /** Optional hub contact email used in event-join confirmation emails. */
  email?: string;
  /**
   * iNat place id for this hub's location. Used server-side to attribute
   * events to hubs (functions/src/onEventJoin.ts, functions/src/hubStats.ts).
   */
  inatPlaceId?: number;
  /**
   * Alternative names for attributing events with no place id. Hubs are
   * named after beaches ("Castle Beach") but slugs use the town
   * ("brpc-falmouth-oct-2025"). See functions/src/hubStats.ts.
   */
  aliases?: string[];
}
