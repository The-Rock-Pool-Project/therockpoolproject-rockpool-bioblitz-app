import { INatUser } from "./user";

export interface Observation {
    quality_grade: string;
    time_observed_at: string;
    uuid: string;
    id: number;
    taxon: Taxonomy;
    photos: InatPhoto[];
    observed_on: Date;
    created_at: Date;
    user: INatUser;
    uri: string;
    [key: string]: any;
}

export enum Rank {
    SPECIES = 'species',
    KINGDOM = 'kingdom',
    CLASS = 'class'
}

export enum Licence {
    CCBYNC = 'cc-by-nc'
}

export interface InatPhoto {
    id: number;
    license_code: Licence;
    attribution: string;
    url: string;
    original_dimensions: {
        height: number;
        width: number;
    },
    square_url: string;
    medium_url: string;
}

export interface Taxonomy {
    id: number;
    rank: Rank;
    rank_level: number,
    iconic_taxon_id: number;
    name: string;
    parent_id: number;
    ancestry: string;
    extinct: boolean;
    default_photo: InatPhoto;
    taxon_changes_count: number;
    taxon_schemes_count: number;
    atlas_id: number;
    wikipedia_url: string;
    iconic_taxon_name: string;
    preferred_common_name: string;
    observations_count: number;
    display_name?: string;
    native: boolean;
    endemic: boolean;
    introduced: boolean;
    [key: string]: any;
}


export interface ResultWrap {
    total_results: number;
    page: number;
    per_page: number;
    results: Taxonomy[] | Observation[];
}

export interface Vision {
    original_combined_score: number,
    original_geo_score: number,
    seen_nearby: boolean,
    taxon: {
        id: number,
        name: string,
        preferred_common_name: string
    }
    visually_similar: boolean
}

export const iNatTaxa = [47178, 48220, 57774, 50863, 47115, 85493, 47797, 47491, 47549, 130868, 48824];