Story 6.1 — Social sharing: share a record with a branded image

Source: Feature cost estimate "Social Sharing", 19-costing-social-sharing.html
(RockPoolPack-01-04-2026), 17h / £1,615. Client has since confirmed leaderboard
sharing is NOT required — record sharing only.
Feature: Social Sharing
Tier: Should
Estimate: 19h — the costed 17h (6h share integration, 8h branded image, 3h
test/revisions/handover) plus 2h for shareImageProxy. The original 17h was
indicative and assumed iNat photos could be drawn on a canvas directly; ~15%
cannot (see CORS below). Kept additive rather than taken out of the testing
line, which this feature needs given two device-dependent surfaces.
Depends on: None
Blocks: None

User story
As a participant, I want to share a record I have made — the species, its photo
and its score — straight from the app to my social apps, so that I can show off
a good find without leaving the app or building the post myself.

As The Rock Pool Project, I want every share to carry our branding, the event
name and a campaign hashtag, so that participants' own networks become reach for
the project at no media cost.

Description
Add a share action to an observation. Tapping it generates a branded square
image for that record on the device, then hands image + text + link to the
operating system share sheet (Web Share API level 2) so the participant picks
the destination app.

Leaderboard / league-table sharing is explicitly out of scope (client decision).
Nothing is added to the results page.

How it works (as built)

An orientation for anyone picking this up. The detail, and the reasoning behind
each decision, is in Technical notes below.

The participant journey
    Open an event's observations list, tap Share on one of your own records,
    and the phone's share sheet opens with a branded image attached. Pick
    Facebook, Instagram, WhatsApp, or anything else the device offers.

What happens under the hood

    1. Should the button show?
       ShareService.canShareObservation() compares `observation.userId` — the
       iNat login — against the signed-in user's login. Own records only. The
       control is hidden in the guide and in the verification queues, where the
       card is doing another job.

       That comparison needed plumbing: observations store a login string, but
       the app's user doc held only a numeric `inat_user_id`. `login` is now
       written to userData at sign-in, backfilled once for older accounts, and
       exposed as a synchronous getter — a list of cards must not fire a
       network call per row.

    2. Build the image — share-image.ts, canvas 2D at 1080x1080, on device.
       - Waits for Chivo and Montserrat via `document.fonts.ready`. Canvas does
         not wait for webfonts by itself; skip this and it silently renders in
         a system font.
       - Resolves the photo down a fallback chain: stored URL swapped to iNat's
         `large` variant, then a refetch from iNat, then the taxon image, then
         the photo-less frame.
       - Draws direction 2a: Tidal Blue field, decorative circles, photo in a
         tilted white frame, wordmark, score disc, bottom-anchored text stack.
       - Exports PNG, wrapped in a File named `rockpool-<taxonId>.png`.

    3. Hand off to the OS via `navigator.share`, with the file, the caption and
       the link. A dismissed share sheet is a normal outcome, not an error.

Three things that are not obvious

    The CORS proxy. iNat splits photos across two hosts.
    inaturalist-open-data sends `Access-Control-Allow-Origin: *`;
    static.inaturalist.org — the all-rights-reserved photos, ~15% of records —
    sends nothing. Drawing one of those on a canvas taints it and `toBlob`
    throws, so the participant gets no image at all. No client-side trick beats
    a missing response header, so shareImageProxy (a Cloud Function behind the
    `/share-photo` Hosting rewrite) refetches server-side and re-serves with
    CORS attached. Routed by hostname, so 85% of shares never touch it, and
    hardened with an exact-hostname allow-list because a naive `?url=` proxy is
    an SSRF vector.

    Hashtags are computed server-side. `toAppEvent` derives an event tag from
    the title — stripping the "The Rock Pool Project -" boilerplate, preserving
    internal capitals so "BioBlitz" survives, capping at 30 characters — and
    stores it on the event. An organiser can override it with `hashtag: SomeTag`
    in the [rockpool] block of the iNat project description, no redeploy.
    #TheRockPoolProject is always appended, de-duplicated if the two collide.

    Three degradation tiers, because Web Share support is uneven:
      1. File sharing supported — image, caption and link to the share sheet.
      2. Share but no files — caption and link shared, image downloaded, with a
         toast explaining where it went.
      3. No Web Share at all (most desktop) — image downloaded, caption copied
         to the clipboard.
    Desktop lands on tier 3. Posting the image to Facebook happens only via the
    mobile share sheet: Meta removed timeline posting from the API in 2018, and
    their web share dialog accepts a link, never an image. This is why the link
    preview card (Open Graph, below) carries the desktop story instead.

