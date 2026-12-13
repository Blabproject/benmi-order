export interface OperatingShift {
  start: string;
  end: string;
}

export type WeeklyOperatingHoursMap = Record<number, OperatingShift[]>;

export function parsePosClockToHours(clock: unknown): number | null {
  if (typeof clock !== 'string') return null;
  const match = clock.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 24 || m < 0 || m > 59) {
    return null;
  }
  return h + m / 60;
}

export function parsePosOperatingHoursMap(operatingHours: unknown): Record<string | number, OperatingShift[]> {
  if (!operatingHours) return {};
  if (typeof operatingHours === 'string') {
    const trimmed = operatingHours.trim();
    if (!trimmed) return {};
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const res: WeeklyOperatingHoursMap = {};
        for (let i = 0; i < 7; i++) {
          res[i] = parsed as OperatingShift[];
        }
        return res;
      }
      return parsed && typeof parsed === 'object' ? (parsed as Record<string | number, OperatingShift[]>) : {};
    } catch {
      const match = trimmed.match(/(\d{1,2}:\d{2})\s*[-~至到]\s*(\d{1,2}:\d{2})/);
      if (!match || !match[1] || !match[2]) return {};
      const start = match[1].padStart(5, '0');
      const end = match[2].padStart(5, '0');
      const res: WeeklyOperatingHoursMap = {};
      for (let i = 0; i < 7; i++) {
        res[i] = [{ start, end }];
      }
      return res;
    }
  }
  if (typeof operatingHours === 'object') {
    return operatingHours as Record<string | number, OperatingShift[]>;
  }
  return {};
}

