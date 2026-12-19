import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, ChevronDown, CirclePlay, Menu, Pause, Play, ArrowUp } from 'lucide-react'
import { ALL_ROLES, RESUME } from '../src/novel/content'
import { PLACES, ROLES_AT } from '../src/novel/film/journey'
import { createStage } from './stage'
import { createJourney } from './journey'
import '@fontsource-variable/archivo'
import '@fontsource-variable/geist-mono'
import '@fontsource-variable/newsreader/wght-italic.css'
import './timeline.css'

const colours = ['#ffb572', '#8bdcff', '#f2a5ff', '#def699']
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const pad = n => String(n).padStart(2, '0')
const insights = {
  'Sunflower Association': 'I co-founded a volunteer group in Prayagraj. We organized food and clothing drives, brought healthcare to local communities and coordinated the teams behind each event.',
  'Clean Campus': 'I ran social campaigns for Clean Campus across Instagram, Facebook and LinkedIn. Our outreach grew by 125%.',
  'UB Campus Dining & Shops': 'On a busy night, we served more than 800 students. My job was to keep service moving while making sure every meal met food safety standards.',
  'Student Assistant': 'I managed the gym floor during peak hours, inspected facilities and trained new student employees in safety and customer service.',
  'UB College of Arts & Sciences': 'At the Media Lab, I studied how virtual reality affects moral decisions and documented differences in behavior across age groups.',
  MedTourEasy: 'I used SQL and Excel to clean chemical data, then built dashboards in Tableau and Google Data Studio to explore patterns in the results.',
  'Campus Outreach Student Assistant': 'I represented UB Recreation at campus fairs and spoke with more than 800 students about ways to get involved.',
  'UB Libraries': 'I helped students and faculty find research resources and coordinated day-to-day support across the university’s libraries.',
  'University at Buffalo': 'I volunteered with UB’s Pre-Dental Association at Seneca Street CDC, helping children build social skills through community activities.',
  COA: 'I’m building software that carries context between apps so people can continue a task where they left off.',
  'Daiwa Capital Markets America': 'I built an AI tool for internal questions that saves each employee over 80 minutes a month. I also found and fixed a process issue that cut monthly spending by $15,000.',
}

// Use the résumé's start-date order, including roles that overlap. Keep the
// old place/role URLs valid even when the next event is in a different city.
const events = ALL_ROLES.filter(r => !r.future).reverse().map(role => {
  const branch = PLACES.findIndex(p => p.loc === role.place)
  const place = PLACES[branch], n = ROLES_AT[branch].indexOf(role)
  return {
    role, place, branch, colour: colours[branch],
    hash: '#' + place.id + (n ? '/' + (n + 1) : ''),
    date: role.period.slice(0, 3) + ' ' + role.year,
    insight: insights[role.org] ?? insights[role.role] ?? role.bullets[0],
  }
})
const address = (event, chapter) => chapter ? '#work/' + event.hash.slice(1) : event.hash
const route = chapter => events.findIndex(item => address(item,chapter) === location.hash)
// The WebGL braid is fitted to these actual button centres, including when
// the user pans across a subset of the roles on a narrow screen.
const heights = [.56, .82, -.38, -.96, .05, .96, .1, -.96, -.42, .81, .55]

function MotionButton({ paused, toggle }) {
  const Icon = paused ? Play : Pause
  return <button type="button" className="motion" aria-label={paused ? 'Play motion' : 'Pause motion'} onClick={toggle}>
    <Icon size={15} fill="currentColor" aria-hidden />
  </button>
}

