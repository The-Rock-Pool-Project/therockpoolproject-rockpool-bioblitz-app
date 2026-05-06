import { Timestamp } from "@angular/fire/firestore";

export interface WebflowEvent {
  id: string,
  lastPublished: Date | string,
  lastUpdated: Date | string,
  createdOn: Date | string,
  fieldData: {
    "date---helps-us-only-shows-upcoming-events-we-cant-do-this-using-the-date-and-time-field": Date | string,
    "this-is-not-a-bioblitz": boolean,
    "test-event": boolean,
    price: string,
    name: string,
    date: string,
    duration: string,
    location: string,
    thumbnail: WebflowImage,
    "main-image": WebflowImage,
    slug: string,
    "post-body-2": string,
    "short-description-2": string,
    "project-id": string
    "exact-time-the-blitz-game-will-start": Date | string
  }
}


export interface WebflowImage {
    fileId: string;
    url: string;
    alt: string | null;
}

export interface WebflowResponse {
    items: WebflowEvent[]
}


export interface FbEvent {
  date: Timestamp;
  members: string[];
  inatIds: number[];
}