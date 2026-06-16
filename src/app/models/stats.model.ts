import { Timestamp } from "@angular/fire/firestore";

export interface TeamStats {
  teamId: string;
  eventId: string;
  observationCount: number;
  potentialScore: number;
  actualScore: number;
  updatedAt?: Timestamp;
  createdAt: Timestamp;
}

export interface UserStats {
  eventId: string;
  observationCount: number;
  potentialScore: number;
  actualScore: number;
  userId: string;
  /**
   * iNat real-name from `user.name`. Populated by the sync pipeline when the
   * user has it set in their iNat profile. Optional — many iNat users never
   * fill it in. UI consumers should prefer this when present and fall back
   * to `userId` (the iNat login).
   */
  userName?: string | null;
  updatedAt?: Timestamp;
  createdAt: Timestamp;
}

export interface CreatureStats {
  eventId: string;
  taxonId: number;
  commonName: string;
  latinName: string;
  imageUrl: string | null;
  count: number;
}
