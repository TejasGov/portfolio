// Run against a Vite preview with node scripts/check-work-sky.mjs http://127.0.0.1:4173/
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer'

const url = process.argv[2] ?? 'http://127.0.0.1:4173/'
const browser = await puppeteer.launch({ headless: true, args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setViewport({ width: 1360, height: 850 })
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('#loader.done')
  await page.waitForSelector('#loader', { hidden: true })
  assert.ok(await page.$('#landing:not(.is-plain)'))

  // The portal should use the same full-frame dissolve as natural scrolling.
  // Measure the motion separately from the time the GPU takes to link.
  await page.evaluate(() => {
    const cover = document.querySelector('.page-turn')
    const view = document.querySelector('.work-view')
    const stop = document.querySelector('.work-stop')
    const loom = view.querySelector('.loom')
    const trace = window.flight = { frames: 0, cover: false, earlyDraw: false }
    document.querySelector('[data-door="Work"]').addEventListener('click', () => {
      const start = performance.now()
      function sample(now) {
        trace.cover ||= !cover.hidden
        if (stop.getBoundingClientRect().top <= 1) {
          trace.elapsed = Math.round(now - start)
          return
        }
        trace.earlyDraw ||= loom.classList.contains('ready')
        const style = getComputedStyle(view)
        if (style.opacity > .1 && style.opacity < .9 && style.maskImage === 'none') trace.frames++
        requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    }, { once: true })
  })
  await page.click('[data-door="Work"]')
  await page.waitForFunction(() => window.flight.elapsed > 0)
  const trace = await page.evaluate(() => window.flight)
  console.log('Sky to Work', trace)
  assert.equal(trace.cover, false)
  assert.equal(trace.earlyDraw, false)
  assert.ok(trace.frames > 1)
  await page.waitForSelector('.work-view .loom.ready')
  const phase = name => page.waitForSelector('.work-view[data-phase="' + name + '"]:not([inert])')
  await phase('loom')
  await page.mouse.wheel({ deltaY: 110 })
  await phase('overview')
  await page.click('.work-view .explore')
  await page.waitForSelector('.work-view dialog[open] .city canvas.live')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.work-view dialog:not([open])')
  await page.mouse.wheel({ deltaY: -110 })
  await page.waitForFunction(() => document.querySelector('.work-view').style.getPropertyValue('--progress') === '0')
  await page.click('.work-view > header a[href="#landing"]')
  await page.waitForFunction(() => scrollY === 0 && !document.querySelector('#landing').inert)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
