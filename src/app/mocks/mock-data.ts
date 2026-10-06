import { FirebaseObservation } from '../models/firebase-observation.model';
import { ParticipantTotals } from '../models/badges';
import { TeamStats, UserStats, CreatureStats } from '../models/stats.model';
import { AppEvent } from '../models/event-domain';

// ── User ──────────────────────────────────────────────────────────────
export const MOCK_USER_UID = 'mock-uid-abc123';

export const MOCK_USER_DATA = {
  auth_token: 'mock-auth-token',
  api_token: 'mock-api-token',
  inat_user_id: 99001,
  token_timestamp: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 },
  email: 'rockpooler@example.com',
  totalGames: 3,
  totalObservations: 12,
};

// ── Event ─────────────────────────────────────────────────────────────
export const MOCK_EVENT: AppEvent = {
  slug: 'mock-bioblitz-lyme-regis',
  title: 'Lyme Regis Rockpool BioBlitz',
  location: 'Lyme Regis',
  headerImageUrl: 'https://inaturalist-open-data.s3.amazonaws.com/photos/21918473/medium.jpeg',
  inatProjectId: '220230',
  // PLAIN TEXT WITH A BARE URL, which is what iNaturalist actually returns.
  // Checked against 61 live child projects of the umbrella on 2026-09-30:
  // none contained HTML. The previous fixture had <p> and <strong> in it, so
  // `dev` rendered visible tags and looked like a bug, because the linkify
  // pipe escapes markup on purpose to stop a project admin injecting any.
  //
  // The \n and the URL are deliberate: linkify's real job is turning bare
  // URLs into anchors, and the old fixture never exercised it.
  description: 'Join us for a rockpool BioBlitz at Lyme Regis! Work with your team to ' +
    'discover and record as many marine species as you can.\n' +
    'To join the game, sign up via our web app: https://bioblitz.therockpoolproject.co.uk/.\n' +
    'No experience needed. Bring suitable footwear and a sense of adventure. Happy rock pooling!',
  startsAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
  endsAt: new Date(Date.now() + 80 * 60 * 1000).toISOString(),
  isBioblitz: true,
};
export const MOCK_EVENT_SLUG = MOCK_EVENT.slug;

/**
 * Which hub the mock event is attributed to, standing in for an `eventHubs`
 * doc. Deliberately NOT a `hub` field on MOCK_EVENT: no live iNat project
 * sets that, so a fixture using it would hide the real behaviour.
 */
export const MOCK_EVENT_HUB_ID = 'castle-beach';

export const MOCK_FB_EVENT = {
  date: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 },
  members: ['rockpooler@example.com', 'marine.fan@example.com', 'tidewatcher@example.com'],
  inatIds: [99001, 99002, 99003],
  participants: {
    [MOCK_USER_UID]: { email: 'rockpooler@example.com', childrenCount: 2, joinedAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 } },
    'mock-uid-def456': { email: 'marine.fan@example.com', childrenCount: 1, joinedAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 } },
    'mock-uid-ghi789': { email: 'tidewatcher@example.com', childrenCount: 0, joinedAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 } },
  },
};

// ── Team ──────────────────────────────────────────────────────────────
export const MOCK_TEAM_CODE = 'tide-turners-abc';

export const MOCK_TEAM = {
  code: MOCK_TEAM_CODE,
  teamName: 'The Tide Turners',
  creator: MOCK_USER_UID,
  members: [MOCK_USER_UID, 'mock-uid-def456', 'mock-uid-ghi789'],
  inatUsers: [99001, 99002, 99003],
  createdAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 },
  eventId: MOCK_EVENT_SLUG,
  projectId: '',
};

