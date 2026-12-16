// Run: node test/program.sun.test.mjs
// Program Stack sun: NOAA solar position against known values (Atlanta solstices and equinoxes, the equator, the equation of time),
// the daylight rule, the shadow length, the frame helpers, and a cross-check against src/shared/solar.js.
const S = await import("../src/program/sun.js");
const Shared = await import("../src/shared/solar.js");

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log("  ok   " + name); }
  catch (e) { fail++; console.log("  FAIL " + name + "\n       " + e.message); }
}
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
const ok = (c, m = "assertion failed") => { if (!c) throw new Error(m); };
const near = (a, b, tol, m = "") => { if (!(Math.abs(a - b) <= tol)) throw new Error(`${m} expected ${b} +-${tol}, got ${a}`); };

console.log("program.sun.test.mjs");

const ATL = { lat: 33.749, lon: -84.388, tz: -5, dst: false };
/** Peak altitude of a day, found by scanning the clock in 1-minute steps. */
function noonAltitude(site, date) {
  let best = { altitude: -90, minutes: 0 };
  for (let m = 0; m < 1440; m++) {
    const p = S.sunPosition({ ...site, date, minutes: m });
    if (p.altitude > best.altitude) best = { altitude: p.altitude, minutes: m, azimuth: p.azimuth };
  }
  return best;
}

