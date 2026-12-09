/**
 * Test override for the Ask button.
 * Production starts hidden and only shows the button after /api/config
 * says the assistant is on. Vitest stays hidden unless a test opts in.
 */

let override: boolean | null = null;

export function setAssistantUiEnabledForTests(value: boolean | null): void {
  override = value;
}

export function assistantUiForced(): boolean | null {
  return override;
}
