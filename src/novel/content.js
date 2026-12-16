import { projectsData } from '@/data/projectsData'
import { workData } from '@/data/workData'

const project = id => projectsData.find(p => p.id === id)
const role = org => workData.find(w => w.org === org)
const real = url => (url && url !== '#' ? url : null)

/** The project index, with a pixel accent and vertical crop position for each preview. */
export const PROJECTS = [
  { id: 'smash-cricket', tone: '#e8754d', focus: 51,
    line: 'Play hand cricket against the computer. Your webcam reads the number of fingers you hold up and turns it into a shot.' },
  { id: 'cognifight', title: 'CogniFlow', tone: '#a885e9', focus: 56,
    line: 'An attention assistant for people with ADHD. It looks for changes in focus to predict when someone might leave a task unfinished.' },
  { id: 'revere', tone: '#f38a91', focus: 40,
    line: 'Smart glasses for people with Alzheimer’s. A quiet audio cue reminds the wearer who they’re talking to and how they know them.' },
  { id: 'yudhveer', tone: '#e89446', focus: 52,
    line: 'A five-chapter action game in your browser. Explore hand-built worlds, learn to time each deflection and take on the bosses.' },
  { id: 'commit-city', tone: '#28b59b', focus: 47,
    line: 'A year of GitHub activity becomes a city you can explore. Each day is a building. The more you commit, the taller it grows.' },
].map(p => {
  const d = project(p.id)
  return {
    ...p,
    title: p.title ?? d.title.replace(/ – .*/, ''),
    category: d.category,
    image: '/projects/' + p.id + '.webp',
    shortCategory: d.shortCategory,
    tech: d.tech ?? d.stack?.join?.(', ') ?? '',
    link: real(d.link),
    linkLabel: d.linkLabel ?? 'Open',
    github: real(d.github),
  }
})

/** More projects, after the five: one sheet each. `bill` is the line of key tech at its foot. */
export const MORE_PROJECTS = [
  { id: 'echoscribe', line: 'An ambient clinical scribe: a doctor and patient talk, and a structured SOAP note writes itself.', bill: 'FastAPI · React · Whisper · PyAnnote · FHIR R4' },
  { id: 'whattowatch-tonight', title: 'WhatToWatch Tonight', tag: 'One film. Everyone agrees.', line: 'Movie night for a group: everyone ranks, a Borda count combines the votes, one film wins.', bill: 'React · TypeScript · Vite · Tailwind · OMDb' },
  { id: 'backpack-brain', tag: 'Snap the notice. Know what to do.', line: 'School flyers, bills and invites, turned into clear action cards for busy families.', bill: 'React · TypeScript · Tailwind · Supabase' },
  { id: 'gotta-get-rich', line: 'A retro pixel-art life sim: pick a career, buy property, play the stock market.', bill: 'Next.js · TypeScript · Tailwind · shadcn/ui' },
].map(p => {
  const d = project(p.id)
  return { ...p, title: p.title ?? d.title, category: d.category, shortCategory: d.shortCategory, link: real(d.link), github: real(d.github) }
})

/**
 * Chapter Two's lab list: the machine-learning repos (private, so no code link). `does` is from the repo
 * description, `how` from its README, and `result` (when present) is the README's own words.
 */
