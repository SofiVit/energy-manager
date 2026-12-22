function toMinute(value: unknown): number | null {
  if (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 23
  ) {
    return value * 60;
  }

  if (typeof value === "string") {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
    if (match) return Number(match[1]) * 60 + Number(match[2]);
  }

  return null;
}

export function extractOutageHours(rawSchedule: unknown): number[] {
  const hours = new Set<number>();

  function visit(value: unknown): void {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }

    if (value !== null && typeof value === "object") {
      const item = value as Record<string, unknown>;

      if (item.start !== undefined && item.end !== undefined) {
        const start = toMinute(item.start);
        const end = toMinute(item.end);

        if (start !== null && end !== null && start !== end) {
          const last = end <= start ? end + 1440 : end;

          for (let h = Math.floor(start / 60); h * 60 < last; h++) {
            hours.add(h % 24);
          }
        }
      } else {
        const minute = toMinute(item.hour) ?? toMinute(item.start);
        if (minute !== null) hours.add(Math.floor(minute / 60));
      }

      for (const key of ["hours", "intervals", "outageHours", "outageIntervals"]) {
        if (Array.isArray(item[key])) visit(item[key]);
      }

      return;
    }

    const minute = toMinute(value);
    if (minute !== null) hours.add(Math.floor(minute / 60));
  }

  visit(rawSchedule);
  return [...hours].sort((a, b) => a - b);
}
