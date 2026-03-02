import { Timestamp } from "@angular/fire/firestore";

export interface Team {
    code: string;
    teamName: string;
    creator: string;
    members: string[];
    inatUsers: number[];
    createdAt: Timestamp;
    eventId: string;
    projectId: string;
    id?: string;
}