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
