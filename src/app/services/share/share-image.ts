import { environment } from 'src/environments/environment';
import { FirebaseObservation } from 'src/app/models/firebase-observation.model';

/**
 * Renders the branded 1080x1080 image that accompanies a shared record.
 *
 * Layout is direction 2a, "Sticker Sheet", from the Claude Design project
 * "Four social media directions" — Tidal Blue field, tilted photo snap, score
 * as a white disc, hashtags as pills that size to their text. Coordinates and
 * type here come straight from that project's canvas spec; if the design
 * changes, that spec is the source of truth.
 *
 * Everything runs on the device — no server render — so the two real hazards
 * are fonts (canvas silently falls back to a system face if the webfont hasn't
 * loaded) and CORS (a canvas that has drawn a cross-origin image without
 * permission is "tainted" and throws on export). See `loadFonts` and
 * `resolvePhotoUrl`.
 */

/** Square: reads well in a feed and is acceptable in Stories. */
const SIZE = 1080;
/** Left margin for the logo and the bottom text stack. */
const PAD = 64;

// The Rock Pool Project palette, from the Feb 2025 brand guidelines. Canvas
// can't read CSS custom properties, so these are duplicated deliberately.
const TIDAL_BLUE = '#2176FF';
const OCEAN_SPARK = '#00A6FB';
const SOFT_ROSE = '#FFC0BF';
const GOLDEN_TINT = '#FDBD19';
const INDIGO = '#4D56F5';
const WHITE = '#FFFFFF';
/** Pale cyan used for supporting text on the blue field. */
const ICE = '#D1F4FF';
/** Stand-in fill for the photo frame when no photo could be loaded. */
const FRAME_EMPTY = '#EDFBFF';

const HEADING_FONT = 'Chivo';
const BODY_FONT = 'Montserrat';

/** Flat circles scattered behind the artwork — the brand's signature device. */
const DECOR_CIRCLES = [
  { cx: 1040, cy: 40, r: 100, fill: OCEAN_SPARK },
  { cx: -26, cy: 1010, r: 70, fill: SOFT_ROSE },
  { cx: 152, cy: 366, r: 36, fill: GOLDEN_TINT },
  { cx: 230, cy: 444, r: 20, fill: SOFT_ROSE },
  { cx: 1060, cy: 356, r: 60, fill: INDIGO },
  { cx: 988, cy: 476, r: 24, fill: GOLDEN_TINT },
];

// Photo snap — a white square rotated slightly, with the photo inset inside it.
const FRAME_CENTRE_X = 542;
// As large as the photo can be while clearing the context line above it and
// the score disc below-right. 470 is the ceiling: at 500 the frame's bottom
// right corner cuts into the disc. Smaller name and hashtag type freed the
// vertical room for it.
const FRAME_CENTRE_Y = 380;
const FRAME_SIZE = 470;
/** Logo drops below the context band. */
const LOGO_Y = 150;
const FRAME_INSET = 20;
const FRAME_ROTATION = (-3 * Math.PI) / 180;

// Score disc.
const DISC_CX = 828;
const DISC_CY = 796;
const DISC_R = 160;

// Bottom text stack.
const STACK_X = PAD;
/**
 * Width of the column that shares vertical space with the score disc.
 *
 * The disc spans x 668-988, so the column has to stop short of 668. (The
 * design spec quotes 620px and calls its right edge "clear of the disc" — it
 * isn't: 64 + 620 = 684, a 16px overlap. Long names and long hashtag pills
 * both collided with the disc at that width.) 588 ends at 652, leaving 16px.
 */
const STACK_WIDTH = 588;
/**
 * Attribution shares the bottom strip with the call to action on the right,
 * so it is capped short of it. Long recorder names ellipsise.
 */
const ATTRIBUTION_WIDTH = 520;

/**
 * Call to action, bottom-right.
 *
 * Baked into the image on purpose. Messenger (and other targets) accept the
 * shared file and silently discard the `text` and `url` from
 * navigator.share, so a Messenger share otherwise carries no way to find us.
 * Pixels survive every target.
 *
 * Mirrors PROJECT_SITE_URL in share.service.ts — displayed without the scheme
 * because it is read, not clicked.
 */
const CTA_PROMPT = 'Come and join us at';
const CTA_URL = 'therockpoolproject.co.uk';

/**
 * Context line above the species name.
 *
 * Without it the card shows a species and a score with no explanation of what
 * it is or where it came from — which is most of the audience, since a share
 * lands in front of people who have never heard of the project.
 */
