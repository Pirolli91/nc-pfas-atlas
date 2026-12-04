/* County map and analytical record explorer. The build emits every county route. */
(() => {
  "use strict";
  const { esc } = window.Tosson;
  const nf = new Intl.NumberFormat("en-US");
  const day = value => value ? new Intl.DateTimeFormat("en-US", {
    month: "short", day: "numeric", year: "numeric", timeZone: "UTC"
  }).format(new Date(value + "T12:00:00Z")) : "Date unavailable";
  const countyUrl = county => "/counties/" + encodeURIComponent(county.slug) + "/";
  const status = county => county.reported ? "detected" : county.systems ? "below" : "unmapped";
  const labels = {detected:"Reportable PFAS", below:"All below reporting levels", unmapped:"No linked system"};
  const cached = new Map();

  async function readAsset(path) {
    if (!cached.has(path)) {
      cached.set(path, fetch("/data/" + path).then(response => {
        if (!response.ok) throw new Error("Could not load the published dataset.");
        return response.json();
      }).catch(error => { cached.delete(path); throw error; }));
    }
    return cached.get(path);
  }

  function safeLink(url, label) {
    if (!url) return "";
    const parsed = new URL(url, window.location.origin);
    if (!["http:", "https:"].includes(parsed.protocol)) return "";
    return '<a href="' + esc(parsed.href) + '">' + esc(label) + '</a>';
  }

  function metric(value, label) {
    return '<div class="atlas-count"><strong>' + nf.format(value) + '</strong><span>' + esc(label) + '</span></div>';
  }

  function stamp(kind) {
    return '<span class="atlas-status"><i class="atlas-key ' + kind + '"></i>' + labels[kind] + '</span>';
  }

  function etToday() {
    return new Intl.DateTimeFormat("en-CA", {timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  }

  function notices(site) {
    const today = etToday();
    const list = site.dockets.slice().sort((a,b) => {
      const openA = a.closes >= today;
      const openB = b.closes >= today;
      return openA !== openB ? (openA ? -1 : 1) : openA ? a.closes.localeCompare(b.closes) : b.closes.localeCompare(a.closes);
    });
    return '<section class="panel atlas-section" id="comments"><h2>Public comment calendar</h2>' +
      '<p class="muted">Selected NC-relevant proceedings. Deadlines reviewed ' + day(site.docketReview) +
      '. The issuing notice supplies the filing instructions and any later extension.</p>' +
      '<div class="atlas-notices">' + list.map(n => {
        const open = n.closes >= today;
        return '<article><div class="atlas-calendar-date"><small>' + (open ? 'Comments through' : 'Comments closed') +
          '</small><strong>' + day(n.closes) + '</strong></div><div><span class="atlas-meta">'+esc(n.kind)+
          '</span><h3>'+esc(n.title)+'</h3><p>'+esc(n.summary)+'</p><div class="atlas-cites">'+
          safeLink(n.url,"Official notice")+' · '+safeLink(n.record,"Agency record")+' · '+esc(n.id)+'</div></div></article>';
      }).join("")+'</div></section>';
  }

  function news(site) {
    return '<section id="water-news" class="panel atlas-section"><h2>Water news from NC DEQ</h2><p class="muted">Division of Water Resources releases, checked ' +
      day(site.newsAsOf)+'.</p><ul class="atlas-news">'+site.news.slice(0,7).map(item =>
        '<li><time datetime="'+esc(item.date)+'">'+day(item.date)+'</time>'+safeLink(item.url,item.title)+'</li>'
      ).join('') + '</ul>'+safeLink(site.sources.ncNews,"All Water Resources releases")+'</section>';
  }

  function methods(site) {
    const s=site.coverage, u=site.sources;
    return '<section id="methodology" class="panel atlas-section"><h2>What the map measures</h2>'+
      '<p>An EPA row is one laboratory result for one chemical. A detection means its reported value reached the chemical’s minimum reporting level (MRL). One sample can generate several analyte results. Below-MRL values are retained with their original reporting limit.</p>'+
      '<p>County assignment uses the water system’s SDWIS county-served code. A source, treatment plant or customer can be in another county. County totals describe linked systems. A marked county can also contain systems with no detection. Statewide counts deduplicate by water system ID.</p>'+
      '<p>UCMR 5 sampled certain public systems during a national monitoring cycle. Individual private wells and unmonitored systems need their own evidence. The records describe samples collected '+day(s.firstCollection)+' to '+day(s.lastCollection)+'. A sample result alone cannot establish an individual tap concentration or a compliance violation.</p>'+
      '<details><summary>Sources, calculation and downloads</summary><div class="atlas-details"><ol>'+
      '<li>EPA final UCMR 5 release, August 2026. The export filters to State = NC, entry points and the 29 named PFAS. '+
      nf.format(s.excludedLithium)+' lithium results are excluded. '+safeLink(u.epa,"EPA files and instructions")+' · '+safeLink(u.finder,"EPA Data Finder")+'</li>'+
      '<li>Match the exact PWSID to '+safeLink(u.sdwis,"SDWIS via ECHO")+' and retain NC county FIPS codes. State directory matches: '+nf.format(s.stateDirectoryMatches)+
      ' of '+nf.format(s.systems)+'. County differences: '+nf.format(s.stateDirectoryConflicts.length)+'. Unmapped systems: '+nf.format(s.unmappedSystems.length)+
      '. '+safeLink(u.ncDirectory,"NC DWR system inventory")+' · '+safeLink(u.stateWatch,"NC Drinking Water Watch")+'</li>'+
      '<li>EPA also lists systems under a regional primacy code. The companion search matches these systems to SDWIS’s NC state or county field. The '+nf.format(s.supplementalResults)+' measurements in that supplement are reported separately from the county-map totals. <a href="/data/supplemental.json">Supplemental crosswalk</a></li>'+
      '<li>Boundaries are the 2024 Census generalized county shapes at 1:20 million. '+safeLink(u.census,"Census cartographic boundaries")+'</li>'+
      '<li>Issue 3 originally listed 70 counties. The publisher corrected its PFAS-only count to 55 on December 3, 2026. The atlas recomputes each edition from the official files. '+
      safeLink(u.originalIssue,"Original newsletter")+' · '+safeLink(u.correction,"Publisher correction")+'</li>'+
      '</ol><p><a href="/data/results.csv.gz" download>Download all NC results (CSV.gz)</a> · <a href="/data/provenance.json">Source dates and SHA-256 hashes</a> · <a href="/data/systems.json">System-to-county crosswalk</a></p></div></details></section>';
  }

  function mapMarkup(site, geo) {
    return '<svg class="atlas-map" viewBox="'+esc(geo.viewBox)+'" role="group" aria-labelledby="atlas-map-title atlas-map-desc">'+
      '<title id="atlas-map-title">PFAS results across all North Carolina counties</title><desc id="atlas-map-desc">Each county links to its source results. The county picker and list below offer the same navigation.</desc>'+
      '<defs><pattern id="atlas-no-system" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="#e4e8e3"/><path d="M-1,1 L1,-1 M0,6 L6,0 M5,7 L7,5" stroke="#8d9892" stroke-width="1.15"/></pattern></defs>'+
      site.counties.map(c=>'<a href="'+countyUrl(c)+'" data-map-kind="'+status(c)+'" data-name="'+esc(c.name)+'" tabindex="-1" aria-label="'+esc(c.name+' County, '+labels[status(c)])+'">'+
        '<path fill-rule="evenodd" class="'+status(c)+'" d="'+esc(geo.paths[c.fips])+'"><title>'+esc(c.name)+' County · '+labels[status(c)]+' · '+nf.format(c.withDetection)+' of '+nf.format(c.systems)+' systems with a detection</title></path></a>').join('')+
      '</svg>';
  }

  async function home(site,root) {
    const s=site.coverage;
    root.innerHTML='<nav aria-label="Atlas sections" class="atlas-nav"><a href="#explore">County map</a><a href="#comments">Comment calendar</a><a href="#water-news">Water news</a><a href="#methodology">Methods &amp; data</a></nav>'+
      '<div class="atlas-metrics">'+metric(s.countiesWithDetection,"Counties with a detection")+metric(s.withDetection,"Systems with a detection")+metric(s.systems,"Systems reporting PFAS results")+'</div>'+
      '<section id="explore" class="panel atlas-section"><div class="atlas-intro"><div><h2>Explore county results</h2><p>Choose a county to see its water systems and trace a result to the EPA sample record. Source files checked ' + day(site.asOf) + '.</p></div></div>'+
      '<div class="atlas-mapbelt"><div id="atlas-geometry" class="atlas-geometry" aria-busy="true">Loading county boundaries…</div>'+
      '<div class="atlas-legend">'+Object.entries(labels).map(([k,v])=>'<span><i class="atlas-key '+k+'"></i>'+esc(v)+'</span>').join('')+'</div></div>'+
      '<p class="muted">'+nf.format(s.mappedCounties)+' counties have a linked reporting system. The remaining '+nf.format(100-s.mappedCounties)+' have no linked result in this edition.</p>'+
      '<div class="atlas-filters"><label>Find a county<input id="atlas-find" aria-label="Find a county" type="search" autocomplete="off" placeholder="e.g. Alamance"></label>'+
      '<label>County result<select id="atlas-kind" aria-label="County result"><option value="">All results</option>'+Object.entries(labels).map(([k,v])=>'<option value="'+k+'">'+esc(v)+'</option>').join('')+'</select></label></div>'+
      '<div id="atlas-directory" class="atlas-directory"></div></section>'+
      (s.supplementalSystems ? '<section class="panel atlas-section"><h2>Other North Carolina systems</h2><p>'+nf.format(s.supplementalSystems)+' reporting system has a different EPA primacy code. These measurements are separate from the NC-coded county totals.</p><details id="atlas-supplement"><summary>Explore the additional '+nf.format(s.supplementalResults)+' results</summary><div id="atlas-extra-records"></div></details></section>':'')+
      notices(site)+news(site)+methods(site);
    const $=id=>root.querySelector("#"+id);
    const search=$("atlas-find"), kind=$("atlas-kind"), directory=$("atlas-directory");
    function renderDirectory() {
      const query=search.value.trim().toLowerCase().replace(/\s+county$/,"");
      const rows=site.counties.filter(c=>c.name.toLowerCase().includes(query)&&(!kind.value||status(c)===kind.value));
      const visible=new Set(rows.map(c=>c.name));
      root.querySelectorAll("[data-map-kind]").forEach(a=>a.classList.toggle("atlas-muted-map",!visible.has(a.dataset.name)));
      const subset=!!query||!!kind.value;
      const li=c=>'<li><a href="'+countyUrl(c)+'"><strong>'+esc(c.name)+'</strong><span>'+nf.format(c.withDetection)+' / '+nf.format(c.systems)+' systems</span></a></li>';
      directory.innerHTML='<p class="atlas-result-count" role="status">'+nf.format(rows.length)+' '+(rows.length===1?'county':'counties')+' · systems with detections / reporting systems</p>'+
        (rows.length ? subset ? '<ul>'+rows.map(li).join('')+'</ul>' : '<details><summary>Browse all 100 counties</summary><ul>'+rows.map(li).join('')+'</ul></details>' :
          '<p>No county matches these filters.</p>');
    }
    const supplement=$("atlas-supplement");
    if (supplement) {
      supplement.addEventListener("toggle", async function openRecords() {
        if (!supplement.open) return;
        const host=$("atlas-extra-records");
        try {
          const extras=await readAsset("supplemental.json");
          await recordExplorer(host,extras,site);
          supplement.removeEventListener("toggle",openRecords);
        } catch {
          host.textContent="Supplemental records could not load. Close and reopen this section to retry.";
        }
      });
    }
    search.addEventListener("input",renderDirectory);kind.addEventListener("change",renderDirectory);
    renderDirectory();
    const canvas=$("atlas-geometry");
    try {
      const geo=await readAsset("geometry.json");
      canvas.innerHTML=mapMarkup(site,geo);
      renderDirectory();
    } catch {
      canvas.textContent="County boundaries could not load. Use the searchable county list below.";
    } finally { canvas.setAttribute("aria-busy","false"); }
  }

  function recordExplorer(host, systems, site) {
    let sequence=0;
    const stateUrl=site.sources.stateWatch;
    const sorted=[...systems].sort((a,b)=>b.reported-a.reported||a.name.localeCompare(b.name));
    host.innerHTML='<label class="atlas-utility">Water system<select id="atlas-system" aria-label="Water system">'+sorted.map(s=>
      '<option value="'+esc(s.id)+'">'+esc(s.name)+' · '+esc(s.id)+'</option>').join('')+'</select></label><div id="atlas-system-evidence"></div>';
    const select=host.querySelector("#atlas-system"), evidence=host.querySelector("#atlas-system-evidence");
    async function loadSystem() {
      const seq=++sequence;
      const sys=sorted.find(s=>s.id===select.value);
      evidence.setAttribute("aria-busy","true");
      evidence.textContent="Loading EPA sample records…";
      try {
        const record=await readAsset("systems/"+encodeURIComponent(sys.id)+".json");
        if (seq!==sequence) return;
        const analytes=[...new Set(record.rows.map(r=>r[4]))].sort();
        const dateSpan=day(sys.first)+" – "+day(sys.last);
        const stateDirectoryUrl=new URL(site.sources.ncDirectory);
        stateDirectoryUrl.search=new URLSearchParams({pwsId:sys.id.slice(2),dispatch:"showDetail"}).toString();
        const echoSource=sys.echoReport?safeLink(sys.echoReport,"EPA ECHO system report"):"";
        const tribalUrl=site.sources.cherokee;
        const ncSource=sys.id==="043740039" ? safeLink(tribalUrl,"Eastern Band of Cherokee Indians water reports") : sys.stateCounty?safeLink(stateDirectoryUrl.href,"NC system directory entry"):safeLink(stateUrl,"Search NC Drinking Water Watch");
        evidence.innerHTML='<div class="atlas-system-source"><p><b>'+esc(sys.id)+'</b> · '+esc(dateSpan)+' · '+nf.format(sys.reported)+' reportable / '+nf.format(sys.results)+' analyte results.</p>'+
          '<p>SDWIS counties served: '+esc(sys.echoCounties||'No county reported (FIPS '+sys.echoFips+')')+'. '+(sys.supplemental?'EPA lists this system outside the NC primacy group.':'NC directory county: '+esc(sys.stateCounty||'No state directory match')+'.')+'</p><div class="atlas-cites">'+
          [echoSource,ncSource,safeLink(site.sources.epa,"EPA source files")].filter(Boolean).join(' · ')+'</div></div>'+
          '<div class="atlas-filters"><label>Chemical<select id="atlas-analyte" aria-label="Chemical"><option value="">All PFAS</option>'+analytes.map(a=>'<option>'+esc(a)+'</option>').join('')+'</select></label>'+
          '<label>Result<select id="atlas-sign" aria-label="Result type"><option value="">All measurements</option><option value="=">Reportable only</option><option value="&lt;">Below reporting level</option></select></label></div>'+
          '<div id="atlas-record-list"></div><p><a href="/data/systems/'+esc(sys.id)+'.json" download>Download this system’s records (JSON)</a></p>';
        const analyte=evidence.querySelector("#atlas-analyte"),sign=evidence.querySelector("#atlas-sign"),container=evidence.querySelector("#atlas-record-list");
        sign.value=sys.reported?"=":"";
        const chronological=[...record.rows].sort((a,b)=>b[0].localeCompare(a[0])||a[4].localeCompare(b[4]));
        let page=0;
        const size=12;
        const ng=value=>new Intl.NumberFormat("en-US",{maximumFractionDigits:6}).format(Number(value)*1000);
        function showRows() {
          const filtered=chronological.filter(r=>(!analyte.value||analyte.value===r[4])&&(!sign.value||sign.value===r[7]));
          const start=page*size, rows=filtered.slice(start,start+size);
          const html=rows.map(r=>'<tr><td><strong>'+esc(r[4])+'</strong><small>'+esc(r[5])+'</small></td><td>'+
            (r[7]==="="?esc(ng(r[8])):'&lt; '+esc(ng(r[6])))+'</td><td>'+esc(ng(r[6]))+'</td><td>'+day(r[0])+
            '<small>'+esc(r[3])+'</small></td><td>'+esc(r[1])+' / '+esc(r[2])+'</td></tr>').join('');
          container.innerHTML='<p role="status">'+(filtered.length?nf.format(start+1)+'–'+nf.format(start+rows.length)+' of '+nf.format(filtered.length)+' matching results':'No results match these filters.')+'</p>'+
            (rows.length?'<div class="atlas-table-scroll" tabindex="0" aria-label="Sample measurements, scroll horizontally as needed"><table class="atlas-records"><thead><tr><th>Chemical / method</th><th>Result<br>ng/L</th><th>MRL<br>ng/L</th><th>Collected / sample ID</th><th>Facility / point</th></tr></thead><tbody>'+html+'</tbody></table></div>':'')+
            (filtered.length>size?'<div class="atlas-pager"><button type="button" data-step="-1" '+(page===0?'disabled':'')+'>Previous</button><button type="button" data-step="1" '+(start+size>=filtered.length?'disabled':'')+'>Next</button></div>':'');
          container.querySelectorAll("[data-step]").forEach(button=>button.addEventListener("click",()=>{page+=Number(button.dataset.step);showRows();}));
        }
        for (const el of [analyte,sign]) el.addEventListener("change",()=>{page=0;showRows();});
        showRows();
      } catch {
        if (seq===sequence) evidence.textContent="This system’s local records could not load. The statewide download and EPA sources are available below.";
      } finally { if (seq===sequence) evidence.setAttribute("aria-busy","false"); }
    }
    select.addEventListener("change",loadSystem);
    return loadSystem();
  }

  async function countyPage(site,c,root) {
    root.innerHTML='<nav class="atlas-nav" aria-label="County navigation"><a href="/">← All counties</a><a href="#measurements">Sample records</a><a href="#methodology">Methods &amp; data</a></nav>'+
      '<section class="panel atlas-section"><div class="atlas-intro"><div>'+stamp(status(c))+'<h2>Monitoring coverage</h2><p>EPA entry-point monitoring records linked to this county. Source files checked '+day(site.asOf)+'.'+
      '</p></div></div><div class="atlas-metrics">'+metric(c.systems,"Linked reporting systems")+metric(c.reported,"Reportable analyte results")+metric(c.results,"Total analyte results")+'</div></section>'+
      '<section class="panel atlas-section" id="measurements"><h2>Trace a sample</h2><p>Results display in nanograms per liter (ng/L). Each source value in micrograms per liter is multiplied by 1,000. A less-than sign preserves the laboratory reporting limit.</p><div id="atlas-trace"></div></section>'+
      methods(site);
    const target=root.querySelector("#atlas-trace");
    if (!c.systems) {
      target.innerHTML='<p>Private wells and systems outside this monitoring cycle have no result in these county totals. '+safeLink(site.sources.stateWatch,"Look up a water system with NC Drinking Water Watch")+'.</p>';
      return;
    }
    try { await recordExplorer(target,await readAsset("counties/"+c.fips+".json"),site); }
    catch { target.innerHTML='<p>County evidence could not load. <a href="/data/results.csv.gz">Download the statewide results</a>.</p>'; }
  }

  window.renderSite = async function(site, root) {
    const parts=window.location.pathname.split("/").filter(Boolean);
    if (parts[0]==="counties") {
      const c=site.counties.find(row=>row.slug===parts[1]);
      if (c) return countyPage(site,c,root);
      root.innerHTML='<p>County not found. <a href="/">Browse the county map</a>.</p>';
      return;
    }
    await home(site,root);
  };
})();
