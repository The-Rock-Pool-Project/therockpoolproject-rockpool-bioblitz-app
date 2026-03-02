# Observations

Each document represents one iNaturalist observation associated with an event. Documents are written by by the **sync** Cloud Function when syncing from iNaturalist.  Observations are synced with the iNat API once every minute. This means observation data on the app may have a 1 minute delay from initial submission to iNat.

Syncing data is required at all times to ensure that changes to observation data such as grading or taxon modifications are transferred to the app data.

## Scoring 

Scores for observations are based on the rarity of the creature.  As Rockpool is a UK project, the ratings need to be based on the UK observation count for each creature for rarity scores to be relevant to the user's finds. However UK specific observation counts are not available within the iNat API.  As such Rockpool have provided their own data based of UK observation counts from which the scores are calculated. 

Scores are only finalised when an observation has been graded to research level.  At the end of the competition, only research grade scores count towards the user/groups totals.

## Schema

**Path**: `observations/{observationId}`  
**Document ID**: iNaturalist observation **ID**.

| Field           | Type     | Description |
|-----------------|----------|-------------|
| `id`            | number   | iNaturalist observation ID |
| `userId`        | string?  | iNat user name (also Firebase auth ID) |
| `name`          | string   | Common name (e.g. taxon preferred_common_name) |
| `scientificName` | string | Taxon scientific name |
| `imageUrl`      | string \| null | Observation photo URL |
| `taxonImg`      | string \| null | Taxon default photo URL |
| `taxonId`       | number   | iNaturalist taxon ID |
| `status`       | string?  | e.g. quality_grade (research/casual) |
| `timestamp`     | Date     | When the observation occured |
| `score`         | number   | Potential score (from UK rarity) |
| `actualScore`   | number \| null | Research-grade score or null |
| `inatUrl`       | string?  | iNaturalist observation URL |
| `eventId`       | string?  | Event slug |
| `teamId`        | string?  | Team code |
| `updatedAt`     | (sync only) | iNaturalist `updated_at`; used for change detection |


