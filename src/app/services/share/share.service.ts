import { Injectable, inject } from '@angular/core';
import { ToastController } from '@ionic/angular';
import * as Sentry from '@sentry/angular';
import { FirebaseObservation, inatObservationUrl } from 'src/app/models/firebase-observation.model';
import { AppEvent } from 'src/app/models/event-domain';
import { environment } from 'src/environments/environment';
import { UserService } from '../user/user.service';
import { InatDataService } from '../inat-data/inat-data.service';
import { buildShareImage, RefetchedPhoto } from './share-image';

/**
 * Where a shared post points. The public project site, not this app — see
 * buildShareUrl. Same across all environments, so it lives here rather than
 * in environment config.
 */
const PROJECT_SITE_URL = 'https://www.therockpoolproject.co.uk/';

/**
 * Shares a single observation to whatever the device offers.
 *
 * Web Share API support is uneven, so this degrades in three steps rather
 * than feature-gating the button away:
 *   1. Files supported  — share the branded PNG, the text and the link.
 *   2. Share but no files — share text and link, download the PNG.
 *   3. No Web Share      — download the PNG, copy text and link.
 *
 * Leaderboard sharing is deliberately absent; the client dropped it.
 */
@Injectable({ providedIn: 'root' })
export class ShareService {
  private toastCtrl = inject(ToastController);
  private userService = inject(UserService);
  private inatDataService = inject(InatDataService);

  /**
   * Whether the given record may be shared by the signed-in user.
   *
   * Own records only while `sharing.ownRecordsOnly` is set — the photo is the
   * recorder's and its licence isn't checked anywhere in the sync pipeline.
   * Returns false until the viewer's login has resolved, so the control never
   * appears on someone else's record while identity is still unknown.
   */
  public canShareObservation(observation: FirebaseObservation | null): boolean {
    if (!observation) return false;
    if (!environment.sharing.ownRecordsOnly) return true;
    return this.userService.isOwnObservation(observation.userId);
  }

