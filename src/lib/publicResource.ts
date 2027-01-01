import { lookup } from 'node:dns/promises'
import { request as http } from 'node:http'
import { request as https } from 'node:https'

export function webAddress(value: string) {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) throw Error('Unsupported URL')
  return url
}

// Resolve once per hop. Pin the checked IPv4 address to the socket while preserving TLS host verification.
export async function publicResource(value: string, max = 2_000_000, hops = 3): Promise<Response> {
  const url = webAddress(value)
  const { address } = await lookup(url.hostname, { family: 4 })
  const [a, b] = address.split('.').map(Number)
  if (!a || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && [0, 168].includes(b)) || (a === 198 && [18, 19].includes(b))) throw Error('Unavailable host')

  return new Promise<Response>((resolve, reject) => {
    const request = url.protocol === 'https:' ? https : http
    const req = request(url, {
      agent: false, family: 4, signal: AbortSignal.timeout(6500),
      lookup: (_host, _options, done) => done(null, address, 4),
      headers: { 'User-Agent': 'Sutra/1.2 (+https://sutra-three.vercel.app)' },
    }, res => {
      res.on('error', reject)
      const status = res.statusCode || 500
      if (status >= 300 && status < 400 && res.headers.location && hops > 0) {
        res.destroy()
        try { resolve(publicResource(new URL(res.headers.location, url).href, max, hops - 1)) }
        catch (error) { reject(error) }
        return
      }
      if (status !== 200) { res.destroy(); reject(Error('Source unavailable')); return }
      const chunks: Buffer[] = []
      let bytes = 0
      res.on('data', (chunk: Buffer) => {
        bytes += chunk.length
        if (bytes > max) { res.destroy(Error('File too large')); return }
        chunks.push(chunk)
      })
      res.on('end', () => resolve(new Response(new Uint8Array(Buffer.concat(chunks)), {
        headers: { 'Content-Type': res.headers['content-type'] || '' },
      })))
    })
    req.on('error', reject)
    req.end()
  })
}
