// Invite links. The shared link is a web page (GitHub Pages) that opens the
// app through the esplit:// scheme, so it works on any phone without a
// verified domain; the page also shows the code for pasting by hand.
export const INVITE_PAGE = 'https://devsaifullah0.github.io/ESplit/join/';

export const inviteLink = (code: string) => `${INVITE_PAGE}?code=${encodeURIComponent(code)}`;

/** The invite code in an esplit://join/<code> or invite-page link, else null. */
export function inviteCodeFromUrl(url: string): string | null {
  const m =
    url.match(/^esplit:\/\/join\/?\?code=([0-9a-f]{64})\b/i) ??
    url.match(/^esplit:\/\/join\/([0-9a-f]{64})\b/i) ??
    url.match(/^https:\/\/devsaifullah0\.github\.io\/ESplit\/join\/?\?(?:.*&)?code=([0-9a-f]{64})\b/i);
  return m ? m[1].toLowerCase() : null;
}
