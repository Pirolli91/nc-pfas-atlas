import fs from 'node:fs'
import path from 'node:path'
import { marked } from 'marked'
import Head from 'next/head'
import { makeReadingFallback } from '../components/reading-fallback.mjs'
import { useEffect, useRef, useState } from 'react'

const notesPath = 'research-notes'
function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(process.cwd(), file), 'utf8'))
}
function routes() {
  const file = 'data/routes.json'
  const entries = fs.existsSync(file) ? readJson(file) : []
  const visited = new Set(['', notesPath])
  for (const item of entries) {
    if (!/^[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(item.path) || visited.has(item.path) || !item.title || !item.description)
      throw new Error('Invalid or duplicate static route in ' + file + ': ' + item.path)
    visited.add(item.path)
  }
  return entries
}
export async function getStaticPaths() {
  return {
    paths: [[], [notesPath], ...routes().map(r => r.path.split('/'))].map(route => ({params:{route}})),
    fallback: false
  }
}
export async function getStaticProps({ params }) {
  const edition = readJson('edition.json')
  const slug = (params.route || []).join('/')
  const notes = slug === notesPath
  const route = slug && !notes ? routes().find(row => row.path === slug) : null
  if (slug && !notes && !route) return {notFound:true}
  const title = notes ? 'Research notes' : route ? route.title : edition.title
  const description = notes ? edition.notesIntro : route ? route.description : edition.description
  const brief = notes ? marked.parse(fs.readFileSync('RESEARCH.md','utf8').replace(/^#\s+[^\n]+\n/, '')) : ''
  const links = !slug ? routes().map(({path,title})=>({path,title})) : []
  const reading = !notes && !edition.private ? makeReadingFallback(edition,slug,readJson('data/site.json')) : []
  return {props:{edition,slug,title,description,notes,brief,links,reading,rev:process.env.TOSSON_ASSETS}}
}
function loadWorkspace(url) {
  if (!window.__tossonReader) {
    window.__tossonReader = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = url
      s.onload = resolve
      s.onerror = () => {delete window.__tossonReader; s.remove(); reject(new Error('Could not load dashboard controls.'))}
      document.head.appendChild(s)
    })
  }
  return window.__tossonReader
}
function Desk({ rev, slug, links, reading }) {
  const main = useRef(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  useEffect(() => {
    let active = true
    const controller = new AbortController()
    async function start() {
      const [, response] = await Promise.all([
        loadWorkspace('/assets/desk-' + rev + '.js'),
        fetch('/data/site.json',{signal:controller.signal,cache:'no-cache'})
      ])
      if (!response.ok) throw new Error('Could not load the published data.')
      const data = await response.json()
      if (!active) return
      await window.renderSite(data, main.current)
      if (active) setBusy(false)
    }
    start().catch(e => {
      if (!active) return
      setBusy(false); setError(e.message || 'Could not open this page.')
    })
    return () => {active = false; controller.abort()}
  },[rev,slug])
  return <>
    {busy && !error && <p className="boot-status" role="status">Opening the workspace…</p>}
    {error && <div role="alert" className="panel"><strong>{error}</strong> <a href="">Reload this page</a></div>}
    <div id="workspace" ref={main} aria-busy={busy} />
    <noscript><div className="panel"><p>The search and editing tools use JavaScript. You can read the research notes and download the source data directly.</p><p><a href="/research-notes/">Research notes</a> · <a href="/data/site.json">Data snapshot (JSON)</a></p>
      {reading.map((r,i)=><section key={i}><h3>{r.title}</h3><p>{r.text}</p><p><a href={r.url}>{r.link}</a></p></section>)}
      {links.length > 0 && !reading.some(r=>r.url?.startsWith('/counties/')) && <ul>{links.map(r=><li key={r.path}><a href={'/'+r.path+'/'}>{r.title}</a></li>)}</ul>}</div></noscript>
  </>
}
export default function EditionPage({edition,slug,notes,title,description,brief,links,reading,rev}) {
  const inner = !!slug
  const image = !inner && edition.photo
  return <div className={'edition edition-'+edition.key+(inner?' inner-page':'')}
    style={{'--brand':edition.color,'--deep':edition.deep,'--pale':edition.pale,'--highlight':edition.highlight}}>
    <Head>
      <title>{inner ? title+' · '+edition.title : edition.title+' · Tosson'}</title>
      <meta name="description" content={description}/>
      <meta name="viewport" content="width=device-width, initial-scale=1"/>
      <meta name="theme-color" content={edition.deep}/>
      {edition.private && <meta name="robots" content="noindex,nofollow,noarchive"/>}
      <link rel="icon" href="/assets/favicon.svg" type="image/svg+xml"/>
      <link rel="stylesheet" href={'/assets/desk-'+rev+'.css'}/>
    </Head>
    <a className="skip-link" href="#main-area">Skip to content</a>
    <div className="masthead">
      <div className="wrap mast-inner">
        <a className="mark" href="/" aria-label={edition.title+' home'}><span className="logo-t" aria-hidden="true">T</span><span>Tosson</span></a>
        <span className="division">{edition.division}</span>
        <nav aria-label="Main navigation" className="mast-nav">
          <a href="/" aria-current={!inner?'page':undefined}>Overview</a>
          <a href="/research-notes/" aria-current={notes?'page':undefined}>Research notes</a>
        </nav>
      </div>
    </div>
    <header className={'page-banner'+(image?' with-image':'')}>
      <div className="wrap banner-inner">
        <div className="banner-text">
          <div className="edition-label"><span className={edition.private?'private-dot':'public-dot'} aria-hidden="true"/>{edition.private?'Private workspace':'Public edition'}<span className="eyebrow-line"/>{edition.region}</div>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        {image && <figure className="banner-image"><picture><source media="(min-width: 721px)" srcSet="/assets/cover.webp"/><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt={image.alt} width="590" height="340" decoding="async"/></picture><figcaption><a href="/research-notes/#photograph">{image.place}</a></figcaption></figure>}
      </div>
    </header>
    <main id="main-area" className="wrap desk-main" tabIndex="-1">
      {notes ? <article className="source-paper"><div className="research-prose" dangerouslySetInnerHTML={{__html:brief}}/>
        {edition.photo && <section id="photograph"><h2>Photograph</h2><p>{edition.photo.credit} Cropped and converted to WebP. <a href={edition.photo.url}>Original photograph</a>{edition.photo.licenseUrl && <> · <a href={edition.photo.licenseUrl}>{edition.photo.license}</a></>}</p></section>}
      </article> : <Desk rev={rev} slug={slug} links={links} reading={reading}/>}
    </main>
    <footer className="desk-footer"><div className="wrap">
      <span>{edition.footer}</span><a href={notes?'/':'/research-notes/'}>{notes?'Back to overview':'Research notes & sources'}</a>
    </div></footer>
  </div>
}
