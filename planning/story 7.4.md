Story 7.4 — The hubs list becomes an index, not a leaderboard

Source: Call with Ben Holt, 2026-09-24
(docs/transcripts/Call with Ben Holt.vtt). Decisions taken 2026-09-24.
Feature: Hubs & Gamification
Tier: Should
Estimate: 2-3h
Depends on: Story 7.3 (the cards need somewhere to lead)
Blocks: None

User story
As a participant, I want to find my own hub straight away and browse the
others out of curiosity, without the page telling me which hub is winning.

Description
The hubs tab currently ranks hubs by observations and shows each one's
position in a gold disc. Ben asked for the opposite emphasis, in his words:
"there's certainly a desire to try and make it less competitive between the
hubs, so not as a leaderboard, but just an opportunity to explore really".

Decided 2026-09-24:

    1. NO RANK. The gold rank disc goes, and with it the ranking itself.
    2. ALPHABETICAL by hub name.
    3. YOUR OWN HUB IS PINNED FIRST, whatever its name, so the thing most
       people came for is at the top. Ben: "ideally having a home hub at the
       top, regardless".
    4. THE LIST STAYS A LIST. Considered and rejected on the call: showing
       only the user's own hub with a search box to switch which hub the page
       describes. That makes one page silently change identity, which is a
       poor pattern for an audience we have already established is not
       especially technical. A list of hubs that leads to a page per hub
       keeps the two concerns apart.

Design

    src/app/pages/hubs/hubs.page.ts

        - buildRows(): sort by hubName.localeCompare, not by observations.
          Drop `rank` from HubRow.
        - Pin the signed-in user's hub first. Their hub id comes from the
          member doc (members/{uid}.hub, see src/app/models/member.ts); read
          it through the existing member service rather than a new Firestore
          read in the page. A user with no hub, or a hub with no activity in
          the selected period, simply gets the plain alphabetical list.
        - The search box and the period segment are unchanged.

    src/app/pages/hubs/hubs.page.html and .scss

        - Remove .hub__rank and the list view's rank column. The card's head
          keeps the headline figure.
        - Mark the pinned card as the user's own — a small label, not a
          trophy. It is there to help someone find their hub, not to rank it.

    The list view (.hubs--list) follows the same ordering, minus the rank
    column.

Acceptance criteria

    Given hubs with activity, when the list renders, then they appear in
    alphabetical order with no rank numbers anywhere.

    Given a signed-in user whose member doc names a hub, then that hub's card
    is first and is marked as theirs.

    Given a user with no hub on their member doc, then the list is plain
    alphabetical and nothing is marked.

    Given a search term or a year, then ordering and pinning behave the same
    way within the filtered set.

Tests

    Row building moves to a pure function so ordering and pinning can be
    tested without a component, following the pattern of
    src/app/models/badges.ts. Cases: alphabetical ordering, own hub pinned,
    no own hub, own hub absent from the filtered set.

Verification

    ng lint, ng build, and the list at 390px wide with and without a home
    hub. Confirm no rank number survives in either view.

Part-built 2026-09-25 — decisions 1, 2 and 4 are DONE

    Pulled forward while adding a way-in signifier to the cards: the signifier
    needed the top-left corner, and the gold rank disc was in it.

    DONE:
      - The rank is gone from both views, and from HubRow.
      - Rows are sorted alphabetically by hub name.
      - Cards and list rows are now <a> elements with the card's content
        inside, so they are keyboard-focusable and announced as links. They
        were <li> elements carrying a routerLink, which is reachable by touch
        and mouse only — nobody had noticed because nothing looked clickable
        in the first place.
      - Card head is now: RECORDS + figure top-left, a chevron in a
        translucent disc top-right. List rows carry the same chevron.
      - Focus-visible rings: white on the cards, Tidal Blue on the list rows.

    COMPLETED 2026-09-25 (the rest of the story):
      - The signed-in user's own hub is pinned first and labelled "Your hub" —
        a white pill on the card (7.18:1; white on the card's Tidal Blue
        would have been 4.12:1 and failed), a grey chip on the list row.
      - Ordering lives in src/app/utils/hub-order.ts as a pure `orderHubs`,
        covered by src/app/utils/hub-order.spec.ts: A-Z with no home hub,
        pinning out of alphabetical order, the rest staying A-Z behind it, a
        home hub that is not in the filtered set, no mutation, empty list.
      - The home hub id comes from members/{uid}.hub via MemberService, read
        in its own try/catch: if it fails, the user still gets the whole list
        in plain A-Z, just without the pin.
      - MemberService had no fake, so MockMemberService was added and wired
        into app.module alongside the others; `npm start` needs no network.
        Its fixture hub is mid-alphabet on purpose, so the pin is visibly out
        of A-Z rather than coincidentally first.

    Rejected on the way: a "View hub stats" footer band across the bottom of
    the card. It looked heavy, and its label needed a darker band behind it
    to reach 4.5:1 (white on Tidal Blue is 4.12:1) — a lot of apparatus for a
    signifier the chevron conveys on its own.

Bug fixed 2026-09-25 — the filters could strand the user

    Reported from the app: searching for a term no hub matched left the user
    with no way back to the full list.

    CAUSE. The period segment, the search box and the view toggle all lived
    inside *ngIf="!loadFailed && rows.length". A filter that matched nothing
    emptied `rows`, which removed the controls that had applied the filter.
    Pull-to-refresh did not help: the search term survives a reload, so the
    result was still empty.

    The search was the reported case; picking a year with no hub activity
    stranded the user the same way, and that one needs no typing at all.

    FIX. The controls are rendered whenever the load succeeded, never gated
    on rows.length. The empty-state notice now sits BELOW them rather than
    above, and carries a "Show all hubs" button (clearFilters()) that resets
    the term and the period together.

    NOT COVERED BY A TEST. This is template structure, and the project has no
    component tests — a guard would need a TestBed with HubStatsService,
    AuthService, MemberService and ToastController stubbed. Worth doing if a
    second bug of this shape turns up.

Layout stability 2026-09-25

    Follow-up to the bug above: with the controls no longer hidden, an empty
    result still MOVED them, because the hero above them disappeared with the
    rows and everything below slid up.

    Two changes, both about the top of the page never moving:

      - The hero is always rendered. With no matches it reads the period's
        own figures rather than vanishing.
      - The hero counts the PERIOD, not the search. It summarises the project
        for the selected year, which a search over hub names does not change;
        previously the headline number fell as you typed, which was its own
        small oddity.

    MEASURED, since "it looks stable" is not evidence: the search box sits at
    284px in every state — all hubs, one match, no matches, cleared — and at
    284px across all four period tabs, whose hero values differ (1,380 /
    6,830 / 8,967 / 17,177).