const CONTEXT_LINE = 'Check out what I discovered at a Rock Pool Project BioBlitz!';
/** Vertical centre of the context band across the top of the card. */
const CONTEXT_BASELINE = 88;
const STACK_BOTTOM = SIZE - 48;
const SCI_LINE_HEIGHT = 40;
const ATTRIBUTION_LINE_HEIGHT = 30;
const PILL_HEIGHT = 52;
const PILL_GAP = 8;
const PILL_PAD_X = 22;

/** What a share-time refetch from iNaturalist can tell us about the photo. */
export interface RefetchedPhoto {
  url?: string | null;
  /** iNat's own pre-formatted credit string, e.g. "(c) Name, some rights…". */
  attribution?: string | null;
}

export interface ShareImageInput {
  observation: FirebaseObservation;
  /** Display score — passed in so the image can never disagree with the card. */
  score: number;
  eventTitle: string;
  /** Rendered tags in order, each without the leading '#'. */
  hashtags: string[];
  /**
   * Called only when the stored photo fails to load, to fetch the record's
   * current photo from iNaturalist. Injected rather than called directly so
   * this module stays free of Angular DI and remains unit-testable.
   */
  refetchPhoto?: () => Promise<RefetchedPhoto | null>;
}

/**
 * Swap an iNat photo URL to its `large` variant.
 *
 * iNat stores the square (75px) variant in Firestore — see the comment in
 * functions/src/syncObservations.ts — which is useless at this size. Every
 * variant lives at the same path, so this is a filename swap, not a lookup.
 *
 * Only the basename is replaced: photo URLs use both `.jpg` and `.jpeg`, so a
 * naive 'square.jpg' -> 'large.jpg' would silently miss the `.jpeg` set.
 */
export function toLargeVariant(url: string): string {
  return url.replace(/\/(square|small|medium|large|original)\.(\w+)(?=$|\?)/i, '/large.$2');
}

/**
 * Route a photo URL through the share image proxy when its host would taint
 * the canvas.
 *
 * Measured 2026-08-05: inaturalist-open-data.s3.amazonaws.com sends
 * `Access-Control-Allow-Origin: *`, static.inaturalist.org sends no such
 * header on any variant. Photos on the latter — the all-rights-reserved set,
 * roughly 15% of records — must come via the proxy or `toBlob` throws.
 *
 * Decided by hostname rather than by trying and catching: a tainted canvas
 * only reveals itself at export, after the whole render has been done and
 * thrown away.
 */
export function resolvePhotoUrl(url: string): string {
  let host: string;
  try {
    host = new URL(url, window.location.origin).hostname;
  } catch {
    return url;
  }
  if (host !== 'static.inaturalist.org') return url;
  return `${environment.sharing.imageProxyPath}?url=${encodeURIComponent(url)}`;
}

/**
 * Canvas draws text with whatever face is available at draw time and does not
 * wait for webfonts, so an unloaded face renders as the system sans and the
 * card looks wrong. Ask for every weight/style the card uses and wait.
 *
 * Never rejects: a failed font load should degrade the typeface, not lose the
 * user their share.
 */
