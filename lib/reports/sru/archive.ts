import JSZip from 'jszip'

/** Only package locally validated files. Never silently replace characters. */
export async function sruArchive(submission: { infoSru: string; blanketterSru: string }) {
  const zip = new JSZip()
  for (const [file, text] of [['INFO.SRU', submission.infoSru], ['BLANKETTER.SRU', submission.blanketterSru]]) {
    const bytes = Buffer.from(text, 'latin1')
    if (bytes.toString('latin1') !== text) throw new Error('Kan inte spara ' + file + ' i ISO 8859-1.')
    zip.file(file, bytes)
  }
  return zip.generateAsync({ type: 'arraybuffer' })
}
