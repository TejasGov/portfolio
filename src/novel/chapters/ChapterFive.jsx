import { useEffect, useMemo, useRef, useState } from 'react'
import { useBeats } from '../lib/Beats'
import { useProgress, useRunningHead } from '../lib/chapters'
import { store } from '../lib/store'
import { autoplay, ALL } from '../lib/autoplay'
import Assemble from '../lib/Assemble'
import { Jump, goToId, warmed } from '../Book'
import { reducedMotion } from '../lib/scroll'
import { BACK, CLEAR, LEVELS, SVH, UNIT, chapterP, levelAt } from '../cinema/movies'
import '../five.css'

const TITLE = [['The big ', false], ['screen', true]]
const HEAD = 'Movies' // the running head, through the box office to the chapter's last line

/*
 * Chapter Five, "The Big Screen": after Four's game the projector starts a new reel and ten fan-tribute
 * scenes play on the cinema's screen in one scroll (cinema/movies.js), watched from a seat in the hall:
 * Spider-Man swinging through golden-hour Manhattan, Iron Man's dive and suit-up, Thor's landing with
 * Stormbreaker, Godzilla vs. Kong, the Dark Knight's bike chase, the vault hang (Mission: Impossible),
 * Deadpool's "Bye Bye Bye" fight-dance, the gun barrel, the T. rex, and last the 2022 final, which holds on
 * the screen as the house lights come up. The words live here and belong to the theatre: each scene's slate
 * is a small lit sign under the screen at its left, the film's own lines (the suit-up prompt, the final's
 * caption) a surtitle under its middle, and the scene player sits by the seats: nothing is laid over the
 * picture (five.css; the stage tells #five-screen where the screen is in the frame). The chapter ends on its box
 * office (below): the one place on the site to pick a scene and watch it again. Progress starts as the chapter rises into view, so it picks
 * up exactly where Four's back-out leaves the hall. Every window below is in the chapter's P (movies.js lays
 * it out in svh; UNIT turns the three-world chapter's P lengths into today's, so edges keep their feel).
 */
const S = p => chapterP('swing', p), D = p => chapterP('dive', p), L = p => chapterP('landing', p)
const C = p => chapterP('chase', p), V = p => chapterP('vault', p), X = p => chapterP('dance', p), F = p => chapterP('final', p)
const B = p => chapterP('bond', p), R = p => chapterP('trex', p), K = p => chapterP('kong', p)
// The slates name each scene as a fan's tribute; the final keeps its two factual captions. No lyric
// lines anywhere: the dance's only words are its title phrase and the scene's sound effects.
const SLATES = {
  swing: { at: [S(0.03), S(0.15)], label: 'Scene one', text: 'Spider-Man', skip: true },
  dive: { at: [D(0.265), D(0.355)], edge: 0.008 * UNIT, anchor: D(0.075), label: 'Scene two', text: 'Iron Man' }, // from the rim dive to 'Suit up' (on a phone both sit under the screen): Spider-Man owns the pad landing; a pick from the box office still lands on the pad wide
  landing: { at: [L(0.16), L(0.5)], label: 'Scene three', text: 'Thor' },
  kong: { at: [K(0.14), K(0.34)], label: 'Scene four', text: 'Godzilla vs. Kong' },
  chase: { at: [C(0.12), C(0.32)], label: 'Scene five', text: 'The Dark Knight' },
  vault: { at: [V(0.12), V(0.32)], anchor: V(0.39), label: 'Scene six', text: 'Mission: Impossible' }, // a pick lands on the hold (p ~.45): him level on the wires, just above the tiles
  dance: { at: [X(0.1), X(0.3)], label: 'Scene seven', text: 'Deadpool & Wolverine' },
  bond: { at: [B(0.12), B(0.32)], label: 'Scene eight', text: 'James Bond' },
  trex: { at: [R(0.12), R(0.32)], label: 'Scene nine', text: 'Jurassic Park' },
  final: { at: [F(0.14), F(0.42)], label: 'Scene ten', text: 'The 2022 final' }, // one name everywhere: slate, list, board
}
const EDGE = 0.015 * UNIT
const BEATS = [
  { at: [0.006 * UNIT, 0.05 * UNIT], edge: [0.004 * UNIT, 0.012 * UNIT], kind: 'title' }, // over the new reel in the dark hall; it leaves as the first scene comes up on the screen
  ...LEVELS.map(l => ({ kind: 'slate', ...SLATES[l.name] })),
  { at: [D(0.355), D(0.75)], edge: 0.006 * UNIT, kind: 'prompt', text: 'Suit up' }, // with the first plates, gone at the visor,
  { at: [0.006 * UNIT, BACK], kind: 'player' }, // bottom right, by the seats, from the title to the chapter's close
  { at: [F(0.55), F(0.88)], kind: 'caption', label: '18 December 2022', text: 'Argentina. World champions.' },
].map(b => ({ edge: EDGE, ...b }))
/*
 * Scene anchors (the box office jumps with goToId('scene-<world>')): an empty marker per world, placed so
 * that scrolling it to the top of the viewport puts the chapter's P where that world is clear of its
 * transition and its slate has just come fully in. Five's progress runs 'top bottom' -> 'bottom bottom',
 * so a marker at y within the section is at P = (y + 100svh) / SVH svh.
 */
