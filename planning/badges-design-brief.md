# Design brief — achievement badges & the Achievements screen

**For:** Claude Design
**Product:** The Rock Pool Project — BioBlitz app
**Date:** 2026-09-14
**Deliverable:** a set of six badge icons at three tiers each, and the screen they live on.

---

## What this is

Participants record rock pool species at BioBlitz events across the UK. Each
record scores points based on species rarity. Badges recognise what someone has
built up **over their whole time with the project** — not within a single event.

The client's framing, in their own words:

> "The incentivization isn't really to push them to any particular target, any
> particular species... It's more of a kind of a **recognition thing**, to
> incentivize people to keep going and keep collecting data."

So these are not quests or challenges. They are a record of what someone has
done, shown back to them warmly. That distinction should be visible in the
design: closer to a naturalist's field notebook or a collection of enamel pins
than to a game's trophy cabinet.

## The single most important thing

**An unearned badge has to be as motivating as an earned one.**

The client was explicit about this, twice:

> "How should we let the user know that there are badges that they haven't
> collected? Because if they don't know about it, they won't try and collect it."

> "We need a view which shows their **progress to achieving these badges**, or at
> least showing that these badges exist... the ones which I haven't earned are
> greyed out or something."

And on progression:

> "It's important to be like, you've done this, but actually **your next thing is
> going to be this**."

Most of what a participant sees on this screen, most of the time, will be
badges they have *not* yet earned. If the unearned state is just a grey blob,
the screen is dispiriting rather than encouraging. This is the design problem
worth spending the most effort on.

## The six badges

Each has three tiers: bronze, silver, gold. The numbers are calibrated against
real project data and are final.

Three recognise **taking part**, three recognise **what you found**. The set is
deliberately balanced that way, and the design should not make one half look
like the main event — grouping them on screen is one way to show it.

Taking part:

| Badge | What it recognises | Bronze | Silver | Gold |
|---|---|---|---|---|
| **Rock Pooler** | records made | 10 | 50 | 200 |
| **Regular** | events attended | 3 | 8 | 20 |
| **Wanderer** | different hubs visited | 2 | 4 | 6 |

What you found:

| Badge | What it recognises | Bronze | Silver | Gold |
|---|---|---|---|---|
| **Naturalist** | different species found | 20 | 60 | 150 |
| **Crab Hunter** | different crab species | 3 | 5 | 7 |
| **Rare Find** | uncommon species found | 1 | 3 | 6 |

Names are placeholders — the client may reword them. Design should not depend
on a particular name length beyond the constraint below.

**Gold is genuinely rare.** Only about 6% of participants reach gold on Crab
Hunter, and 150 different species has been managed by a handful of people in the
project's history. Gold should feel like it.

## Brand facts (from the Feb 2025 guidelines, by Elixel)

Primary:

| Name | Hex |
|---|---|
| **Tidal Blue** — the signature colour | `#2176FF` |
| **Midnight Tide** — backgrounds, logotype, text | `#191D2D` |
| **Crest Foam** | `#FFFFFF` |

Secondary and accent:

| Name | Core | Tints / shades |
|---|---|---|
| **Ocean Spark** | `#00A6FB` | `#4D56F5` `#D1F4FF` `#EDFBFF` |
| **Golden Shore** | `#F79824` | `#D26D00` `#FDBD19` `#FFDDA3` `#FFEBCB` |
| **Soft Rose Shell** | `#FFC0BF` | `#DA3737` `#FF9895` `#FFE6E5` `#FFF3F3` |

Supporting greys: `#535C7D` `#D7D7E6` `#E4E6F6` `#F7F8FF` `#FDFEFF`

Type: **Chivo** for headings and numbers (700/800), **Montserrat** for body.
Both are already loaded in the app.

Shape language: scattered circles of varying size, bleeding off edges. It runs
through the splash screen, the share card and the hub cards. Badges should feel
part of that family.

### The tier-colour trap