t("Atlanta solar noon altitude: March equinox 56.3, June solstice 79.7, December solstice 32.8 degrees", () => {
  near(noonAltitude(ATL, "2026-03-20").altitude, 90 - 33.749, 0.4, "equinox");
  near(noonAltitude({ ...ATL, dst: true }, "2026-06-21").altitude, 90 - 33.749 + 23.44, 0.3, "june");
  near(noonAltitude(ATL, "2026-12-21").altitude, 90 - 33.749 - 23.44, 0.3, "december");
  near(noonAltitude(ATL, "2026-09-23").altitude, 90 - 33.749, 0.5, "september equinox");
});
t("solar noon: the sun is due south, and the altitude is highest at the minute of the computed solar noon", () => {
  for (const date of ["2026-03-20", "2026-06-21", "2026-12-21"]) {
    const peak = noonAltitude(ATL, date);
    const times = S.sunTimes({ ...ATL, date });
    near(peak.minutes, times.noon, 1.5, `${date} noon minute`);
    near(peak.azimuth, 180, 1.5, `${date} azimuth`);
  }
});
t("Atlanta: solar noon is about 12:12 to 13:10 local, shifted by longitude and the equation of time", () => {
  const dec = S.sunTimes({ ...ATL, date: "2026-12-21" }).noon;        // 12:00 + 37.6 min (longitude) - 1.9 min (eq of time)
  near(dec, 720 + 4 * (-75 - -84.388) - 1.9, 1.5, "December");
  const jun = S.sunTimes({ ...ATL, dst: true, date: "2026-06-21" }).noon;
  near(jun, 720 + 60 + 37.55 + 1.7, 1.5, "June (daylight time)");
});
t("day length in Atlanta: about 9 h 52 min at the December solstice, 14 h 24 min at the June solstice", () => {
  const d = S.sunTimes({ ...ATL, date: "2026-12-21" }), j = S.sunTimes({ ...ATL, dst: true, date: "2026-06-21" });
  near(d.sunset - d.sunrise, 9 * 60 + 52, 6, "december");
  near(j.sunset - j.sunrise, 14 * 60 + 24, 6, "june");
  ok(d.sunrise < d.noon && d.noon < d.sunset);
});
t("the equator at the equinox, UTC noon on the prime meridian: the sun is overhead", () => {
  const p = S.sunPosition({ lat: 0, lon: 0, tz: 0, date: "2026-03-20", minutes: 12 * 60 + 5 });
  ok(p.altitude > 88.5, `altitude ${p.altitude}`);
});
t("declination: +23.4 at the June solstice, -23.4 at December, near 0 at the equinoxes", () => {
  near(S.sunPosition({ ...ATL, date: "2026-06-21", minutes: 720 }).declination, 23.44, 0.05);
  near(S.sunPosition({ ...ATL, date: "2026-12-21", minutes: 720 }).declination, -23.44, 0.05);
  near(S.sunPosition({ ...ATL, date: "2026-03-20", minutes: 900 }).declination, 0, 0.35);
});
t("equation of time: about +16.4 min in early November, -14.2 min in mid February", () => {
  near(S.sunPosition({ ...ATL, date: "2026-11-03", minutes: 720 }).eqTime, 16.4, 0.4);
  near(S.sunPosition({ ...ATL, date: "2026-02-11", minutes: 720 }).eqTime, -14.2, 0.4);
});
t("Atlanta, December 15 at 3 pm: altitude about 23 degrees, azimuth about 217 degrees (south-west)", () => {
  const p = S.sunPosition({ lat: 33.75, lon: -84.39, tz: -5, dst: true, date: "2026-12-15", minutes: 900 });
  near(p.altitude, 23.1, 0.7, "altitude");
  near(p.azimuth, 216.7, 2, "azimuth");
  ok(p.up);
});
t("morning is east of south and afternoon is west of south; 9 am is lower than noon and higher than 6 am", () => {
  const at = (m) => S.sunPosition({ ...ATL, date: "2026-09-23", minutes: m });
  ok(at(9 * 60).azimuth < 180 && at(15 * 60).azimuth > 180);
  ok(at(9 * 60).altitude > at(7 * 60).altitude && at(9 * 60).altitude < at(12 * 60 + 15).altitude);
});
t("the sun is down at midnight and flagged as not up", () => {
  const p = S.sunPosition({ ...ATL, date: "2026-12-21", minutes: 0 });
  ok(p.altitude < -20 && !p.up);
});
t("matches src/shared/solar.js (the Sun Study module) within half a degree across the year", () => {
  let worst = 0;
  for (const date of ["2026-01-15", "2026-03-20", "2026-06-21", "2026-09-23", "2026-12-15"]) {
    for (const minutes of [8 * 60, 10 * 60, 12 * 60, 15 * 60, 17 * 60]) {
      const mine = S.sunPosition({ ...ATL, date, minutes });
      const utc = Shared.localToUTC(date, minutes, -5);
      const ref = Shared.sunPosition(ATL.lat, ATL.lon, utc);
      worst = Math.max(worst, Math.abs(mine.altitude - ref.altitudeGeometric), Math.abs(mine.azimuth - ref.azimuth));
    }
  }
  ok(worst < 0.05, `worst difference ${worst}`);
});
t("US daylight time: starts 2026-03-08, ends 2026-11-01; the offset moves by one hour only when the flag is on", () => {
  ok(!S.isUsDst(2026, 3, 7) && S.isUsDst(2026, 3, 8) && S.isUsDst(2026, 10, 31) && !S.isUsDst(2026, 11, 1) && !S.isUsDst(2026, 1, 1));
  eq(S.utcOffset(-5, true, "2026-07-01"), -4);
  eq(S.utcOffset(-5, false, "2026-07-01"), -5);
  eq(S.utcOffset(-5, true, "2026-12-15"), -5);
  ok(S.isUsDst(2027, 3, 14) && !S.isUsDst(2027, 3, 13));
});
t("dates: parse, reject impossible dates, today", () => {
  eq(S.parseISODate("2026-12-15"), { y: 2026, m: 12, d: 15 });
  eq(S.parseISODate("2026-02-30"), null);
  eq(S.parseISODate(""), null);
  eq(S.sunPosition({ ...ATL, date: "nope", minutes: 900 }), null);
  eq(S.todayISO(new Date(2026, 11, 5)), "2026-12-05");
});
t("polar day and night have no sunrise", () => {
  const n = S.sunTimes({ lat: 80, lon: 0, tz: 0, date: "2026-12-21" }), d = S.sunTimes({ lat: 80, lon: 0, tz: 0, date: "2026-06-21" });
  eq([n.polar, n.sunrise], ["night", null]); eq([d.polar, d.sunset], ["day", null]);
});
t("sunVector: noon sun is south and up; north rotation turns the shadow direction; unit length", () => {
  const noon = { azimuth: 180, altitude: 30 };
  const v = S.sunVector(noon, 0);
  near(v.x, 0, 1e-9); ok(v.y < 0 && v.z > 0); near(Math.hypot(v.x, v.y, v.z), 1, 1e-9); near(v.z, 0.5, 1e-9);
  const r = S.sunVector(noon, 90);     // the site's +y axis points east: south is then the site's -x side... true south is at site bearing 90 = +x
  near(r.x, Math.cos(30 * Math.PI / 180), 1e-9); near(r.y, 0, 1e-9);
  eq(S.sunVector(null), null);
  const n = S.northVector(0); near(n.x, 0, 1e-9); near(n.y, 1, 1e-9);
  const n90 = S.northVector(90); near(n90.x, -1, 1e-9); near(n90.y, 0, 1e-9);
});
t("shadow length is height over tan(altitude); a down sun has an endless shadow", () => {
  near(S.shadowLength(100, 45), 100, 1e-9);
  near(S.shadowLength(100, 30), 173.2, 0.05);
  eq(S.shadowLength(100, 0), Infinity);
});
t("clockText", () => {
  eq(S.clockText(900), "3:00 PM"); eq(S.clockText(0), "12:00 AM"); eq(S.clockText(725), "12:05 PM"); eq(S.clockText(545), "9:05 AM");
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
