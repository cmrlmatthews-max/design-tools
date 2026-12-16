/* ==========================================================================
   Screenshot (src/shared/screenshot.js): the 3D view with the name, date, key numbers, and the CMRLM mark
   ========================================================================== */
const Shots = (() => {
  const prefersDark = () => !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  function overlay() {
    return { theme: themeName() === 'blueprint' || prefersDark() ? 'dark' : 'light', title: Store.raw().name, date: true, metrics: Hud.summaryLine(), mark: 'CMRLM' };
  }
  async function capture({ deliver = false, scale = 2 } = {}) {
    const blob = await Render.capture(overlay(), scale);
    if (deliver) {
      const result = await ShotMod.deliverImage(blob, ShotMod.screenshotFilename(Store.raw().name));
      if (result === 'downloaded') Toast.show('Image saved to your downloads.');
    }
    return blob;
  }
  async function take() {
    try { return await capture({ deliver: true }); } catch (e) { console.error(e); Toast.show(e && e.message ? e.message : 'The image could not be made.', 'bad', 6000); return null; }
  }
  return { capture, take, overlay };
})();
