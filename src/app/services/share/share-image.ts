import { environment } from 'src/environments/environment';
import { FirebaseObservation } from 'src/app/models/firebase-observation.model';

/**
 * Renders the branded 1080x1080 share image on the device.
 *
 * Layout is direction 2a, "Sticker Sheet", from the Claude Design project
 * "Four social media directions". That spec is the source of truth for
 * coordinates and type.
 *
 * Gotchas: canvas won't wait for webfonts (see `loadFonts`), and a
 * cross-origin image without CORS taints the canvas so export throws (see
 * `resolvePhotoUrl`).
 */

/** Square works in feeds and Stories. */
const SIZE = 1080;
/** Left margin for the logo and the bottom text stack. */
const PAD = 64;

// Brand palette. Duplicated here because canvas can't read CSS variables.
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

/** Decorative brand circles behind the artwork. */
const DECOR_CIRCLES = [
  { cx: 1040, cy: 40, r: 100, fill: OCEAN_SPARK },
  { cx: -26, cy: 1010, r: 70, fill: SOFT_ROSE },
  { cx: 152, cy: 366, r: 36, fill: GOLDEN_TINT },
  { cx: 230, cy: 444, r: 20, fill: SOFT_ROSE },
  { cx: 1060, cy: 356, r: 60, fill: INDIGO },
  { cx: 988, cy: 476, r: 24, fill: GOLDEN_TINT },
];

// Photo snap: a slightly rotated white square with the photo inset.
const FRAME_CENTRE_X = 542;
// 470 is the maximum size. At 500 the frame's corner overlaps the score disc.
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
 * Text column width. The score disc starts at x 668, so 588 leaves a 16px gap.
 * The design spec's 620px overlaps the disc.
 */
const STACK_WIDTH = 588;
/** Capped so attribution clears the call to action on the right. */
const ATTRIBUTION_WIDTH = 520;

/**
 * Call to action, bottom-right. In the image because Messenger and others
 * drop the shared `text` and `url`. Mirrors PROJECT_SITE_URL in
 * share.service.ts.
 */
const CTA_PROMPT = 'Come and join us at';
const CTA_URL = 'therockpoolproject.co.uk';

/** Context line explaining the card to people who don't know the project. */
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
  /** Display score, passed in so the image matches the card. */
  score: number;
  eventTitle: string;
  /** Rendered tags in order, each without the leading '#'. */
  hashtags: string[];
  /**
   * Fetches the current photo from iNaturalist if the stored one fails.
   * Injected to keep this module free of Angular DI.
   */
  refetchPhoto?: () => Promise<RefetchedPhoto | null>;
}

/**
 * Swap an iNat photo URL to its `large` variant. Firestore stores the 75px
 * square. Keeps the extension, as URLs use both `.jpg` and `.jpeg`.
 */
export function toLargeVariant(url: string): string {
  return url.replace(/\/(square|small|medium|large|original)\.(\w+)(?=$|\?)/i, '/large.$2');
}

/**
 * Route a photo through the share image proxy when its host would taint the
 * canvas. static.inaturalist.org (all-rights-reserved photos) sends no CORS
 * header; inaturalist-open-data S3 does. Checked by hostname because a
 * tainted canvas only fails at export.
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
 * Load every weight and style the card uses, since canvas doesn't wait for
 * webfonts. Never rejects, so a font failure can't block the share.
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

/** Apply letter spacing where `ctx.letterSpacing` is supported. */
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

/** Greedy word wrap with no line limit. Long words are never split. */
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
 * Fit the species name in two lines by shrinking the type, since a truncated
 * name can name the wrong species. Ellipsises only at the smallest size.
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
 * Apply the largest font from `sizes` at which `text` fits `maxWidth`, or the
 * smallest if none fit.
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
 * Photo fallback chain:
 * 1. The stored photo (`large` variant).
 * 2. The record's current photo from iNaturalist (it may have changed).
 * 3. The taxon image (already licence-checked by sync).
 * 4. None, so the frame draws empty.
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
      // Carry on down the chain.
    }
  }

  return { image: await tryLoadPhoto(observation.taxonImg) };
}

/** Build the branded share image. A missing photo doesn't fail the build. */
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

  // Circles first so everything else paints over them.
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

/** Context line across the top, sized to fit on one line. */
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
    // No photo: fill with a flat tint so the frame doesn't look broken.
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
    // Optional. The hashtag pills still carry the branding.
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

/** Bottom-left text stack, anchored to the bottom so long names grow upward. */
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

  // Measure the name first, as it decides where the stack starts. Set letter
  // spacing before measuring so widths match the draw.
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

/** "Come and join us at therockpoolproject.co.uk", below the score disc. */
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
 * Size the hashtag pills. Tags are never truncated, so long ones shrink the
 * type. The longest tag sets one size for all pills.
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
        // A tainted canvas means resolvePhotoUrl missed a non-CORS host.
        else reject(new Error('Canvas export failed: canvas may be tainted'));
      },
      'image/png',
    );
  });
}