function Timeline({ open, scene, strip, visible }) {
  const [range, setRange] = useState([0, events.length - 1])
  const [hover, setHover] = useState(-1)
  const pending = useRef(null)
  const [start, end] = range
  const compact = end - start + 1 < events.length

  useLayoutEffect(() => {
    const el = strip.current
    const stops = [...el.querySelectorAll('li')]
    const visibility = new IntersectionObserver(entries => {
      for (const entry of entries) entry.target.toggleAttribute('data-out', entry.intersectionRatio < .56)
    }, { root: el, threshold: .56 })
    stops.forEach(stop => visibility.observe(stop))
    let fallback
    const settle = () => {
      const left = el.scrollLeft
      const right = left + el.clientWidth
      const visible = stops.filter(item => item.offsetLeft + item.offsetWidth / 2 >= left && item.offsetLeft + item.offsetWidth / 2 < right)
      if (visible.length) setRange([stops.indexOf(visible[0]), stops.indexOf(visible.at(-1))])
      pending.current = null
    }
    const delayed = () => {
      clearTimeout(fallback)
      fallback = setTimeout(settle, 140)
    }
    const type = 'onscrollend' in el ? 'scrollend' : 'scroll'
    const listener = type === 'scrollend' ? settle : delayed
    const observer = new ResizeObserver(settle)
    observer.observe(el)
    el.addEventListener(type, listener)
    settle()
    return () => {
      clearTimeout(fallback)
      observer.disconnect()
      visibility.disconnect()
      el.removeEventListener(type, listener)
    }
  }, [strip])
  useEffect(() => {
    const track = strip.current
    const pin = track.querySelectorAll('.point')[hover]
    scene.current?.highlight(events[hover]?.branch ?? -1, pin)
  }, [hover, scene, strip])

  function step(direction) {
    const el = strip.current
    const stride = el.querySelector('li').getBoundingClientRect().width
    const destination = (pending.current ?? el.scrollLeft) + direction * stride * (end - start)
    pending.current = Math.min(el.scrollWidth - el.clientWidth, Math.max(0, destination))
    el.scrollTo({ left: pending.current })
  }

  return <div className="chronology" inert={visible ? undefined : ''}>
    <p className="hint"><CirclePlay size={18} strokeWidth={1.4} aria-hidden />Select a role to play its scene</p>
    <section className="sequence" aria-label="Roles by start date">
      <div className="navigation">
        {compact ? <>
          <button type="button" className="circle" aria-label="Earlier roles" aria-disabled={start === 0}
            onClick={() => step(-1)}><ArrowLeft aria-hidden size={20} /></button>
          <button type="button" className="circle" aria-label="Later roles" aria-disabled={end === events.length - 1}
            onClick={() => step(1)}><ArrowRight aria-hidden size={20} /></button>
          <span className="micro" role="status">{pad(start+1)}–{pad(end+1)} / {events.length}</span>
        </> : <button type="button" className="explore" onClick={() => open(0)}>Explore in order <ArrowRight size={21} aria-hidden /></button>}
      </div>
      <div className="track" ref={strip} style={{'--count':events.length}} onPointerLeave={() => setHover(-1)}>
        <div className="ribbon">
          <svg className="fallback" viewBox="0 -1 10 2" preserveAspectRatio="none" aria-hidden>
            <path fill="none" vectorEffect="non-scaling-stroke" stroke="currentColor" strokeWidth="2"
              d={'M-4 0 L0 ' + heights[0] + heights.slice(1).map((y,i) =>
                ` C${i+.4} ${heights[i]} ${i+.6} ${y} ${i+1} ${y}`).join('') + ' L14 0'} />
          </svg>
          <ol>
            {events.map(({ role, date, hash, colour, place }, i) =>
              <li key={hash} data-branch={events[i].branch} style={{ '--tint': colour, '--lift': heights[i], '--order': i }}>
                <button type="button" aria-haspopup="dialog" data-event={i}
                  aria-label={[date, role.org, role.role, place.name].join(', ')}
                  onFocus={e => {
                    if (!e.currentTarget.matches(':focus-visible')) return
                    setHover(i)
                    if (e.currentTarget.closest('[data-out]')) {
                      e.currentTarget.scrollIntoView({block:'nearest', inline:'center', behavior:'instant'})
                    }
                  }} onBlur={() => setHover(-1)}
                  onPointerEnter={e => { if (e.pointerType !== 'touch') setHover(i) }}
                  onPointerLeave={() => setHover(-1)}
                  onClick={() => { setHover(-1); open(i) }}>
                  <span className="point" aria-hidden />
                  <span className="label">
                    <span className="micro date">{date}<span className="locality"> · {place.name}</span></span>
                    <span className="org">{role.org}</span>
                    <span className="position">{role.role}</span>
                  </span>
                </button>
              </li>)}
          </ol>
        </div>
      </div>
    </section>
    <div className="key">
      {PLACES.map((p,i) => <span key={p.id}><i style={{backgroundColor:colours[i]}} />{p.name}</span>)}
    </div>
    {compact && <button type="button" className="latest" onClick={() => open(events.length - 1)}>Latest role <ArrowUpRight size={18} aria-hidden /></button>}
  </div>
}

