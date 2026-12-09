/** A household calendar date, not a UTC timestamp. */
export type CalendarDate = string & { readonly __calendarDate: unique symbol };
export function calendarDate(value: string): CalendarDate {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) throw new RangeError('Expected YYYY-MM-DD');
  const y = Number(m[1]), month = Number(m[2]), day = Number(m[3]);
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (y < 1 || month < 1 || month > 12 || day < 1 || day > days[month - 1]!) throw new RangeError('Invalid calendar date');
  return value as CalendarDate;
}
export function effectiveOn(date: CalendarDate, asOf: CalendarDate): boolean { return date <= asOf; }
