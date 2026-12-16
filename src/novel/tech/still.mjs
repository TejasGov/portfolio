// Captures public/my-setup/still.webp from the built figure: the drawing alone, at its default camera, on no ground.
//   node src/novel/tech/still.mjs        (after build.mjs, every time the figure changes)
// Setup.jsx carries this picture through the scroll and hands over to the live figure at rest (scroll/m2.css), so the
// two must be the same drawing. The figure sizes itself by its frame's height once the frame is wider than about 4:3;
// the capture is 16:10, so the picture's full height is the live drawing's full height in every tray of 761 px and up.
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import puppeteer from 'puppeteer'

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'public', 'my-setup')
const W = 1200, H = 750
const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH, headless: true })
try {
  const page = await browser.newPage()
  await page.setViewport({ width: W, height: H + 12, deviceScaleFactor: 2 }) // the figure's page keeps 12 px under the drawing
  await page.goto(pathToFileURL(join(dir, 'index.html')).href, { waitUntil: 'load' })
  // Hidden, not removed: the page's layout, and so the drawing's size, stays as the reader gets it.
  await page.addStyleTag({ content: 'body *:not(.stage, .zwrap, #fig, #fig *){visibility:hidden!important}' })
  await new Promise(r => setTimeout(r, 1500)) // the line filter's grain is baked after load
  const fig = await page.$('#fig')
  const { width, height } = await fig.boundingBox()
  if (Math.round(width) !== W || Math.round(height) !== H) throw new Error(`the drawing is ${width} x ${height}, not ${W} x ${H}: the figure's page layout has changed`)
  await fig.screenshot({ path: join(dir, 'still.webp'), type: 'webp', quality: 90, omitBackground: true })
  console.log('still.webp', W * 2, 'x', H * 2)
} finally {
  await browser.close()
}
