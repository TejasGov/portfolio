// Reproduce partial and full black frames caused by bloom during camera motion.
// Run against a Vite preview, e.g. node scripts/check-landing-frames.mjs http://127.0.0.1:4173/
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer'

const url = new URL(process.argv[2] ?? 'http://127.0.0.1:4173/')
url.searchParams.set('instant', '')
const browser = await puppeteer.launch({ headless: true, args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text())
  })
  for (const [width, height, deviceScaleFactor] of [[1920, 1080, 1], [1440, 900, 1.75]]) {
    await page.setViewport({ width, height, deviceScaleFactor })
    await page.goto(url.href, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('#loader.done', { timeout: 60_000 })
    assert.equal(await page.$('#landing.is-plain'), null)
    const stats = await page.evaluate(async () => {
      const canvas = document.getElementById('gl')
      const gl = canvas.getContext('webgl2')
      const probe = document.createElement('canvas')
      probe.width = 48
      probe.height = 30
      const context = probe.getContext('2d', { willReadFrequently: true })
      const doors = new Set()
      const darkFrames = []
      const frames = 500
      for (let i = 0; i < frames; i++) {
        // Sample just after the landing's render callback, before presentation
        // clears the default framebuffer. Keep readback out of production.
        await new Promise(requestAnimationFrame)
        context.drawImage(canvas, 0, 0, 48, 30)
        const { data } = context.getImageData(0, 0, 48, 30)
        let black = 0
        for (let j = 0; j < data.length; j += 4) {
          if (data[j] + data[j + 1] + data[j + 2] < 6) black++
        }
        if (black > 48 * 30 * .15) darkFrames.push(i)
        const x = innerWidth * (.5 + Math.sin(i*.113) * (.15 + .34*Math.sin(i*.041)**2))
        const y = innerHeight * (.4 + Math.cos(i*.076)*.165)
        for (let j = 0; j < 5; j++) {
          canvas.dispatchEvent(new PointerEvent('pointermove', {
            pointerType: 'mouse', bubbles: true, clientX: x+j, clientY: y-j,
          }))
        }
        const lit = document.querySelector('#portals [data-lit]')
        if (lit) doors.add(lit.dataset.door)
      }
      return { frames, darkFrames, doors: [...doors], lost: gl.isContextLost(), error: gl.getError() }
    })
    console.log({ width, height, deviceScaleFactor, ...stats })
    assert.ok(stats.doors.length >= 3, 'cursor missed the portal row')
    assert.deepEqual(stats.darkFrames, [])
    assert.equal(stats.lost, false)
    assert.equal(stats.error, 0)
    assert.deepEqual(errors, [])
  }
} finally {
  await browser.close()
}
