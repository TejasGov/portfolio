// Run against a production preview, e.g. node scripts/check-3d-startup.mjs http://127.0.0.1:4173/
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import puppeteer from 'puppeteer'

const url = process.argv[2] ?? 'http://127.0.0.1:4173/'
const cases = [
  { name: 'desktop', width: 1280, height: 720 },
  { name: 'phone', width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  { name: 'reduced motion', width: 1280, height: 720 },
  { name: 'no WebGL', width: 1280, height: 720 },
]

for (const { name, ...viewport } of cases) {
  // A fresh browser per run also clears the driver's in-process program cache.
  const browser = await puppeteer.launch({ headless: true, args: ['--enable-unsafe-swiftshader'] })
  try {
    const page = await browser.newPage()
    const errors = []
    const files = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => files.push(new URL(request.url()).pathname))
    await page.setViewport(viewport)
    if (name === 'reduced motion') {
      await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
    }
    if (name === 'no WebGL') {
      await page.evaluateOnNewDocument(() => {
        const get = HTMLCanvasElement.prototype.getContext
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
          return type.includes('webgl') ? null : get.call(this, type, ...args)
        }
      })
    }
    await page.evaluateOnNewDocument(() => {
      window.startup = { longestGap: 0, earlyRelease: false }
      let lastFrame
      function measure() {
        const loader = document.querySelector('#loader')
        const now = performance.now()
        if (lastFrame) window.startup.longestGap = Math.max(window.startup.longestGap, now - lastFrame)
        if (loader?.classList.contains('done')) {
          window.startup.ready = now
          return
        }
        if (loader) lastFrame = now
        requestAnimationFrame(measure)
      }
      requestAnimationFrame(measure)
      if (!window.WebGL2RenderingContext) return
      const gl = WebGL2RenderingContext.prototype
      const draw = gl.drawArrays
      gl.drawArrays = function (...args) {
        if (this.canvas.id === 'gl') {
          window.startup.earlyRelease = document.querySelector('#loader').classList.contains('done')
          window.startup.draw = performance.now()
          gl.drawArrays = draw
        }
        return draw.apply(this, args)
      }
    })
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => window.startup.ready, { timeout: 60000 })
    const metrics = await page.evaluate(() => ({
      ...window.startup,
      plain: !!document.querySelector('#landing.is-plain'),
      pct: document.querySelector('#pct').textContent,
      width: document.querySelector('#gl').width,
    }))
    const assets = files.filter(path => path.startsWith('/landing/'))
    assert.equal(metrics.plain, name === 'no WebGL', name)
    if (metrics.plain) {
      assert.equal(assets.length, 0, 'plain title should skip the 3D assets')
    } else {
      assert.ok(metrics.draw <= metrics.ready && !metrics.earlyRelease, 'loader released before the first WebGL frame')
      assert.equal(metrics.pct, '100')
      assert.equal(metrics.width, viewport.isMobile ? Math.floor(viewport.width * 1.5) : viewport.width)
      assert.deepEqual(assets.filter(path => path.includes('/sky')), [viewport.isMobile ? '/landing/sky-phone.webp' : '/landing/sky.webp'])
      assert.equal(assets.filter(path => path.endsWith('/stage.glb')).length, 1)
      assert.ok(!assets.some(path => /_(arm|nor_gl)_1k\.jpg$/.test(path)), 'unused plant maps were fetched')
      if (name === 'reduced motion') {
        await page.waitForFunction(() => document.querySelector('#sheet').style.opacity === '1')
      } else {
        await page.waitForSelector('#loader[hidden]')
        assert.ok(await page.$('#enter.on'), 'missing entry button')
      }
    }
    console.log(name, { readyMs: Math.round(metrics.ready), longestLoaderGapMs: Math.round(metrics.longestGap), landingRequests: assets.length })
    if (name === 'desktop') {
      await delay(800) // Match the pause after the opening in the cold-load baseline.
      const artwork = '/projects/record-covers.webp'
      assert.ok(!files.includes(artwork), 'Projects artwork loaded on the landing page')
      const start = await page.evaluate(() => performance.now())
      await page.click('[data-projects]')
      await page.waitForFunction(() =>
        document.querySelector('header .readout')?.textContent === 'Projects' &&
        document.querySelector('.page-turn')?.hidden &&
        document.querySelectorAll('#p-smash-cricket .record-stack img').length === 8 &&
        document.querySelector('.record-sleeve canvas')?.getContext('2d').getImageData(256, 256, 1, 1).data[3]
      )
      assert.equal(files.filter(path => path === artwork).length, 1)
      assert.ok(!files.includes('/cinema/traveller.glb'), 'a retired project film was loaded')
      console.log('First Projects jump (ms)', Math.round(await page.evaluate(() => performance.now()) - start))
      await page.click('[aria-label="Next project"]')
      await page.waitForSelector('#p-cognifight')
      await page.click('[aria-label="Project queue"]')
      await page.waitForSelector('.record-dialog[open]')
      await page.click('.record-dialog li:nth-child(3) button')
      await page.waitForSelector('#p-revere')
      await page.click('.record-sleeve')
      await page.waitForFunction(() => document.querySelector('.record-preview')?.naturalWidth > 0)
      assert.equal((await page.$$('.record-dialog .record-links a')).length, 2)
      await page.keyboard.press('Escape')
      await page.waitForSelector('.record-dialog', { hidden: true })
      await page.keyboard.press('ArrowLeft')
      await page.waitForSelector('#p-cognifight')
      assert.ok(await page.$$eval('.record-info .record-stack img', icons =>
        icons.length === 7 && icons.every(img => img.alt && img.src.endsWith('.svg'))))
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
