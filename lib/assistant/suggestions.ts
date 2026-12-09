/** Suggested questions for the page the electrician is on. */
export function suggestionsForPath(pathname: string): string[] {
  const path = pathname || "/";
  if (path.includes("/pricing-schedule")) {
    return [
      "What's our rate for a double GPO?",
      "What's our rate for a downlight?",
      "What's our rate for a smoke alarm?",
    ];
  }
  if (path.includes("/variation")) {
    return [
      "What's in variation 1?",
      "What's the approved contract total?",
      "How many GPOs on level 2?",
    ];
  }
  if (path.includes("/scope")) {
    return [
      "Is the NBN lead-in in scope?",
      "What's excluded from this quote?",
      "What's the approved contract total?",
    ];
  }
  if (path.includes("/jobs/")) {
    return [
      "How many GPOs on level 2?",
      "Is the NBN lead-in in scope?",
      "What's the approved contract total?",
      "What's in variation 1?",
    ];
  }
  return [
    "How many GPOs on level 2?",
    "Is the NBN lead-in in scope?",
    "What's the approved contract total?",
    "What's our rate for a double GPO?",
  ];
}

export function jobRefFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/jobs\/([^/]+)/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}
