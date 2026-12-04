// Renders each page make.py wrote (set.json in the build folder) to a PNG at its store size, and
// stops if the typeface didn't load or a headline leaves the frame or runs into the device.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
(async () => {
  const dir = process.argv[2];
  const made = JSON.parse(fs.readFileSync(path.join(dir, 'set.json'), 'utf8'));
  const browser = await chromium.launch();
  let bad = 0;
  for (const [name, w, h] of made) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await page.goto('file://' + path.join(dir, `${name}.html`));
    await page.waitForSelector('body[data-fitted="1"]');
    const font = await page.evaluate(() => document.fonts.check('900 100px "Schibsted Grotesk"'));
    // the headline must sit inside the frame, above the device or the window
    const ok = await page.evaluate(() => {
      const big = document.querySelector('.big').getBoundingClientRect();
      const dev = document.querySelector('.dev, .win').getBoundingClientRect();
      const kind = document.body.dataset.kind;
      return big.left >= 0 && big.right <= innerWidth && (kind === 'mac' || kind === 'feature' ? big.right <= dev.left + 4 : big.bottom <= dev.top);
    });
    if (!font || !ok) { bad++; console.log('CHECK', name, 'font', font, 'layout', ok); }
    await page.screenshot({ path: path.join(dir, `${name}.png`) });
    await page.close();
  }
  await browser.close();
  console.log(made.length, 'rendered,', bad, 'to check');
  if (bad) process.exit(1);
})();
