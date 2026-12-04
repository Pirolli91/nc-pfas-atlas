// A text-only edition keeps the public records legible before JavaScript is available.
export function makeReadingFallback(edition, slug, data) {
  if (edition.private) return []
  if (edition.key === 'nc-pfas-atlas') {
    const row = data.counties.find(c => slug === 'counties/' + c.slug)
    if (row) {
      const trace = 'Matched systems: '+row.systems+'. Analyte results: '+row.results+'. Results at or above the reporting level: '+row.reported+'.'
      return [{title:row.name+' County', text:trace, url:'/data/counties/'+row.fips+'.json', link:'County record'}]
    }
    return data.counties.map(c => ({title:c.name+' County', text:c.systems ? c.withDetection+' of '+c.systems+' linked public water systems recorded a reportable detection.' : 'No UCMR 5 system in this snapshot is attributed to the county.', url:'/counties/'+c.slug+'/', link:'Read county results'}))
  }
  if (edition.key === 'tosson-opportunities') {
    if (slug === 'archive') return data.issues.map(x=>({title:x.title, text:x.published+' · '+x.summary, url:x.correctedUrl||x.url, link:'Read issue'}))
    if (slug === 'funding') return data.opportunities.map(x=>({title:x.title, text:x.funder+' · '+x.route+' · '+x.amount+' · '+(x.deadline||'Rolling')+'. '+x.eligibility, url:x.source, link:'Sponsor notice'}))
    return data.services.map(x=>({title:x.name, text:x.scope+' '+x.output, url:data.organization.consultUrl, link:'Discuss a project'}))
  }
  if (edition.key === 'carolina-policy-desk') return data.records.map(x=>({title:x.title, text:x.date+' · '+x.status+'. '+x.change+' '+x.why, url:x.evidence[0].url, link:x.publisher}))
  return []
}
