// Form rules shared by the auth screens. Limits mirror the database checks
// (profiles.display_name is 1–80 characters) and the auth server's minimum.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD = 8;
export const MAX_NAME = 80;

export function emailProblem(email: string): string | null {
  const t = email.trim();
  if (!t) {
    return 'Enter your email address.';
  }
  return EMAIL_RE.test(t) ? null : 'Enter a valid email address, like name@example.com.';
}

export function signUpProblems(f: { name: string; email: string; password: string; confirm: string }) {
  const name = f.name.trim();
  return {
    name: !name ? 'Enter your name.' : name.length > MAX_NAME ? `Use ${MAX_NAME} characters or fewer.` : null,
    email: emailProblem(f.email),
    password:
      f.password.length < MIN_PASSWORD
        ? `Use at least ${MIN_PASSWORD} characters.`
        : !f.password.trim()
          ? "A password can't be only spaces."
          : null,
    confirm: !f.confirm ? 'Enter your password again.' : f.confirm !== f.password ? 'Passwords do not match.' : null,
  };
}
