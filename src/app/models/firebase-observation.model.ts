export interface FirebaseObservation {
  id: number;
  userId?: string;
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