// ── Observations ──────────────────────────────────────────────────────
const now = Date.now();
export const MOCK_OBSERVATIONS: FirebaseObservation[] = [
  {
    id: 200001,
    userId: MOCK_USER_UID,
    name: 'Common Limpet',
    scientificName: 'Patella vulgata',
    imageUrl: null,
    taxonImg: null,
    taxonId: 117932,
    status: 'research',
    timestamp: new Date(now - 20 * 60000),
    score: 3,
    actualScore: 3,
    inatUrl: 'https://www.inaturalist.org/observations/200001',
    eventId: MOCK_EVENT_SLUG,
    teamId: MOCK_TEAM_CODE,
  },
  {
    id: 200002,
    userId: MOCK_USER_UID,
    name: 'Beadlet Anemone',
    scientificName: 'Actinia equina',
    imageUrl: null,
    taxonImg: null,
    taxonId: 52391,
    status: 'research',
    timestamp: new Date(now - 15 * 60000),
    score: 4,
    actualScore: 4,
    inatUrl: 'https://www.inaturalist.org/observations/200002',
    eventId: MOCK_EVENT_SLUG,
    teamId: MOCK_TEAM_CODE,
  },
  {
    id: 200003,
    userId: 'mock-uid-def456',
    name: 'Shore Crab',
    scientificName: 'Carcinus maenas',
    imageUrl: null,
    taxonImg: null,
    taxonId: 117845,
    status: 'needs_id',
    timestamp: new Date(now - 10 * 60000),
    score: 2,
    actualScore: null,
    inatUrl: 'https://www.inaturalist.org/observations/200003',
    eventId: MOCK_EVENT_SLUG,
    teamId: MOCK_TEAM_CODE,
  },
  {
    id: 200004,
    userId: 'mock-uid-ghi789',
    name: 'Common Starfish',
    scientificName: 'Asterias rubens',
    imageUrl: null,
    taxonImg: null,
    taxonId: 50723,
    status: 'research',
    timestamp: new Date(now - 5 * 60000),
    score: 5,
    actualScore: 5,
    inatUrl: 'https://www.inaturalist.org/observations/200004',
    eventId: MOCK_EVENT_SLUG,
    teamId: MOCK_TEAM_CODE,
  },
  {
    id: 200005,
    userId: MOCK_USER_UID,
    name: 'Dog Whelk',
    scientificName: 'Nucella lapillus',
    imageUrl: null,
    taxonImg: null,
    taxonId: 117736,
    status: 'casual',
    timestamp: new Date(now - 2 * 60000),
    score: 6,
    actualScore: null,
    inatUrl: 'https://www.inaturalist.org/observations/200005',
    eventId: MOCK_EVENT_SLUG,
    teamId: MOCK_TEAM_CODE,
  },
];

// ── Stats ─────────────────────────────────────────────────────────────
export const MOCK_TEAM_STATS: TeamStats[] = [
  {
    teamId: MOCK_TEAM_CODE,
    eventId: MOCK_EVENT_SLUG,
    observationCount: 5,
    potentialScore: 20,
    actualScore: 12,
    createdAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 } as any,
  },
  {
    teamId: 'sea-slugs-xyz',
    eventId: MOCK_EVENT_SLUG,
    observationCount: 3,
    potentialScore: 14,
    actualScore: 9,
    createdAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 } as any,
  },
];

export const MOCK_USER_STATS: UserStats[] = [
  {
    userId: MOCK_USER_UID,
    eventId: MOCK_EVENT_SLUG,
    observationCount: 3,
    potentialScore: 13,
    actualScore: 7,
    createdAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 } as any,
  },
  {
    userId: 'mock-uid-def456',
    eventId: MOCK_EVENT_SLUG,
    observationCount: 1,
    potentialScore: 2,
    actualScore: 0,
    createdAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 } as any,
  },
  {
    userId: 'mock-uid-ghi789',
    eventId: MOCK_EVENT_SLUG,
    observationCount: 1,
    potentialScore: 5,
    actualScore: 5,
    createdAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 } as any,
  },
];

export const MOCK_CREATURE_STATS: CreatureStats[] = [
  { eventId: MOCK_EVENT_SLUG, taxonId: 117932, commonName: 'Common Limpet', latinName: 'Patella vulgata', imageUrl: null, count: 4 },
  { eventId: MOCK_EVENT_SLUG, taxonId: 52391, commonName: 'Beadlet Anemone', latinName: 'Actinia equina', imageUrl: null, count: 3 },
  { eventId: MOCK_EVENT_SLUG, taxonId: 117845, commonName: 'Shore Crab', latinName: 'Carcinus maenas', imageUrl: null, count: 2 },
  { eventId: MOCK_EVENT_SLUG, taxonId: 50723, commonName: 'Common Starfish', latinName: 'Asterias rubens', imageUrl: null, count: 1 },
  { eventId: MOCK_EVENT_SLUG, taxonId: 117736, commonName: 'Dog Whelk', latinName: 'Nucella lapillus', imageUrl: null, count: 1 },
];

