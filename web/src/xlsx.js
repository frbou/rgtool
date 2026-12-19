// Classeur Excel (.xlsx) écrit sans bibliothèque : un zip non compressé de fichiers XML (Office Open XML).
// classeur([{ nom, lignes, colonnes, hauteurs, fusions, figer }]) → Uint8Array
//   lignes : tableau de lignes ; cellule = null | texte | nombre | { v, date, style }
//     v texte ou nombre ; date: 'AAAA-MM-JJ' (vraie date Excel, format JJ/MM/AAAA imposé)
//     style { gras, italique, taille, couleur '#rrggbb', fond '#rrggbb', aligne 'center'|'right', vertical 'top'|'center',
//             retour (retour à la ligne), bordure (fine, grise), rotation, format (format de nombre Excel, ex. '0.00') }
//   colonnes : largeurs (caractères) ; hauteurs : { indexLigne: points } ; fusions : ['A1:C1'] ; figer : { lignes, colonnes }

const enc = new TextEncoder()
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')

// A, B, … Z, AA, AB…
export function colonne(i) {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}
export const ref = (l, c) => colonne(c) + (l + 1)

// Date 'AAAA-MM-JJ' → numéro de série Excel (jours depuis le 30/12/1899)
export function serieDate(iso) {
  const [a, m, j] = iso.split('-').map(Number)
  return Math.round((Date.UTC(a, m - 1, j) - Date.UTC(1899, 11, 30)) / 86400000)
}

// Nom de feuille valide (31 caractères, sans : \ / ? * [ ]), unique
function nomsFeuilles(feuilles) {
  const vus = new Set()
  return feuilles.map((f, i) => {
    let base = String(f.nom || `Feuille ${i + 1}`).replace(/[:\\/?*[\]]/g, '-').slice(0, 31) || `Feuille ${i + 1}`
    let n = base
    for (let k = 2; vus.has(n.toLowerCase()); k++) n = base.slice(0, 27) + ' ' + k
    vus.add(n.toLowerCase())
    return n
  })
}

const argb = (c) => 'FF' + String(c).replace('#', '').toUpperCase().padStart(6, '0').slice(-6)