async function loadFonts(): Promise<void> {
  try {
    await Promise.all([
      document.fonts.load(`900 156px ${HEADING_FONT}`),
      document.fonts.load(`900 72px ${HEADING_FONT}`),
      document.fonts.load(`900 34px ${HEADING_FONT}`),
      document.fonts.load(`700 30px ${BODY_FONT}`),
      document.fonts.load(`italic 500 34px ${BODY_FONT}`),
      document.fonts.load(`500 24px ${BODY_FONT}`),
    ]);
    await document.fonts.ready;
  } catch {
    // Fall through to system fonts.
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // Required for a clean canvas. Harmless on same-origin assets.
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Image failed to load: ${src}`));
    img.src = src;
  });
}

/** Draw `img` cropped to fill `w`x`h` without distorting it. */
function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number, y: number, w: number, h: number,
): void {
  const scale = Math.max(w / img.width, h / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

/**
 * Apply letter spacing where the browser supports it.
 *
 * `ctx.letterSpacing` is a recent addition. Where it is missing the text
 * simply renders at default tracking — slightly looser than designed, but
 * correct and legible, which is the right trade for a share image.
 */
function setLetterSpacing(ctx: CanvasRenderingContext2D, value: string): void {
  if ('letterSpacing' in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = value;
  }
}

/** Rounded rectangle, with a manual path where `roundRect` is unavailable. */
function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, r: number,
): void {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Greedy word wrap with no line limit. A word longer than `maxWidth` gets its
 * own line rather than being broken mid-word. */
function wrapAll(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !line) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Fit the species name, shrinking the type rather than dropping words.
 *
 * The name is the hero of the card, and truncating it is not acceptable —
 * "Common Blue-rayed Limpet" losing "Limpet" turns a correct record into a
 * wrong one. So step the size down until the whole name fits in two lines.
 * Only if even the smallest size cannot manage does it fall back to
 * ellipsising, which in practice needs a name far longer than any real
 * species.
 */
function layOutName(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): { lines: string[]; fontSize: number; lineHeight: number } {
  const MAX_LINES = 2;
  for (const fontSize of [58, 52, 46, 40]) {
    ctx.font = `900 ${fontSize}px ${HEADING_FONT}, sans-serif`;
    const lines = wrapAll(ctx, text, maxWidth);
    if (lines.length <= MAX_LINES) {
      return { lines, fontSize, lineHeight: Math.round(fontSize * 1.083) };
    }
  }
  ctx.font = `900 40px ${HEADING_FONT}, sans-serif`;
  return { lines: wrapText(ctx, text, maxWidth, MAX_LINES), fontSize: 40, lineHeight: 44 };
}

/** Wrap to at most `maxLines`, ellipsising the last line if it overflows. */
function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !line) {
      line = candidate;
      continue;
    }
    lines.push(line);
    line = word;
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && line) lines.push(line);

  if (lines.length === maxLines && ctx.measureText(lines[maxLines - 1]).width > maxWidth) {
    let last = lines[maxLines - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    lines[maxLines - 1] = `${last}…`;
  }
  return lines;
}

/**
 * Set the largest font from `sizes` at which `text` fits `maxWidth`, leaving
 * that font applied to the context. Falls back to the smallest size if none
 * fit — the caller has decided this text must not be truncated or wrapped.
 */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  sizes: number[],
  font: (size: number) => string,
): void {
  for (const size of sizes) {
    ctx.font = font(size);
    if (ctx.measureText(text).width <= maxWidth) return;
  }
  ctx.font = font(sizes[sizes.length - 1]);
}

/** Single-line truncation for supporting metadata. */
function ellipsise(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

/** Load one candidate URL, applying the variant swap and proxy routing. */
async function tryLoadPhoto(url: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!url) return null;
  try {
    return await loadImage(resolvePhotoUrl(toLargeVariant(url)));
  } catch {
    return null;
  }
}

/**
 * Work down the photo fallback chain.
 *
 * 1. The stored photo at its `large` variant.
 * 2. On failure, re-fetch the record from iNaturalist — the photo may have
 *    been replaced or removed since the last sync — and try its current one.
 * 3. The taxon image, which the sync pipeline has already licence-checked.
 * 4. Nothing, and the frame draws empty. A genuine error path, not the
 *    routine outcome for any class of record.
 */
async function resolvePhoto(
  observation: FirebaseObservation,
  refetchPhoto?: () => Promise<RefetchedPhoto | null>,
): Promise<{ image: HTMLImageElement | null; attribution?: string | null }> {
  const stored = await tryLoadPhoto(observation.imageUrl);
  if (stored) return { image: stored };

  if (refetchPhoto) {
    try {
      const fresh = await refetchPhoto();
      const image = await tryLoadPhoto(fresh?.url);
      if (image) return { image, attribution: fresh?.attribution };
    } catch {
      // Network or auth failure — carry on down the chain.
    }
  }

  return { image: await tryLoadPhoto(observation.taxonImg) };
}

/**
 * Build the branded share image.
 *
 * Always resolves to a Blob: a missing photo degrades the design, it does not
 * fail the share.
 */
export async function buildShareImage(input: ShareImageInput): Promise<Blob> {
  const { observation, score, hashtags, refetchPhoto } = input;

  await loadFonts();

  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not get a 2D canvas context');

  ctx.fillStyle = TIDAL_BLUE;
  ctx.fillRect(0, 0, SIZE, SIZE);

  // Decorative circles first — everything else paints over them.
  for (const circle of DECOR_CIRCLES) {
    ctx.beginPath();
    ctx.arc(circle.cx, circle.cy, circle.r, 0, Math.PI * 2);
    ctx.fillStyle = circle.fill;
    ctx.fill();
  }

  const { image: photo, attribution } = await resolvePhoto(observation, refetchPhoto);
  drawContextLine(ctx);
  drawPhotoSnap(ctx, photo);
  await drawLogo(ctx);
  drawScoreDisc(ctx, score);
  drawTextStack(ctx, { observation, hashtags, attribution });

  return canvasToBlob(canvas);
}

/**
 * Context line across the top of the card.
 *
 * Without it the card shows a species and a score with no explanation of what
 * it is or where it came from — and a share lands in front of people who have
 * never heard of the project. Across the top so it introduces everything
 * below it, and so it is read first.
 *
 * Sized to fit on one line: it is a sentence, and breaking it makes it read
 * as body copy rather than as a lead-in.
 */
function drawContextLine(ctx: CanvasRenderingContext2D): void {
  const maxWidth = SIZE - PAD * 2;
  fitText(ctx, CONTEXT_LINE, maxWidth, [36, 32, 30, 26], (size) => `600 ${size}px ${BODY_FONT}, sans-serif`);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = WHITE;
  ctx.fillText(CONTEXT_LINE, PAD, CONTEXT_BASELINE);
  ctx.textBaseline = 'alphabetic';
}

/** The tilted white square with the participant's photo inset inside it. */
function drawPhotoSnap(ctx: CanvasRenderingContext2D, photo: HTMLImageElement | null): void {
  const half = FRAME_SIZE / 2;
  const inner = FRAME_SIZE - FRAME_INSET * 2;
  const innerHalf = inner / 2;

  ctx.save();
  ctx.translate(FRAME_CENTRE_X, FRAME_CENTRE_Y);
  ctx.rotate(FRAME_ROTATION);

  ctx.fillStyle = WHITE;
  ctx.fillRect(-half, -half, FRAME_SIZE, FRAME_SIZE);

  if (photo) {
    // Clip so an aspect-filled photo can't spill outside the frame's border.
    ctx.save();
    ctx.beginPath();
    ctx.rect(-innerHalf, -innerHalf, inner, inner);
    ctx.clip();
    drawCover(ctx, photo, -innerHalf, -innerHalf, inner, inner);
    ctx.restore();
  } else {
    // No photo: a flat tint keeps the frame looking deliberate rather than
    // broken. Roughly 1 record in 20 lands here.
    ctx.fillStyle = FRAME_EMPTY;
    ctx.fillRect(-innerHalf, -innerHalf, inner, inner);
  }

  ctx.restore();
}

async function drawLogo(ctx: CanvasRenderingContext2D): Promise<void> {
  try {
    const logo = await loadImage('assets/logo-white.svg');
    ctx.drawImage(logo, PAD, LOGO_Y, 148, 138);
  } catch {
    // The wordmark is nice to have; the pills below still carry the branding.
  }
}

function drawScoreDisc(ctx: CanvasRenderingContext2D, score: number): void {
  ctx.beginPath();
  ctx.arc(DISC_CX, DISC_CY, DISC_R, 0, Math.PI * 2);
  ctx.fillStyle = WHITE;
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = TIDAL_BLUE;

  // Number and label are centred as one block on the disc's centre.
  ctx.font = `900 156px ${HEADING_FONT}, sans-serif`;
  setLetterSpacing(ctx, '-6px');
  ctx.fillText(String(score), DISC_CX, 775);

  ctx.font = `700 30px ${BODY_FONT}, sans-serif`;
  setLetterSpacing(ctx, '5px');
  ctx.fillText(score === 1 ? 'POINT' : 'POINTS', DISC_CX, 880);

  setLetterSpacing(ctx, '0px');
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

/**
 * Bottom-left text stack, anchored to the bottom of the canvas so a two-line
 * species name grows upward instead of colliding with what sits below it.
 */
function drawTextStack(
  ctx: CanvasRenderingContext2D,
  opts: {
    observation: FirebaseObservation;
    hashtags: string[];
    attribution?: string | null;
  },
): void {
  const { observation, hashtags, attribution } = opts;

  const scientific = observation.scientificName;
  const showScientific = !!scientific && scientific !== observation.name;

  // Measure the name first — its size and line count decide where the stack
  // starts. Letter spacing is set before measuring so widths match the draw.
  setLetterSpacing(ctx, '-2px');
  const name = layOutName(ctx, observation.name || 'Unknown species', STACK_WIDTH);
  setLetterSpacing(ctx, '0px');

  const pills = layOutPills(ctx, hashtags);
  const pillsHeight = pills.length * PILL_HEIGHT + Math.max(0, pills.length - 1) * PILL_GAP;

  // Walk upward from the bottom margin, block by block.
  const attributionTop = STACK_BOTTOM - ATTRIBUTION_LINE_HEIGHT;
  const pillsTop = attributionTop - 20 - pillsHeight;
  const sciTop = pillsTop - 28 - (showScientific ? SCI_LINE_HEIGHT : 0);
  const nameTop = (showScientific ? sciTop - 12 : pillsTop - 28) - name.lines.length * name.lineHeight;

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  // Common name.
  ctx.font = `900 ${name.fontSize}px ${HEADING_FONT}, sans-serif`;
  setLetterSpacing(ctx, '-2px');
  ctx.fillStyle = WHITE;
  name.lines.forEach((line, i) => {
    ctx.fillText(line, STACK_X, nameTop + i * name.lineHeight + name.lineHeight / 2);
  });
  setLetterSpacing(ctx, '0px');

  // Scientific name.
  if (showScientific) {
    ctx.font = `italic 500 34px ${BODY_FONT}, sans-serif`;
    ctx.fillStyle = ICE;
    ctx.fillText(
      ellipsise(ctx, scientific as string, STACK_WIDTH),
      STACK_X,
      sciTop + SCI_LINE_HEIGHT / 2,
    );
  }

  // Hashtag pills.
  pills.forEach((pill, i) => {
    const top = pillsTop + i * (PILL_HEIGHT + PILL_GAP);
    ctx.fillStyle = WHITE;
    roundedRect(ctx, STACK_X, top, pill.width, PILL_HEIGHT, PILL_HEIGHT / 2);
    ctx.fill();

    ctx.font = `900 ${pill.fontSize}px ${HEADING_FONT}, sans-serif`;
    ctx.fillStyle = TIDAL_BLUE;
    ctx.fillText(pill.text, STACK_X + PILL_PAD_X, top + PILL_HEIGHT / 2);
  });

  drawCallToAction(ctx);

  // Attribution.
  const recorder = observation.userName || observation.userId;
  const credit = attribution || (recorder ? `Recorded by ${recorder} · iNaturalist` : 'iNaturalist');
  ctx.font = `500 24px ${BODY_FONT}, sans-serif`;
  ctx.fillStyle = ICE;
  ctx.fillText(
    ellipsise(ctx, credit, ATTRIBUTION_WIDTH),
    STACK_X,
    attributionTop + ATTRIBUTION_LINE_HEIGHT / 2,
  );

  ctx.textBaseline = 'alphabetic';
}

/**
 * "Come and join us at therockpoolproject.co.uk", bottom-right.
 *
 * Sits in the clear space below the score disc, right-aligned to the margin.
 * The bottom-left stack has no vertical room left before the photo frame, and
 * this reads as a distinct invitation rather than more record metadata.
 */
function drawCallToAction(ctx: CanvasRenderingContext2D): void {
  const right = SIZE - PAD;

  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  ctx.font = `500 24px ${BODY_FONT}, sans-serif`;
  ctx.fillStyle = ICE;
  ctx.fillText(CTA_PROMPT, right, 977);

  ctx.font = `900 30px ${HEADING_FONT}, sans-serif`;
  ctx.fillStyle = WHITE;
  ctx.fillText(CTA_URL, right, 1014);

  ctx.textAlign = 'left';
}

/**
 * Size the hashtag pills.
 *
 * Pills are never truncated — a severed "#TheRockPoolPro…" is worse than
 * useless, since the project tag is what makes shares findable across events.
 * A long tag steps the type down instead.
 *
 * One size is chosen for the whole set rather than per pill: pills read as a
 * group, and a 34px pill stacked on a 26px one looks like a mistake. The
 * longest tag therefore decides the size for all of them.
 */
function layOutPills(
  ctx: CanvasRenderingContext2D,
  hashtags: string[],
): { text: string; width: number; fontSize: number }[] {
  const texts = hashtags.map((tag) => `#${tag}`);
  const maxTextWidth = STACK_WIDTH - PILL_PAD_X * 2;

  let fontSize = 22;
  for (const candidate of [28, 25, 22]) {
    ctx.font = `900 ${candidate}px ${HEADING_FONT}, sans-serif`;
    const widest = Math.max(...texts.map((t) => ctx.measureText(t).width));
    if (widest <= maxTextWidth) {
      fontSize = candidate;
      break;
    }
  }

  ctx.font = `900 ${fontSize}px ${HEADING_FONT}, sans-serif`;
  return texts.map((text) => ({
    text,
    width: ctx.measureText(text).width + PILL_PAD_X * 2,
    fontSize,
  }));
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        // Reached when the canvas is tainted, i.e. a cross-origin photo was
        // drawn without CORS permission. resolvePhotoUrl exists to prevent
        // this; if it fires, that routing has a gap.
        else reject(new Error('Canvas export failed — canvas may be tainted'));
      },
      'image/png',
    );
  });
}