// ---------------------------------------------------------------------------
// Hub stats (story 7.1)
// ---------------------------------------------------------------------------

/**
 * Hubs page fixture for `environment.isFake`, shaped to stress the layout:
 *
 *   - "Lee-on-the-Solent Big Rock Pool Challenge Hub" wraps at 375px.
 *   - Firestone Bay (37 records vs 4,820) tests the bar's 2% minimum width.
 *   - Rankings change by year, so the period filter reorders the list.
 *   - Mount Batten and Firestone Bay have no 2024 data.
 *   - Both footnotes appear (unattributed and excluded events).
 *
 * Species figures intentionally don't sum across years: all-time is a
 * distinct-taxa union, so it is always less than the yearly total. Don't
 * "fix" them to add up.
 */

/** Whole-corpus figures, repeated on every hub doc by the rebuild. */
const MOCK_UNATTRIBUTED_EVENTS = 39;

/**
 * Real iNat taxon ids and photo URLs (fetched 2026-09-11). `square` matches
 * what the pipeline stores; the page upsizes to `small`.
 *
 * Candy Stripe Flatworm uses static.inaturalist.org, which sends no CORS
 * header. That only affects canvas readback, so <img> tags still work.
 */
const MOCK_SPECIES: Record<string, { id: number; photo: string | null }> = {
  'Snakelocks Anemone': { id: 118895, photo: 'https://inaturalist-open-data.s3.amazonaws.com/photos/21918473/square.jpeg' },
  'Stalked Jellyfish': { id: 51018, photo: 'https://inaturalist-open-data.s3.amazonaws.com/photos/145955573/square.jpeg' },
  'Cornish Sucker': { id: 472137, photo: 'https://inaturalist-open-data.s3.amazonaws.com/photos/241391147/square.jpeg' },
  'Worm Pipefish': { id: 446242, photo: 'https://inaturalist-open-data.s3.amazonaws.com/photos/236223685/square.jpg' },
  'Shore Crab': { id: 47191, photo: 'https://inaturalist-open-data.s3.amazonaws.com/photos/7867/square.jpg' },
  'Spiny Starfish': { id: 1017167, photo: 'https://inaturalist-open-data.s3.amazonaws.com/photos/2587304/square.jpg' },
  'Montagu\'s Blenny': { id: 118692, photo: 'https://inaturalist-open-data.s3.amazonaws.com/photos/246353507/square.jpeg' },
  'Sea Lemon': { id: 528872, photo: 'https://inaturalist-open-data.s3.amazonaws.com/photos/6261632/square.jpg' },
  'Beadlet Anemone': { id: 130085, photo: 'https://inaturalist-open-data.s3.amazonaws.com/photos/60993449/square.jpeg' },
  'Candy Stripe Flatworm': { id: 477095, photo: 'https://static.inaturalist.org/photos/30267559/square.jpg' },
  'Sea Hare': { id: 775804, photo: 'https://inaturalist-open-data.s3.amazonaws.com/photos/60594657/square.jpg' },
  'Butterfish': { id: 1303739, photo: 'https://inaturalist-open-data.s3.amazonaws.com/photos/29909093/square.jpg' },
  'Common Limpet': { id: 125343, photo: 'https://inaturalist-open-data.s3.amazonaws.com/photos/3237245/square.JPG' },
  // No photo, to test the card's fallback.
  'Hermit Crab': { id: 47398, photo: null },
  'Velvet Swimming Crab': { id: 210219, photo: 'https://inaturalist-open-data.s3.amazonaws.com/photos/179506331/square.jpg' },
};

/** [events, observations, species, participants, score] for one period. */
type MockFigures = [number, number, number, number, number];

/** [commonName, count] most recorded, and [commonName, score] rarest. */
interface MockPeriod {
  figures: MockFigures;
  top: [string, number];
  rarest: [string, number];
}

interface MockHubSeed {
  hubId: string;
  hubName: string;
  all: MockPeriod;
  byYear: Record<string, MockPeriod>;
}

