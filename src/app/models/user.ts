import { Timestamp } from "@angular/fire/firestore";

export interface UserKeys {
    authToken: string;
    apiToken: string;
}

export interface INatUser {
    login: string;
    email: string;
    id: number;
    password?: string;
    password_confirmation?: string;
    time_zone?: string;
    tos_privacy_guidelines?: boolean;
    pi_consent?: boolean;
    data_transfer_consent?: boolean;
    preferred_observation_license?: string;
    preferred_photo_license?: string;
    preferred_sound_license?: string;
    observations_count: number;
    [key: string]: any;
}

export interface UserData {
    auth_token: string;
    api_token: string;
    inat_user_id: number;
    /**
     * iNat `login` handle. Stored because observations key their recorder by
     * login (`FirebaseObservation.userId`, written from `obs.user.login` in
     * syncObservations), while `inat_user_id` is numeric — so without this
     * there is no shared identifier to match a record against its recorder.
     * Optional: user docs created before sharing shipped won't have it, and
     * are backfilled on next sign-in.
     */
    login?: string;
    token_timestamp: Timestamp;
    email: string;
  totalGames?: number;
  totalObservations?: number;
}

export interface UserConnections {
    teams?: {[key:string]: string}[],
    events?: string[]
}

export interface Favourite {
    id: number;
    type: string;
}

export const RP_TIMEZONE = 'London';