function Story({ index, open, close, player }) {
  const { role, colour, insight, place } = events[index]
  const next = index + 1
  return <>
    <header>
      <button type="button" onClick={close}><ArrowLeft size={19} aria-hidden />Timeline</button>
      <div className="actions">
        <a href={RESUME} target="_blank" rel="noreferrer">Résumé <ArrowUpRight size={16} aria-hidden /></a>
        {player}
      </div>
    </header>
    <article key={index} style={{'--accent': colour}} aria-live="polite">
      <div className="story-body">
        <p className="micro when">{place.name}<span />{role.period}</p>
        <h2 id="role-title">{role.org}</h2>
        <p className="job">{role.role}</p>
        {role.team && <p className="team">{role.team}</p>}
        <p className="insight">{insight}</p>
        {role.bullets.length > 2 && <details>
          <summary>Full role details <ChevronDown size={15} aria-hidden /></summary>
          <ul>{role.bullets.map(text => <li key={text}>{text}</li>)}</ul>
        </details>}
      </div>
    </article>
    <footer className="paging">
      <button type="button" onClick={() => index ? open(index - 1) : close()}>
        <ArrowLeft size={18} aria-hidden />{index ? 'Previous' : 'Overview'}
      </button>
      <nav aria-label="Choose a role">
        {events.map((item,i) => <button type="button" key={item.hash} aria-label={item.date + ' · ' + item.role.org}
          aria-current={i === index ? 'step' : undefined} style={{'--tint':item.colour}} onClick={() => open(i)} />)}
      </nav>
      <span className="micro">{pad(next)} / {events.length}</span>
      <button type="button" onClick={() => next < events.length ? open(next) : close()}>
        {next < events.length ? 'Next role' : 'Timeline'}<ArrowRight size={18} aria-hidden />
      </button>
    </footer>
  </>
}

