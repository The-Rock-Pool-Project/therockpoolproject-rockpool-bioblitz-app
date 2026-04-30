/**
 * Public surface of `@rpp/scoring-engine`. Consumers (Cloud Functions,
 * Angular components, the demo page) import everything they need from this
 * file.
 *
 * The engine is split into three modules:
 *   - `types.ts`   — shape of inputs and outputs.
 *   - `engine.ts`  — the scoring algorithm (entry point: `scoreObservations`).
 *   - `dataset.ts` — loaders that turn the rarity JSON into a `ScoringDataset`.
 */

export * from './types';
export * from './engine';
export * from './dataset';
