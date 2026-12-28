import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const read = file => readFileSync(file, 'utf8')

export default {
  name: 'offline-page',
  apply: 'build',
  transformIndexHtml() {
    return [
      { tag: 'link', attrs: { rel: 'manifest', href: '/manifest.webmanifest' } },
      { tag: 'script', attrs: { src: '/register-sw.js', defer: true } },
    ]
  },
  generateBundle() {
    // Embed only public files. Installation never fetches a potentially personalized response.
    const files = {
      'offline.html': ['text/html', read('offline.html')],
      'offline.css': ['text/css', read('offline.css')],
      'offline.js': ['text/javascript', read('public/theme-init.js') + '\n' + read('offline.js')],
    }
    const project = JSON.parse(read('package.json')).name
    const worker = read('sw.js')
    const version = createHash('sha256').update(worker).update(JSON.stringify(files)).digest('hex')
    this.emitFile({
      type: 'asset',
      fileName: 'sw.js',
      source: `const offline = ${JSON.stringify({ project, version, files })}\n${worker}`,
    })
  },
}