export default function Work({ chapter }) {
  const [index, setIndex] = useState(() => route(chapter))
  const [quiet, setQuiet] = useState(motion.matches)
  const [paused, setPaused] = useState(false)
  const [phase, setPhase] = useState(() => index >= 0 || motion.matches || location.hash === '#overview' ? 'overview' : 'loom')
  const overview = phase === 'overview'
  const journey = useRef(null)
  const root = useRef(null), strip = useRef(null), modal = useRef(null), scene = useRef(null)
  const last = useRef(-1)
  const still = quiet || paused
  const player = !quiet && <MotionButton paused={paused} toggle={() => setPaused(p => !p)} />
  const open = i => {
    // The Contents listener outlives the first render, including when the
    // visitor arrived at a role URL and has since closed that dialog.
    const showing = modal.current.open
    if (!events[i] || (showing && last.current === i)) return
    if (!showing) {
      const pin = strip.current.querySelectorAll('.point')[i].getBoundingClientRect()
      modal.current.style.setProperty('--origin', pin.x + pin.width / 2 + 'px ' + (pin.y + pin.height / 2) + 'px')
      history.pushState({ fromTimeline: true }, '', address(events[i],chapter))
    } else history.replaceState(history.state, '', address(events[i],chapter))
    setIndex(i)
  }
  const close = () => {
    if (history.state?.fromTimeline) history.back()
    else {
      history.replaceState(null, '', chapter ? '#three' : '#overview')
      setIndex(-1)
    }
  }

  useLayoutEffect(() => {
    const el = root.current
    const stage = scene.current = createStage(el, PLACES, ready => journey.current.setReady(ready))
    const initial = overview ? 1 : 0
    let current = initial ? 'overview' : 'loom'
    const shot = journey.current = createJourney(el, initial, p => {
      el.style.setProperty('--progress', p)
      stage.weave(p)
      const next = p === 1 ? 'overview' : p <= .16 ? 'loom' : 'weaving'
      if (next !== current) {
        current = next
        setPhase(next)
      }
    }, chapter)
    const update = () => {
      const i = route(chapter)
      if (i < 0 && !modal.current.open) return
      setIndex(i)
      shot.jump(1)
      if (chapter && i >= 0) el.parentElement.scrollIntoView({ behavior: 'instant' })
    }
    const select = e => {
      const i = events.findIndex(item => item.role === e.detail)
      shot.jump(i >= 0 || motion.matches ? 1 : 0)
      if (i >= 0) open(i)
    }
    if (chapter) {
      el.parentElement.addEventListener('novel:work', select)
      if (route(chapter) >= 0) el.parentElement.scrollIntoView({ behavior: 'instant' })
    }
    const reduce = () => {
      setQuiet(motion.matches)
      if (motion.matches) shot.jump(1)
    }
    window.addEventListener('hashchange', update)
    motion.addEventListener('change', reduce)
    return () => {
      shot.dispose()
      stage.dispose()
      if (chapter) el.parentElement?.removeEventListener('novel:work', select)
      motion.removeEventListener('change', reduce)
      window.removeEventListener('hashchange', update)
    }
  }, [])

  useLayoutEffect(() => {
    const dialog = modal.current
    if (index >= 0) {
      last.current = index
      if (!dialog.open) dialog.showModal()
    } else if (dialog.open) {
      dialog.close()
      const button = strip.current.querySelector('[data-event="' + last.current + '"]')
      button.focus({ preventScroll: true })
      const box = button.getBoundingClientRect()
      if (box.left < 0 || box.right > innerWidth) button.scrollIntoView({block:'nearest', inline:'center', behavior:'instant'})
    }
    journey.current.setPaused(still)
    scene.current.show(events[index]?.branch ?? -1, still)
  }, [index, still])

  const Container = chapter ? 'div' : 'main'
  return <Container ref={root} className={still ? 'work-view still' : 'work-view'} data-phase={phase}>
    <div className="loom" aria-hidden="true" />
    <header>
      <a href={chapter ? '#landing' : '/'}><ArrowLeft size={17} aria-hidden />Tejas Govind</a>
      <div className="actions">
        <button type="button" onClick={() => overview ? journey.current.play(0) : journey.current.jump(1)}
          className={overview || quiet ? 'journey' : 'skip'} aria-label={overview ? 'Return to Loom' : 'View timeline'}>
          {overview ? <><ArrowUp size={17} aria-hidden /><span>Loom</span></> : 'View timeline'}
        </button>
        <a className="resume-link" href={RESUME} target="_blank" rel="noreferrer">Résumé <ArrowUpRight size={16} aria-hidden /></a>
        {chapter && <button type="button" className="contents-link" aria-label="Contents" aria-haspopup="dialog"
          onClick={chapter.openContents}><Menu size={19} aria-hidden /><span>Contents</span></button>}
        {player}
      </div>
    </header>
    <div className="intro">
      <p className="micro">Chapter 01 <span /> 2022 — 2026</p>
      <h2 className="work-title" id="work-title">Work <em>experience</em></h2>
    </div>
    {!quiet && phase === 'loom' &&
      <button type="button" className="cue" onClick={() => journey.current.play(1)}>
        Scroll to weave <ArrowDown size={23} strokeWidth={1.4} aria-hidden />
      </button>}
    <Timeline strip={strip} scene={scene} open={open} visible={overview} />
    <dialog ref={modal} aria-labelledby="role-title" data-lenis-prevent
      onCancel={e => { e.preventDefault(); close() }}
      onKeyDown={e => {
        if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return
        if (e.key === 'ArrowRight') open(index + 1)
        if (e.key === 'ArrowLeft') open(index - 1)
      }}>
      <div className="city" aria-hidden="true">
        <img className="city-poster" alt="" />
        <canvas />
      </div>
      {index >= 0 && <Story index={index} open={open} close={close} player={player} />}
    </dialog>
  </Container>
}
