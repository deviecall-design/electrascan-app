/**
 * A cost or hours entry is a plain positive number. Paste can still carry a
 * dollar sign, thousands commas, or an ex/inc GST suffix. The field shows the
 * same plain number that is stored.
 */

function isGstPhrase(suffix: string): boolean {
  // Letters that appear in "ex GST" or "inc GST". A fast typist can leave a
  // fragment of that suffix after the number has already been normalised.
  return /^[exincgst\s]+$/i.test(suffix);
}

function canonicalize(numberPart: string): string {
  if (numberPart === "" || numberPart === ".") return numberPart === "." ? "." : "";
  if (/^\d+\.\d+$/.test(numberPart)) {
    const [whole, frac] = numberPart.split(".");
    return `${whole.replace(/^0+(?=\d)/, "")}.${frac}`;
  }
  if (/^\d+$/.test(numberPart)) return String(Number(numberPart));
  if (/^\d+\.$/.test(numberPart)) return numberPart.replace(/^0+(?=\d)/, "");
  if (/^\.\d+$/.test(numberPart)) return numberPart;
  return numberPart;
}

function plainFromDecorated(raw: string): string | null {
  const cleaned = raw.replace(/[$,]/g, "").trim();
  const match = cleaned.match(/^(\d*\.?\d*)\s*(.*)$/);
  if (!match) return null;
  const numberPart = match[1];
  const suffix = match[2].trim();
  if (suffix !== "" && !isGstPhrase(suffix)) return null;
  if (numberPart === "") return suffix === "" ? "" : null;
  return canonicalize(numberPart);
}

/** Positive amount, or null for empty, zero, negative, and non-numeric text. */
export function parseCostAmount(raw: string): number | null {
  if (typeof raw !== "string") return null;
  const shown = costFieldValue(raw);
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(shown)) return null;
  const value = Number(shown);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value;
}

/**
 * Text for the input. A number still being typed stays as typed. A formatted
 * amount is replaced by the plain number so the box cannot show "$2,000 ex GST"
 * while the save reads something else.
 */
export function costFieldValue(raw: string): string {
  if (raw === "" || /^\d*\.?\d*$/.test(raw)) return raw;
  return plainFromDecorated(raw) ?? raw;
}
