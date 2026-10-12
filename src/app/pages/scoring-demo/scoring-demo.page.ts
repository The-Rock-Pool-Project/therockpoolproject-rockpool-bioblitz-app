import { Component, OnInit, inject } from '@angular/core';
import {
  PruneReason,
  RawObservation,
  ScoreBreakdown,
  scoreObservations,
  ScoringDataset,
  ScoringResult,
} from '@rpp/scoring-engine';
import { RarityDatasetService } from '../../services/rarity-dataset/rarity-dataset.service';

interface Scenario {
  id: string;
  title: string;
  specRef: string;
  description: string;
  observations: RawObservation[];
  dataset: ScoringDataset;
}

interface ScenarioResult {
  scenario: Scenario;
  result: ScoringResult;
}

interface ResolvedTaxon {
  id: number;
  ancestry: string;
  name: string;
  commonName: string | null;
  points: number;
}

// Rocky-shore species used by presets, resolved against rarity_scores2.1 at runtime.
const PRESET_SPECIES = {
  shoreCrab: { query: 'Carcinus maenas', label: 'Shore crab' },
  velvetSwimCrab: { query: 'Necora puber', label: 'Velvet swimming crab' },
  limpet: { query: 'Patella vulgata', label: 'Common limpet' },
  bladderwrack: { query: 'Fucus vesiculosus', label: 'Bladderwrack' },
};

function resolveSpecies(
  service: RarityDatasetService,
  query: string
): ResolvedTaxon | null {
  const hits = service.search(query, 5);
  const withAncestry = hits.find((h) => h.ancestry) ?? hits[0];
  if (!withAncestry || !withAncestry.ancestry) return null;
  return {
    id: withAncestry.taxonId,
    ancestry: withAncestry.ancestry,
    name: withAncestry.name,
    commonName: withAncestry.commonName,
    points: withAncestry.points,
  };
}

// Parent (genus) is the last segment of the species' ancestry. If the parent
// isn't in the dataset, the engine applies fallbackUnknown at score time.
function parentOf(
  species: ResolvedTaxon,
  service: RarityDatasetService
): ResolvedTaxon | null {
  const parts = species.ancestry.split('/').filter((p) => p.length > 0);
  if (parts.length === 0) return null;
  const parentId = Number(parts[parts.length - 1]);
  if (!Number.isFinite(parentId)) return null;
  const row = service.getRow(parentId);
  return {
    id: parentId,
    ancestry: parts.slice(0, -1).join('/'),
    name: row?.name ?? `taxon ${parentId}`,
    commonName: row?.commonName ?? null,
    points: row?.points ?? 0,
  };
}

function obs(
  id: string,
  userId: string,
  teamId: string | null,
  taxon: ResolvedTaxon,
  community: ResolvedTaxon | null,
  observedAt: string
): RawObservation {
  return {
    id,
    userId,
    teamId,
    taxonId: taxon.id,
    taxonAncestry: taxon.ancestry,
    communityTaxonId: community?.id ?? null,
    communityTaxonAncestry: community?.ancestry ?? null,
    observedAt,
  };
}

