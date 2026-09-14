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
     * iNat `login` handle, used to match observations to their recorder
     * (`FirebaseObservation.userId` is the login). Older docs lack it until
     * the next sign-in backfills it.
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
