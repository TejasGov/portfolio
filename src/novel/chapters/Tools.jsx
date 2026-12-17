import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, BrainCircuit, LineChart, Flame, Layers, Network } from 'lucide-react'
import { technologies } from '@/data/technologies'
import { ScrollTrigger } from '../lib/scroll'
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
const symbols = { Streamlit: LineChart, PyTorch: Flame, 'scikit-learn': Network, 'Qwen2.5': BrainCircuit }

function ToolIcon({ name }) {
  const icon = technologies[name === 'Tailwind' ? 'Tailwind CSS' : name]
  const Symbol = symbols[name] ?? Layers
  return icon ? <img src={icon.src} alt="" width="20" height="20" loading="lazy" /> : <Symbol size={20} strokeWidth={1.65} aria-hidden />
}

export default function Tools() {
  const [tool, setTool] = useState(OFTEN[0])
  const previousTool = useRef(tool)
  // A long list can move the WebGL chapters below it, especially on phones.
  useLayoutEffect(() => {
    if (previousTool.current === tool) return
    previousTool.current = tool
    const frame = requestAnimationFrame(() => ScrollTrigger.refresh())
    return () => cancelAnimationFrame(frame)
  }, [tool])
  return (
    <section id="tools" aria-labelledby="tools-title" className="mt-24 scroll-mt-[7.5rem] md:mt-32">
      <div className="collection-head">
        <h2 id="tools-title">My tools</h2>
        <p>Pick a tool to see where I used it.</p>
      </div>
      <div className="tool-browser">
        <div className="tool-options" role="group" aria-label="Filter projects by tool">
          {OFTEN.map(t => (
            <button key={t.name} type="button" aria-pressed={t === tool} aria-controls="tool-projects" onClick={() => setTool(t)}>
              <ToolIcon name={t.name} />
              {t.name}
            </button>
          ))}
        </div>
        <div id="tool-projects">
          <h3 aria-live="polite" aria-atomic="true">{tool.name} <span className="collection-number">{tool.uses.length} projects</span></h3>
          <ul>
            {tool.uses.map(u => (
              <li key={u.title}>
                <button type="button" onClick={u.go}>{u.title} <ArrowUpRight size={16} aria-hidden /></button>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <details className="tool-other" onToggle={() => ScrollTrigger.refresh()}>
        <summary>Tools used in one project</summary>
        <ul>
          {ONCE.map(u => (
            <li key={u.title}>
              <button type="button" onClick={u.go}>{u.title} ↗</button>
              <p>{u.tools.join(' · ')}</p>
            </li>
          ))}
        </ul>
      </details>
      <div id="github" className="mt-16 scroll-mt-[7.5rem] md:mt-24">
        <div className="collection-head">
          <h3>Recently pushed</h3>
          <a href={github.profile} target="_blank" rel="noreferrer">{github.publicRepos} public repositories on GitHub ↗</a>
        </div>
        <ul>
          {github.repos.map(r => (
            <li key={r.name}>
              <a href={r.url} target="_blank" rel="noreferrer">
                <span>{r.name} <ArrowUpRight size={18} aria-hidden /></span>
                <span className="collection-number">{[r.language, day(r.pushed)].filter(Boolean).join(' · ')}</span>
                {r.about && <span>{r.about}</span>}
              </a>
            </li>
          ))}
        </ul>
        <p className="collection-number">Updated {day(github.fetched)}</p>
      </div>
    </section>
  )
}
