// Writes src/novel/github.json: my most recently pushed public repos, from GitHub's public REST API (no token).
// Run by hand when the list should be refreshed:  node scripts/github-activity.mjs
import { writeFileSync } from 'node:fs'

const USER = 'TejasGov'
const SHOW = 6
const SKIP = [USER] // the profile README's own repo
const get = async path => {
  const r = await fetch(`https://api.github.com/${path}`, { headers: { 'User-Agent': 'portfolio-build', Accept: 'application/vnd.github+json' } })
  if (!r.ok) throw new Error(`${path}: ${r.status}`)
  return r.json()
}
const [user, repos] = await Promise.all([get(`users/${USER}`), get(`users/${USER}/repos?per_page=100&sort=pushed`)])
const mine = repos.filter(r => !r.fork && !r.archived && !SKIP.includes(r.name))
if (!mine.length) throw new Error('no repos returned') // never overwrite the file with an empty list
const out = {
  fetched: new Date().toISOString().slice(0, 10),
  profile: user.html_url,
  publicRepos: user.public_repos,
  repos: mine.slice(0, SHOW).map(r => ({ name: r.name, url: r.html_url, language: r.language, pushed: r.pushed_at.slice(0, 10), about: r.description })),
}
writeFileSync(new URL('../src/novel/github.json', import.meta.url), JSON.stringify(out, null, 2) + '\n')
console.log(`${out.repos.length} repos, fetched ${out.fetched}`)
