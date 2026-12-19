// Écrit sur la sortie standard les mentions des logiciels tiers inclus dans
// les programmes de RGtool (licences MIT, BSD, ISC : leur texte et leur
// mention de copyright doivent accompagner la distribution).
// Usage : node web/mentions-tierces.mjs "$(go env GOROOT)"
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const web = dirname(fileURLToPath(import.meta.url))
const verrou = JSON.parse(readFileSync(join(web, 'node_modules', '.package-lock.json'), 'utf8'))
// Licence de Go : à la racine de GOROOT, ou un dossier au-dessus (Homebrew)
const goroot = process.argv[2] || ''
const goLicence = [join(goroot, 'LICENSE'), join(goroot, '..', 'LICENSE')].find((f) => goroot && existsSync(f))

// Paquets livrés avec l'interface (hors outils de développement), un par nom
const paquets = new Map()
for (const [chemin, p] of Object.entries(verrou.packages || {})) {
  if (!chemin || p.dev) continue
  const nom = chemin.replace(/^.*node_modules\//, '')
  if (!paquets.has(nom)) paquets.set(nom, { nom, version: p.version, licence: p.license, dossier: join(web, chemin) })
}

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`

// Texte de la licence du paquet ; à défaut de fichier (paquet MIT livré sans
// LICENSE), texte MIT standard avec l'auteur indiqué dans package.json.
function texteLicence(p) {
  if (!existsSync(p.dossier)) return ''
  const f = readdirSync(p.dossier).find((n) => /^(licen[cs]e|copying)(\.|$)/i.test(n))
  if (f) return readFileSync(join(p.dossier, f), 'utf8').trim()
  if (p.licence !== 'MIT') return ''
  const a = JSON.parse(readFileSync(join(p.dossier, 'package.json'), 'utf8')).author
  const auteur = typeof a === 'string' ? a : a?.name
  return `MIT License\n\nCopyright (c) ${auteur || 'the ' + p.nom + ' authors'}\n\n${MIT}`
}

const trait = '='.repeat(72)
const sortie = [
  'RGtool — logiciels tiers inclus',
  '',
  'RGtool est distribué sous licence GNU GPL v3 (fichier LICENSE.txt).',
  'Il inclut les logiciels libres suivants, chacun sous sa propre licence,',
  'reproduite ci-dessous avec sa mention de copyright.',
  '',
]
const tries = [...paquets.values()].sort((a, b) => a.nom.localeCompare(b.nom))
for (const p of tries) sortie.push(`- ${p.nom} ${p.version} (${p.licence || 'licence non indiquée'})`)
sortie.push('- Go, bibliothèque standard et environnement d\'exécution (BSD-3-Clause)', '')

for (const p of tries) {
  const t = texteLicence(p)
  sortie.push(trait, `${p.nom} ${p.version} — ${p.licence || ''}`, trait, t || `Licence ${p.licence} (texte non fourni par le paquet).`, '')
}
if (goLicence) {
  sortie.push(trait, 'Go — BSD-3-Clause', trait, readFileSync(goLicence, 'utf8').trim(), '')
} else {
  console.error('mentions-tierces : licence de Go introuvable')
  process.exit(1)
}
process.stdout.write(sortie.join('\n') + '\n')