const ANCHORS = LEVELS.map(l => {
  const P = Math.max(chapterP(l.name, CLEAR[l.name][0]), SLATES[l.name].anchor ?? SLATES[l.name].at[0]) + EDGE + 2 / SVH
  return { id: `scene-${l.name}`, label: `${SLATES[l.name].label}: ${SLATES[l.name].text}`, top: `calc(${(P * SVH).toFixed(2)}svh - 100svh)` }
})

/*
 * The box office: the movies section's last stop, after the final and before the contact page. The chapter's P
 * stays 1 over a stretch of scroll of its own (#five-boxoffice, progress 'fiveBox'), so the frame holds: the final
 * on the screen, the house lights a little up, and under the screen a board of the ten scenes. Picking one
 * prepares its world (Book.jsx warmed), jumps to its anchor and plays it (lib/autoplay.js).
 */
store.fiveBox ??= 0 // an unset key gives Beats NaN, which would leave the board focusable
const BOX = [{ at: [0.04, 0.97], edge: 0.03 }]
function BoxOffice({ bind }) {
  const [picked, setPicked] = useState(null)
  const pick = async name => {
    if (picked) return
    setPicked(name)
    await warmed([name])
    setPicked(null)
    if (!(store.fiveBox > BOX[0].at[0] && store.fiveBox < BOX[0].at[1])) return // the reader scrolled on meanwhile
    goToId(`scene-${name}`, 'instant')
    reducedMotion() || requestAnimationFrame(() => autoplay.play([name])) // reduced motion: the jump alone; the page never scrolls itself
  }
  return (
    <section
      ref={bind}
      aria-labelledby="five-box-title"
      className="five-box tone-night grain-night pointer-events-auto text-white opacity-0"
      // A short frame: the board scrolls inside itself (five.css), so the wheel is its own there, not the smooth scroll's (lib/scroll.js).
      onPointerEnter={e => e.currentTarget.toggleAttribute('data-lenis-prevent', e.currentTarget.scrollHeight > e.currentTarget.clientHeight)}
    >
      <div className="flex min-h-9 flex-wrap items-center gap-x-4">
        <h3 id="five-box-title" className="kicker text-[#ffd9a0]">Box office</h3>
        <p className="font-serif text-[1.02rem] text-white/85">Watch a scene again.</p>
        <a href="#epilogue" className="kicker ml-auto hidden min-h-11 items-center text-white/85 underline-offset-4 hover:underline md:inline-flex">Contact ↓</a>
      </div>
      <ol>
        {LEVELS.map((l, i) => (
          <li key={l.name}>
            {/* Nothing warms on hover or focus: a pointer crossing the board pinned all ten worlds (768 MB). A pick waits for its own (the bar below). */}
            <button type="button" className="dither-hover" aria-disabled={!!picked && picked !== l.name} onClick={() => pick(l.name)}>
              <span className="kicker text-[#8fc8ff]">{String(i + 1).padStart(2, '0')}</span>
              <span className="five-box-name font-display">{SLATES[l.name].text}</span>
              <span className="five-box-play" aria-hidden="true">▶</span>
              {picked === l.name && <span className="dither-load five-box-load" aria-hidden="true" />}
            </button>
          </li>
        ))}
      </ol>
      <p className="sr-only" aria-live="polite">{picked ? `Loading ${SLATES[picked].text}…` : ''}</p>
    </section>
  )
}

