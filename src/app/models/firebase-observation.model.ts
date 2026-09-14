export interface FirebaseObservation {
  id: number;
  userId?: string;
  /**
   * iNat `user.name` (real name). Often unset, so fall back to `userId`
   * (the login).
   */
  userName?: string | null;
  name: string;
  scientificName: string;
  imageUrl: string | null;
  taxonImg: string | null;
  taxonId: number;
  /**
   * iNat taxon rank for `taxonId`, e.g. `"species"`, `"subspecies"`.
   * Populated by the sync pipeline; older obs docs may lack it.
   */
  taxonRank?: string | null;
  /** Slash-separated parent taxon ids root → immediate parent. */
  taxonAncestry?: string | null;
  status?: string;
  timestamp: Date;
  score: number;
  actualScore: number | null;
  inatUrl?: string;
  eventId?: string;
  teamId?: string;
}

/**
 * Public iNaturalist page for an observation. Built from `id` because
 * `syncObservations` never writes `inatUrl`, so most docs lack it.
 */
export function inatObservationUrl(id: number): string {
  return `https://www.inaturalist.org/observations/${id}`;
}