  /**
   * Build the branded image and hand it to the OS share sheet.
   *
   * Resolves once the share has been offered, whatever tier was used. A
   * dismissed share sheet is a normal outcome, not an error.
   */
  public async shareObservation(
    observation: FirebaseObservation,
    event: AppEvent | undefined,
    score: number,
  ): Promise<void> {
    const eventTitle = event?.title ?? 'The Rock Pool Project';
    const hashtags = this.buildHashtags(event);
    const text = this.buildShareText(observation, score, eventTitle, hashtags);
    const url = this.buildShareUrl();

    // Copy the caption BEFORE anything is awaited.
    //
    // Instagram (and Messenger) take the shared image and discard the caption
    // entirely, so the words the participant wrote never make it into the
    // post. Putting the caption on the clipboard first means they can paste
    // it — the standard workaround for a limitation we cannot fix.
    //
    // Order matters: clipboard writes need transient user activation, and the
    // gesture that opened this share is spent by the first await. Building the
    // image fetches a photo over the network and can take a second or more,
    // which is easily long enough for Safari to refuse the write afterwards.
    // The caption needs none of that work, so it is composed and copied while
    // the tap is still fresh.
    const captionCopied = await this.copyToClipboard(`${text}\n${url}`);

    let file: File | null = null;
    try {
      const blob = await buildShareImage({
        observation,
        score,
        eventTitle,
        hashtags,
        refetchPhoto: () => this.refetchPhoto(observation.id),
      });
      file = new File([blob], `rockpool-${observation.taxonId}.png`, { type: 'image/png' });
    } catch (err) {
      // Losing the image shouldn't lose the share — fall through to text.
      Sentry.addBreadcrumb({
        category: 'share',
        message: 'share image build failed',
        level: 'warning',
      });
      console.warn('[ShareService] could not build share image', err);
    }

    // Tier 1 — image, text and link together.
    if (file && this.canShareFiles(file)) {
      try {
        // `text` and `url` are still passed: WhatsApp and others do use them
        // as a caption. The clipboard is the safety net for the ones that
        // don't, not a replacement.
        //
        // Toast first, so it is on screen as the share sheet slides up — once
        // the participant leaves for Instagram they will not come back to see
        // it.
        // Deliberately not awaited: navigator.share needs transient user
        // activation too, and every await between the tap and the call eats
        // into it. The toast presents itself.
        if (captionCopied) {
          this.toast('Caption copied — paste it into your post if it is not already there')
            .catch(() => { /* a missing toast must never block the share */ });
        }
        await navigator.share({ files: [file], text, url });
        return;
      } catch (err) {
        if (this.isAbort(err)) return;
        console.warn('[ShareService] file share failed, falling back', err);
      }
    }

    // Tier 2 — text and link via the sheet, image to the device.
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ text, url });
        if (file) {
          this.downloadFile(file);
          await this.toast('Image saved to your device — add it to your post');
        }
        return;
      } catch (err) {
        if (this.isAbort(err)) return;
        console.warn('[ShareService] text share failed, falling back', err);
      }
    }

    // Tier 3 — no share sheet at all. Desktop lands here. The caption was
    // already copied at the top, so this only reports what happened.
    if (file) this.downloadFile(file);
    await this.toast(
      file && captionCopied ? 'Image downloaded and caption copied to your clipboard' :
      file ? 'Image downloaded to your device' :
      captionCopied ? 'Caption copied to your clipboard' :
      'Could not share on this device',
    );
  }

  /**
   * Fetch the record's current photo from iNaturalist.
   *
   * Only called when the stored photo failed to load — sharing is a rare,
   * user-initiated action, so this is nowhere near iNat's rate guidance, and
   * getObservation already carries retry/backoff. Also yields iNat's own
   * pre-formatted `attribution` string, which credits the photo correctly for
   * every licence without us reimplementing licence naming.
   */
  private async refetchPhoto(observationId: number): Promise<RefetchedPhoto | null> {
    try {
      const fresh = await this.inatDataService.getObservation(observationId);
      const photo = fresh?.photos?.[0];
      if (!photo?.url) return null;
      return { url: photo.url, attribution: photo['attribution'] ?? null };
    } catch (err) {
      console.warn('[ShareService] photo refetch failed', err);
      return null;
    }
  }

  /**
   * Event tag first, then the project tag. De-duplicated: an event actually
   * titled "The Rock Pool Project" derives the project tag, and the same tag
   * twice in one post reads as a bug.
   */
  private buildHashtags(event: AppEvent | undefined): string[] {
    const projectTag = environment.sharing.projectHashtag;
    const eventTag = event?.hashtag;
    if (!eventTag) return [projectTag];
    if (eventTag.toLowerCase() === projectTag.toLowerCase()) return [projectTag];
    return [eventTag, projectTag];
  }

  /**
   * Caption for the post: the find, the record itself, an invitation, tags.
   *
   * Two links end up in a share — the iNaturalist observation inline here,
   * and the project site passed separately as navigator.share's `url`. They
   * do different jobs: the first proves and shows the actual record, the
   * second is where someone goes to join in.
   *
   * The invitation matters — a share is the one moment a participant's own
   * network is paying attention. Each part is on its own line so none of it
   * trails off the end of the boast.
   */
  private buildShareText(
    observation: FirebaseObservation,
    score: number,
    eventTitle: string,
    hashtags: string[],
  ): string {
    const name = observation.name || observation.scientificName || 'A rock pool find';
    const points = `${score} ${score === 1 ? 'point' : 'points'}`;
    const tags = hashtags.map((t) => `#${t}`).join(' ');
    const lines = [`${name} — ${points} at ${eventTitle}!`];

    if (observation.id) {
      lines.push(`Check out my find on iNaturalist: ${inatObservationUrl(observation.id)}`);
    }

    lines.push('Explore marine wildlife with The Rock Pool Project: find a BioBlitz near you!');
    lines.push(tags);
    return lines.join('\n');
  }

  /**
   * The public Rock Pool Project site.
   *
   * Deliberately NOT a deep link into this app: everything behind
   * `/event/**` sits behind AuthGuard + memberGuard, so a shared link would
   * dead-end anyone who isn't already a signed-in member — which is most of
   * the audience for a public post. The project site is public, is the right
   * place to send someone who wants to join in, and at 37 characters is far
   * shorter than the app deep link it replaces (~132).
   */
  private buildShareUrl(): string {
    return PROJECT_SITE_URL;
  }

  private canShareFiles(file: File): boolean {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
    if (typeof navigator.canShare !== 'function') return false;
    try {
      return navigator.canShare({ files: [file] });
    } catch {
      return false;
    }
  }

  /** The user dismissing the share sheet is not a failure. */
  private isAbort(err: unknown): boolean {
    return (err as { name?: string })?.name === 'AbortError';
  }

  private downloadFile(file: File): void {
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Revoking immediately can cancel the download in some browsers.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  private async copyToClipboard(value: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      return false;
    }
  }

  private async toast(message: string): Promise<void> {
    // Top, not bottom: the OS share sheet slides up from the bottom of the
    // screen and would cover the very message telling people to paste their
    // caption. Also matches the rest of the app (team-modal, sw-update).
    const toast = await this.toastCtrl.create({ message, duration: 3500, position: 'top' });
    await toast.present();
  }
}
