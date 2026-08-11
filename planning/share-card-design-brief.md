# Design brief — social share card

**For:** Claude Design
**Product:** The Rock Pool Project — BioBlitz app
**Date:** 2026-08-05
**Deliverable:** a redesign of the branded image generated when a participant shares one of their records to social media.

---

## What this is

Participants record rock pool species during a BioBlitz event. Each record scores
points based on species rarity. When a participant taps **Share** on one of their
own records, the app generates a branded image on the device and hands it to the
phone's share sheet — so it lands in a Facebook feed, an Instagram Story, or a
WhatsApp message.

The image is the product. On mobile it travels as an actual attached image, so
it is what people actually see in the feed — the accompanying link is secondary.

**The current version is attached.** It works, but it is generic — it reads as a
default dark card with a photo on it, and it does not look like The Rock Pool
Project. The brand is bright, playful and confident; the card is none of those.

---

## The single most important thing

**It has to earn a scroll-stop in a social feed, and read at thumbnail size.**

It is competing with everything else in someone's feed. It is frequently viewed
small. Anything subtle — thin type, low-contrast text, fine detail — is wasted.
The species name and the score are the two things that must survive being seen
small and fast.

Secondary but real: it must make the participant feel their find was worth
showing off. Rarity scoring is the game mechanic, and a 200-point find should
feel like a 200-point find. The current card treats 200 points and 5 points
identically.

---

## Brand facts (from the Feb 2025 guidelines, by Elixel)

### Colour

Primary:

| Name | Hex |
|---|---|
| **Tidal Blue** — the signature colour, "deep connection to the ocean" | `#2176FF` |
| **Midnight Tide** — backgrounds, logotype, text | `#191D2D` |
| **Crest Foam** | `#FFFFFF` |

Secondary and accent — the guidelines say primaries are "typically paired with
secondary hues" and that these add "vibrancy and depth":

| Name | Core | Tints / shades |
|---|---|---|
| **Ocean Spark** | `#00A6FB` | `#4D56F5` `#D1F4FF` `#EDFBFF` |
| **Golden Shore** | `#F79824` | `#D26D00` `#FDBD19` `#FFDDA3` `#FFEBCB` |
| **Soft Rose Shell** | `#FFC0BF` | `#DA3737` `#FF9895` `#FFE6E5` `#FFF3F3` |

Supporting greys: `#535C7D` `#D7D7E6` `#E4E6F6` `#F7F8FF` `#FDFEFF`

**Note the gap:** the current card is built almost entirely on Midnight Tide and
Golden Shore. Midnight Tide is a brand colour, so it is not *wrong* — but the
brand's signature is Tidal Blue, and the card currently contains none of it. The
guidelines show colour used in bold, confident blocks, not as a dark neutral.

### Typography

- **Chivo Bold** — headlines
- **Chivo SemiBold** — titles
- **Montserrat Medium** — body copy and introductions
- Chivo Regular for body only in specific cases

The guidelines explicitly say: *"skip one or two font weights between titles,
subtitles and body text"* to ensure clear differentiation, and that titles and
body need *"sufficient contrast in both font choice and weight."*

**The current card uses Chivo for everything** — including the supporting text
that should be Montserrat. Both faces are already loaded in the app, so using
both costs nothing.

### Shapes

The brand's recurring device is **circles** — solid, flat, varied in size, in the
secondary palette, often bleeding off the edge of the composition. Every section
divider in the guidelines uses them. They are the most recognisable non-logo
element the brand has, and the card currently has none.

The score is already a circle. That may be a hook worth pulling on.

### Logo

`src/assets/logo-white.svg` and `logo-color.svg` — stacked wordmark, "THE ROCK
POOL PROJECT" with a star device in the O. Aspect ratio 162:151, roughly square.

---

## What must appear on the card

Non-negotiable — these are contractual//functional:

