/* WCAG AA contrast of the Blueprint tokens (build/program/css_add.css): text 4.5:1, large text and UI lines 3:1. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../build/program/css_add.css", import.meta.url), "utf8");
const block = (name) => {
  const m = css.match(new RegExp(`html\\[data-theme="${name}"\\]\\s*\\{([^}]*)\\}`));
  assert.ok(m, `no ${name} token block`);
  const t = {};
  for (const [, k, v] of m[1].matchAll(/--([\w-]+):\s*([^;]+);/g)) t[k] = v.trim();
  return t;
};
const rgb = (c) => {
  c = c.trim();
  let m = c.match(/^#([0-9a-f]{6})$/i);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)).concat(1);
  m = c.match(/^rgba?\(([^)]+)\)$/);
  if (m) { const p = m[1].split(",").map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
  throw new Error(`cannot parse ${c}`);
};
const over = (fg, bg) => fg.slice(0, 3).map((v, i) => v * fg[3] + bg[i] * (1 - fg[3])).concat(1);
const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

for (const theme of ["blueprint", "light"]) {
  const tk = block(theme);
  const get = (k) => rgb(tk[k]);
  const grounds = ["bg", "panel", "surface", "surface-2"].filter((k) => tk[k]);
  test(`${theme}: body and label text meet 4.5:1 on every ground`, () => {
    for (const fg of ["ink", "ink-2", "ink-3"]) for (const bg of grounds) {
      assert.ok(ratio(get(fg), get(bg)) >= 4.5, `${fg} on ${bg}: ${ratio(get(fg), get(bg)).toFixed(2)}`);
    }
  });
  test(`${theme}: accent, warn, bad, and ok text meet 4.5:1 on panel and surface`, () => {
    for (const fg of ["accent", "warn", "bad", "ok"]) for (const bg of ["panel", "surface"]) {
      assert.ok(ratio(get(fg), get(bg)) >= 4.5, `${fg} on ${bg}: ${ratio(get(fg), get(bg)).toFixed(2)}`);
    }
  });
  test(`${theme}: the HUD card keeps ink and ink-3 readable over the ground`, () => {
    const hud = over(get("hud-bg"), get("bg"));
    for (const fg of ["ink", "ink-3"]) assert.ok(ratio(get(fg), hud) >= 4.5, `${fg} on hud`);
  });
  test(`${theme}: the accent button text meets 4.5:1`, () => {
    assert.ok(ratio(get("accent-ink"), get("accent")) >= 4.5);
  });
  test(`${theme}: 3D annotation color is readable on the sky`, () => {
    if (tk["scene-dim"] && tk["scene-sky"]) assert.ok(ratio(get("scene-dim"), get("scene-sky")) >= 4.5, "dimension text");
  });
}

test("the navy ground stays in the blueprint range", () => {
  const sky = rgb(block("blueprint")["scene-sky"]);
  assert.ok(sky[2] > sky[0] && sky[2] > sky[1], "blue dominates");
  assert.ok(lum(sky) < 0.03, "dark");
});
