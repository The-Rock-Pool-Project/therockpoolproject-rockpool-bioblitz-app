import { orderHubs } from './hub-order';

/**
 * Hub ordering, story 7.4.
 *
 * Two rules that are easy to get subtly wrong and impossible to spot in a
 * screenshot: your own hub is always first, and everything else is A-Z
 * regardless of how busy it is.
 */

const hub = (hubId: string, hubName: string) => ({ hubId, hubName });

describe('orderHubs', () => {
  const rows = [
    hub('menai-bridge', 'Menai Bridge'),
    hub('castle-beach', 'Castle Beach'),
    hub('beadnell-haven', 'Beadnell Haven'),
  ];

  it('sorts alphabetically when the user has no hub', () => {
    expect(orderHubs(rows, null).map((r) => r.hubName))
      .toEqual(['Beadnell Haven', 'Castle Beach', 'Menai Bridge']);
  });

  it('pins the user’s own hub first, out of alphabetical order', () => {
    expect(orderHubs(rows, 'menai-bridge').map((r) => r.hubName))
      .toEqual(['Menai Bridge', 'Beadnell Haven', 'Castle Beach']);
  });

  it('keeps the rest alphabetical behind the pinned hub', () => {
    expect(orderHubs(rows, 'castle-beach').map((r) => r.hubName))
      .toEqual(['Castle Beach', 'Beadnell Haven', 'Menai Bridge']);
  });

  it('is unaffected by a home hub that is not in the list', () => {
    // A hub filtered out by the search or the year, or one with no activity.
    expect(orderHubs(rows, 'east-sands').map((r) => r.hubName))
      .toEqual(['Beadnell Haven', 'Castle Beach', 'Menai Bridge']);
  });

  it('does not mutate the array it was given', () => {
    const original = [...rows];
    orderHubs(rows, 'menai-bridge');
    expect(rows).toEqual(original);
  });

  it('handles an empty list', () => {
    expect(orderHubs([], 'menai-bridge')).toEqual([]);
  });
});
