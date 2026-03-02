export function calculateScore(observationsCount: number): number {
  const scoreRanges = [
    { min: 1, max: 1, score: 10 },
    { min: 2, max: 2, score: 9 },
    { min: 3, max: 3, score: 8 },
    { min: 4, max: 4, score: 7 },
    { min: 5, max: 6, score: 6 },
    { min: 7, max: 12, score: 5 },
    { min: 13, max: 29, score: 4 },
    { min: 30, max: 84, score: 3 },
    { min: 85, max: 357, score: 2 },
    { min: 358, max: Infinity, score: 1 }
  ];

  return scoreRanges.find(range =>
    observationsCount >= range.min && observationsCount <= range.max)?.score || 1;
}
