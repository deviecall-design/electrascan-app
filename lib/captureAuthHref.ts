/** Landing URL, captured before the Supabase client reads and strips the hash. */
export const authCallbackHref = typeof window === "undefined" ? "" : window.location.href;
