import { FirebaseObservation } from '../models/firebase-observation.model';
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
  inatProjectId: '220230',
  description: '<p>Join us for a rockpool BioBlitz at Lyme Regis! Work with your team to discover and record as many marine species as you can.</p><p>No experience needed — bring suitable footwear and a sense of adventure. <strong>Happy rock pooling!</strong></p>',
  startsAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
  endsAt: new Date(Date.now() + 80 * 60 * 1000).toISOString(),
  isBioblitz: true,
};
export const MOCK_EVENT_SLUG = MOCK_EVENT.slug;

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
