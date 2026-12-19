import { useEffect, useRef } from 'react'
import { openContents } from '../Book'
import { usePaper, useRunningHead } from '../lib/chapters'
import { holdAt, ScrollTrigger } from '../lib/scroll'
import Work from '../../../work-timelines/timeline'
import './work.css'

export default function WorkChapter() {
  const stop = useRef(null)
  usePaper(stop)
  useRunningHead(stop, 'Work', { start: 'top 12%', end: 'bottom 55%' })
  useEffect(() => {
    const el = stop.current
    const work = el.nextElementSibling
    // Only the central stop is interactive. The two transparent ends of
    // the sticky shot must never capture the portals or the next chapter.
    const sync = self => { work.inert = !self.isActive }
    const trigger = ScrollTrigger.create({
      trigger: el, start: 'top 12%', end: 'bottom 55%', onToggle: sync, onRefresh: sync,
    })
    sync(trigger)
    return () => trigger.kill()
  }, [])
  return (
    <section id="three" className="work-passage" aria-labelledby="work-title">
      <div className="work-stop" ref={stop} aria-hidden="true" />
      <Work chapter={{ stop, holdAt, openContents }} />
    </section>
  )
}
