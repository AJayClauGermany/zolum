// The `date` filter: strftime formats, or Unicode patterns if there is a `locale`.
interface Options {
  format?: string;
  timezone?: string;
  locale?: string;
}

const pad = (value: number, size = 2) => String(value).padStart(size, "0");

/** Zola gives dates to the templates as text, without the time if there isn't one */
export function dateToString(date: Date | undefined): string | null {
  return date?.toISOString().replace(/T00:00:00\.000Z$/, "").replace(/\.000Z$/, "Z") ?? null;
}

export function formatDate(value: string | number, options: Options): string {
  const date = new Date(typeof value === "number" ? value * 1000 : value);

  if (Number.isNaN(date.getTime())) {
    throw new Error(`"${value}" is not a valid date`);
  }

  const { timezone, locale, format = "%Y-%m-%d" } = options;
  const offset = timezone ? getOffset(date, timezone) : ownOffset(value);
  // The UTC methods of this date return the local time
  const local = new Date(date.getTime() + offset * 60_000);

  return locale
    ? unicodeFormat(local, format, locale.replace("_", "-"))
    : strftime(local, format, offset, timezone);
}

/** Minutes between UTC and the time zone */
function getOffset(date: Date, timeZone: string): number {
  const name = new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(date).find(({ type }) => type === "timeZoneName")!.value;
  return ownOffset(`T${name}`);
}

/** The offset of a date like 2026-01-31T10:00:00+02:00 */
function ownOffset(value: string | number): number {
  const [, sign, hours, minutes] = String(value).match(/T.*([+-])(\d\d):?(\d\d)/) ?? [];
  return sign ? Number(`${sign}1`) * (Number(hours) * 60 + Number(minutes)) : 0;
}

function name(date: Date, locale: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(date);
}

function strftime(date: Date, format: string, offset: number, timezone = "UTC"): string {
  const hours = date.getUTCHours();
  const sign = offset < 0 ? "-" : "+";
  const zone = pad(Math.floor(Math.abs(offset) / 60)) + pad(Math.abs(offset) % 60);

  const values: Record<string, () => string> = {
    Y: () => String(date.getUTCFullYear()),
    y: () => pad(date.getUTCFullYear() % 100),
    m: () => pad(date.getUTCMonth() + 1),
    B: () => name(date, "en", { month: "long" }),
    b: () => name(date, "en", { month: "short" }),
    d: () => pad(date.getUTCDate()),
    e: () => String(date.getUTCDate()).padStart(2),
    j: () => pad((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) -
      Date.UTC(date.getUTCFullYear(), 0, 0)) / 86_400_000, 3),
    A: () => name(date, "en", { weekday: "long" }),
    a: () => name(date, "en", { weekday: "short" }),
    u: () => String(date.getUTCDay() || 7),
    w: () => String(date.getUTCDay()),
    H: () => pad(hours),
    I: () => pad(hours % 12 || 12),
    M: () => pad(date.getUTCMinutes()),
    S: () => pad(date.getUTCSeconds()),
    p: () => hours < 12 ? "AM" : "PM",
    P: () => hours < 12 ? "am" : "pm",
    s: () => String(Math.floor(date.getTime() / 1000) - offset * 60),
    z: () => sign + zone,
    Q: () => timezone,
    F: () => replace("%Y-%m-%d"),
    D: () => replace("%m/%d/%y"),
    T: () => replace("%H:%M:%S"),
    R: () => replace("%H:%M"),
    "%": () => "%",
  };
  values.h = values.b;

  const replace = (text: string): string =>
    text.replace(/%(:?z|-?.)/g, (code, key: string) => {
      if (key === ":z") return `${sign}${zone.slice(0, 2)}:${zone.slice(2)}`;
      const value = values[key.replace("-", "")];
      if (!value) throw new Error(`The date format "${code}" is not supported`);
      return key.startsWith("-") ? value().replace(/^[0 ]+(?=.)/, "") : value();
    });

  return replace(format);
}

/** https://unicode.org/reports/tr35/tr35-dates.html#Date_Field_Symbol_Table */
function unicodeFormat(date: Date, format: string, locale: string): string {
  if (format.includes("%")) {
    throw new Error(`Use a pattern like "d MMMM y" instead of "${format}" to localize a date`);
  }

  // With the day, to get the right form of the month in languages like Polish
  const month = (style: "long" | "short") =>
    new Intl.DateTimeFormat(locale, { day: "numeric", month: style, timeZone: "UTC" })
      .formatToParts(date).find(({ type }) => type === "month")!.value;
  const number = (value: number, code: string) => pad(value, code.length);

  return format.replace(/'([^']*)'|([a-zA-Z])\2*/g, (code, quoted, letter) => {
    if (quoted !== undefined) return quoted || "'";
    switch (letter) {
      case "y":
        return code === "yy" ? pad(date.getUTCFullYear() % 100) : String(date.getUTCFullYear());
      case "M":
        return code.length > 2
          ? month(code.length === 3 ? "short" : "long")
          : number(date.getUTCMonth() + 1, code);
      case "d":
        return number(date.getUTCDate(), code);
      case "E":
        return name(date, locale, { weekday: code.length === 4 ? "long" : "short" });
      case "H":
        return number(date.getUTCHours(), code);
      case "h":
        return number(date.getUTCHours() % 12 || 12, code);
      case "m":
        return number(date.getUTCMinutes(), code);
      case "s":
        return number(date.getUTCSeconds(), code);
      case "a":
        return date.getUTCHours() < 12 ? "AM" : "PM";
    }
    throw new Error(`The date pattern "${code}" is not supported`);
  });
}
