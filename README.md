# North Carolina PFAS Atlas

Explore drinking-water monitoring by county, trace detections to individual systems, and find open public-comment windows.

**Package 3 · Public edition.**

[One-page research brief (PDF)](RESEARCH.pdf) · [Editable research brief](RESEARCH.md) · [Complete file tree](TREE.txt) · [Platform limits](PLATFORM.md)

## Preview the supplied build

From the extracted repository folder, run the following command. The included out directory is a working snapshot.

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory out
```

Open http://127.0.0.1:8000. Stop the preview with Ctrl+C. To compare two sites at once, use a different port for the second site. Each origin has its own browser storage.

## Run locally

Use Node 22 or later and Python 3. The pinned lockfile and local fonts allow the production build to use committed data once npm dependencies have been installed.

```sh
npm ci
npm run build
npm run preview
```

Open http://127.0.0.1:8000 in a browser. Each package runs at the root of its own origin. The preview server binds to the local computer. The public directory is regenerated at build time. Edit the source site.js, optional site.css, assets, and data directories.

## Cloudflare Pages

Connect this repository to Pages with production branch main, root directory set to the repository root, build command `npm run build`, output directory `out`, Node version 22 or later, and no server adapter. The preset can be None or Next.js Static HTML Export. Use the provider's normal dependency installation or `npm ci`. The generated pages are plain static files with directory-style URLs. Push reviewed data and code to trigger a new build. The dated [hosting limits and cost assumptions](PLATFORM.md) include Vercel settings and terms.

**Public sources.** Files under data are published as static assets. Keep credentials, personal application notes and private exports outside this repository. Local data changes become the public snapshot after Muse reviews, commits and pushes them.

## Handoff to Muse

Run scripts locally with Python 3.10+ on Linux or macOS. The refresh uses only the standard library, public HTTPS sources and the America/New_York time zone. It requires no API keys. Commit a new edition only after a successful refresh and review. Do not commit staging files, source ZIPs or the lockfile.

| Cadence | Command | What to review |
|---|---|---|
| Weekly, or daily for news | `python3 scripts/refresh.py --mode news` | Latest dated links in NC DEQ’s Water Resources division feed. The script uses its first HTML listing page and retains up to 20 release titles. This covers division-tagged releases. |
| Weekly | `python3 scripts/refresh.py --mode dockets` | Review `data/federal-candidates.json`, including `deadlineChangesToReview`. The 90-day Federal Register query uses EPA as agency and runs each of three terms: PFAS, perfluoroalkyl and polyfluoroalkyl. Review new notices, amendments, extensions, NC notices and the NC Register. Add relevant records to `editorial.json`, update its editorial review date only after verification, then rerun. The issuing notice governs dates and legal effect. |
| Quarterly and on announced EPA corrections | `python3 scripts/refresh.py --mode monitoring` | Re-download EPA and Census source ZIPs, NC DWR’s directory and the SDWIS export. Compare hashes and dates, unmapped systems, NC directory conflicts, exclusions and county totals. Direct downloads are listed below. |
| All sections together | `python3 scripts/refresh.py` | Assembles a full edition. A failed source, new analyte/unit/sign or unexpected duplicate analytical key stops publication. |
| Any edit, offline | `python3 scripts/refresh.py --mode validate` | Reconcile every county, water system and the statewide CSV. Verify the CSV hash, every system’s count and the supplemental records. |

The CLI stages results before replacing tracked data. A process lock serializes simultaneous runs. Each file replacement is atomic. A commit is the publication boundary across all files. If interrupted during replacement, rerun the same command before committing. The production site reads only committed snapshots. The site’s calendar compares dates in Eastern time, with source instructions controlling precise cutoffs.

### Inputs and verification

| Input | Canonical source and approach |
|---|---|
| Final UCMR 5 analytical files | Download the [occurrence ZIP by state](https://www.epa.gov/system/files/other-files/2023-08/ucmr5-occurrence-data-by-state.zip). Its folder name is the initial publication month. Use the [EPA release page](https://www.epa.gov/dwucmr/occurrence-data-unregulated-contaminant-monitoring-rule) and response/member dates for version context. Scan every analytical member, filter `State=NC` for the main dataset, use the exact 29-analyte allowlist and preserve every eligible entry-point result. An unexpected panel/unit triggers review. |
| Counties served | Download [ECHO’s SDWA system search ZIP](https://echo.epa.gov/files/echodownloads/SDWA_system_search_download.zip). Join PWSID to `FIPS_CODES` (five digits) and retain codes present in the NC geometry. The ZIP is usually regenerated weekly from SDWIS data updated quarterly. Multi-county systems would count once in each linked county and once in statewide totals. Unmatched systems belong in the statewide total and unmapped list. |
| NC directory | Query the [state PWS directory](https://xapps.ncdenr.org/eh/pws/pwslist.do?dispatch=filterDetails&searchCriteria%28pwsId%29=&searchCriteria%28pwsName%29=&searchCriteria%28countyName%29=) with blank search criteria, parse the `pwslist` table and compare all county labels for each PWSID. Preserve conflicts in coverage metadata. On the delivered edition the three absent state-directory entries are NC0149158, NC0410010 and NC0465137. Each has a federal county mapping. [Drinking Water Watch](https://www.deq.nc.gov/about/divisions/water-resources/drinking-water/drinking-water-watch) provides system-level follow-up. |
| Regional/other primacy | Search the national ZIP for non-NC-prefixed PWSIDs whose federal SDWIS inventory reports NC as state or a five-digit NC county. Preserve qualifying systems in a supplemental file. In this edition 043740039 (Cherokee Water System) has 116 below-MRL results with state code NC and FIPS 37. The state-only code cannot identify a county. |
| Boundaries | [U.S. Census, 2024 county polygon ZIP, 1:20m](https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_county_20m.zip). Keep the pinned vintage for reproducibility. When changing it, compare all 100 FIPS codes and review the map. The browser loads local vectors and needs neither tiles nor map API credits. |
| Notices and news | Fetch [Federal Register API v1](https://www.federalregister.gov/developers/documentation/api/v1) for candidates and known document dates, and [NC DEQ releases](https://www.deq.nc.gov/news/press-release?field_agency_department_target_id=438) for the water feed. Read both the [EMC rules listing](https://www.deq.nc.gov/about/divisions/water-resources/water-resources-commissions/environmental-management-commission/emc-proposed-rules) and [DEQ notices](https://www.deq.nc.gov/public-notices-hearings), then read original notices before changing `data/editorial.json`. For federal records check the signed/published notice via GovInfo. New keyword matches are a reviewer inbox. |

### Data schema

All JSON uses UTF-8 and dates in YYYY-MM-DD. Fields named `systems` count distinct PWSIDs, `results` counts analyte measurements, and `reported` counts measurements at or above their own MRL.

| Path | Structure |
|---|---|
| `data/site.json` | Compact browser entry. Combines `asOf`, statewide `coverage`, 100 `counties`, `sources`, `dockets`, `docketReview`, `news` and `newsAsOf`. Regenerate this file after hand edits to source data. |
| `data/monitoring.json` | `coverage` stores denominators, collection range, year counts, excluded lithium count and state/SDWIS join results. Each county has `fips,name,slug,systems,withDetection,results,reported`. Zero systems means no linked observations. |
| `data/geometry.json` and `routes.json` | `viewBox` plus FIPS-keyed SVG paths derived from source polygons and one static route per county with a source-derived summary. |
| `data/systems.json`, `data/counties/<FIPS>.json`, `data/supplemental.json` | System summary objects hold `id,name,first,last,results,reported,fips,echoCounties,echoFips,echoName,echoReport,stateCounty,stateCode`. `stateCounty` is nullable, the state directory cross-check. Supplemental systems include `supplemental:true` and are outside state-coded county totals. |
| `data/systems/<PWSID>.json` | The nine positional fields in each record are named in `columns`: `collected,facility,point,sample,analyte,method,mrl_ug_l,sign,value_ug_l`. Original source values and reporting limits are decimal strings in µg/L. The value is null when `sign` is `<`. The UI displays ng/L using ×1,000. Individual tests are keyed by PWSID, facility, point, sample ID and analyte. |
| `data/results.csv.gz` | All NC-coded result rows, with system ID and name added before the nine fields above. The supplemental system has its own JSON. CSV header included. Unzip with `gzip -dc data/results.csv.gz`. |
| `data/provenance.json` | Full input URLs, retrieval date, HTTP Last-Modified if present, byte length, SHA-256, ZIP members and statewide CSV SHA-256. NC’s HTML may change its embedded session token between identical extracts. |
| `data/editorial.json` | Manually reviewed source URLs and selected notices. Each has `id,kind,title,date,closes,summary,url,record` plus optional federal `doc`. Date is publication or start of the comment period as described in the notice. Keep regulatory proposals, notices and individual permits labeled. |
| `data/federal-candidates.json`, `data/news.json` | First contains search date, scope, candidate documents and date mismatches. The second holds official dated news links. News links update from the agency listing. Publication of a new legal claim requires review. |

### Publication notes

All 100 county pages link to analytical evidence based on the same reproducible join. Analyte counts can exceed sample counts because a sample has many chemicals. The atlas does not infer legal exceedance, exposure, a statewide drinking-water prevalence, zero PFAS from a non-detect, or an individual tap value. The supplied records cover selected public systems and the published cycle. Cite the dataset edition and actual collection date when quoting a measurement.

Tosson’s December 3 correction changed the earlier 70-county occurrence headline to 55 after excluding lithium and using counties served. Use [the correction](https://tossonanalytics.com/insights/2026-11-30-issue-3-carolina-pfas-weekly) for historical context. Each new edition must be supported by its own committed source hashes. The initial 55/146 public figures describe detections. The publisher’s separate screening-benchmark metric has a different definition and is outside this map.

## Source and generated files

The static page shell lives under pages and components. site.js implements this edition’s controls. The build assembles the content of assets and data into public, and exports all routes to out. TREE.txt lists every supplied file, including the compiled preview. Git ignores generated output and local dependencies. Source edits belong outside out and public.
