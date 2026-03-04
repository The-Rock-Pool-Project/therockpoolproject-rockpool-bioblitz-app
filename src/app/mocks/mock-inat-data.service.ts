import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable, of } from 'rxjs';
import { MOCK_OBSERVATIONS, MOCK_USER_UID, MOCK_TEAM_CODE, MOCK_EVENT_SLUG } from './mock-data';

@Injectable()
export class MockInatDataService {
  private observationWatch = new BehaviorSubject<number>(MOCK_OBSERVATIONS.length);

  public async getObservations(_ids: number[], _startTime?: Date, _endTime?: Date, _taxon?: number[]): Promise<any[]> {
    return [...MOCK_OBSERVATIONS];
  }

  public async uploadObservation(species_guess: string, taxonId: number, _lat?: number, _lng?: number, _date?: Date): Promise<any> {
    return {
      id: 300000 + Math.floor(Math.random() * 1000),
      taxon: { id: taxonId, name: species_guess, preferred_common_name: species_guess },
      photos: [],
      quality_grade: 'casual',
      observed_on: new Date(),
      created_at: new Date(),
      user: { login: 'mock-user', id: 99001 },
      uri: 'https://www.inaturalist.org/observations/300000',
    };
  }

  public async uploadImage(_observationId: number | null, _blob: Blob): Promise<any> {
    return { id: 1 };
  }

  public async updateObservation(_observationId: number, _taxonId: number): Promise<void> {}

  public async getObservation(observationId: number): Promise<any> {
    const found = MOCK_OBSERVATIONS.find(o => o.id === observationId);
    return found || { id: observationId, taxon: {}, photos: [] };
  }

  public async getSpeciesSuggestions(_blob: Blob, _lat?: number, _lng?: number, _taxonId?: number): Promise<number[]> {
    return [117932, 52391, 117845];
  }

  public async getTaxaByIds(taxonIds: number[]): Promise<any[]> {
    return taxonIds.map(id => ({
      id,
      rank: 'species',
      name: `Taxon ${id}`,
      preferred_common_name: `Common Name ${id}`,
      default_photo: { medium_url: null, license_code: null },
      observations_count: 100,
    }));
  }

  public async getTaxa(taxonIds: number[], _page?: number): Promise<any[]> {
    return this.getTaxaByIds(taxonIds);
  }

  public async getUkTaxa(_page?: number, _taxonIds?: number[]): Promise<any[]> {
    return this.getTaxaByIds([117932, 52391, 117845, 50723, 117736]);
  }

  public async searchTaxa(query: string): Promise<any[]> {
    if (!query || query.length < 3) return [];
    return [
      { id: 117932, name: 'Patella vulgata', preferred_common_name: 'Common Limpet', rank: 'species', default_photo: { medium_url: null } },
      { id: 52391, name: 'Actinia equina', preferred_common_name: 'Beadlet Anemone', rank: 'species', default_photo: { medium_url: null } },
    ];
  }

  public async saveObservationToFirebase(..._args: any[]): Promise<void> {}

  public async getSavedObservationFromFirebase(_userId: string, observationId: number): Promise<any> {
    return MOCK_OBSERVATIONS.find(o => o.id === observationId) || null;
  }

  public obsWatchByProp(_prop: string, _teamId: string): BehaviorSubject<number> {
    return this.observationWatch;
  }

  public setUserProject(_projectID: number): Promise<any> {
    return Promise.resolve({});
  }

  public findProject(_projectSlug: string): Promise<any> {
    return Promise.resolve([]);
  }

  public getUserAndTeamObservations(
    eventSlug: string,
    userId?: string,
    teamId?: string
  ): { userObservations$?: Observable<any[]>; teamObservations$?: Observable<any[]> } {
    const userObs = MOCK_OBSERVATIONS.filter(o => o.userId === userId && o.eventId === eventSlug);
    const teamObs = MOCK_OBSERVATIONS.filter(o => o.teamId === teamId && o.eventId === eventSlug);
    return {
      userObservations$: userId ? of(userObs) : undefined,
      teamObservations$: teamId ? of(teamObs) : undefined,
    };
  }

  public getFirebaseObservationsByEvent(eventSlug: string): Observable<any[]> {
    return of(MOCK_OBSERVATIONS.filter(o => o.eventId === eventSlug));
  }

  public async refetchAPIToken(): Promise<any> {
    return Promise.resolve();
  }
}
