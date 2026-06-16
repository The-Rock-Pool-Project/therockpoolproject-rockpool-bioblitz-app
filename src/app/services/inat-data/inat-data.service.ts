import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { UserService } from '../user/user.service';
import { AuthService } from '../auth/auth.service';
import {lastValueFrom, Observable, throwError, timer} from 'rxjs';
import { timeout, map, retry } from 'rxjs/operators';
import * as Sentry from '@sentry/angular';
import { environment } from 'src/environments/environment';
import {
  Firestore,
  doc,
  setDoc,
  getDoc,
  where,
  query,
  collection,
  collectionData,
  orderBy
} from '@angular/fire/firestore';
import { UkScoreService } from 'src/app/services/uk-score/uk-score.service';
import { RarityDatasetService } from 'src/app/services/rarity-dataset/rarity-dataset.service';
import { Observation, ResultWrap, Taxonomy } from 'src/app/models/inat';
import { FirebaseObservation } from 'src/app/models/firebase-observation.model';
import { InatAuthService } from '../inat-auth/inat-auth.service';
import { GUIDE_TAXON_IDS } from '../../constants/taxa.constants'


@Injectable({ providedIn: 'root' })
export class InatDataService {
  private httpClient = inject(HttpClient);
  private userService = inject(UserService);
  private firestore = inject(Firestore);
  private authService = inject(AuthService);
  private inatAuthService = inject(InatAuthService);
  private ukScoreService = inject(UkScoreService);
  private rarityDataset = inject(RarityDatasetService);


  /**
   * Wraps an iNaturalist HTTP request with a light retry-with-backoff:
   * retries 429 and 5xx up to twice with exponential backoff + jitter.
   * Other errors (including 401, handled separately) are rethrown untouched.
   * Each retry attempt is recorded as a Sentry breadcrumb.
   */
  private withInatRetry<T>(obs$: Observable<T>): Observable<T> {
    return obs$.pipe(
      retry({
        count: 2,
        delay: (error, retryCount) => {
          const status = (error as { status?: number })?.status ?? 0;
          const retryable = status === 429 || (status >= 500 && status < 600);
          if (!retryable) return throwError(() => error);
          Sentry.addBreadcrumb({
            category: 'inat-retry',
            level: 'warning',
            message: 'Retrying iNaturalist request',
            data: { status, attempt: retryCount },
          });
          const backoff = Math.pow(2, retryCount) * 1000 + Math.floor(Math.random() * 1000);
          return timer(backoff);
        },
      })
    );
  }

  private async getHeaders(): Promise<HttpHeaders> {
    const uid = this.authService.getCurrentUserUid();
    if (!uid) throw new Error('No user logged in');

    if (!this.userService.userData) {
      await this.userService.getDetails(uid);
    }

    const token = this.userService.userData?.api_token;
    if (!token) throw new Error('No valid API token found in user data!');

    return new HttpHeaders({ Authorization: `Bearer ${token}` });
  }

  public async getObservations(ids: number[], startTime?: Date, endTime?: Date, taxon?: number[]): Promise<FirebaseObservation[]> {
    const headers = await this.getHeaders();
    let params = {
      user_id: ids.toString(),
    }
    if (startTime && endTime) {
      params = Object.assign(params, {
        d1: startTime.toISOString(),
        d2: endTime.toISOString()
      });
    }
    if (taxon) Object.assign(params, { taxon_ids: taxon });
    const results: Observation[] = await this.fetchObservations(params);

    return results.map((obs: Observation) => {
      const taxon = obs.taxon || {};
      const imageUrl = obs.photos[0]?.url;
      const points = this.rarityDataset.pointsForTaxon(
        taxon.id ?? null,
        taxon.rank ?? null,
        taxon.ancestry ?? null,
      );

      return {
        id: obs.id,
        taxonId: taxon.id,
        userId: obs.user.login,
        name: taxon.preferred_common_name || taxon.name || 'Unknown',
        scientificName: taxon.name || 'Unknown',
        score: points,
        actualScore: obs.quality_grade == 'research' ? points : null,
        status: obs.quality_grade || 'casual',
        imageUrl,
        inatUrl: obs.uri,
        taxonImg: obs.taxon.default_photo.license_code ? obs.taxon.default_photo.medium_url : null,
        timestamp: obs.observed_on || obs.created_at,
      };
    });
  }

  private async fetchObservations(params: any): Promise<Observation[]> {
    const headers = await this.getHeaders();
    return lastValueFrom(this.withInatRetry(this.httpClient.get(`${environment.inat.api_url}/observations`, {
      headers,
      params: params
    }))
    ).then((data: any) => {
      return data.results as Observation[];
    }).catch(async(err) => {
      if (err.status == 401) {
        await this.refetchAPIToken();
        return this.fetchObservations(params);
      } else {
        return [];
      }
    })
  }

