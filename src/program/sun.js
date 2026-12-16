/* ==========================================================================
   PROGRAM STACK: sun
   Sun position for the shadow study. No DOM, no imports.

   The formulae are the NOAA solar calculator (Meeus, "Astronomical Algorithms"; the same series as the
   Spencer-type Fourier fits, but accurate to about 0.01 degrees for the years 1900 to 2100). The altitude is
   geometric (no refraction), which is what a shadow needs.

   Inputs are local clock values at the site: a date ("YYYY-MM-DD"), minutes after midnight, the standard-time
   UTC offset in hours (Atlanta: -5), and a flag for daylight time. The daylight rule is the US one (second
   Sunday in March up to the first Sunday in November). Longitude is east-positive (Atlanta: -84.39).

   Frames: azimuth is a compass bearing, 0 = north, clockwise. The site frame is x east, y north, z up.
   `north` is the rotation of the site: the bearing of the site's +y axis. 0 means the site's +y axis points
   true north. A site rotated 30 degrees has its +y axis at bearing 30.
   ========================================================================== */

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
const mod = (a, n) => ((a % n) + n) % n;
const clamp1 = (v) => Math.min(1, Math.max(-1, v));

export const ATLANTA = { lat: 33.75, lon: -84.39, tz: -5 };
export const MIN_ALTITUDE = 2;   // degrees. Below this the sun is treated as down: no shadow is drawn.

/** Parses "YYYY-MM-DD". Returns { y, m, d } or null for anything that is not a real date. */
export function parseISODate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s == null ? "" : s).trim());
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return { y, m: mo, d };
}

/** Today's date on this computer, as "YYYY-MM-DD". */
export function todayISO(now = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** Julian day number at 0h UT of a calendar date (Gregorian). */
export function julianDay0(y, m, d) {
  if (m <= 2) { y -= 1; m += 12; }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;
}

/** Day of the month of the nth Sunday (n >= 1) of a month. */
function nthSunday(y, m, n) {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();   // 0 = Sunday
  return 1 + mod(7 - first, 7) + (n - 1) * 7;
}

/** True on the days US daylight time is in force (date level: the 2 a.m. switch is not modeled). */
export function isUsDst(y, m, d) {
  const start = nthSunday(y, 3, 2), end = nthSunday(y, 11, 1);
  if (m < 3 || m > 11) return false;
  if (m > 3 && m < 11) return true;
  if (m === 3) return d >= start;
  return d < end;
}

/** The UTC offset in hours for a date: the standard offset plus one hour when daylight time is on and in force. */
export function utcOffset(tz, dst, dateStr) {
  const p = parseISODate(dateStr);
  return (Number.isFinite(tz) ? tz : 0) + (dst && p && isUsDst(p.y, p.m, p.d) ? 1 : 0);
}

/** Declination (degrees) and equation of time (minutes) at a Julian day. */
export function solarCore(jd) {
  const T = (jd - 2451545) / 36525;
  const L0 = mod(280.46646 + T * (36000.76983 + 0.0003032 * T), 360);
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const Mr = M * D2R;
  const C = Math.sin(Mr) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * Mr) * (0.019993 - 0.000101 * T) + Math.sin(3 * Mr) * 0.000289;
  const omega = (125.04 - 1934.136 * T) * D2R;
  const lambda = (L0 + C - 0.00569 - 0.00478 * Math.sin(omega)) * D2R;
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - 0.001813 * T))) / 60) / 60;
  const eps = (eps0 + 0.00256 * Math.cos(omega)) * D2R;
  const decl = Math.asin(Math.sin(eps) * Math.sin(lambda)) * R2D;
  const y = Math.tan(eps / 2) ** 2;
  const L0r = L0 * D2R;
  const eqTime = 4 * R2D * (y * Math.sin(2 * L0r) - 2 * e * Math.sin(Mr) + 4 * e * y * Math.sin(Mr) * Math.cos(2 * L0r) - 0.5 * y * y * Math.sin(4 * L0r) - 1.25 * e * e * Math.sin(2 * Mr));
  return { decl, eqTime };
}

