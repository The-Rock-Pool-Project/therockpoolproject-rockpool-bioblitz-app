import { Injectable } from '@angular/core';
import { EventStats } from 'src/app/models/event-stats';
import { MOCK_EVENT_HUB_ID, MOCK_EVENT_SLUG } from './mock-data';

/**
 * Stands in for EventStatsService under `environment.isFake`.
 *
 * The figures mirror the real Kilve event measured on 2026-09-30, because
 * the gap between them is the thing the card has to communicate: iNaturalist
 * reported 65 records from 5 observers across 35 species, while only a
 * fraction of those were scored. A tidy fixture where everything agreed
 * would hide exactly what the disclaimer is there to explain.
 */
@Injectable()
export class MockEventStatsService {
  public async getEventStats(slug: string): Promise<EventStats | null> {
    if (slug !== MOCK_EVENT_SLUG) return null;
    return {
      eventId: slug,
      records: 65,
      species: 35,
      people: 5,
      score: 97,
    };
  }

  /**
   * Which mock hub the mock event belongs to.
   *
   * Mirrors the real `eventHubs` lookup rather than reading a `hub` field on
   * the event. That field exists on AppEvent but no live iNat project sets
   * it, so a fixture that relied on it made the hub card look fine in dev
   * while it would have been empty on every hub in production.
   *
   * @param hubId the hub being viewed
   * @return the slugs of its events
   */
  public async getHubEventSlugs(hubId: string): Promise<Set<string>> {
    return hubId === MOCK_EVENT_HUB_ID ? new Set([MOCK_EVENT_SLUG]) : new Set();
  }

  public invalidate(): void {
    // Nothing cached.
  }
}