  async refetchAPIToken() {
    try {
      if (this.userService.userData?.auth_token) {
        const token = await this.inatAuthService.getAPIToken(this.userService.userData?.auth_token);
        await this.userService.setApiToken(token, this.authService.getCurrentUserUid());
        return this.userService.getDetails(this.authService.getCurrentUserUid());
      } else {
        return Promise.reject();
      }
    } catch(err) {
      console.log(err);
      return err;
    }
  }

  public async uploadObservation(species_guess: string, taxonId: number, lat?: number, lng?: number, date?: Date): Promise<Observation> {
    const observationPayload = {
      observation: {
        latitude: lat,
        longitude: lng,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        observed_on_string: date ? date.toISOString() : null,
        species_guess,
        taxon_id: taxonId
      }
    };

    const response: any = await this.postObservation(observationPayload);
    return response;
  }

  private async postObservation(payload: any): Promise<Object> {
    const headers = await this.getHeaders();
    return await lastValueFrom(
      this.withInatRetry(this.httpClient.post(`${environment.inat.api_url}/observations`, payload, { headers }).pipe(timeout(10000)))
    ).catch(async(err) => {
      if (err.status == 401) {
        await this.refetchAPIToken();
        return this.postObservation(payload);
      } else {
        return {};
      }
    });
  }

  public async uploadImage(observationId: number | null, blob: Blob) {
    const headers = await this.getHeaders();

    if (blob.type === 'image/webp') {
      const imageBitmap = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = imageBitmap.width;
      canvas.height = imageBitmap.height;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(imageBitmap, 0, 0);
      blob = await new Promise(resolve => canvas.toBlob(b => resolve(b!), 'image/jpeg', 0.9));
    }

    const formData = new FormData();
    formData.append('file', blob, 'observation.jpg');
    formData.append('observation_photo[observation_id]', observationId!.toString());
    formData.append('observation_photo[position]', '0');

    const response: any = await lastValueFrom(
      this.withInatRetry(this.httpClient.post(`${environment.inat.api_url}/observation_photos`, formData, { headers }).pipe(timeout(20000)))
    );

    return response;
  }

  public async updateObservation(observationId: number, taxonId: number) {
    const headers = await this.getHeaders();
    const payload = { observation: { taxon_id: taxonId } };

    await lastValueFrom(
      this.withInatRetry(this.httpClient.put(`${environment.inat.api_url}/observations/${observationId}`, payload, { headers }))
    );
  }

  public async getObservation(observationId: number): Promise<Observation> {
    const headers = await this.getHeaders();

    return await lastValueFrom(
      this.withInatRetry(this.httpClient.get<Observation>(`${environment.inat.api_url}/observations/${observationId}`, { headers }).pipe(map((data) => data['results'][0])))
    );
  }

  public async getTaxaByIds(taxonIds: number[]): Promise<Taxonomy[]> {
    const headers = new HttpHeaders({
      'Authorization': `Bearer ${this.userService.userData?.api_token}`
    });

    return lastValueFrom(
      this.withInatRetry(this.httpClient.get<ResultWrap>(`${environment.inat.api_url}/taxa/${taxonIds.join(',')}`, { headers }))
    ).then((data: ResultWrap) => {
      const results: Taxonomy[] = (data.results as Taxonomy[]).filter((res) => res.rank == 'species')
      return results || []
    });
  }

  public async getTaxa(taxonIds: number[], page: number = 1): Promise<Taxonomy[]> {
    const headers = new HttpHeaders({
      'Authorization': `Bearer ${this.userService.userData?.api_token}`
    });

    const params: any = {
      page,
      per_page: 30,
      taxon_id: taxonIds.join(","),
      rank: 'species'
    };

    return lastValueFrom(
      this.withInatRetry(this.httpClient.get<ResultWrap>(`${environment.inat.api_url}/taxa`, { headers, params }))
    ).then((data: ResultWrap) => data.results as Taxonomy[] || []);
  }

  public async getUkTaxa(page: number = 1, taxonIds: number[] = GUIDE_TAXON_IDS): Promise<Taxonomy[]> {
    const perPage = 50;
    const headers = new HttpHeaders({
      Authorization: `Bearer ${this.userService.userData?.api_token}`
    });
    const from = (page - 1) * perPage;
    if (from > taxonIds.length) return [];
    const to = page * perPage < taxonIds.length ? page * perPage : taxonIds.length;
    const chunk = taxonIds.slice(from, to);
      const params: any = {
        rank: 'species',
        taxon_id: chunk.join(',')
      };
    const res = await lastValueFrom(
        this.withInatRetry(this.httpClient.get<ResultWrap>(
          `${environment.inat.api_url}/taxa`,
          { headers, params }
        ))
      ).then(res => (res.results as Taxonomy[]) || []);
    return res;
  }

