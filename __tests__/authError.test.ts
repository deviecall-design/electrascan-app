import { describe, expect, it } from "vitest";
import { authErrorCopy } from "../lib/authError";

describe("sign-in error copy", () => {
  it("names a wrong password, an unconfirmed email, and a network failure", () => {
    expect(authErrorCopy("Invalid login credentials")).toBe("That email or password is not right.");
    expect(authErrorCopy("Email not confirmed")).toBe(
      "Confirm your email before signing in. Check your inbox for the confirmation link.",
    );
    expect(authErrorCopy("Failed to fetch")).toBe(
      "We could not reach ElectraScan. Check your connection and try again.",
    );
  });

  it("does not repeat a raw provider message", () => {
    expect(authErrorCopy("AuthApiError: something internal")).toBe(
      "Sign-in did not complete. Try again in a moment.",
    );
  });
});