export const LAB = [
  { id: 'gpt-from-scratch', does: 'A GPT-style transformer written from scratch in PyTorch and trained on TinyStories.', how: ['BPE tokenizer', 'Attention, implemented by hand', 'Sampling', 'Attention visualiser'] },
  { id: 'llm-router', does: 'Learned routing between cheap and expensive LLMs (Qwen2.5 0.5B–7B), plus intent routing with out-of-scope rejection.', how: ['Matrix factorization router', 'TF-IDF + logistic regression', 'Accuracy-vs-cost curves', 'Out-of-scope rejection'], result: 'Intent routing (CLINC150, semantic router): 0.884 overall accuracy, 0.834 out-of-scope recall' },
  { id: 'agent-harness', does: 'An agent harness from scratch: tool calling, permissions, budgets, tracing and replay.', how: ['Tool calling and permissions', 'Tracing and replay', 'Five workflow patterns', 'Deterministic eval suite'], result: 'ToolBench-Lite pass@1 (48 multi-step tasks, T = 0): 25% → 48% → 60% → 69% from 0.5B to 7B.' },
  { id: 'movie-recommender', does: 'Five movie recommenders on MovieLens, from a popularity baseline to learned embeddings.', how: ['Item-KNN', 'Matrix factorisation, BPR and EASE', 'Ranking metrics', 'Leakage check'], result: 'EASE wins: NDCG@10 0.126 and a 50.6% hit rate, against 0.077 and 32.4% for the popularity baseline.' },
  { id: 'spam-detector', does: 'An SMS spam detector with honest evaluation, error analysis and a Streamlit demo.', how: ['TF-IDF word and character n-grams', 'Logistic regression', 'Threshold tuning', 'Error analysis'], result: 'Test F1 (spam) 0.977: catches 125 of 128 spam, with 3 false alarms out of 904 ham' },
].map(p => {
  const d = project(p.id)
  return { ...p, title: d.title, stack: d.tech.replace(/, /g, ' · ') }
})

/** Every role, newest first, for Chapter Three's index. */
export const ALL_ROLES = workData.map(w => ({ org: w.org, role: w.role, team: w.team, period: w.period, year: w.year, place: w.location, type: w.type, impact: w.impact, bullets: w.bullets, current: w.current, future: w.future }))

/** A shorter list of headline roles. */
export const ROLES = ['Daiwa Capital Markets America', 'COA', 'UB College of Arts & Sciences', 'MedTourEasy', 'Sunflower Association'].map(org => {
  const w = role(org)
  return { org: w.org, role: w.role, period: w.period, place: w.location, impact: w.impact }
})

export const RESUME = '/Tejas_Govind_Resume.pdf' // public/

export const ALSO_SHOWING = MORE_PROJECTS // the labs (src/labs) still import the old name

/** The two résumé projects that are not among the five. */
export const ALSO_BUILT = [
  { title: 'Afim', href: 'https://github.com/TejasGov/Afim' },
  { title: 'Shadow Cohort', href: 'https://github.com/atshalahmedkhan/Hackathon_UD' },
]

export const CONTACT = {
  email: 'tejasgov2005@gmail.com',
  // Résumé first: every contact row (Contents, epilogue, colophon) maps this list.
  links: [
    { label: 'Résumé', href: RESUME },
    { label: 'GitHub', href: 'https://github.com/TejasGov' },
    { label: 'LinkedIn', href: 'https://www.linkedin.com/in/tejas-govind-29520a2b2/' },
    { label: 'Instagram', href: 'https://www.instagram.com/tejasgovind_' },
    { label: 'X', href: 'https://x.com/TejasGovin17982' },
  ],
}

/*
 * Chapter Three's stops, oldest first, with the roles that belong to each place and time (the Contents index
 * lists them; Chapter Three shows four places).
 */
// film: the filmed place (film/journey.js PLACES) each stop belongs to.
const STOPS = [
  { id: 'prayagraj', when: '2022', place: 'Prayagraj', film: 0, orgs: ['Sunflower Association'] },
  { id: 'campus', when: '2024', place: 'Buffalo', film: 1, orgs: ['Clean Campus', 'UB Campus Dining & Shops'] },
  { id: 'gym', when: '2025', place: 'UB Athletics', film: 1, orgs: ['UB Athletics'] },
  { id: 'library', when: '2025', place: 'Libraries & labs', film: 1, orgs: ['UB Libraries', 'UB College of Arts & Sciences'] },
  { id: 'garage', when: '2025–26', place: 'Remote & Buffalo', film: 2, orgs: ['MedTourEasy', 'COA', 'University at Buffalo', 'Society of Computing at UB'] },
  { id: 'nyc', when: '2026', place: 'New York', film: 3, orgs: ['Daiwa Capital Markets America'] },
]
export const JOURNEY = STOPS.map(s => ({ ...s, roles: ALL_ROLES.filter(r => s.orgs.includes(r.org)).reverse() }))
