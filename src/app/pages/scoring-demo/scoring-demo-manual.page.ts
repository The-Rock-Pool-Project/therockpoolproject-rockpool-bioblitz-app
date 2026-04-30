import { Component, OnInit } from '@angular/core';
import {
  PruneReason,
  RawObservation,
  ScoreBreakdown,
  scoreObservations,
  ScoringDataset,
  ScoringResult,
} from '@rpp/scoring-engine';
import {
  RarityDatasetService,
  TaxonSearchHit,
} from '../../services/rarity-dataset/rarity-dataset.service';

interface BuilderObsInput {
  taxonId: number | null;
  taxonAncestry: string;
  taxonLabel: string | null;
  communityTaxonId: number | null;
  communityTaxonAncestry: string;
  communityTaxonLabel: string | null;
  userId: string;
  teamId: string;
  taxonQuery: string;
  taxonResults: TaxonSearchHit[];
  communityQuery: string;
  communityResults: TaxonSearchHit[];
}

function newBuilderRow(): BuilderObsInput {
  return {
    taxonId: null,
    taxonAncestry: '',
    taxonLabel: null,
    communityTaxonId: null,
    communityTaxonAncestry: '',
    communityTaxonLabel: null,
    userId: 'userA',
    teamId: 'team1',
    taxonQuery: '',
    taxonResults: [],
    communityQuery: '',
    communityResults: [],
  };
}

@Component({
  selector: 'app-scoring-demo-manual',
  templateUrl: './scoring-demo-manual.page.html',
  styleUrls: ['./scoring-demo.page.scss'],
  standalone: false,
})
export class ScoringDemoManualPage implements OnInit {
  liveDataset: ScoringDataset | null = null;
  liveDatasetError: string | null = null;
  builderRows: BuilderObsInput[] = [newBuilderRow()];
  builderResult: ScoringResult | null = null;
  builderError: string | null = null;

  constructor(private rarityService: RarityDatasetService) {}

  async ngOnInit() {
    try {
      this.liveDataset = await this.rarityService.load();
    } catch (e: unknown) {
      this.liveDatasetError = e instanceof Error ? e.message : String(e);
    }
  }

  addBuilderRow() {
    this.builderRows = [...this.builderRows, newBuilderRow()];
  }

  removeBuilderRow(i: number) {
    this.builderRows = this.builderRows.filter((_, idx) => idx !== i);
    if (this.builderRows.length === 0) this.builderRows = [newBuilderRow()];
  }

  onTaxonQueryChange(row: BuilderObsInput, ev: CustomEvent) {
    const value = (ev.detail?.value ?? '') as string;
    row.taxonQuery = value;
    row.taxonResults = this.rarityService.search(value);
  }

  pickTaxon(row: BuilderObsInput, hit: TaxonSearchHit) {
    row.taxonId = hit.taxonId;
    row.taxonAncestry = hit.ancestry ?? '';
    row.taxonLabel = hit.commonName
      ? `${hit.commonName} (${hit.name})`
      : hit.name;
    row.taxonQuery = '';
    row.taxonResults = [];
  }

  clearTaxon(row: BuilderObsInput) {
    row.taxonId = null;
    row.taxonAncestry = '';
    row.taxonLabel = null;
  }

  onCommunityQueryChange(row: BuilderObsInput, ev: CustomEvent) {
    const value = (ev.detail?.value ?? '') as string;
    row.communityQuery = value;
    row.communityResults = this.rarityService.search(value);
  }

  pickCommunity(row: BuilderObsInput, hit: TaxonSearchHit) {
    row.communityTaxonId = hit.taxonId;
    row.communityTaxonAncestry = hit.ancestry ?? '';
    row.communityTaxonLabel = hit.commonName
      ? `${hit.commonName} (${hit.name})`
      : hit.name;
    row.communityQuery = '';
    row.communityResults = [];
  }

  clearCommunity(row: BuilderObsInput) {
    row.communityTaxonId = null;
    row.communityTaxonAncestry = '';
    row.communityTaxonLabel = null;
  }

  runBuilder() {
    this.builderError = null;
    this.builderResult = null;

    if (!this.liveDataset) {
      this.builderError = 'Live dataset not loaded yet.';
      return;
    }

    const obsList: RawObservation[] = [];
    for (let i = 0; i < this.builderRows.length; i++) {
      const r = this.builderRows[i];
      if (r.taxonId == null || !Number.isFinite(r.taxonId)) {
        this.builderError = `Row ${i + 1}: taxon required.`;
        return;
      }
      if (!r.taxonAncestry.trim()) {
        this.builderError = `Row ${i + 1}: ancestry required. Pick a taxon that has ancestry, or fill manually.`;
        return;
      }
      if (!r.userId.trim()) {
        this.builderError = `Row ${i + 1}: user required.`;
        return;
      }
      obsList.push({
        id: `row-${i + 1}`,
        userId: r.userId.trim(),
        teamId: r.teamId.trim() || null,
        taxonId: r.taxonId,
        taxonAncestry: r.taxonAncestry.trim(),
        communityTaxonId:
          r.communityTaxonId != null && Number.isFinite(r.communityTaxonId)
            ? r.communityTaxonId
            : null,
        communityTaxonAncestry: r.communityTaxonAncestry.trim() || null,
        observedAt: `2026-04-01T10:0${i}:00Z`,
      });
    }

    this.builderResult = scoreObservations(obsList, this.liveDataset);
  }

  breakdownEntries(
    map: Map<string, ScoreBreakdown>
  ): Array<{ key: string; value: ScoreBreakdown }> {
    return Array.from(map.entries()).map(([key, value]) => ({ key, value }));
  }

  taxonLabel(id: number): string {
    const row = this.rarityService.getRow(id);
    if (!row) return `taxon ${id}`;
    if (row.commonName) return `${row.commonName} (${row.name ?? id})`;
    return row.name ?? `taxon ${id}`;
  }

  describeReason(r: PruneReason): string {
    switch (r.kind) {
      case 'pruned-by-leaf':
        return `pruned by leaf: covered by ${r.coveringObsId} (${this.taxonLabel(r.coveringTaxonId)})`;
      case 'duplicate-taxon':
        return `duplicate — first counted as ${r.firstObsId}`;
      case 'no-community-taxon':
        return 'excluded from verified — no community taxon';
    }
  }
}
