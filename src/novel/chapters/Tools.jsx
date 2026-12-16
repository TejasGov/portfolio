import { LAB, MORE_PROJECTS, PROJECTS } from '../content'
import { goTo, goToId } from '../Book'
import { turnPage } from '../scroll/PageTurn'
import github from '../github.json'

/*
 * Tools: each tool with the projects it was used in, then my most recently pushed public repos.
 * Nothing is typed twice: the tools come from the projects' own lists (content.js: a project's tech, a sheet's
 * bill, a lab entry's stack), and the repos from github.json (scripts/github-activity.mjs writes it from GitHub's
 * public API; the date shown is the day it was fetched).
 */
const SPELL = { NextJS: 'Next.js' } // one spelling per tool across the data
const list = s => s.split(/, | · /).map(t => SPELL[t] ?? t)
// Instant: a smooth scroll back up would sweep through the lobby and the hall.
const USES = [
  ...PROJECTS.map(p => ({ title: p.title, tools: list(p.tech), go: () => turnPage('Projects', () => goTo({ chapter: 'two', project: p.id }, 'instant')) })),
  ...MORE_PROJECTS.map(p => ({ title: p.title, tools: list(p.bill), go: () => turnPage('More projects', () => goToId(`also-${p.id}`, 'instant')) })),
  ...LAB.map(p => ({ title: p.title, tools: list(p.stack), go: () => turnPage('Lab', () => goToId(`lab-${p.id}`, 'instant')) })),
]
const TOOLS = [...new Set(USES.flatMap(u => u.tools))]
  .map(name => ({ name, uses: USES.filter(u => u.tools.includes(name)) }))
  .sort((a, b) => b.uses.length - a.uses.length)
const OFTEN = TOOLS.filter(t => t.uses.length > 1)
// The rest, by project: what only that project used.
const ONCE = USES.map(u => ({ ...u, tools: u.tools.filter(t => !OFTEN.some(o => o.name === t)) })).filter(u => u.tools.length)
console.assert(USES.every(u => u.tools.length) && !TOOLS.some(t => t.name in SPELL), 'tools: every project lists its tools, each under one spelling')

const day = iso => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const LINK = 'inline-flex min-h-11 items-center text-left underline decoration-ink/30 underline-offset-4 hover:decoration-ink'
const ROW = 'dots-top grid gap-x-6 py-2 md:grid-cols-[11rem_6.5rem_minmax(0,1fr)] md:items-baseline'

export default function Tools() {
  return (
    <section id="tools" aria-labelledby="tools-title" className="tone-paper mt-24 scroll-mt-[7.5rem] md:mt-32">
      <p className="kicker text-stamp">Stack · from the projects above</p>
      <h2 id="tools-title" className="display-title mt-3 block text-[clamp(1.9rem,3.6vw,3.2rem)] leading-[0.95] text-ink"><span>My</span> <span className="title-heavy">tools</span></h2>
      <p className="mt-4 max-w-[60ch] font-serif text-lg text-ink/80">What I used, and where. Each name goes to its project.</p>
      <ul className="mt-8">
        {OFTEN.map(t => (
          <li key={t.name} className={ROW}>
            <h3 className="font-display text-[1.25rem] leading-tight text-ink">{t.name}</h3>
            <p className="kicker text-[11px]! text-ink/70">{t.uses.length} projects</p>
            <ul className="flex flex-wrap gap-x-4 font-serif text-[1.02rem] text-ink">
              {t.uses.map(u => (
                <li key={u.title}><button type="button" onClick={u.go} className={LINK}>{u.title}</button></li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <h3 className="kicker mt-10 text-ink/70">Used in one project</h3>
      <ul className="mt-3">
        {ONCE.map(u => (
          <li key={u.title} className={ROW}>
            <button type="button" onClick={u.go} className={`${LINK} font-serif text-[1.02rem] text-ink md:col-span-2`}>{u.title}</button>
            <p className="pb-2 font-mono text-[12.5px] leading-[1.7] tracking-[0.04em] text-ink/75 md:pb-0">{u.tools.join(' · ')}</p>
          </li>
        ))}
      </ul>

      <div id="github" className="mt-16 scroll-mt-[7.5rem] md:mt-20">
        <p className="kicker text-stamp">GitHub · public repos</p>
        <h3 className="mt-2 font-display text-[1.6rem] leading-tight text-ink md:text-[1.9rem]">Recently pushed</h3>
        <p className="mt-2 max-w-[60ch] font-serif text-[1.02rem] text-ink/80">
          {github.publicRepos} public repos. These are the {github.repos.length} I pushed to last, as of {day(github.fetched)}.
        </p>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {github.repos.map(r => (
            <li key={r.name} className="flex">
              <a href={r.url} target="_blank" rel="noreferrer" className="gloss flex min-h-[5.5rem] w-full flex-col gap-1 px-4 py-3">
                <span className="font-display text-[1.1rem] leading-tight">{r.name} ↗</span>
                <span className="kicker text-[11px]! opacity-75">{[r.language, `pushed ${day(r.pushed)}`].filter(Boolean).join(' · ')}</span>
                {r.about && <span className="mt-1 font-serif text-[0.95rem] leading-snug opacity-85">{r.about}</span>}
              </a>
            </li>
          ))}
        </ul>
        <a href={github.profile} target="_blank" rel="noreferrer" className={`${LINK} kicker mt-3 text-ink`}>All of them on GitHub ↗</a>
      </div>
    </section>
  )
}