  public async searchTaxa(query: string) {
    const headers = await this.getHeaders();
    if (!query || query.length < 3) return [];

    const response: any = await lastValueFrom(
      this.withInatRetry(this.httpClient.get(`${environment.inat.api_url}/taxa`, {
        headers,
        params: {
          q: query,
          // rank: 'species',
          is_active: 'true',
          per_page: 50,
        }
      }))
    );

    const results = response.results || [];
    const lowerQuery = query.toLowerCase();

    return results.filter((taxon: any) => {
      const name = taxon.name?.toLowerCase() || '';
      const common = taxon.preferred_common_name?.toLowerCase() || '';
      return (
        name.includes(lowerQuery) ||
        common.includes(lowerQuery) ||
        name.startsWith(lowerQuery) ||
        common.startsWith(lowerQuery)
      );
    });
  }

  public async saveObservationToFirebase(
    userId: string,
    observation: Observation,
    event: string,
    teamId?: string,
    imageUrl?: string | null,
    date?: Date
  ) {
    const observationRef = doc(this.firestore, `observations/${observation.id}`);

    const score = this.rarityDataset.pointsForTaxon(
      observation.taxon.id ?? null,
      observation.taxon.rank ?? null,
      observation.taxon.ancestry ?? null,
    );

    const data: FirebaseObservation = {
      id: observation.id,
      userId,
      taxonId: observation.taxon.id,
      taxonRank: observation.taxon.rank ?? null,
      taxonAncestry: observation.taxon.ancestry ?? null,
      scientificName: observation.taxon.name,
      name: observation.taxon.preferred_common_name,
      score,
      actualScore: null,
      imageUrl: imageUrl || null,
      taxonImg: observation.taxon.default_photo.license_code ? observation.taxon.default_photo.medium_url : null,
      timestamp: date ? date : new Date(),
      eventId: event,
      teamId
    };

    await setDoc(observationRef, data);
    console.log('finish');
  }



  public async getSavedObservationFromFirebase(userId: string, observationId: number) {
    const docRef = doc(this.firestore, `observations/${observationId}`);
    const docSnap = await getDoc(docRef);
    return docSnap.exists() ? docSnap.data() : null;
  }

  public obsWatchByProp(prop: string, teamId: string): Observable<number> {
    const q = query(collection(this.firestore, 'observations'), where(prop, '==', teamId));
    return collectionData(q).pipe(map((docs) => docs.length));
  }


  public setUserProject(projectID: number) {
    const headers = new HttpHeaders({
      'Authorization': `Bearer ${this.userService.userData?.api_token}`
    })
    return lastValueFrom(this.withInatRetry(this.httpClient.post(`${environment.inat.api_url}/projects/${projectID}/join`, null, {
        headers: headers
    })))
  }

  public findProject(projectSlug: string) {
    const headers = new HttpHeaders({
      'Authorization': `Bearer ${this.userService.userData?.api_token}`
    })
    return lastValueFrom(this.withInatRetry(this.httpClient.get(`${environment.inat.api_url}/projects/${projectSlug}`, {
        headers: headers
    }))).then((data: any) => {
      return data.results;
    })
  }


  public getUserAndTeamObservations(
    eventSlug: string,
    userId?: string,
    teamId?: string
  ): { userObservations$?: Observable<any[]>, teamObservations$?: Observable<any[]> } {
    const obsCollection = collection(this.firestore, 'observations');
    let userObservations$;
    if (userId) {
      userObservations$ = collectionData(
        query(
          obsCollection,
          where('eventId', '==', eventSlug),
          where('userId', '==', userId),
          orderBy('timestamp', 'desc')
        ),
        { idField: 'id' }
      );
    }

    let teamObservations$;
    if (teamId) {
      teamObservations$ = collectionData(
        query(
          obsCollection,
          where('eventId', '==', eventSlug),
          where('teamId', '==', teamId),
          orderBy('timestamp', 'desc')
        ),
        { idField: 'id' }
      );
    }

    return { userObservations$, teamObservations$ };
  }


  public getFirebaseObservationsByEvent(
    eventSlug: string,
  ): Observable<any[]> {
    const obsCollection = collection(this.firestore, 'observations');
    const observations$ = collectionData(
      query(
        obsCollection,
        where('eventId', '==', eventSlug),
      ),
      { idField: 'id' }
    );
    return observations$;
  }

}
