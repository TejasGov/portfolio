// Builds public/my-setup/index.html from setup.figure.html.
//   node src/novel/tech/build.mjs
// 1. puts TECH_DATA (src/data/techData.js: the one list of equipment) into the figure,
// 2. runs the colorfigures skill's build.py, which inlines its engine (core.js) and adds zoom and the phone layout.
// The skill lives outside the repo: ~/.claude/skills/colorfigures, or set COLORFIGURES to its folder.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TECH_DATA } from '../../data/techData.js'

const here = dirname(fileURLToPath(import.meta.url))
const skill = process.env.COLORFIGURES || join(homedir(), '.claude', 'skills', 'colorfigures')
const data = TECH_DATA.map(({ id, name, description, link }) => ({ id, name, description, link }))
const src = readFileSync(join(here, 'setup.figure.html'), 'utf8')
if (!src.includes('/*TECH_DATA*/[]')) throw new Error('setup.figure.html has no /*TECH_DATA*/[] placeholder')
const tmp = join(mkdtempSync(join(tmpdir(), 'my-setup-')), 'figure.html')
writeFileSync(tmp, src.replace('/*TECH_DATA*/[]', JSON.stringify(data).replace(/</g, '\\u003c')))
const out = join(here, '..', '..', '..', 'public', 'my-setup', 'index.html')
execFileSync(process.platform === 'win32' ? 'python' : 'python3', [join(skill, 'scripts', 'build.py'), tmp, out], { stdio: 'inherit' })
