// Run against a production preview, e.g. node scripts/check-3d-startup.mjs http://127.0.0.1:4173/
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import puppeteer from 'puppeteer'
import { column, rowBands } from '../src/novel/chapters/project-grid.js'

for (let project = 0; project < 5; project++) {
  const bands = rowBands(38, project)
  const positions = progress => bands.map(b => column(b, progress, 38))
  assert.ok(positions(0).every(x => x === 0))
  assert.ok(new Set(positions(0.5)).size > 5, 'rows moved in lockstep')
  assert.ok(positions(1).every(x => x === 38), 'edge did not settle straight')
}

const url = process.argv[2] ?? 'http://127.0.0.1:4173/'
const cases = [
  { name: 'desktop', width: 1280, height: 720 },
  { name: 'phone', width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  { name: 'reduced motion', width: 1280, height: 720 },
  { name: 'no WebGL', width: 1280, height: 720 },
]

async function checkProjectRise(page) {
  const frame = fraction => page.$eval('.project-wave', async (track, fraction) => {
    const y = scrollY + track.getBoundingClientRect().top + fraction * (track.offsetHeight - innerHeight)
    scrollTo({ top: y, behavior: 'instant' })
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
    const canvas = track.querySelector('canvas')
    const { width, height } = canvas
    const { data } = canvas.getContext('2d').getImageData(0, 0, width, height)
    const pixels = new Uint32Array(data.buffer)
    return {
      crisp: getComputedStyle(canvas).imageRendering === 'pixelated' && canvas.clientWidth / width >= 8,
      colours: new Set(pixels).size,
      opaque: data.every((v, i) => i % 4 !== 3 || v === 255),
      clear: pixels.every(v => v === 0),
      title: Number(track.querySelector('.project-wordmark').style.opacity),
      signature: canvas.toDataURL(),
    }
  }, fraction)
  const hill = await frame(.35)
  assert.ok(hill.crisp && hill.colours > 25 && hill.opaque && hill.title > .9, 'missing pixel gradient or title')
  assert.ok((await frame(.7)).colours < hill.colours, 'gradient did not rise')
  assert.ok((await frame(.35)).signature === hill.signature, 'reverse scroll did not retrace the gradient')
  const gallery = await frame(1)
  assert.ok(gallery.clear && !gallery.title, 'cover still visible over Projects')
}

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
    const portals = await page.$$eval('#portals button', buttons => buttons.map(b => b.dataset.door))
    assert.deepEqual(portals, ['About','Projects','More projects','Lab','Tools','My setup','Work','Games','Movies','Contact'])
    if (metrics.plain) {
      await page.focus('[data-door="Lab"]')
      await page.keyboard.press('Enter')
      await page.waitForFunction(() => document.activeElement.id === 'lab')
    }
    if (name !== 'no WebGL') {
      if (name === 'desktop') await delay(800)
      const artwork = '/projects/smash-cricket.webp'
      assert.ok(!files.includes(artwork), 'Projects artwork loaded on the landing page')
      const start = await page.evaluate(() => performance.now())
      if (name === 'desktop') {
        // The inner right arch in the 1280 x 720 rest shot. Click the actual
        // canvas to exercise ray picking, not the corresponding HTML control.
        await page.mouse.move(894, 315)
        await page.waitForSelector('[data-door="Projects"][data-lit]')
        await page.mouse.click(894, 315)
      } else if (viewport.isMobile) {
        await page.tap('#landing [aria-haspopup="dialog"]')
        await page.waitForSelector('#contents[open]')
        await page.tap('#contents ol > li:nth-child(2) > button')
      } else {
        await page.focus('[data-projects]')
        await page.keyboard.press('Enter')
      }
      await page.waitForFunction(() =>
        document.querySelector('header .readout')?.textContent === 'Projects' &&
        document.querySelector('.page-turn')?.hidden &&
        document.querySelector('#two .tg-print')?.width > 300
      )
      assert.equal((await page.$$('#two nav button')).length, 5)
      assert.ok(!files.includes('/projects/record-covers.webp'), 'old player artwork was loaded')
      console.log('First Projects jump (ms)', Math.round(await page.evaluate(() => performance.now()) - start))
      const open = id => page.waitForSelector('#tg-sheet:not([inert]) #p-' + id)
      await page.click('#choose-smash-cricket')
      await open('smash-cricket')
      await page.waitForFunction(() => document.querySelector('.tg-photo')?.naturalWidth > 0)
      assert.equal(files.filter(path => path === artwork).length, 1)
      assert.equal((await page.$$('.tg-tools img')).length, 8)
      assert.equal(await page.$eval('#tg-sheet', sheet => sheet.style.clipPath), 'none')
      assert.ok(await page.$eval('#two', el => el.scrollWidth <= el.clientWidth))
      await page.click('#choose-revere')
      if (name === 'desktop') {
        await page.waitForFunction(() => {
          const clip = document.querySelector('#tg-sheet').style.clipPath
          return document.querySelector('#p-smash-cricket') && clip.startsWith('polygon') &&
            new Set(clip.slice(8, -1).split(',').map(point => point.trim().split(' ')[0])).size > 5
        })
      }
      await open('revere')
      assert.equal((await page.$$('.tg-actions a')).length, 2)
      await page.click('#choose-yudhveer')
      await page.click('#choose-cognifight')
      await open('cognifight')
      assert.ok(await page.$$eval('.tg-tools li', items =>
        items.length === 7 && items.every(li => li.textContent && li.querySelector('img')?.src.endsWith('.svg'))))
      await page.keyboard.press('Escape')
      await page.waitForSelector('#p-cognifight', {hidden: true})
      if (name === 'reduced motion') assert.equal(await page.$('.project-wave'), null)
      else await checkProjectRise(page)
      if (name === 'desktop') {
        await page.keyboard.press('/')
        await page.waitForSelector('#contents[open]')
        await page.click('#contents [aria-label="Projects links"]')
        await page.click('#contents button::-p-text(Commit City)')
        await open('commit-city')
        assert.ok(await page.$('.tg-actions a[href*="github.com"]'))
      }
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
