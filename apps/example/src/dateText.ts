// DatePicker's values are text without a time zone, such as `2026-12-22` and
// `2026-12-22T14:30`.

const two = (value: number) => String(value).padStart(2, "0");

export const toDay = (date: Date): string =>
  `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;

export const toTime = (date: Date): string =>
  `${two(date.getHours())}:${two(date.getMinutes())}`;

/** The moment a day and a time name on this device's clock. */
export function toDate(day: string, time: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  const [hours, minutes] = time.split(":").map(Number);
  return new Date(year, month - 1, date, hours, minutes);
}