function feuilleXml(f, styleDe, chaine) {
  const lignes = f.lignes || []
  const out = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">']
  const fig = f.figer || {}
  if (fig.lignes || fig.colonnes) {
    const tl = ref(fig.lignes || 0, fig.colonnes || 0)
    out.push(`<sheetViews><sheetView workbookViewId="0"><pane${fig.colonnes ? ` xSplit="${fig.colonnes}"` : ''}${fig.lignes ? ` ySplit="${fig.lignes}"` : ''} topLeftCell="${tl}" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>`)
  }
  out.push('<sheetFormatPr defaultRowHeight="15"/>')
  if (f.colonnes?.length) out.push('<cols>' + f.colonnes.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>')
  out.push('<sheetData>')
  lignes.forEach((ligne, l) => {
    const h = f.hauteurs?.[l]
    const cells = []
    ;(ligne || []).forEach((c, k) => {
      if (c === null || c === undefined || c === '') return
      const o = typeof c === 'object' ? c : { v: c }
      const s = styleDe(o.style, !!o.date)
      const r = ref(l, k)
      const sa = s ? ` s="${s}"` : ''
      if (o.date) cells.push(`<c r="${r}"${sa}><v>${serieDate(o.date)}</v></c>`)
      else if (typeof o.v === 'number' && isFinite(o.v)) cells.push(`<c r="${r}"${sa}><v>${o.v}</v></c>`)
      else if (o.v === undefined || o.v === null || o.v === '') cells.push(`<c r="${r}"${sa}/>`)
      else cells.push(`<c r="${r}"${sa} t="s"><v>${chaine(String(o.v))}</v></c>`)
    })
    if (cells.length || h) out.push(`<row r="${l + 1}"${h ? ` ht="${h}" customHeight="1"` : ''}>${cells.join('')}</row>`)
  })
  out.push('</sheetData>')
  if (f.fusions?.length) out.push(`<mergeCells count="${f.fusions.length}">` + f.fusions.map((m) => `<mergeCell ref="${m}"/>`).join('') + '</mergeCells>')
  out.push('<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>')
  if (f.paysage) out.push('<pageSetup orientation="landscape" paperSize="9" fitToWidth="1" fitToHeight="0"/>')
  out.push('</worksheet>')
  return out.join('')
}

export function fichiersClasseur(feuilles) {
  // Styles partagés : polices, fonds, bordures, formats de cellule
  const polices = ['<font><sz val="11"/><name val="Calibri"/></font>']
  const fonds = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>']
  const bordures = ['<border><left/><right/><top/><bottom/><diagonal/></border>', '<border><left style="thin"><color rgb="FFC8CCD2"/></left><right style="thin"><color rgb="FFC8CCD2"/></right><top style="thin"><color rgb="FFC8CCD2"/></top><bottom style="thin"><color rgb="FFC8CCD2"/></bottom><diagonal/></border>']
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>']
  const formats = ['dd/mm/yyyy'] // 164, puis 165…
  const index = (liste, x) => {
    const i = liste.indexOf(x)
    return i >= 0 ? i : liste.push(x) - 1
  }
  const cache = new Map()
  const styleDe = (st, date) => {
    if (!st && !date) return 0
    const k = JSON.stringify([st || {}, date])
    if (cache.has(k)) return cache.get(k)
    st ||= {}
    const font = index(polices, `<font>${st.gras ? '<b/>' : ''}${st.italique ? '<i/>' : ''}<sz val="${st.taille || 11}"/>${st.couleur ? `<color rgb="${argb(st.couleur)}"/>` : ''}<name val="Calibri"/></font>`)
    const fill = st.fond ? index(fonds, `<fill><patternFill patternType="solid"><fgColor rgb="${argb(st.fond)}"/><bgColor indexed="64"/></patternFill></fill>`) : 0
    const border = st.bordure ? 1 : 0
    const al = st.aligne || st.vertical || st.retour || st.rotation
    const align = al ? `<alignment${st.aligne ? ` horizontal="${st.aligne}"` : ''} vertical="${st.vertical || 'center'}"${st.retour ? ' wrapText="1"' : ''}${st.rotation ? ` textRotation="${st.rotation}"` : ''}/>` : ''
    const fmt = date ? 164 : st.format ? 164 + index(formats, st.format) : 0
    const xf = `<xf numFmtId="${fmt}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0"${fmt ? ' applyNumberFormat="1"' : ''}${font ? ' applyFont="1"' : ''}${fill ? ' applyFill="1"' : ''}${border ? ' applyBorder="1"' : ''}${align ? ' applyAlignment="1">' + align + '</xf>' : '/>'}`
    const i = index(xfs, xf)
    cache.set(k, i)
    return i
  }
  const chaines = []
  const indexChaine = new Map()
  const chaine = (s) => {
    if (!indexChaine.has(s)) indexChaine.set(s, chaines.push(s) - 1)
    return indexChaine.get(s)
  }
  const noms = nomsFeuilles(feuilles)
  const fichiers = {}
  feuilles.forEach((f, i) => (fichiers[`xl/worksheets/sheet${i + 1}.xml`] = feuilleXml(f, styleDe, chaine)))
  fichiers['xl/sharedStrings.xml'] =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${chaines.length}" uniqueCount="${chaines.length}">` +
    chaines.map((s) => `<si><t xml:space="preserve">${xml(s)}</t></si>`).join('') +
    '</sst>'
  fichiers['xl/styles.xml'] =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<numFmts count="${formats.length}">${formats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${xml(f)}"/>`).join('')}</numFmts>` +
    `<fonts count="${polices.length}">${polices.join('')}</fonts><fills count="${fonds.length}">${fonds.join('')}</fills><borders count="${bordures.length}">${bordures.join('')}</borders>` +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
  fichiers['xl/workbook.xml'] =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
    noms.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
    '</sheets></workbook>'
  fichiers['xl/_rels/workbook.xml.rels'] =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    noms.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
    `<Relationship Id="rId${noms.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `<Relationship Id="rId${noms.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>` +
    '</Relationships>'
  fichiers['_rels/.rels'] =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
  fichiers['[Content_Types].xml'] =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    noms.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>'
  return fichiers
}

// --- Zip sans compression (méthode 0) ---
const TABLE_CRC = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
export function crc32(octets) {
  let c = 0xffffffff
  for (let i = 0; i < octets.length; i++) c = TABLE_CRC[(c ^ octets[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
export function zip(fichiers) {
  const parts = []
  const central = []
  let decalage = 0
  for (const [nom, contenu] of Object.entries(fichiers)) {
    const n = enc.encode(nom)
    const d = typeof contenu === 'string' ? enc.encode(contenu) : contenu
    const crc = crc32(d)
    const entete = new DataView(new ArrayBuffer(30))
    entete.setUint32(0, 0x04034b50, true)
    entete.setUint16(4, 20, true)
    entete.setUint16(6, 0x0800, true) // noms en UTF-8
    entete.setUint16(8, 0, true)
    entete.setUint16(10, 0, true)
    entete.setUint16(12, 0x21, true) // 01/01/1980
    entete.setUint32(14, crc, true)
    entete.setUint32(18, d.length, true)
    entete.setUint32(22, d.length, true)
    entete.setUint16(26, n.length, true)
    parts.push(new Uint8Array(entete.buffer), n, d)
    const c = new DataView(new ArrayBuffer(46))
    c.setUint32(0, 0x02014b50, true)
    c.setUint16(4, 20, true)
    c.setUint16(6, 20, true)
    c.setUint16(8, 0x0800, true)
    c.setUint16(14, 0x21, true)
    c.setUint32(16, crc, true)
    c.setUint32(20, d.length, true)
    c.setUint32(24, d.length, true)
    c.setUint16(28, n.length, true)
    c.setUint32(42, decalage, true)
    central.push(new Uint8Array(c.buffer), n)
    decalage += 30 + n.length + d.length
  }
  const tailleCentral = central.reduce((s, p) => s + p.length, 0)
  const fin = new DataView(new ArrayBuffer(22))
  fin.setUint32(0, 0x06054b50, true)
  fin.setUint16(8, central.length / 2, true)
  fin.setUint16(10, central.length / 2, true)
  fin.setUint32(12, tailleCentral, true)
  fin.setUint32(16, decalage, true)
  const tout = [...parts, ...central, new Uint8Array(fin.buffer)]
  const out = new Uint8Array(tout.reduce((s, p) => s + p.length, 0))
  let i = 0
  for (const p of tout) {
    out.set(p, i)
    i += p.length
  }
  return out
}

export const classeur = (feuilles) => zip(fichiersClasseur(feuilles))
export const TYPE_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

// Teinte claire d'une couleur (mélange avec du blanc), pour les fonds de barres lisibles
export function eclaircir(hex, part = 0.65) {
  const n = parseInt(String(hex).replace('#', ''), 16)
  if (!isFinite(n)) return '#dddddd'
  const c = [16, 8, 0].map((d) => Math.round(((n >> d) & 255) * (1 - part) + 255 * part))
  return '#' + c.map((x) => x.toString(16).padStart(2, '0')).join('')
}