| Element | Notes |
|---|---|
| The participant's photo | The hero. User-taken, wildly variable quality. |
| Common name | e.g. "Beadlet Anemone". Can be long. |
| Scientific name | e.g. "Actinia equina". Italic by convention. Hidden when identical to the common name. |
| Score | 1–200+. The "wow" number. |
| Rock Pool logo | Branding requirement. |
| Two hashtags | Event tag then `#TheRockPoolProject`. Neither may be truncated. |
| Attribution | "Recorded by <name> · iNaturalist" — or iNat's own credit string for licensed photos. Small print is fine, but it must be legible. |
| Event title | e.g. "Changing Tides Bioblitz - Falmouth". Lowest priority — may be dropped if the layout demands it. |

---

## Hard technical constraints

The card is drawn with the **HTML Canvas 2D API on the participant's phone**, at
**1080×1080**, exported as PNG. Implementation is hand-written canvas calls in
`src/app/services/share/share-image.ts`.

This means the design must be expressible as: fills, strokes, paths, arcs,
linear/radial gradients, `drawImage`, clipping paths, `globalAlpha`, and text.

Please **avoid**: drop shadows on text (expensive and inconsistent), CSS-style
blend modes, filters/blurs, real typographic niceties like optical kerning or
OpenType features, and anything needing a layout engine. If a blur is essential
to the concept, say so and I will tell you whether it is affordable.

Deliver **exact numbers** — coordinates, sizes, radii, colours, font sizes and
weights at 1080×1080. It is going to be typed into canvas calls by hand, so
"generous padding" is not implementable; "64px" is.

---

## Content variability the design must survive

This is where the current design falls down, and it is the most useful thing you
can get right.

1. **Photos are amateur and unpredictable.** Taken on phones, in rock pools, in
   bad weather. Often muddy, low contrast, cluttered, or accidentally of a plant
   rather than an animal. Both portrait and landscape originals, cropped to fill.
   Text over the photo needs to stay legible over *any* of them.
2. **Some records have no photo at all.** Roughly a 1-in-20 error path. There
   must be a defined photo-less state that still looks deliberate.
3. **Names vary a lot in length** — "Limpet" to "Common Blue-rayed Limpet".
   Assume up to ~30 characters for the common name, and that it may need two lines.
4. **The hashtag line can be long.** Worst realistic case:
   `#CBFNightRockPoolBioBlitzBattle #TheRockPoolProject` — 51 characters.
   In the current design this overflowed and truncated the project tag, which is
   the bug the redesign should structurally prevent, not just paper over.
5. **Scores range 1 to 200+** — one to three digits, and the design should let a
   big score feel bigger if that is achievable without a special case.

---

## What is out of scope

- A 9:16 Stories variant. Square only for now. (Flag it if you think it matters.)
- Anything requiring server-side rendering — this is all on-device.
- Changing what data is available. If you want a field that is not in the list
  above, ask rather than assume; most additions are expensive.
- The app UI itself. This brief is only the shared image.

---

## What to deliver

1. **The design**, as a rendered mockup at 1080×1080 — ideally two or three
   distinct directions rather than one, so there is something to choose between.
   Use a realistic amateur rock pool photo, not a polished stock image.
2. **A layout spec** with exact coordinates, sizes, weights and hex values.
3. **The photo-less variant** of the chosen direction.
4. **A worst-case variant** — longest name, longest hashtag pair, three-digit
   score, murky photo — proving the layout holds.
5. **Brief rationale** — what you changed and why, particularly around the
   brand gap noted above.

---

## Reference material

- Brand guidelines: `/Users/alcwynparker/Documents/2026/2026-02-06-RockPool/bmad/docs/client-provided/branding/` (36 pages, `output-NN.jpg`). Colours are pages 18–24, typography 15–17, shapes 26+.
- Current implementation: `src/app/services/share/share-image.ts`
- Current output: attached
- Full feature spec: `planning/story 6.1.md`
