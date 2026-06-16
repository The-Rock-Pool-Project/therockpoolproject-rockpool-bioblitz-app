import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import {
  DatasetFile,
  DatasetRow,
  loadDatasetFromFile,
  ScoringDataset,
} from '@rpp/scoring-engine';

export interface TaxonSearchHit {
  taxonId: number;
  points: number;
  name: string;
  commonName: string | null;
  ancestry: string | null;
}

@Injectable({ providedIn: 'root' })
export class RarityDatasetService {
  private http = inject(HttpClient);

  private cached: ScoringDataset | null = null;
  private rowsById: Map<number, DatasetRow> | null = null;
  private rowsList: DatasetRow[] | null = null;
  private inflight: Promise<ScoringDataset> | null = null;

  async load(): Promise<ScoringDataset> {
    if (this.cached) return this.cached;
    if (this.inflight) return this.inflight;

    this.inflight = firstValueFrom(
      this.http.get<DatasetFile>('assets/data/rarity_scores.json')
    ).then((file) => {
      this.cached = loadDatasetFromFile(file);
      this.rowsList = file.rows;
      this.rowsById = new Map(file.rows.map((r) => [r.taxonId, r]));
      return this.cached;
    });
    return this.inflight;
  }

  // Naive linear search against the in-memory dataset. Fine for 38k rows at
  // demo scale — matches name + commonName + taxonId, case-insensitive.
  search(query: string, limit = 20): TaxonSearchHit[] {
    if (!this.rowsList) return [];
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const asNum = Number(q);
    const hits: TaxonSearchHit[] = [];
    for (const r of this.rowsList) {
      const n = r.name?.toLowerCase() ?? '';
      const c = r.commonName?.toLowerCase() ?? '';
      const idMatch = Number.isFinite(asNum) && r.taxonId === asNum;
      if (idMatch || n.includes(q) || c.includes(q)) {
        hits.push({
          taxonId: r.taxonId,
          points: r.points,
          name: r.name ?? `taxon ${r.taxonId}`,
          commonName: r.commonName ?? null,
          ancestry: r.ancestry ?? null,
        });
        if (hits.length >= limit) break;
      }
    }
    return hits;
  }

  getRow(taxonId: number): DatasetRow | null {
    return this.rowsById?.get(taxonId) ?? null;
  }

  /**
   * Synchronous rarity-points lookup. Mirrors `pointsForTaxon` in
   * `functions/src/syncObservations.ts` so the per-observation client display
   * matches the league-table aggregation.
   *
   * Resolution order, matching the scoring engine's `assignPoints`:
   *   1. Direct dataset hit on `taxonId`.
   *   2. If `rank` ∈ {subspecies, variety, complex} → walk to the last id in
   *      `ancestry` and try that. (One level only — matches the client
   *      clarification, June 2026.)
   *   3. `fallbackUnknown` (200).
   *
   * Returns `0` if the dataset hasn't finished loading yet — callers should
   * trigger `load()` at bootstrap (done in `AppComponent`) so cards render
   * with real values.
   */
  pointsForTaxon(
    taxonId: number | null | undefined,
    rank?: string | null,
    ancestry?: string | null,
  ): number {
    const ds = this.cached;
    if (!ds || taxonId == null) return 0;
    const direct = ds.lookup.get(taxonId);
    if (direct != null) return direct;
    if (rank && RarityDatasetService.FINE_RANKS.has(rank.toLowerCase()) && ancestry) {
      const parts = ancestry.split('/');
      for (let i = parts.length - 1; i >= 0; i -= 1) {
        const n = Number(parts[i]);
        if (!Number.isFinite(n)) continue;
        const parent = ds.lookup.get(n);
        if (parent != null) return parent;
        break;
      }
    }
    return ds.fallbackUnknown;
  }

  private static readonly FINE_RANKS = new Set<string>([
    'subspecies',
    'variety',
    'complex',
  ]);
}