function formatUtcPlus8Date(dateObj: Date): string {
  const tw = new Date(dateObj.getTime() + 8 * 3600000);
  const year = tw.getUTCFullYear();
  const month = String(tw.getUTCMonth() + 1).padStart(2, '0');
  const day = String(tw.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Computes the store's UTC+8 business date string accounting for overnight shifts. */
export function getPosStoreBusinessDateStr(
  dateObj: Date = new Date(),
  operatingHours: unknown = null
): string {
  const nowTw = new Date(dateObj.getTime() + 8 * 3600000);
  const parsedHours = parsePosOperatingHoursMap(operatingHours);
  const todayDow = nowTw.getUTCDay();
  const yesterdayDow = (todayDow + 6) % 7;
  const timeValue = nowTw.getUTCHours() + nowTw.getUTCMinutes() / 60;

  const yesterdayShifts = parsedHours[yesterdayDow] ?? parsedHours[String(yesterdayDow)];
  let maxOvernightEnd = 0;
  let endedAtMidnight = false;

  if (Array.isArray(yesterdayShifts)) {
    for (const shift of yesterdayShifts) {
      const startVal = parsePosClockToHours(shift?.start);
      const rawEndVal = parsePosClockToHours(shift?.end);
      if (startVal === null || rawEndVal === null) continue;
      const endVal =
        shift?.end === '00:00' ||
        shift?.end === '24:00' ||
        rawEndVal === 0 ||
        (startVal >= 12 && rawEndVal === 12)
          ? 24
          : rawEndVal;
      if (endVal === 24) {
        endedAtMidnight = true;
      } else if (endVal < startVal && endVal > maxOvernightEnd) {
        maxOvernightEnd = endVal;
      }
    }
  }

  if (maxOvernightEnd > 0 || endedAtMidnight) {
    const todayShifts = parsedHours[todayDow] ?? parsedHours[String(todayDow)];
    let todayFirstStart = 24;
    if (Array.isArray(todayShifts)) {
      for (const shift of todayShifts) {
        const startVal = parsePosClockToHours(shift?.start);
        if (startVal !== null && startVal < todayFirstStart) {
          todayFirstStart = startVal;
        }
      }
    }
    const overnightGraceCutoff =
      maxOvernightEnd > 0
        ? Math.min(Math.max(maxOvernightEnd + 4, 6), todayFirstStart)
        : Math.min(2, todayFirstStart);
    if (timeValue < overnightGraceCutoff) {
      return formatUtcPlus8Date(new Date(dateObj.getTime() - 86400000));
    }
  }

  return formatUtcPlus8Date(dateObj);
}

/** Checks whether a closed-for-day status has reached the next shift auto-reopen window. */
export function isStoreClosedExpired(
  closedDate: string | null | undefined,
  nowTime: Date = new Date(),
  operatingHours: unknown = null,
  autoOpenBeforeMinutes = 60
): boolean {
  if (!closedDate) return true;
  const match = closedDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return true;

  const cYear = Number.parseInt(match[1] ?? '', 10);
  const cMonth = Number.parseInt(match[2] ?? '', 10);
  const cDay = Number.parseInt(match[3] ?? '', 10);

  const parsedHours = parsePosOperatingHoursMap(operatingHours);
  const leadMinutes =
    typeof autoOpenBeforeMinutes === 'number' && !Number.isNaN(autoOpenBeforeMinutes) && autoOpenBeforeMinutes >= 0
      ? autoOpenBeforeMinutes
      : 60;

  let foundShift: { candYear: number; candMonth: number; candDay: number; start: string } | null = null;
  for (let offset = 1; offset <= 7; offset++) {
    const candDateUtc = new Date(Date.UTC(cYear, cMonth - 1, cDay + offset));
    const dayOfWeek = candDateUtc.getUTCDay();
    const shifts = parsedHours[dayOfWeek] ?? parsedHours[String(dayOfWeek)];
    if (Array.isArray(shifts) && shifts.length > 0) {
      const validStarts = shifts
        .map(s => ({ start: s?.start, hours: parsePosClockToHours(s?.start) }))
        .filter((s): s is { start: string; hours: number } => typeof s.start === 'string' && s.hours !== null)
        .sort((a, b) => a.hours - b.hours);
      const earliest = validStarts[0];
      if (earliest) {
        foundShift = {
          candYear: candDateUtc.getUTCFullYear(),
          candMonth: candDateUtc.getUTCMonth() + 1,
          candDay: candDateUtc.getUTCDate(),
          start: earliest.start
        };
        break;
      }
    }
  }

  const nowMs = nowTime.getTime();
  if (foundShift) {
    const parts = foundShift.start.split(':').map(Number);
    const validH = Number.isNaN(parts[0]) || parts[0] === undefined ? 11 : parts[0];
    const validM = Number.isNaN(parts[1]) || parts[1] === undefined ? 0 : parts[1];
    const shiftStartUtcMs = Date.UTC(
      foundShift.candYear,
      foundShift.candMonth - 1,
      foundShift.candDay,
      validH - 8,
      validM,
      0
    );
    const reopenUtcMs = shiftStartUtcMs - leadMinutes * 60 * 1000;
    return nowMs >= reopenUtcMs;
  }

  const nextDayUtc = new Date(Date.UTC(cYear, cMonth - 1, cDay + 1));
  const nextDayOfWeek = nextDayUtc.getUTCDay();
  const defaultHour = nextDayOfWeek === 0 || nextDayOfWeek === 6 ? 9 : 11;
  const defaultShiftUtcMs = Date.UTC(
    nextDayUtc.getUTCFullYear(),
    nextDayUtc.getUTCMonth(),
    nextDayUtc.getUTCDate(),
    defaultHour - 8,
    0,
    0
  );
  const defaultReopenUtcMs = defaultShiftUtcMs - leadMinutes * 60 * 1000;

  if (nowMs >= defaultReopenUtcMs) {
    return true;
  }

  const nowTw = new Date(nowTime.getTime() + 8 * 3600000);
  const daysDiff =
    (Date.UTC(nowTw.getUTCFullYear(), nowTw.getUTCMonth(), nowTw.getUTCDate()) -
      Date.UTC(cYear, cMonth - 1, cDay)) /
    86400000;
  return daysDiff > 7;
}
