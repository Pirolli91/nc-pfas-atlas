import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { promises as fs, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
process.chdir(root)
const config = JSON.parse(await fs.readFile('edition.json', 'utf8'))
const onPages = process.env.CF_PAGES === '1'
const onVercel = process.env.VERCEL === '1'
const privateGate = config.private && (onVercel || (onPages && process.env.TOSSON_ACCESS_READY !== '1'))
const headers = [
  '/*', '  X-Content-Type-Options: nosniff',
  '  Referrer-Policy: strict-origin-when-cross-origin', '  X-Frame-Options: DENY',
  '  Permissions-Policy: camera=(), microphone=(), geolocation=()',
  ...(config.private ? ['  Cache-Control: private, no-store', '  X-Robots-Tag: noindex, nofollow, noarchive'] : [])
].join('\n') + '\n'
async function clean(dir) { await fs.rm(path.join(root, dir), {recursive:true, force:true}) }
await clean('out')
await clean('public')
if (privateGate) {
  await fs.mkdir('out', {recursive:true})
  const hold = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>Private workspace</title><main><h1>Private workspace</h1><p>Access setup is in progress.</p></main></html>'
  for (const name of ['index.html', '404.html']) await fs.writeFile(path.join('out', name), hold)
  await fs.writeFile('out/_headers', headers)
  await fs.writeFile('out/robots.txt', 'User-agent: *\nDisallow: /\n')
  console.log('Built the access setup page. This export contains no private data.')
} else {
  const dest = path.join('public', 'assets')
  await fs.mkdir(dest, {recursive:true})
  await fs.cp('data', 'public/data', {recursive:true, filter: source =>
    !source.split(path.sep).some(part => part.startsWith('.') || part === '__pycache__')
  })
  await fs.cp('assets', dest, {recursive:true})
  const combined = await fs.readFile('assets/shared.js','utf8') + '\n;\n' + await fs.readFile('site.js','utf8')
  const localStyle = existsSync('site.css') ? await fs.readFile('site.css','utf8') : ''
  const css = await fs.readFile('assets/base.css','utf8') + '\n' + localStyle
  const rev = createHash('sha256').update(css).update(combined).digest('hex').slice(0,12)
  await fs.writeFile(path.join(dest, 'desk-' + rev + '.js'), combined)
  await fs.writeFile(path.join(dest, 'desk-' + rev + '.css'), css)
  await fs.rm(path.join(dest, 'shared.js'))
  await fs.rm(path.join(dest, 'base.css'))
  await fs.writeFile('public/_headers', headers)
  await fs.writeFile('public/robots.txt', 'User-agent: *\n' + (config.private ? 'Disallow: /\n' : 'Allow: /\n'))
  const result = spawnSync(process.execPath, [require.resolve('next/dist/bin/next'), 'build', '--webpack'], {
    cwd: root, stdio: 'inherit', env: {...process.env, NEXT_TELEMETRY_DISABLED:'1', TOSSON_ASSETS: rev}
  })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status || 1)
}
async function count(dir) {
  let files=0, bytes=0, max=0
  for(const node of await fs.readdir(dir,{withFileTypes:true})){
    const item=path.join(dir,node.name)
    if(node.isDirectory()){const child=await count(item); files+=child.files; bytes+=child.bytes; max=Math.max(max,child.max)}
    else {const size=(await fs.stat(item)).size; files++; bytes+=size; max=Math.max(size,max)}
  }
  return {files,bytes,max}
}
const size = await count('out')
if(size.files > 20000 || size.max > 25*1024*1024) throw new Error('Static export exceeds the Cloudflare Pages Free per-site asset limits.')
console.log('Static export: '+size.files+' files, '+size.bytes+' bytes; largest file '+size.max+' bytes.')