// Per-observation rarity scores: common species 1-2, rare finds 9-15.
const MOCK_HUB_SEEDS: MockHubSeed[] = [
  {
    hubId: 'castle-beach',
    hubName: 'Castle Beach',
    all: { figures: [31, 4820, 312, 128, 21400], top: ['Snakelocks Anemone', 184], rarest: ['Stalked Jellyfish', 14] },
    byYear: {
      '2026': { figures: [14, 2410, 228, 74, 10900], top: ['Snakelocks Anemone', 96], rarest: ['Stalked Jellyfish', 14] },
      '2025': { figures: [12, 1810, 196, 41, 8100], top: ['Beadlet Anemone', 71], rarest: ['Cornish Sucker', 11] },
      '2024': { figures: [5, 600, 91, 13, 2400], top: ['Shore Crab', 34], rarest: ['Worm Pipefish', 8] },
    },
  },
  {
    // Real iNat place name, used as the wrap test.
    hubId: 'lee-on-the-solent',
    hubName: 'Lee-on-the-Solent Big Rock Pool Challenge Hub',
    all: { figures: [24, 3110, 268, 96, 15220], top: ['Shore Crab', 166], rarest: ['Spiny Starfish', 12] },
    byYear: {
      '2026': { figures: [11, 1680, 201, 58, 8400], top: ['Shore Crab', 88], rarest: ['Spiny Starfish', 12] },
      '2025': { figures: [9, 1130, 174, 30, 5420], top: ['Shore Crab', 61], rarest: ['Montagu\'s Blenny', 9] },
      '2024': { figures: [4, 300, 66, 8, 1400], top: ['Beadlet Anemone', 22], rarest: ['Sea Lemon', 5] },
    },
  },
  {
    hubId: 'ovingdean',
    hubName: 'Ovingdean',
    // Leads 2025 but third all-time, so switching period reorders the cards.
    all: { figures: [22, 2740, 241, 88, 13980], top: ['Beadlet Anemone', 201], rarest: ['Candy Stripe Flatworm', 13] },
    byYear: {
      '2026': { figures: [10, 840, 158, 39, 4180], top: ['Beadlet Anemone', 64], rarest: ['Candy Stripe Flatworm', 13] },
      '2025': { figures: [9, 1900, 203, 46, 9800], top: ['Beadlet Anemone', 118], rarest: ['Sea Hare', 10] },
    },
  },
  {
    hubId: 'beadnell-haven',
    hubName: 'Beadnell Haven',
    all: { figures: [19, 1930, 205, 74, 10110], top: ['Shore Crab', 158], rarest: ['Butterfish', 9] },
    byYear: {
      '2026': { figures: [9, 1120, 161, 44, 5900], top: ['Shore Crab', 91], rarest: ['Butterfish', 9] },
      '2025': { figures: [7, 690, 128, 22, 3410], top: ['Common Limpet', 48], rarest: ['Sea Lemon', 6] },
      '2024': { figures: [3, 120, 44, 8, 800], top: ['Shore Crab', 19], rarest: ['Hermit Crab', 3] },
    },
  },
  {
    hubId: 'east-sands',
    hubName: 'East Sands',
    all: { figures: [17, 1480, 188, 61, 8320], top: ['Beadlet Anemone', 121], rarest: ['Velvet Swimming Crab', 7] },
    byYear: {
      '2026': { figures: [8, 910, 142, 36, 5100], top: ['Beadlet Anemone', 74], rarest: ['Velvet Swimming Crab', 7] },
      '2025': { figures: [6, 430, 97, 19, 2420], top: ['Shore Crab', 36], rarest: ['Sea Lemon', 5] },
      '2024': { figures: [3, 140, 51, 6, 800], top: ['Common Limpet', 17], rarest: ['Hermit Crab', 3] },
    },
  },
  {
    hubId: 'kilve-beach',
    hubName: 'Kilve Beach',
    all: { figures: [16, 1120, 154, 52, 6440], top: ['Shore Crab', 88], rarest: ['Cornish Sucker', 11] },
    byYear: {
      '2026': { figures: [8, 700, 118, 31, 4010], top: ['Shore Crab', 54], rarest: ['Cornish Sucker', 11] },
      '2025': { figures: [6, 340, 82, 16, 1930], top: ['Beadlet Anemone', 27], rarest: ['Sea Lemon', 5] },
      '2024': { figures: [2, 80, 33, 5, 500], top: ['Shore Crab', 12], rarest: ['Hermit Crab', 3] },
    },
  },
  {
    hubId: 'menai-bridge',
    hubName: 'Menai Bridge',
    all: { figures: [14, 890, 141, 47, 5210], top: ['Beadlet Anemone', 74], rarest: ['Sea Hare', 10] },
    byYear: {
      '2026': { figures: [7, 560, 108, 28, 3300], top: ['Beadlet Anemone', 48], rarest: ['Sea Hare', 10] },
      '2025': { figures: [5, 250, 71, 14, 1410], top: ['Shore Crab', 21], rarest: ['Sea Lemon', 5] },
      '2024': { figures: [2, 80, 30, 5, 500], top: ['Common Limpet', 11], rarest: ['Hermit Crab', 3] },
    },
  },
  {
    hubId: 'shoeburyness',
    hubName: 'Shoeburyness',
    all: { figures: [12, 640, 118, 39, 3980], top: ['Shore Crab', 59], rarest: ['Worm Pipefish', 8] },
    byYear: {
      '2026': { figures: [6, 410, 92, 24, 2600], top: ['Shore Crab', 38], rarest: ['Worm Pipefish', 8] },
      '2025': { figures: [4, 170, 56, 11, 980], top: ['Beadlet Anemone', 14], rarest: ['Sea Lemon', 5] },
      '2024': { figures: [2, 60, 25, 4, 400], top: ['Shore Crab', 9], rarest: ['Hermit Crab', 3] },
    },
  },
  {
    // No 2024 data, so absent from that period.
    hubId: 'mount-batten',
    hubName: 'Mount Batten',
    all: { figures: [11, 410, 96, 28, 2610], top: ['Beadlet Anemone', 41], rarest: ['Montagu\'s Blenny', 9] },
    byYear: {
      '2026': { figures: [7, 300, 78, 20, 1960], top: ['Beadlet Anemone', 29], rarest: ['Montagu\'s Blenny', 9] },
      '2025': { figures: [4, 110, 44, 8, 650], top: ['Shore Crab', 13], rarest: ['Sea Lemon', 5] },
    },
  },
  {
    // Smallest hub, with an everyday species as its rarest find.
    hubId: 'firestone-bay',
    hubName: 'Firestone Bay',
    all: { figures: [2, 37, 18, 6, 240], top: ['Shore Crab', 9], rarest: ['Hermit Crab', 3] },
    byYear: {
      '2026': { figures: [2, 37, 18, 6, 240], top: ['Shore Crab', 9], rarest: ['Hermit Crab', 3] },
    },
  },
];