function buildPresets(
  dataset: ScoringDataset,
  service: RarityDatasetService
): { scenarios: Scenario[]; missing: string[] } {
  const missing: string[] = [];
  const resolved: Record<string, ResolvedTaxon> = {};
  for (const [key, spec] of Object.entries(PRESET_SPECIES)) {
    const t = resolveSpecies(service, spec.query);
    if (!t) {
      missing.push(`${spec.label} (${spec.query})`);
    } else {
      resolved[key] = t;
    }
  }
  if (missing.length > 0) return { scenarios: [], missing };

  const shoreCrab = resolved['shoreCrab']!;
  const velvet = resolved['velvetSwimCrab']!;
  const limpet = resolved['limpet']!;
  const seaweed = resolved['bladderwrack']!;
  const crabGenus = parentOf(shoreCrab, service);
  if (!crabGenus) return { scenarios: [], missing: ['parent genus of Shore crab'] };

  const ts = (n: number) => `2026-04-01T10:${String(n).padStart(2, '0')}:00Z`;

  const scenarios: Scenario[] = [
    {
      id: 'scenario-1',
      title: `${crabGenus.name} then ${shoreCrab.commonName || shoreCrab.name} (same user)`,
      specRef: '12-scoring-system.html:112',
      description: `Participant records a coarser crab ID (${crabGenus.name}) and then the more specific Shore crab. Leaf pruning drops ${crabGenus.name} because its taxon ID appears in the Shore crab's ancestry.`,
      dataset,
      observations: [
        obs('o1', 'userA', 'team1', crabGenus, crabGenus, ts(1)),
        obs('o2', 'userA', 'team1', shoreCrab, shoreCrab, ts(2)),
      ],
    },
    {
      id: 'scenario-2',
      title: `${shoreCrab.commonName || shoreCrab.name} + ${velvet.commonName || velvet.name}`,
      specRef: '12-scoring-system.html:120',
      description: 'Two different crab species. Neither is an ancestor of the other, so both count.',
      dataset,
      observations: [
        obs('o1', 'userA', 'team1', shoreCrab, shoreCrab, ts(1)),
        obs('o2', 'userA', 'team1', velvet, velvet, ts(2)),
      ],
    },
    {
      id: 'scenario-3',
      title: `${crabGenus.name} + Shore crab + Limpet`,
      specRef: '12-scoring-system.html:128',
      description: `Mixed taxonomic levels across two branches. ${crabGenus.name} pruned by Shore crab; Limpet (different phylum) counts separately.`,
      dataset,
      observations: [
        obs('o1', 'userA', 'team1', crabGenus, crabGenus, ts(1)),
        obs('o2', 'userA', 'team1', shoreCrab, shoreCrab, ts(2)),
        obs('o3', 'userA', 'team1', limpet, limpet, ts(3)),
      ],
    },
    {
      id: 'scenario-4',
      title: `${crabGenus.name} + Bladderwrack + Limpet`,
      specRef: '12-scoring-system.html:136',
      description: 'All three are on separate branches, so all count.',
      dataset,
      observations: [
        obs('o1', 'userA', 'team1', crabGenus, crabGenus, ts(1)),
        obs('o2', 'userA', 'team1', seaweed, seaweed, ts(2)),
        obs('o3', 'userA', 'team1', limpet, limpet, ts(3)),
      ],
    },
    {
      id: 'team-prune',
      title: 'Team-level leaf pruning across members',
      specRef: 'league tab module.R:220-221',
      description: `User A records ${crabGenus.name}, User B records Shore crab. At TEAM level, ${crabGenus.name} is pruned (covered by Shore crab). Individual totals unaffected.`,
      dataset,
      observations: [
        obs('oA', 'userA', 'team1', crabGenus, crabGenus, ts(1)),
        obs('oB', 'userB', 'team1', shoreCrab, shoreCrab, ts(2)),
      ],
    },
    {
      id: 'unknown-fallback',
      title: `Unknown taxon → fallback (${dataset.fallbackUnknown})`,
      specRef: 'app.R:453-459',
      // NOT parity any more, and this page exists for sign-off, so it must
      // not claim otherwise. The R app scores an unknown taxon 200; the
      // client chose 0 on 2026-10-08.
      description: `Observation of a taxon ID not present in rarity_scores2.1. Fallback value ${dataset.fallbackUnknown} applied — the one place we DIVERGE from the R reference, which uses 200 here. Client decision, 2026-10-08.`,
      dataset,
      observations: [
        obs(
          'o1',
          'userA',
          'team1',
          {
            id: 99999999,
            ancestry: '48460/1',
            name: 'Unknown species',
            commonName: null,
            points: 0,
          },
          null,
          ts(1)
        ),
      ],
    },
    {
      id: 'community-override',
      title: 'Community taxon overrides author taxon points',
      specRef: 'app.R:453-459',
      description: `Author IDs at genus level (${crabGenus.name}, ${crabGenus.points} pts) but Community Taxon consensus is Shore crab (${shoreCrab.points} pts). Engine uses community points.`,
      dataset,
      observations: [
        obs('o1', 'userA', 'team1', crabGenus, shoreCrab, ts(1)),
      ],
    },
    {
      id: 'verified-excludes-null',
      title: 'Verified branch excludes obs without Community Taxon',
      specRef: 'league tab module.R:158 (com_nodes) + spec §Verification',
      description: 'Obs without community_taxon_id count towards total but not verified. The second obs has a community taxon, so it counts towards both.',
      dataset,
      observations: [
        obs('o1', 'userA', 'team1', shoreCrab, null, ts(1)),
        obs('o2', 'userA', 'team1', limpet, limpet, ts(2)),
      ],
    },
  ];

  return { scenarios, missing: [] };
}

@Component({
  selector: 'app-scoring-demo',
  templateUrl: './scoring-demo.page.html',
  styleUrls: ['./scoring-demo.page.scss'],
  standalone: false,
})
export class ScoringDemoPage implements OnInit {
  private rarityService = inject(RarityDatasetService);

  presets: Scenario[] = [];
  presetResults: ScenarioResult[] = [];
  presetMissing: string[] = [];

  liveDataset: ScoringDataset | null = null;
  liveDatasetError: string | null = null;

  async ngOnInit() {
    try {
      this.liveDataset = await this.rarityService.load();
    } catch (e: unknown) {
      this.liveDatasetError = e instanceof Error ? e.message : String(e);
      return;
    }

    const built = buildPresets(this.liveDataset, this.rarityService);
    this.presets = built.scenarios;
    this.presetMissing = built.missing;
    this.presetResults = this.presets.map((s) => this.runScenario(s));
  }

  private runScenario(s: Scenario): ScenarioResult {
    return { scenario: s, result: scoreObservations(s.observations, s.dataset) };
  }

  breakdownEntries(
    map: Map<string, ScoreBreakdown>
  ): Array<{ key: string; value: ScoreBreakdown }> {
    return Array.from(map.entries()).map(([key, value]) => ({ key, value }));
  }

  taxonName(id: number): string {
    const row = this.rarityService.getRow(id);
    if (!row) return `taxon ${id}`;
    if (row.commonName) return `${row.commonName} (${row.name ?? id})`;
    return row.name ?? `taxon ${id}`;
  }

  describeReason(r: PruneReason): string {
    switch (r.kind) {
      case 'pruned-by-leaf':
        return `pruned by leaf: covered by ${r.coveringObsId} (${this.taxonName(r.coveringTaxonId)})`;
      case 'duplicate-taxon':
        return `duplicate: first counted as ${r.firstObsId}`;
      case 'no-community-taxon':
        return 'excluded from verified: no community taxon';
    }
  }
}
