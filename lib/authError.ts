/** Plain-language copy for the sign-in form. Raw provider text stays off the page. */

export function authErrorCopy(message: string | null | undefined): string {
  const text = String(message || "").toLowerCase();
  if (!text) return "Sign-in did not complete. Try again in a moment.";
  if (/failed to fetch|network|timeout|load failed|offline|econn|enotfound|fetch failed|authretryablefetcherror/.test(text)) {
    return "We could not reach ElectraScan. Check your connection and try again.";
  }
  if (/not confirmed|email not confirmed|confirm your email/.test(text)) {
    return "Confirm your email before signing in. Check your inbox for the confirmation link.";
  }
  if (/invalid login|invalid credentials|invalid email or password|wrong password/.test(text)) {
    return "That email or password is not right.";
  }
  return "Sign-in did not complete. Try again in a moment.";
}