/**
 * Expand a seed period into the stored HubTotals shape.
 *
 * @param {MockPeriod} p - the seeded period
 * @return {object} the HubTotals-shaped bundle
 */
function mockTotals(p: MockPeriod) {
  const top = MOCK_SPECIES[p.top[0]];
  const rarest = MOCK_SPECIES[p.rarest[0]];
  return {
    events: p.figures[0],
    observations: p.figures[1],
    species: p.figures[2],
    participants: p.figures[3],
    score: p.figures[4],
    topSpecies: {
      taxonId: top?.id ?? 0,
      commonName: p.top[0],
      count: p.top[1],
      // Commonest things score low; the fixture should not imply otherwise.
      score: 2,
      imageUrl: top?.photo ?? null,
    },
    rarestSpecies: {
      taxonId: rarest?.id ?? 0,
      commonName: p.rarest[0],
      score: p.rarest[1],
      imageUrl: rarest?.photo ?? null,
    },
  };
}

/**
 * iNaturalist's figures for a period, derived from the seeded ones so the
 * fixture stays coherent. Deliberately a little HIGHER than our own counts:
 * that is the real relationship, since iNat counts records made at the hub's
 * place whether or not they belong to an event we attributed.
 *
 * @param {MockPeriod} p - the seeded period
 * @return {object} an InatCounts-shaped bundle
 */
function mockInatCounts(p: MockPeriod, needsId = true) {
  return {
    records: Math.round(p.figures[1] * 1.2),
    species: Math.round(p.figures[2] * 1.1),
    people: p.figures[3],
    // Measured ratio on the live umbrella: 484 of 1,196 at Ovingdean.
    // Omitted entirely for one hub below, which is how a doc written before
    // the tally existed looks.
    ...(needsId ? { needsId: Math.round(p.figures[1] * 0.4) } : {}),
  };
}

/**
 * The signed-in member under `npm start`. `hub` is deliberately mid-alphabet:
 * pinned to the top of the hubs list it is visibly out of A-Z order, so the
 * pinning is demonstrably working rather than accidentally right.
 */
