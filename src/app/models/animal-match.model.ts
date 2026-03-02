export interface AnimalMatch {
  id: number;
  name: string;
  scientificName: string;
  default_photo?: {
    medium_url: string;
    license_code: string;
  };
  observations_count: number;
}
