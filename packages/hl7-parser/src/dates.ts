const HL7_TS = /^(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?(?:\.\d+)?([+-]\d{4})?$/;

export interface ParsedHl7DateTime {
  date?: string;
  dateTime?: string;
}

export function parseHl7DateTime(value: string | undefined, defaultOffset = '+00:00'): ParsedHl7DateTime | undefined {
  if (!value) {
    return undefined;
  }
  const match = HL7_TS.exec(value.trim());
  if (!match) {
    return undefined;
  }
  const year = match[1];
  const month = match[2];
  const day = match[3];
  const hour = match[4];
  const minute = match[5];
  const second = match[6];
  const zone = match[7];
  if (!year || !month || !day) {
    return undefined;
  }
  const date = `${year}-${month}-${day}`;
  if (!hour) {
    return { date };
  }
  if (!isOffset(defaultOffset)) {
    throw new Error(`Invalid default timezone offset ${defaultOffset}`);
  }
  const offset = zone ? `${zone.slice(0, 3)}:${zone.slice(3)}` : defaultOffset;
  return {
    date,
    dateTime: `${date}T${hour}:${minute || '00'}:${second || '00'}${offset}`,
  };
}

function isOffset(value: string): boolean {
  return /^[+-]\d{2}:\d{2}$/.test(value);
}

export function formatHl7Timestamp(date: Date): string {
  const pad = (value: number): string => value.toString().padStart(2, '0');
  return [
    date.getUTCFullYear().toString(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
    pad(date.getUTCSeconds()),
  ].join('');
}