Technical notes:

    Entry point
        A share button on the observation card
        (src/app/components/observation-card/observation-card.component.*).
        Rendered only when `isGuide` is false and `verify` is false, so it never
        appears in the guide or the verification queues. The card body is
        currently a whole-item link to iNaturalist — the share control must
        stopPropagation so tapping share does not also open iNat.
        Consumers affected: observations.page.html only (taxon.page.html and
        teams.page.html pass verify=true; template.page.html is a scratch page).

    Whose records can be shared
        CONFIRMED 2026-08-05: own records only. The share control appears only
        on records the signed-in user recorded.

        Rationale — the observation photo belongs to the recorder, and their
        iNat photo licence is not checked anywhere in the sync pipeline
        (functions/src/syncObservations.ts:671 stores `obs.photos[0].url`
        unconditionally; the licence check at :646 applies only to `taxonImg`).
        Sharing another participant's photo to Instagram is a licensing and
        consent question, not a technical one.

        Keep it behind a config flag `sharing.ownRecordsOnly` in
        src/environments/*.ts, default true, rather than hard-coding the
        restriction — the client has framed this as "at the moment", so the
        decision should be reversible without re-architecting. Widening it
        later is then a flag flip plus the licence gate described under
        Decisions.

        The image always carries an attribution line regardless.

    Resolving "own" — this needs a small piece of plumbing, because the two
    sides do not currently share an identifier:
        `FirebaseObservation.userId` is the iNat *login* string
        (syncObservations.ts:614 — `obs.user?.login`).
        The app's stored `UserData` (src/app/models/user.ts) holds
        `inat_user_id`, a number, and no login at all.
    So there is nothing to compare today. The login is reachable via
    `InatAuthService.getiNatDetails(token)` → `INatUser.login`, but that is a
    network call to inaturalist.org/users/edit.json and must not be made per
    card while rendering a list.

    Resolve it once and cache:
      - Write `login` onto the UserData doc at authentication time, alongside
        the existing `inat_user_id`. Add `login?: string` to the UserData
        interface.
      - For existing user docs that predate this, fall back to a single
        `getiNatDetails` call on first need, then persist it — so the backfill
        happens naturally as users sign in, with no migration script.
      - Expose it as a synchronous getter on UserService so the card can decide
        visibility without awaiting anything.
    Until the login resolves, render no share control rather than a flickering
    one that appears a moment later.

    A note on robustness: iNat logins are user-changeable, so a login-string
    match can go stale between syncs. It self-heals, because syncObservations
    rewrites `userId` from the live payload on each run. The fully robust
    alternative is to store `obs.user.id` (numeric, immutable) on each
    observation during sync and match on that, but it needs a sync change plus
    a backfill of existing observation docs. Login matching is adequate for
    gating a share button; escalate to the numeric id only if it proves flaky
    in testing.

    ShareService (new: src/app/services/share/share.service.ts)
        canShare(): feature-detects `navigator.share` and
        `navigator.canShare({ files: [...] })`.
        shareObservation(obs, event): builds the image, assembles the payload,
        calls navigator.share.
        Three-tier degradation, decided at call time:
          1. Files supported (iOS Safari 15+, Android Chrome) — share
             { files: [png], text, url }.
          2. navigator.share present but files rejected — share { text, url }
             only, and toast "Image saved to your device" after triggering a
             download of the PNG.
          3. No navigator.share (most desktop browsers) — download the PNG and
             copy text+url to the clipboard, with a toast saying so.
        AbortError from navigator.share (user dismissed the sheet) is swallowed
        silently — it is not an error state.

    Branded image generation (new: src/app/services/share/share-image.ts)
        Client-side `<canvas>` at 1080×1080, exported via `canvas.toBlob` as
        PNG, wrapped in a File named `rockpool-<taxonId>.png`. Square works in
        the feed on every platform and is acceptable in Stories; a second 9:16
        variant is out of scope.
        LAYOUT REDESIGNED 2026-08-11. The first build used a dark card with the
        photo across the top and a footer strip. It worked but read as generic
        and carried none of the brand: no Tidal Blue, no circle motif, and
        Chivo used for body text where the guidelines call for Montserrat.

        The shipped layout is direction 2a, "Sticker Sheet", from the Claude
        Design project "Four social media directions" (see
        planning/share-card-design-brief.md for the brief that produced it).
        That project's `2a-canvas-spec.md` holds the authoritative coordinates;
        share-image.ts follows it, with the deviations noted below.

        Layout: a solid Tidal Blue (#2176FF) field; six flat decorative circles
        in the secondary palette, some bleeding off-canvas; the photo inset in
        a white square frame rotated -3°; the Rock Pool wordmark top-left; the
        score in a white disc; and a bottom-left text stack of common name,
        scientific name, hashtag pills and attribution.

        The stack is bottom-anchored so a long name grows upward rather than
        colliding with anything beneath it.

        Deviations from the design spec, both found by rendering the worst case:
          - Text column is 588px wide, not the spec's 620px. The spec calls a
            620px column "clear of the score disc at left=668", but 64 + 620 =
            684 — a 16px overlap. Long names and long pills both collided with
            the disc. 588 ends at 652. The attribution line sits below the
            disc, so it alone uses the full 952px width.
          - Hashtag pills take one shared font size across the set, stepping
            34 → 30 → 26px until the longest fits. Sizing each pill
            independently left a 34px pill stacked on a 26px one, which reads
            as a mistake. Pills are never truncated.
          - The common name steps 72 → 64 → 56 → 48px until it fits two lines,
            rather than being ellipsised. Truncating turns "Common Blue-rayed
            Limpet" into a different, wrong species; shrinking does not.

        The score shown is the value passed in by the caller — the same getter
        the observation card uses — so the image can never disagree with the
        card.

        Attribution prefers the photo's `attribution` field where the
        share-time fetch has run, since iNat returns it pre-formatted, e.g.
        "(c) Stefan, some rights reserved (CC BY-NC), uploaded by Stefan".
        That keeps the credit correct for every licence without us
        reimplementing licence naming.

        Fonts: Chivo (900) for the name, score and pills; Montserrat (500/700)
        for the scientific name, POINTS label and attribution — per the brand
        guidelines. Both are already loaded in src/theme/variables.scss. Canvas
        text does not wait for webfonts, so `document.fonts.load` for every
        weight plus `await document.fonts.ready` must complete before the first
        fillText or the render silently falls back to a system font.

    Photo resolution — `imageUrl` in Firestore is the iNat *square* variant
    (75px); see the comment at syncObservations.ts:667. Upscaled to 1080 it is
    unusable.

    Note on re-fetching from iNat at share time: it does not yield a larger
    URL. The v1 observations endpoint returns `photos[].url` as the square
    variant, and InatPhoto (src/app/models/inat.ts:31-37) carries only
    url / square_url / medium_url — there is no large_url. Sizes come from
    path substitution whichever route is taken, because that substitution IS
    the iNat convention.

    So: rewrite the filename segment `square.` → `large.` first (iNat serves
    square/small/medium/large/original from the same path). No network round
    trip, works from cache when offline.

    A share-time fetch is still worth having as the next rung, because of what
    it returns beyond the URL: the photo's `license_code`, the photo's current
    state (it may have been replaced or deleted since the last sync), and the
    full `photos[]` array rather than `photos[0]` alone. Use the existing
    `InatDataService.getObservation(id)` (inat-data.service.ts:221) — it is
    already wrapped in withInatRetry, so 429/5xx backoff is handled. Sharing is
    a rare, user-initiated action, so this sits nowhere near iNat's 60/min
    guidance.

    Fallback chain, in order:
      1. imageUrl with `square.` → `large.` substitution, routed through the
         proxy when the host is static.inaturalist.org (see CORS below).
      2. On load failure, getObservation(id) → take photos[0].url, apply the
         same substitution and the same proxy rule, retry.
      3. taxonImg (already a medium_url, and already licence-checked at
         syncObservations.ts:646).
      4. A branded photo-less layout — a genuine error path only, not the
         routine outcome for any class of record.
    The image must always be produced; a missing photo degrades the design, it
    does not fail the share.

    Re-fetching does NOT solve the CORS problem below — canvas tainting is a
    property of the photo host's response headers, not of how the URL was
    obtained. The proxy is what solves it.

    CORS — measured against the live iNat hosts on 2026-08-05, so this is a
    known quantity rather than an open risk. Drawing a remote image on a canvas
    taints it unless the host sends Access-Control-Allow-Origin, and `toBlob`
    on a tainted canvas throws SecurityError. iNat splits photos across two
    hosts, and they behave differently:

      inaturalist-open-data.s3.amazonaws.com — returns
      `Access-Control-Allow-Origin: *` on square, large and original. Loads
      cleanly with `img.crossOrigin = 'anonymous'`; canvas stays untainted.
      Holds every openly-licensed photo (cc-by-nc etc.).

      static.inaturalist.org — returns NO Access-Control-Allow-Origin header at
      all, on any variant (verified across three separate photos). Canvas will
      taint and the export will throw. Holds the all-rights-reserved photos,
      i.e. those with `license_code: null`.

    Sampled over 200 recent observations, the split was 268 photos on the
    open-data host to 46 on static — so roughly 15% of records land on the
    host that blocks canvas export. That 15% is not an edge case that can be
    ignored, and it is NOT avoided by the ownRecordsOnly default: a participant
    whose iNat account defaults to all-rights-reserved hits it on their own
    records, which is the primary use case.

    CONFIRMED 2026-08-05: build the proxy. The client's requirement is that
    every shared image has the same impact, and that means every one of them
    carries the photo. A photo-less card for one participant in seven is not
    acceptable as a permanent state.

    shareImageProxy — new file functions/src/shareImageProxy.ts, exported from
    index.ts. Fetches the photo server-side and re-serves the bytes with
    permissive CORS, so the canvas stays clean.

      Shape: `onRequest`, region "europe-west2". This deviates from the house
      pattern — every existing function is `onCall` — because the browser loads
      it via `<img src>`, not through the Firebase SDK. Node 20 is already the
      functions runtime, so global `fetch` is available and the function needs
      no new dependencies.

      Security — a naive `?url=` proxy is an open proxy and an SSRF vector:
      anyone could point it at arbitrary hosts, including cloud metadata
      endpoints, on the project's billing. Required controls:
        - Hostname allow-list of exactly static.inaturalist.org and
          inaturalist-open-data.s3.amazonaws.com. Parse with `new URL()` and
          compare `hostname` exactly — no substring or regex matching, which
          `evil.com/static.inaturalist.org` would defeat.
        - GET only; reject everything else.
        - Reject responses whose content-type is not an image.
        - Cap response size; refuse anything implausible for a photo.
      This hardening, not the fetching, is the bulk of the review effort.

      Caching — respond with a long `Cache-Control: public, max-age=31536000,
      immutable`. Photo URLs are content-addressed by photo id, so they never
      change meaning. Route it through a Hosting rewrite (`/share-photo/**` →
      the function) so repeat shares of the same photo are served by the CDN
      rather than re-invoking. Gotcha: Firebase Hosting rewrites match in
      order, and firebase.json currently ends with a catch-all `**` →
      /index.html, so the new rule must be inserted BEFORE it or it will never
      match. Confirm current Firebase support for Hosting rewrites to v2
      functions in europe-west2 before relying on the rewrite; the function
      works via its own URL regardless, only the CDN caching depends on it.

      Cost — one invocation plus ~1MB egress per shared static-host photo, and
      only for that ~15%. Negligible at this app's volume, and the CDN cache
      removes repeats.

    Client side: in share-image.ts, route the URL through the proxy when its
    hostname is static.inaturalist.org, and load it directly otherwise, so
    open-data photos never pay the extra hop. Decide by hostname, not by
    trial-and-error — a tainted canvas only reveals itself at toBlob, after the
    whole render has been done and thrown away.

    The photo-less layout stays in the code as the last-resort fallback (see
    the chain above) — it is now an error path, not a routine outcome for a
    whole class of records.

    URL variant substitution — replace only the basename of the final path
    segment, preserving the extension: photo URLs use both `.jpg` and `.jpeg`
    in the wild (both seen in the sampling above), so a naive `square.jpg` →
    `large.jpg` string replace silently misses the `.jpeg` set.

    Size — `large` is the right variant: ~1024px on the long edge (760KB-1MB
    observed) against `original` at 2.7-3.5MB. The photo occupies the upper
    ~70% of a 1080 canvas, about 756px tall, so `large` needs no upscaling.
    Do not use `original`; it triples mobile data for no visible gain.

    Share text and link (REVISED 2026-08-12)

        Text — four lines: the find, the record, an invitation, the tags.

            <common name> — <score> points at <event title>!
            Check out my find on iNaturalist: <observation permalink>
            Explore marine wildlife with The Rock Pool Project: find a BioBlitz near you!
            <event tag> <project tag>

        The invitation line is the point of the whole feature: a share is the
        one moment a participant's own network is paying attention, so it asks
        them in rather than just boasting. Each part is on its own line so
        none of it trails off the end of the boast.

        A share therefore carries TWO links, doing different jobs:

          - The iNaturalist observation permalink, inline in the text
            (added 2026-08-13). Shows the actual record — the photo, the
            identification, the verification — on a public page.
          - The public project site, https://www.therockpoolproject.co.uk/,
            passed separately as navigator.share's `url`. Where someone goes
            to join in.

        Built with `inatObservationUrl(id)` in
        src/app/models/firebase-observation.model.ts. Built from `id`, NOT
        from the `inatUrl` field: `inatUrl` is only written on the live-iNat
        read path (inat-data.service.ts, from `obs.uri`) and never by
        syncObservations, so most Firestore observation docs lack it. The
        observation card binds the same helper, so the tap-through and the
        shared link can never diverge.

        Length: ~266 characters of caption plus the 37-character project URL.
        Comfortably inside X's limit once its 23-character link counting is
        applied (~263).

        This replaces the original app deep link
        (`<origin>/event/<slug>/observations?utm_source=share`), which was
        wrong on two counts:

          - Everything under `/event/**` sits behind AuthGuard + memberGuard,
            so the link dead-ended anyone who was not already a signed-in
            member. On a public post that is most of the audience — people
            landed on a sign-in page instead of the thing that was shared.
          - It was ~132 characters, because real event slugs are long.

        The project site is public, is the right destination for someone who
        wants to join in, and is 37 characters.

        Held as a constant in share.service.ts rather than environment config:
        it is the same in every environment, so a per-environment value would
        just be three copies of one string.

        Accepted trade-off: no GA attribution on these clicks, since the
        destination is outside the app. `?utm_source=share` was dropped with
        it. Add a utm parameter later if the project site's own analytics
        would use it — it costs 17 characters.

    URL shortener — considered 2026-08-12 and NOT needed. The motivation was
    the 132-character app link; pointing at the project site instead took it
    to 37, which beats anything a shortener could have achieved against our
    own 41-character app domain. Options priced at the time, for the record:
    a `/s/<projectId>` redirect (~50 chars, ~2-3h), a Hosting redirect on the
    slug (~65-98 chars, ~1h), a bought short domain (~25 chars, plus DNS and
    annual renewal), or a third-party shortener (~21 chars, off-brand and an
    external dependency). None are worth building now.

    What the receiving app does with the payload — and why the image carries
    its own copy of everything that matters

        We always send all three parts:

            await navigator.share({ files: [file], text, url });

        The receiving app then decides what to do with them, and they differ.
        When a share includes a file, `text` and `url` are optional extras the
        target is free to ignore. WhatsApp treats them as an image caption, so
        the participant gets everything. Messenger's share target takes the
        image and discards the rest — it has no concept of a caption arriving
        with a photo.

        Underneath, on Android this is an ACTION_SEND intent carrying
        EXTRA_STREAM (the image) plus EXTRA_TEXT; apps commonly read one or
        the other. iOS is the same idea via the share extension. Nothing we
        can set changes it, and there is no way to detect the chosen target
        beforehand — navigator.share() resolves without telling you where the
        share went. So this is not a bug to fix, it is a constraint to design
        around.

        This is why the hashtags are rendered onto the image itself. On
        Messenger the caption vanishes, but #TheRockPoolProject, the branding,
        the species and the score all survive, because they are pixels.

        What was still being lost on Messenger was the link and the invitation
        line, which meant a Messenger share did nothing to recruit. Fixed
        2026-08-12 by drawing the call to action onto the card as well —
        "Come and join us at therockpoolproject.co.uk", bottom-right, below
        the score disc. Not clickable, but visible and typeable, and it
        survives every target regardless of how that target handles the
        payload.

        Caption on the clipboard (added 2026-08-14, after client feedback that
        losing the words on Instagram was disappointing)

        The caption is copied to the clipboard immediately before the share
        sheet opens, with a toast telling the participant they can paste it.
        Targets that drop the caption — Instagram, Messenger — then cost them
        one paste rather than the whole message. `text` and `url` are still
        passed to navigator.share, because WhatsApp and others do use them;
        the clipboard is a safety net, not a replacement.

        Two ordering constraints, both easy to get wrong:

          - The copy happens BEFORE the image is built. Clipboard writes need
            transient user activation, and the tap that started the share is
            spent by the first await. Building the image fetches a photo over
            the network and can take a second or more — long enough for Safari
            to refuse a write afterwards. The caption needs none of that work,
            so it is composed and copied while the tap is still fresh.
          - The toast is NOT awaited. navigator.share needs user activation
            too, so every await between the tap and the call eats into it.

        The toast is shown as the sheet slides up, since once someone leaves
        for Instagram they will not come back to read it. If testing shows it
        is too easy to miss, the heavier option is a confirm dialog before the
        sheet — guaranteed to be seen, at the cost of an extra tap on every
        share including the ones that never needed it.

        Placement note: the bottom-left text stack has only ~45px of slack
        before it meets the photo frame, so the call to action could not go
        there. It sits in the clear space below the score disc instead, which
        also reads as a distinct invitation rather than more record metadata.
        The attribution line is capped at 520px so the two cannot collide;
        long recorder names ellipsise, which is the right thing to sacrifice
        in that strip.

        Consequence to remember: the project URL now appears in two places —
        PROJECT_SITE_URL in share.service.ts (the shared link) and CTA_URL in
        share-image.ts (the drawn text, without the scheme). They must change
        together. They are not a single constant because share.service.ts
        already imports share-image.ts, so sharing one would be circular.

    Hashtags — every share carries two, event tag first, project tag second:

        #ChangingTidesBioblitzFalmouth #TheRockPoolProject

    The event tag is derived per event (client decision, 2026-08-05); the
    project tag #TheRockPoolProject is constant and always present (client
    decision, 2026-08-05), so shares stay aggregatable across every event even
    as event tags change.

    Project tag: `sharing.projectHashtag` in src/environments/*.ts, value
    "TheRockPoolProject". In config rather than hard-coded so it can be changed
    without hunting through the image renderer and the share text builder,
    which both consume it.

    De-duplication: if the derived event tag equals the project tag
    case-insensitively — an event literally titled "The Rock Pool Project"
    would produce exactly that — emit the project tag once only. Two identical
    tags in one post reads as a bug.

    Event tag — derived from the event name, with a per-event override. Two
    layers:

      1. Override. Add a `hashtag` key to the existing `[rockpool]` block
         parser — one extra `case "hashtag": meta.hashtag = value; break;` in
         parseEventMeta (functions/src/events.ts:183, already merged and live).
         An organiser writing `hashtag: BigRockPoolChallenge` in the iNat
         project description gets exactly that tag, no redeploy. This is what
         makes "maybe change later" cheap — the client changes it themselves,
         per event, in a field they already edit.
      2. Derivation, used whenever no override is set.

    Derive in `toAppEvent` (functions/src/events.ts:218) and store the result
    on AppEvent as a new optional `hashtag` field, so it is computed once
    server-side and every client just renders a string — same pattern as the
    other [rockpool] fields. Add `hashtag?: string` to both AppEvent
    (src/app/models/event-domain.ts) and the matching type in events.ts.

    Derivation rules, applied to `title`:
      - Strip a leading organisation prefix — /^the rock pool project\s*[-–—:]\s*/i.
        Real titles are prefixed with it and it is pure boilerplate; without
        this step "The Rock Pool Project - Changing Tides Bioblitz - Falmouth"
        yields a 47-character tag.
      - Split on whitespace and separators, drop anything non-alphanumeric
        (the "!" in "The Big Rock Pool Challenge!" must not survive).
      - Capitalise the first letter of each word, but leave words that already
        contain internal capitals untouched — "BioBlitz" must not be flattened
        to "Bioblitz".
      - Join with no spaces, prefix "#".
      - If the result exceeds 30 characters, truncate at a word boundary
        rather than mid-word.
      - If nothing usable remains, emit the project tag alone.

    Worked against the live umbrella's real children:
      "The Big Rock Pool Challenge!"                              → #TheBigRockPoolChallenge
      "The Rock Pool Project - Changing Tides Bioblitz - Falmouth" → #ChangingTidesBioblitzFalmouth
      "CBF - Night Rock Pool BioBlitz Battle"                      → #CBFNightRockPoolBioBlitzBattle

    Link preview card (Open Graph)

    Separate from the branded share image, and easy to confuse with it. Two
    different things travel by two different routes:
      - The branded PNG is a real image file attached to the post via the share
        sheet. That is the mobile path and the main event.
      - The link preview is what the *link itself* looks like when a platform
        unfurls it — the thumbnail-plus-title card Facebook, LinkedIn, WhatsApp,
        Slack and iMessage build by fetching the page and reading its
        `<meta property="og:*">` tags. This is what a desktop paste-in sees, and
        what anyone forwarding the link on sees.

    src/index.html has no og:* tags at all today, so every shared link previews
    as a bare URL with no thumbnail. Add static og:title, og:description,
    og:image, og:url and twitter:card. The og:image URL must be absolute — a
    relative path will not resolve for the platform's crawler.

    "Generic" because it is the same image on every link. Per-record preview
    cards would mean serving different og:image tags per observation, but the
    app is an SPA behind a catch-all rewrite (firebase.json) that returns the
    same index.html for every route — so there is nothing to vary. Doing it
    properly needs a prerender function keyed on the observation, which is out
    of scope. On mobile the branded PNG travels with the post anyway, so the
    static card only affects link-only shares.

    CONFIRMED 2026-08-05: generate the card from the share-card design rather
    than commissioning a separate asset. Nothing existing fits — icon-512.png
    is a square app icon and funders.png is a funders strip.

    Produce it by running the share-card renderer at 1200x630 with the photo
    layer omitted: brand background, logo-white.svg, a short strapline and
    #TheRockPoolProject. Reusing the renderer means the link preview and the
    shared images stay visually consistent by construction — if the share card
    is restyled, the same code restyles this.

    Render it ONCE and commit the output as src/assets/og-card.png. Do not
    generate it at build time: it changes only when branding changes, and
    adding a native canvas dependency to the build for a single static file is
    not worth it. Note in the file header comment how to regenerate it, so a
    future branding change does not leave an orphaned asset nobody knows how to
    reproduce.

    Constraints:
      - 1200x630 is the Open Graph standard; keep the file comfortably under
        1MB so slower crawlers do not time out.
      - `og:image` must be an ABSOLUTE URL — a relative path will not resolve
        for a platform's crawler. index.html is shared across all three build
        configurations, so hard-code the production origin
        (https://bioblitz.therockpoolproject.co.uk/assets/og-card.png). A
        staging link previewing with the production card is harmless; the image
        is identical either way.
      - Tags to add: og:title, og:description, og:image, og:url, og:type and
        twitter:card="summary_large_image" (without the twitter tag the card
        renders as a small thumbnail rather than a full-width image).

    Platform behaviour to expect (matches the note in the costing): the share
    sheet reaches most apps directly; Facebook and LinkedIn accept the link and
    image through their share dialogs; Instagram does not accept a web post to
    the main feed, so Instagram sharing goes via the share sheet to Stories or
    the Instagram app. No per-platform SDK is integrated.

Acceptance criteria

    Given a signed-in participant viewing the observations list for an event,
    when they view a record they recorded, then a share control is visible on
    that record's card.
    Given `sharing.ownRecordsOnly` is true, when the participant views a record
    recorded by someone else, then no share control is shown on it.
    Given a signed-in user whose stored profile predates the `login` field,
    when they open the observations list, then their login is resolved once,
    persisted, and their own records become shareable — with no share control
    shown on anyone else's records in the meantime.
    Given the login has not yet resolved, when the list renders, then no share
    control is shown on any record, rather than appearing a moment later.
    Given the participant taps share on their record, when the device supports
    file sharing, then the OS share sheet opens carrying a 1080×1080 PNG, the
    share text and the project site link.
    Given any share, when the caption is composed, then it carries the find,
    the iNaturalist permalink for that record, the invitation line and the
    hashtags, and the shared `url` is https://www.therockpoolproject.co.uk/ —
    never an app deep link.
    Given the observation card's tap-through to iNaturalist and the permalink
    in the share caption, when both are built, then they are the same URL —
    both come from inatObservationUrl().
    Given a target that discards the caption and link and keeps only the image
    (Messenger does), when the shared image is viewed, then it still carries
    the branding, both hashtags and "Come and join us at
    therockpoolproject.co.uk" — so the share can still recruit.
    Given any share that reaches the OS share sheet, when the sheet opens, then
    the caption and link are already on the clipboard and a toast has said so,
    so a participant posting to Instagram can paste them.
    Given the clipboard write is refused (permission, or an expired user
    gesture), when the share continues, then no "copied" toast is shown and the
    share still completes.
    Given someone who is not signed in follows a shared link, when the page
    loads, then they reach the public project site, not a sign-in page.
    Given the generated image, when inspected, then it shows the observation
    photo, the common name, the scientific name (unless identical to the common
    name), the score, the event title, the Rock Pool logo, the campaign hashtag
    and the recorder attribution.
    Given the score shown on the card, when the image is generated, then the
    number on the image is identical to the number on the card.
    Given an event with no `hashtag` in its [rockpool] block, when the event
    loads, then a hashtag is derived from the event title with the organisation
    prefix stripped, punctuation removed, existing internal capitals preserved,
    and a length of 30 characters or fewer.
    Given an organiser sets `hashtag: SomeTag` in the iNat project description,
    when getEvents next runs, then shares for that event use #SomeTag and the
    derivation is not applied.
    Given any record is shared, when the share text and the branded image are
    produced, then both carry the event tag followed by #TheRockPoolProject,
    and the two are consistent with each other.
    Given an event whose derived or overridden tag is #TheRockPoolProject,
    when a record is shared, then the tag appears once, not twice.
    Given an event title from which no usable tag can be derived, when a record
    is shared, then #TheRockPoolProject is emitted alone.
    Given the stored square photo URL, when the image is generated, then the
    photo is drawn from the `large` variant, not upscaled from the 75px square.
    Given a photo URL ending `.jpeg` rather than `.jpg`, when the large variant
    is derived, then the extension is preserved and the image loads.
    Given a record whose photo is hosted on static.inaturalist.org, when the
    image is generated, then the photo is fetched through shareImageProxy, the
    canvas is not tainted, the export succeeds, and the shared image carries
    the photo.
    Given a record whose photo is hosted on the open-data bucket, when the
    image is generated, then it is loaded directly and does not go through the
    proxy.
    Given shareImageProxy is called with a URL whose hostname is not one of the
    two permitted iNaturalist hosts, when the request is handled, then it is
    rejected without the URL being fetched.
    Given a link to the app itself is pasted into a desktop social composer,
    when the preview renders, then it shows the Rock Pool card image
    full-width, with the title and description, rather than a bare URL. (Note
    this is no longer the share path — shares link to the project site, which
    supplies its own preview — but it still applies to any app link shared by
    other means.)
    Given a proxy URL crafted to embed a permitted hostname elsewhere in the
    string, e.g. https://evil.example/static.inaturalist.org/x.jpg, when the
    request is handled, then it is rejected — the check is on the parsed
    hostname, not a substring match.
    Given shareImageProxy is called with a non-GET method, or the upstream
    returns a non-image content type, then the request is rejected.
    Given the same photo is shared twice, when the second share runs, then the
    proxy response is served from cache rather than re-fetching upstream.
    Given the large variant fails to load, when the image is generated, then
    the observation is re-fetched from iNaturalist once and its current photo
    used; if that also fails, taxonImg is used; if that fails, a photo-less
    branded layout is produced and the share still completes.
    Given a browser with navigator.share but without file support, when the
    participant shares, then text and link are shared and the PNG is downloaded,
    with a toast explaining it.
    Given a desktop browser with no navigator.share, when the participant
    shares, then the PNG downloads and the text and link are copied to the
    clipboard, with a toast explaining it.
    Given the participant dismisses the OS share sheet, when the share is
    cancelled, then no error is shown and no error is reported to Sentry.
    Given the share control sits inside the card, when it is tapped, then the
    card's iNaturalist link does not also open.
    Given the share control, when reached by keyboard or screen reader, then it
    is a focusable button with an accessible label naming the species.
    Given the participant is offline, when they tap share, then the image still
    generates from cached data and either the share sheet opens or a clear
    message is shown — no crash, no silent failure.

Out of scope

    Leaderboard / league-table sharing — removed at the client's request.
    Team-level or event-summary share cards.
    Per-record Open Graph prerendering.
    Direct posting via Facebook, Instagram, X or LinkedIn APIs; no app review,
    no OAuth, no tokens.
    A 9:16 Stories-specific image variant.
    Share analytics / counting shares per record or per event.
    Editing or cropping the image in-app before sharing.
    Sharing other participants' records while `sharing.ownRecordsOnly` is true.

Decisions resolved

    2026-08-05 — Leaderboard sharing dropped. Record sharing only.
    2026-08-05 — Hashtag is derived from the event name, with a per-event
    `hashtag:` override in the [rockpool] block so it can be changed later
    without a redeploy.
    2026-08-05 — Sharing is limited to the user's own records, behind the
    `sharing.ownRecordsOnly` flag (default true) so it stays reversible.
    2026-08-05 — #TheRockPoolProject is always included, after the event tag,
    so shares stay aggregatable across events.
    2026-08-05 — Build shareImageProxy. Every shared image must carry its
    photo; a photo-less card for ~15% of records is not acceptable. See the
    estimate note above for the budget effect.
    2026-08-05 — The link preview card is generated from the share-card
    renderer at 1200x630 without the photo layer, rendered once and committed
    as src/assets/og-card.png, rather than commissioned as a separate asset.
    2026-08-12 — Shares link to the public project site
    (https://www.therockpoolproject.co.uk/), not to a deep link into this app,
    and the caption carries an invitation to come along. Fixes the logged-out
    dead-end and removes the need for a URL shortener.
    2026-08-12 — The call to action is drawn onto the share image as well as
    put in the caption, because targets such as Messenger keep the image and
    discard the caption entirely. See "What the receiving app does with the
    payload" above.

Open questions

    RESOLVED 2026-08-12 — what a logged-out visitor sees when they follow a
    shared link.

    Raised 2026-08-05: the link deep-linked to `event/:event/observations`,
    behind AuthGuard + memberGuard, so anyone following a public post who was
    not already a signed-in member landed on a sign-in page rather than
    anything to do with what was shared.

    Resolved by changing where the link points rather than by opening up the
    app: shares now link to the public project site, with an invitation line
    in the caption asking people to come along. No guard changes, no public
    record page, no scope increase. See "Share text and link" above.

    The three options previously tabled — accept the login wall, soften
    /landing, or build a public read-only event page — are all moot for the
    share path. Option (c) would still be the answer if per-record public
    pages are ever wanted for their own sake.

    Related fix already made: the router had no `**` route, so any unmatched
    URL rendered a blank page rather than redirecting. Added, redirecting to
    the root. Independent of the above.

    Two things are deliberately deferred to build time rather than decided
    here, because they need a running device to answer honestly:
      - The exact strapline on the link preview card — a copy decision, best
        made looking at the rendered card.
      - Whether Hosting rewrites to v2 functions in europe-west2 behave as
        expected for the proxy's CDN caching. The proxy works via its own
        function URL regardless; only the caching layer depends on it.

Deferred — revisit if sharing is widened beyond own records

    Widening to any record in the event is a photo licence and consent
    question, not a technical one. If it is ever wanted, the share-time fetch
    already returns `license_code` and `attribution`, so the share control can
    be gated on an acceptable licence rather than on ownership. That gating is
    not built now.
