import ms from 'ms';

export function toMilliseconds(values) {
  return Object.fromEntries(values.map((value) => [value, ms(value)]));
}