Bronze, silver and gold are *metal* names, and the obvious move is metallic
brown / grey / yellow. Two problems:

1. Those three metals are not in the brand palette, and a metallic ramp will
   fight everything else on screen.
2. **Golden Shore `#F79824` measures 2.16:1 on white** — it cannot carry small
   text or fine linework on a light ground. This already caught us on the hub
   cards. Ocean Spark `#00A6FB` is 2.61:1 and has the same problem.

So: the tier must be readable *without* relying on a metallic colour ramp, and
gold in particular needs a dark ground or a large solid shape to be legible.
Solving this well is a specific thing we want from this exercise. A tier
indicator that works in monochrome is a good sign.

## The screen

The client's reference point is a prototype built previously in R Shiny by a
colleague, Rosie, which Ben walked through in the call. Its shape:

- Badges earned, summarised at the top
- Then three numbers: records collected, species found, events attended
- The first two tappable, leading to detail — the species list sorted by how
  often each was recorded, with "most frequently found" and "rarest recorded"

That is a reasonable starting point, not a specification. The app now has a
dedicated **Achievements tab** in the bottom bar, which is where this lives.

What the screen must do:

1. Show every badge — earned and unearned.
2. For an earned badge, show which tier.
3. For any badge not yet at gold, show progress to the next tier ("12 of 20
   species").
4. Not feel like a list of things you have failed to do.

## Hard technical constraints

- **Mobile first, 375px wide.** The app is a PWA; nearly all use is on a phone.
  The previous design exercise was drawn at desktop width with short sample
  data, and several things broke when rebuilt at 375px — species names wrapped,
  cards grew by 50%. Please compose at phone width.
- **The bottom tab bar occupies the bottom of the viewport.** Nothing can rely
  on that space.
- **Badge icons will be rendered small** — likely 56–72px in a grid. Detail that
  only reads at 200px is wasted. They should also survive being shown at ~28px
  next to a name.
- Icons will be produced as SVG. Flat vector, no photographic texture, no
  gradients that depend on a specific background.
- Real species photos are available for some contexts (we already show 44px
  circular iNat thumbnails on hub cards), but **badges must not depend on a
  photo** — they need to work for a participant with no records at all.

## Content variability the design must survive

- A brand-new participant: **zero badges earned**. This is the most common
  first view and it must still look like something worth coming back to.
- A long-standing participant: several golds and a couple of untouched badges.
- Badge names of one or two words, up to about 14 characters.
- Progress values from "0 of 10" to "187 of 200".
- Six badges today; the system is explicitly designed so more get added later,
  so a layout that only works for exactly six is not usable.

## What is out of scope

- The personal stats screen (records over time, species lists, rarest finds) —
  a sibling deliverable, briefed separately.
- Any notification, celebration animation or "you earned a badge!" moment. Worth
  doing later; not part of this.
- Sharing a badge to social media. The share card already exists for records and
  is a separate design.
- Badges for verifying other people's records. The client wants this, but
  iNaturalist's API does not expose who validated a record, so it cannot be
  built yet.

## What to deliver

1. **Six badge icons, three tiers each** (18 marks), as a single reference
   sheet. Show them at the size they will actually be used.
2. **The Achievements screen**, at 375px, in two states:
   - a brand-new participant with nothing earned
   - an established participant with a mix of tiers and progress
3. **The unearned treatment**, called out explicitly — this is the part we most
   need you to solve.
4. Tokens used, so the build can reuse existing brand variables rather than
   introducing new hex values.

## Reference material

- Brand guidelines: `bmad/docs/client-provided/branding`
- The locked badge spec, including why each threshold is what it is:
  `planning/story 8.1.md`
- The previous design exercise and how it was rebuilt, for house style and the
  contrast pitfalls: `planning/story 7.1.md`
- The app's existing circle motif: the splash screen in `src/index.html` and the
  hub cards in `src/app/pages/hubs/`
