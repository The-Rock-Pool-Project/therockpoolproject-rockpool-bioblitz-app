export interface FirebaseObservation {
  id: number;
  userId?: string;
  name: string;
  scientificName: string;
  imageUrl: string | null;
  taxonImg: string | null;
  taxonId: number;
  status?: string;
  timestamp: Date;
  score: number;
  actualScore: number | null;
  inatUrl?: string;
  eventId?: string;
  teamId?: string;
}
