/** INR, represented as signed integer paise; never post floating-point rupees. */
export type Paise = number & { readonly __paise: unique symbol };
export function paise(value: number): Paise {
  if (!Number.isSafeInteger(value)) throw new RangeError('Unsafe paise amount');
  return (value === 0 ? 0 : value) as Paise;
}
export function parseINR(text: string): Paise {
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!m) throw new RangeError('Expected decimal INR with at most two fractional digits');
  const whole = BigInt(m[2]!);
  const fraction = BigInt((m[3] ?? '').padEnd(2, '0'));
  const value = (whole * BigInt(100) + fraction) * (m[1] === '-' ? -BigInt(1) : BigInt(1));
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  if (value > max || value < -max) throw new RangeError('Unsafe paise amount');
  return paise(Number(value));
}
export function addPaise(a: Paise, b: Paise): Paise { return paise(a + b); }