/**
 * Sun position.
 * @param {{ lat:number, lon:number, date:string, minutes:number, tz?:number, dst?:boolean }} o
 * @returns {{ altitude:number, azimuth:number, declination:number, eqTime:number, up:boolean, offset:number }|null}
 *   altitude in degrees above the horizon (geometric), azimuth in degrees (0 north, clockwise). null for a bad date.
 */
export function sunPosition({ lat, lon, date, minutes, tz = 0, dst = false }) {
  const p = parseISODate(date);
  if (!p || !Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(minutes)) return null;
  const offset = utcOffset(tz, dst, date);
  const minUTC = minutes - offset * 60;
  const jd = julianDay0(p.y, p.m, p.d) + minUTC / 1440;
  const { decl, eqTime } = solarCore(jd);
  const tst = mod(minUTC + eqTime + 4 * lon, 1440);          // true solar time, minutes
  const H = tst / 4 - 180;                                    // hour angle, degrees (0 at solar noon)
  const phi = lat * D2R, dr = decl * D2R;
  const cosZ = clamp1(Math.sin(phi) * Math.sin(dr) + Math.cos(phi) * Math.cos(dr) * Math.cos(H * D2R));
  const zen = Math.acos(cosZ) * R2D;
  const altitude = 90 - zen;
  const sinZ = Math.sin(zen * D2R);
  let azimuth;
  const den = Math.cos(phi) * sinZ;
  if (Math.abs(den) < 1e-9) azimuth = lat >= 0 ? 180 : 0;
  else {
    const a = Math.acos(clamp1((Math.sin(phi) * cosZ - Math.sin(dr)) / den)) * R2D;
    azimuth = H > 0 ? mod(a + 180, 360) : mod(540 - a, 360);
  }
  return { altitude, azimuth, declination: decl, eqTime, up: altitude >= MIN_ALTITUDE, offset };
}

/** Local minutes of solar noon on a date, and the sunrise and sunset (horizon at -0.833 degrees). Sunrise and sunset are null for polar day or night. */
export function sunTimes({ lat, lon, date, tz = 0, dst = false }) {
  const p = parseISODate(date);
  if (!p) return null;
  const offset = utcOffset(tz, dst, date);
  const jd0 = julianDay0(p.y, p.m, p.d);
  let noonUTC = 720 - 4 * lon;
  for (let i = 0; i < 3; i++) noonUTC = 720 - 4 * lon - solarCore(jd0 + noonUTC / 1440).eqTime;
  const { decl } = solarCore(jd0 + noonUTC / 1440);
  const phi = lat * D2R, dr = decl * D2R;
  const c = (Math.cos(90.833 * D2R) - Math.sin(phi) * Math.sin(dr)) / (Math.cos(phi) * Math.cos(dr));
  const noon = noonUTC + offset * 60;
  if (c < -1 || c > 1) return { noon, sunrise: null, sunset: null, polar: c < -1 ? "day" : "night" };
  const H0 = Math.acos(c) * R2D;
  return { noon, sunrise: noon - 4 * H0, sunset: noon + 4 * H0, polar: null };
}

/** The unit vector toward the sun in the site frame (x east, y north, z up). `north` rotates the site (see the top of the file). */
export function sunVector(pos, north = 0) {
  if (!pos) return null;
  const a = (pos.azimuth - north) * D2R, h = pos.altitude * D2R;
  return { x: Math.sin(a) * Math.cos(h), y: Math.cos(a) * Math.cos(h), z: Math.sin(h) };
}

/** The direction of true north in the site frame, as a unit vector { x, y }. */
export function northVector(north = 0) {
  const a = -north * D2R;
  return { x: Math.sin(a), y: Math.cos(a) };
}

/** Length of the shadow of a vertical edge of height h on flat ground. Infinity when the sun is down. */
export function shadowLength(h, altitude) {
  return altitude > 0 ? h / Math.tan(altitude * D2R) : Infinity;
}

/** "3:00 PM" from minutes after midnight. */
export function clockText(minutes) {
  const m = Math.round(mod(minutes, 1440));
  const h = Math.floor(m / 60), mm = m % 60;
  return `${((h + 11) % 12) + 1}:${String(mm).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