/**
 * The scene player, bottom right through the chapter: "Play all" runs the ten scenes in a row, "Scenes" lists
 * them to play one; while one plays, Stop and its name (lib/autoplay.js: real time, with the music; any scroll,
 * touch or key of the reader's takes over). In the dance it carries the song's credit.
 */
const PILL = 'kicker gloss tone-night inline-flex min-h-11 items-center gap-3 px-5' // index.css "Chrome"
function ScenePlayer() {
  const [now, setNow] = useState(autoplay.playing)
  const [open, setOpen] = useState(false)
  const [level, setLevel] = useState(null)
  useEffect(() => autoplay.subscribe(setNow), [])
  useEffect(() => () => autoplay.stop(), [])
  useEffect(() => {
    const fn = (key, P) => key === 'five' && setLevel(P > LEVELS[0].walk[0] && P < BACK ? levelAt(P).level : null)
    store.listeners.add(fn)
    return () => store.listeners.delete(fn)
  }, [])
  const play = names => {
    setOpen(false)
    autoplay.play(names)
  }
  // Opened, the list takes focus (it sits before its button in the tab order).
  useEffect(() => {
    open && document.querySelector('#five-scenes button')?.focus()
  }, [open])
  // A scene picked from the list: the list is gone and focus with it, so Stop takes it (Play all keeps it there by itself).
  useEffect(() => {
    now && document.activeElement === document.body && document.querySelector('[data-autoplay] button')?.focus({ preventScroll: true })
  }, [now])
  // Escape closes the list and hands focus back to its button.
  const onKey = e => {
    if (e.key !== 'Escape' || !open) return
    setOpen(false)
    e.currentTarget.querySelector('[aria-controls="five-scenes"]')?.focus()
  }
  return (
    <div data-autoplay onKeyDown={onKey} className="tone-night grid justify-items-end gap-2">
      {open && !now && (
        <ul id="five-scenes" aria-label="Scenes" className="panel-night grain-night grid gap-1 p-2">
          {LEVELS.map(l => (
            <li key={l.name}>
              <button type="button" onClick={() => play([l.name])} className="dither-hover flex min-h-11 w-full items-baseline gap-3 rounded-[5px] px-3 text-left text-white hover:text-[#ffd9a0]">
                <span className="kicker text-[#8fc8ff]">{SLATES[l.name].label}</span>
                <span className="font-display text-[1.05rem]">{SLATES[l.name].text}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {now ? (
          <>
            <p className="kicker readout inline-flex min-h-11 items-center px-4" aria-live="polite">
              Now playing: {SLATES[now].text}
            </p>
            <button type="button" onClick={() => autoplay.stop()} className={PILL}>
              <span aria-hidden="true">■</span>Stop
            </button>
          </>
        ) : (
          <>
            <button type="button" aria-expanded={open} aria-controls="five-scenes" onClick={() => setOpen(o => !o)} className={PILL}>
              Scenes
            </button>
            <button type="button" onClick={() => play(ALL)} className={PILL}>
              <span aria-hidden="true">▶</span>Play all
            </button>
          </>
        )}
      </div>
      {level === 'dance' && (
        <p className="max-w-[34ch] rounded-sm bg-[rgb(6_10_20/0.7)] px-3 py-1.5 text-right text-[0.8rem] leading-snug text-white/85">
          Music: “Bye Bye Bye”, *NSYNC (2000). A fan tribute; the song belongs to its owners.
        </p>
      )}
    </div>
  )
}

export default function ChapterFive() {
  const ref = useRef(null)
  useProgress(ref, 'five', { start: 'top bottom', end: 'bottom bottom' })
  useRunningHead(ref, HEAD, { start: 'top bottom', end: 'bottom bottom' })
  const beats = useMemo(() => BEATS, [])
  const bind = useBeats('five', beats)
  const box = useRef(null)
  useProgress(box, 'fiveBox', { start: 'top bottom', end: 'bottom bottom' })
  useRunningHead(box, HEAD, { start: 'top bottom', end: 'bottom bottom' })
  const bindBox = useBeats('fiveBox', BOX)

  return (
    <>
    <section ref={ref} id="five" aria-labelledby="five-title" className="relative" style={{ height: `${SVH}svh` }}>
      {ANCHORS.map(a => <div key={a.id} id={a.id} role="group" aria-label={a.label} tabIndex={-1} className="pointer-events-none absolute left-0 h-px w-px" style={{ top: a.top }} />)}
      {/* The box office Jump's anchor: at the top of the viewport it puts 'fiveBox' at its middle (35 of #five-boxoffice's 130svh). */}
      <div id="five-box-at" aria-hidden="true" className="pointer-events-none absolute left-0 h-px w-px" style={{ bottom: '35svh' }} />
      {/* Tab reaches the chapter (its words are inert until it is on screen); the next Tab is the scene player, whose list has all ten. */}
      <Jump to={{ chapter: 'five' }}>Movies · scene player</Jump>
      <div className="sticky top-0 h-svh">
        {/* Fixed, so the title is whole and in frame over the hall, before this sticky sticks (its ~0.09). */}
        <div className="pointer-events-none fixed inset-0 z-[1] grid px-6 pb-[max(12svh,72px)] md:px-[6vw]">
          <div ref={bind(0)} className="five-title self-end opacity-0">
            <p className="five-kicker poster text-[#8fc8ff]" style={{ '--s': 2.6 }}>Chapter Five</p>
            <Assemble as="h2" id="five-title" parts={TITLE} className="mt-4 block font-display text-[clamp(3.6rem,9vw,8.5rem)] leading-[0.86] tracking-[-0.02em] [text-shadow:0_4px_50px_rgb(5_10_30/0.8)]" />
            <p className="five-fan mt-5 max-w-[30ch] font-serif text-[clamp(1.1rem,1.7vw,1.4rem)] leading-snug text-white/90">I'm a film fan. These are the scenes I'd jump into.</p>
          </div>
        </div>
        {/* Before the screen's words in the tab order: the player, then the slate's link, then the box office. */}
        <div className="pointer-events-none absolute inset-0 grid px-6 pt-[13svh] pb-[12svh] md:px-[6vw]">
          {beats.map((b, k) =>
            b.kind === 'player' ? (
              <div key={k} ref={bind(k)} className="pointer-events-auto col-start-1 row-start-1 self-end justify-self-end opacity-0">
                <ScenePlayer />
              </div>
            ) : null,
          )}
        </div>
        {/* The screen's own rectangle in the frame (the stage writes --sx/--sy/--sw/--sh): fixed like the canvas, so
            the words stay on the screen while this sticky is still rising. */}
        <div id="five-screen" className="five-screen pointer-events-none fixed z-[1]">
          {beats.map((b, k) =>
            b.kind === 'prompt' ? (
              // The film's heads-up line, on a surtitle under the screen; the words' glow pulses, the letters hold.
              <p key={k} ref={bind(k)} className="five-sub kicker bg-[rgb(6_10_20/0.82)] px-5 py-2.5 text-[clamp(0.9rem,1.3vw,1.1rem)] leading-[1.6] tracking-[0.42em] text-white opacity-0 [text-shadow:0_0_18px_#6fb8ff]">
                <span className="five-pulse">{b.text}</span>
              </p>
            ) : b.kind === 'caption' ? (
              // The film's closing caption, on a surtitle under the screen: the date over the line.
              <div key={k} ref={bind(k)} className="five-sub five-caption bg-[rgb(6_10_20/0.82)] px-6 py-3 text-center text-white opacity-0">
                <p className="kicker text-[#ffd9a0]">{b.label}</p>
                <p className="mt-1.5 font-display leading-[1.05]">{b.text}</p>
              </div>
            ) : b.kind === 'slate' ? (
              // A lit sign under the screen, at its left edge: the scene's number and its film.
              <div key={k} ref={bind(k)} className={`five-slate ${b.skip ? 'pointer-events-auto' : ''} text-white opacity-0`}>
                <p className="kicker text-[#8fc8ff]">{b.label}</p>
                <p className="font-display leading-[1.05]">{b.text}</p>
                {b.skip && <a href="#epilogue" className="kicker inline-flex min-h-11 items-center text-white/85 underline-offset-4 hover:underline">Skip to contact ↓</a>}
              </div>
            ) : null,
          )}
          {/* Tab reaches the board (inert until its stretch of scroll): after the player and the slates, since it lands at the chapter's end. */}
          <Jump to={{ id: 'five-box-at', worlds: ['final'] }}>Movies · box office</Jump>
          <BoxOffice bind={bindBox(0)} />
        </div>
      </div>
    </section>
    {/* The box office's own stretch of scroll: the frame holds on the chapter's last picture while the board is up. */}
    <div ref={box} id="five-boxoffice" aria-hidden="true" style={{ height: '130svh' }} />
    </>
  )
}
