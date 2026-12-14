/** Stops the login page from bouncing a just-signed-out session back into the app. */

let hold = false;

export function holdLoginRedirect() {
  hold = true;
}

export function takeLoginRedirectHold(): boolean {
  const value = hold;
  hold = false;
  return value;
}
