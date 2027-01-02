import { HttpValidationError } from '../validation';

function isSupportedNumber(token: string): boolean {
  const number = Number(token);
  if (/^-?\d+$/.test(token)) return Number.isSafeInteger(number);
  const coefficient = token.split(/[eE]/, 1)[0] ?? '';
  const digits = coefficient.replace(/[-.]/g, '').replace(/^0+/, '');
  return (
    digits.length <= 15 &&
    Number.isFinite(number) &&
    (!Number.isInteger(number) || Number.isSafeInteger(number)) &&
    (number !== 0 || !/[1-9]/.test(coefficient))
  );
}

export function checkJsonNumbers(body: string, phase: 'request' | 'response'): void {
  const tokens = /"(?:\\.|[^"\\])*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  for (const match of body.matchAll(tokens)) {
    const token = match[0];
    if (token.startsWith('"')) continue;
    // Decimal and exponent forms remain limited to 15 coefficient digits.
    if (!isSupportedNumber(token))
      throw new HttpValidationError(phase, [
        { message: 'JSON number exceeds supported precision' },
      ]);
  }
}
