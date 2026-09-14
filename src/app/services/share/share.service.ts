import { Injectable, inject } from '@angular/core';
import { ToastController } from '@ionic/angular';
import * as Sentry from '@sentry/angular';
import { FirebaseObservation, inatObservationUrl } from 'src/app/models/firebase-observation.model';
import { AppEvent } from 'src/app/models/event-domain';
import { environment } from 'src/environments/environment';
import { UserService } from '../user/user.service';
import { InatDataService } from '../inat-data/inat-data.service';
import { buildShareImage, RefetchedPhoto } from './share-image';

/** Link in shared posts. The public project site (see buildShareUrl). */
const PROJECT_SITE_URL = 'https://www.therockpoolproject.co.uk/';

/**
 * Shares a single observation. Web Share support varies, so it falls back:
 *   1. File sharing: share the PNG, text and link.
 *   2. Share without files: share text and link, download the PNG.
 *   3. No Web Share: download the PNG, copy text and link.
 */
@Injectable({ providedIn: 'root' })
export class ShareService {
  private toastCtrl = inject(ToastController);
  private userService = inject(UserService);
  private inatDataService = inject(InatDataService);

  /**
   * Whether the signed-in user may share this record. With
   * `sharing.ownRecordsOnly` set, only their own (photo licences aren't
   * checked). False until the viewer's login has resolved.
   */
  public canShareObservation(observation: FirebaseObservation | null): boolean {
    if (!observation) return false;
    if (!environment.sharing.ownRecordsOnly) return true;
    return this.userService.isOwnObservation(observation.userId);
  }

  /**
   * Build the branded image and open the share sheet. Resolves once the share
   * has been offered. Dismissing the sheet doesn't throw.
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

    // Copy the caption before any other await. Instagram and Messenger drop
    // shared text, so users need to paste it. Clipboard writes need transient
    // user activation, which Safari loses while the image builds.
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
      // Fall through to a text-only share.
      Sentry.addBreadcrumb({
        category: 'share',
        message: 'share image build failed',
        level: 'warning',
      });
      console.warn('[ShareService] could not build share image', err);
    }

    // Tier 1: image, text and link.
    if (file && this.canShareFiles(file)) {
      try {
        // WhatsApp and others still use `text` and `url` as the caption.
        // Toast before the sheet opens, and don't await it: navigator.share
        // also needs transient user activation.
        if (captionCopied) {
          this.toast('Caption copied. Paste it into your post if needed.')
            .catch(() => { /* never block the share */ });
        }
        await navigator.share({ files: [file], text, url });
        return;
      } catch (err) {
        if (this.isAbort(err)) return;
        console.warn('[ShareService] file share failed, falling back', err);
      }
    }

    // Tier 2: text and link via the sheet, image downloaded.
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ text, url });
        if (file) {
          this.downloadFile(file);
          await this.toast('Image saved. Add it to your post.');
        }
        return;
      } catch (err) {
        if (this.isAbort(err)) return;
        console.warn('[ShareService] text share failed, falling back', err);
      }
    }

    // Tier 3: no share sheet (usually desktop). Caption was copied above.
    if (file) this.downloadFile(file);
    await this.toast(
      file && captionCopied ? 'Image downloaded and caption copied' :
      file ? 'Image downloaded' :
      captionCopied ? 'Caption copied' :
      'Could not share on this device',
    );
  }

  /**
   * Fetch the record's current photo from iNaturalist, used when the stored
   * photo fails to load. Also returns iNat's `attribution` credit string.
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
   * Event tag first, then the project tag. De-duplicated, as an event can
   * share the project's hashtag.
   */
  private buildHashtags(event: AppEvent | undefined): string[] {
    const projectTag = environment.sharing.projectHashtag;
    const eventTag = event?.hashtag;
    if (!eventTag) return [projectTag];
    if (eventTag.toLowerCase() === projectTag.toLowerCase()) return [projectTag];
    return [eventTag, projectTag];
  }

  /**
   * Post caption: the find, its iNaturalist link, an invitation and hashtags,
   * one per line. The project site link is passed separately as `url`.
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
    const lines = [`${name}: ${points} at ${eventTitle}!`];

    if (observation.id) {
      lines.push(`Check out my find on iNaturalist: ${inatObservationUrl(observation.id)}`);
    }

    lines.push('Explore marine wildlife with The Rock Pool Project: find a BioBlitz near you!');
    lines.push(tags);
    return lines.join('\n');
  }

  /**
   * The public project site. App deep links sit behind AuthGuard and
   * memberGuard, so most people seeing a post couldn't open them.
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

  /** True when the user dismissed the share sheet. */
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
    // Top, so the share sheet doesn't cover it.
    const toast = await this.toastCtrl.create({ message, duration: 3500, position: 'top' });
    await toast.present();
  }
}
