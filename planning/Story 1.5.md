Story 1.5 — Fix Firestore observable memory leaks

Source: 14-phase1-estimate.html → Should Have → Row 1: "Observable memory leak fixes. Subscription management for Firestore listeners"
Feature: Production Hardening
Tier: Should
Estimate: 2h
Depends on: None
Blocks: None

User story
As a volunteer running a long event session, I want the app to not slow down over time, so that I can stay in the leaderboard without refreshing the browser.

Description
Several components create Firestore onSnapshot / observable subscriptions but never unsubscribe on destroy. Over a multi-hour session with frequent navigation, this compounds into a detectable memory leak and (more importantly) duplicate listener writes against the same docs.

Technical notes:
1
    Known offenders identified in codebase review:
        src/app/pages/event-info/event-info.page.ts — teamService.currentTeam.subscribe(...) has no ngOnDestroy unsubscribe.
        src/app/pages/event-list/event-list.page.ts — inatService.obsWatchByProp(...) returns a BehaviorSubject fed by onSnapshot() with no cleanup.
        src/app/services/team/team.service.ts — loadUserTeam() calls onSnapshot() without storing or unsubscribing the unsubscribe callback it returns.
        src/app/services/inat-data/inat-data.service.ts — obsWatchByProp() and getUserAndTeamObservations() both create onSnapshot listeners without exposing an unsubscribe path.
    Apply the takeUntil(destroy$) pattern in each component:

    private destroy$ = new Subject<void>();
    ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }
    // subscriptions: .pipe(takeUntil(this.destroy$))

    In services, wrap onSnapshot in an Observable via new Observable(subscriber => { const unsub = onSnapshot(...); return () => unsub(); }) so consumers can unsubscribe cleanly.
    No new dependencies.

Acceptance criteria

    Given Chrome DevTools Memory profiler, when I navigate between /event-list and /event/{slug}/info 20 times, then the heap snapshot does not grow by more than 5MB (was >30MB before fix).
    Given Chrome DevTools Network → WS tab, when I leave the event-info page and return, then the number of active Firestore listeners does not double; it returns to the same count.
    Given every component that subscribes to an observable, when I grep for .subscribe(, then each subscribe is followed by either takeUntil(this.destroy$) or an async pipe in the template.
    Given the app runs for 2 hours with intermittent navigation, when I capture a heap snapshot, then detached DOM nodes count stays flat.

Out of scope

    Refactoring to fully use the async pipe everywhere (opportunistic only).
    Firestore query optimisation (separate concern)


Response:

Services (onSnapshot → AngularFire):
  - team.service.ts — loadUserTeam now uses docData + internal teamSub with unsub-before-resub + cleanup on removeUserFromTeam.
  - inat-data.service.ts — obsWatchByProp returns Observable<number> via collectionData(...).pipe(map(d => d.length)). Dropped
  shared observationWatch BehaviorSubject (was cross-talking between 3 consumers).
  - event.service.ts — isUserAMember uses docData + internal memberSub with unsub-before-resub.

  Components (destroy$ + takeUntil):
  - event-info.page.ts, event-list.page.ts, results.page.ts, teams.page.ts (flattened nested sub with switchMap),
  verify/teams.page.ts, verify/taxon.page.ts (also cleans up visibilitychange DOM listener).

  Skipped per scope decision:
  - auth/user/sw-update service-constructor subs — root-provided, app lifetime.
  - tabs.page.ts — no naked subscribe (template uses async pipe); audit was false-positive.

  Verified: ng build passes. Grep of .subscribe( confirms every component call now uses takeUntil(destroy$) or a stored
  Subscription.

  Next (manual, per AC): DevTools heap snapshot 20× nav between /event-list and /event/{slug}/info (expect <5MB growth), and WS
   listener count stays flat on re-entry.
