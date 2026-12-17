import { useRef } from 'react'
import { useBeats } from '../lib/Beats'
import { useProgress, useRunningHead } from '../lib/chapters'

/*
 * Prologue: the projection booth. The camera leaves the projector, flies out through the window down
 * the beam, turns back over the seats, then rises into the lamp until it floods the frame and breaks
 * into the paper of Chapter One (stage/Takeover.jsx). Camera timing lives in cinema/timeline.js.
 *
 * It opens in the dark the landing (landing/Landing.jsx) fades to. Two plain lines ride over the flight.
 */
const BEATS = [
  { at: [0.13, 0.4], text: 'From Prayagraj to New York, by way of Buffalo.' }, // facts only (collage.js home, JOURNEY); Tejas's own lines replace these
  { at: [0.48, 0.76], text: 'First, a bit about me.' },
]

export default function Prologue() {
  const ref = useRef(null)
  useProgress(ref, 'prologue')
  useRunningHead(ref, 'Intro', { end: 'bottom 143%' }) // = Chapter One's top at 75% (--one-overlap 68svh): its paper has the screen
  const bind = useBeats('prologue', BEATS)
  const phone = matchMedia('(max-width: 760px)').matches // read once: the camera is progress-driven, so only the length changes

  return (
    <section ref={ref} id="prologue" aria-label="Intro" className="relative" style={{ height: phone ? '320svh' : '380svh' }}>
      <div className="sticky top-0 h-svh">
        <div className="pointer-events-none absolute inset-0 grid px-6 md:px-[6vw]">
          {BEATS.map((b, i) => (
            <div key={i} ref={bind(i)} className="col-start-1 row-start-1 flex w-full opacity-0">
              <p className="max-w-[20ch] self-end [text-wrap:balance] pb-[14svh] font-display text-[clamp(1.8rem,3.3vw,3.1rem)] leading-[1.06] tracking-[-0.015em] [text-shadow:0_4px_50px_rgb(3_5_11/0.95)]">
                {b.text}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
