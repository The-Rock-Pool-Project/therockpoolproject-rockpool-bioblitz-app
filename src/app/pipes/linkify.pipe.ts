import { Pipe, PipeTransform, inject } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

/**
 * Convert URLs in plain text (iNat project descriptions) to anchor tags.
 *
 * Input is HTML-escaped first so it can't inject markup. Trailing punctuation
 * is kept outside the link. Returns `SafeHtml` so `[innerHTML]` doesn't
 * sanitise the tags back to text.
 */
@Pipe({
  name: 'linkify',
  pure: true,
  standalone: false,
})
export class LinkifyPipe implements PipeTransform {
  private sanitizer = inject(DomSanitizer);

  transform(value: string | null | undefined): SafeHtml {
    const input = value == null ? '' : String(value);
    const escaped = this.escapeHtml(input);
    const linked = escaped.replace(
      /(https?:\/\/[^\s<]+|www\.[^\s<]+)/gi,
      (match) => {
        let trailing = '';
        let url = match;
        const trailingMatch = url.match(/[.,);:\]]+$/);
        if (trailingMatch) {
          trailing = trailingMatch[0];
          url = url.slice(0, -trailing.length);
        }
        const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
        return `<a href="${href}" target="_blank" rel="noopener noreferrer">${url}</a>${trailing}`;
      },
    );
    return this.sanitizer.bypassSecurityTrustHtml(linked);
  }

  private escapeHtml(s: string): string {
    return s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
}
