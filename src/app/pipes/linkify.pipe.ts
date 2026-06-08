import { Pipe, PipeTransform, inject } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

/**
 * Convert HTTP(S) URLs in plain text to clickable anchor tags. Used for iNat
 * project descriptions which arrive as plain text from the iNat API — the
 * R-Shiny reference app does the same via its `linkify_desc` helper.
 *
 * Behaviour:
 *   - Escapes HTML entities so untrusted input can't inject markup.
 *   - Replaces every `https?://...` and `www....` run with an anchor tag,
 *     `target="_blank" rel="noopener noreferrer"`.
 *   - Trims a single trailing punctuation char (`.`, `,`, `)`, `]`, `;`, `:`)
 *     from the URL so prose like `"foo: https://example.com."` produces a
 *     clean link.
 *   - Returns a `SafeHtml` so the consuming template's `[innerHTML]` binding
 *     doesn't sanitise the tags back to text.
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
