// Form rules shared by the auth screens. Limits mirror the database checks
// (profiles.display_name is 1–80 characters) and the auth server's minimum.

import { t } from '../i18n/t';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD = 8;
export const MAX_NAME = 80;

export function emailProblem(email: string): string | null {
  const v = email.trim();
  if (!v) {
    return t('Enter your email address.');
  }
  return EMAIL_RE.test(v) ? null : t('Enter a valid email address, like name@example.com.');
}

export function signUpProblems(f: { name: string; email: string; password: string; confirm: string }) {
  const name = f.name.trim();
  return {
    name: !name ? t('Enter your name.') : name.length > MAX_NAME ? t('Use {count} characters or fewer.', { count: MAX_NAME }) : null,
    email: emailProblem(f.email),
    password:
      f.password.length < MIN_PASSWORD
        ? t('Use at least {count} characters.', { count: MIN_PASSWORD })
        : !f.password.trim()
          ? t("A password can't be only spaces.")
          : null,
    confirm: !f.confirm ? t('Enter your password again.') : f.confirm !== f.password ? t('Passwords do not match.') : null,
  };
}
