// Adapted from @11ty/parse-date-strings 2.0.6, Zach Leatherman (MIT, engine/LICENSE).
// Separators are optional within dates, times and offsets. An omitted zone is UTC.
const iso =
  /^([+-]\d{6}|\d{4})-?(\d{2})-?(\d{2})(?:[Tt ](\d{2})(?::?([0-5]\d)(?::?([0-5]\d)(?:[.,](\d{1,9}))?)?)?(?:Z|([+-])(\d{2})(?::?([0-5]\d))?)?)?$/;

/**
 * @param {string} hour
 * @param {string | number} minute
 * @param {string | number} second
 * @param {string} fraction
 * @param {string | number} zoneHour
 */
function hasValidTime(hour, minute, second, fraction, zoneHour) {
  if (Number(zoneHour) > 23 || Number(hour) > 24) return false;
  return (
    hour !== "24" ||
    !(Number(minute) || Number(second) || /[1-9]/.test(fraction))
  );
}

/**
 * @param {string} value
 * @param {string} inputPath
 */
export function parseIsoDate(value, inputPath) {
  const invalidDateError = () =>
    new Error(
      `Data cascade value for \`date\` (${value}) is invalid for ${inputPath}`,
    );
  const match = iso.exec(value);
  if (!match) throw invalidDateError();
  const [
    ,
    year,
    month,
    day,
    hour,
    minute = 0,
    second = 0,
    fraction = "",
    sign,
    zoneHour = 0,
    zoneMinute = 0,
  ] = match;

  // Validate the calendar day before the offset can move it across midnight.
  // Parsing the date alone also avoids Date.UTC's 1900 adjustment for years 0–99.
  const date = new Date(`${year}-${month}-${day}`);
  if (year === "-000000" || date.getUTCDate() !== Number(day))
    throw invalidDateError();
  if (hour === undefined) return date;
  if (!hasValidTime(hour, minute, second, fraction, zoneHour))
    throw invalidDateError();
  const offset =
    (Number(zoneHour) * 60 + Number(zoneMinute)) * (sign === "-" ? -1 : 1);
  const milliseconds = fraction.slice(0, 3).padEnd(3, "0");
  date.setUTCHours(
    Number(hour),
    Number(minute) - offset,
    Number(second),
    Number(milliseconds),
  );
  if (Number.isNaN(date.getTime())) throw invalidDateError();
  return date;
}
