import { ScoringDataset, TaxonId } from './types';

export interface DatasetRow {
  taxonId: number;
  points: number;
  // Optional enrichment fields — ignored by engine. Consumers (demo UI) use them
  // to render names in search results.
  name?: string;
  commonName?: string;
  ancestry?: string;
}

export interface DatasetFile {
  datasetVersion: string;
  fallbackUnknown: number;
  rows: DatasetRow[];
}

// Builds ScoringDataset. First-wins on duplicate taxonId to match R reference's
// `match()` semantics (app.R:453). If a later row has a differing score for the
// same taxonId, it is ignored (caller can surface via onConflict).
export function loadDatasetFromJson(
  rows: readonly DatasetRow[],
  version: string,
  fallbackUnknown = 200,
  onConflict?: (taxonId: TaxonId, kept: number, ignored: number) => void
): ScoringDataset {
  const lookup = new Map<TaxonId, number>();
  for (const row of rows) {
    if (!Number.isFinite(row.taxonId) || !Number.isFinite(row.points)) continue;
    const existing = lookup.get(row.taxonId);
    if (existing == null) {
      lookup.set(row.taxonId, row.points);
    } else if (existing !== row.points && onConflict) {
      onConflict(row.taxonId, existing, row.points);
    }
  }
  return {
    lookup,
    fallbackUnknown,
    datasetVersion: version,
  };
}

export function loadDatasetFromFile(
  file: DatasetFile,
  onConflict?: (taxonId: TaxonId, kept: number, ignored: number) => void
): ScoringDataset {
  return loadDatasetFromJson(
    file.rows,
    file.datasetVersion,
    file.fallbackUnknown,
    onConflict
  );
}