export const MOCK_MEMBER = {
  firstName: 'Sam',
  lastName: 'Rockpooler',
  email: 'rockpooler@example.com',
  postcode: 'TR11 4QT',
  hub: 'menai-bridge',
  tncsAcceptedAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 } as never,
  createdAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 } as never,
  inatUserId: 123456,
};

/**
 * One hub's iNat block, varied by position so every state of the
 * waiting-for-an-ID prompt is on screen somewhere under `npm start`.
 *
 * @param {MockPeriod} p - the seeded period
 * @param {number} index - the hub's position in the fixture
 * @return {object} an InatCounts-shaped bundle
 */
function mockHubInat(p: MockPeriod, index: number) {
  if (index === MOCK_HUB_SEEDS.length - 2) return mockInatCounts(p, false);
  const counts = mockInatCounts(p);
  return index === 0 ? { ...counts, needsId: 0 } : counts;
}

export const MOCK_HUB_STATS = MOCK_HUB_SEEDS.map((seed, index) => ({
  hubId: seed.hubId,
  hubName: seed.hubName,
  totals: mockTotals(seed.all),
  byYear: Object.fromEntries(
    Object.entries(seed.byYear).map(([year, p]) => [year, mockTotals(p)]),
  ),
  unattributedEvents: MOCK_UNATTRIBUTED_EVENTS,
  // Three states on purpose, so `npm start` shows all of them without
  // anyone having to construct one:
  //   LAST hub          no iNat block at all — our own figures, unlinked
  //   SECOND-TO-LAST    counts but no needs-ID tally — no prompt
  //   FIRST hub         a tally of zero — "everything here has an agreed ID"
  //   the rest          a tally to act on
  inat: index === MOCK_HUB_SEEDS.length - 1 ? null : {
    placeId: 222166 + index,
    totals: mockHubInat(seed.all, index),
    byYear: Object.fromEntries(
      Object.entries(seed.byYear).map(([year, p]) => [year, mockHubInat(p, index)]),
    ),
    fetchedAt: null,
  },
}));

// ---------------------------------------------------------------------------
// Achievement badges (story 8.1)
// ---------------------------------------------------------------------------

/**
 * Which participant to show under `npm start`.
 *
 * Flip to 'new' to get the brand-new participant: every value zero, every
 * badge shown in colour with no arc, "0 of N", "Bronze next". That is the
 * state the design works hardest to solve and the one every first-time visitor
 * sees, so it is worth looking at as often as the established one.
 */
const BADGE_FIXTURES = {
  /** Brand-new participant: nothing recorded, nothing earned. */
  new: { points: 0, records: 0, species: 0, events: 0, hubs: 0, crabs: 0, rare: 0 },
  /**
   * The established sample, chosen because it produces one of every state on
   * a single screen: two golds (events, hubs), two silvers (points, species),
   * one bronze (rare) and one unearned (crabs).
   *
   * Which badges hold which state changed on 2026-10-06, because the new
   * thresholds moved the realistic ceiling. Rock Pooler gold is 10,000 points
   * where Ben's analysis has most participants between 10 and 1,000, and
   * Naturalist gold is 250 taxa where the best recorded is just over 200. A
   * fixture showing gold on either would be showing a state no real
   * participant currently occupies, which defeats the point of looking at it.
   */
  established: {
    points: 1240,   // silver at 1,000; gold at 10,000 is years away
    // Not a badge. Feeds the at-a-glance row when iNaturalist is unreachable,
    // so it has to be consistent with the points above: 1,240 points over 178
    // records is ~7 a record, about right when the median taxon scores 14 and
    // most of what gets recorded is common.
    records: 178,
    species: 142,   // silver at 100; gold at 250 is above the project best
    events: 12,     // gold at 10
    hubs: 5,        // gold at 5, which is half the hubs with a place id
    crabs: 3,       // unearned; bronze at 5
    rare: 2,        // bronze at 1, silver at 5
  },
} satisfies Record<string, ParticipantTotals>;

/** Flip this one word to switch fixture. */
const MOCK_BADGE_STATE: keyof typeof BADGE_FIXTURES = 'established';

export const MOCK_BADGE_VALUES: ParticipantTotals = BADGE_FIXTURES[MOCK_BADGE_STATE];
