/** Exact rational comparison for scalar answers; never evaluates user-supplied code. */
type Rational = { numerator: bigint; denominator: bigint };

function decimal(text: string): Rational | null {
  // Bounds keep very large exponents and numbers from exhausting memory.
  if (text.length > 120) return null;
  const match = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:e([+-]?\d+))?$/i.exec(text);
  if (!match) return null;
  const fraction = match[3] ?? match[4] ?? "";
  const exponent = Number(match[5] ?? 0);
  if (!Number.isInteger(exponent) || Math.abs(exponent) > 1000) return null;
  const digits = (match[2] ?? "0") + fraction;
  const numerator = BigInt(digits) * (match[1] === "-" ? -1n : 1n);
  const scale = fraction.length - exponent;
  return scale >= 0
    ? { numerator, denominator: 10n ** BigInt(scale) }
    : { numerator: numerator * 10n ** BigInt(-scale), denominator: 1n };
}

export function numericValue(text: string): Rational | null {
  if (text.length > 256) return null;
  const parts = text.trim().replace(/\u2212/g, "-").split("/");
  if (parts.length > 2) return null;
  const a = decimal(parts[0]!.trim());
  if (!a || parts.length === 1) return a;
  const b = decimal(parts[1]!.trim());
  if (!b || b.numerator === 0n) return null;
  return { numerator: a.numerator * b.denominator, denominator: a.denominator * b.numerator };
}

export function equalNumbers(a: Rational, b: Rational): boolean {
  return a.numerator * b.denominator === b.numerator * a.denominator;
}

/** Preserve operators, signs and units when comparing non-scalar answers containing digits. */
export function numericText(text: string): string {
  return text.normalize("NFC").replace(/\u2212/g, "-").trim().replace(/\s+/g, " ")
    .replace(/\s*([=+*/^<>−-])\s*/g, "$1");
}
