#!/usr/bin/env python3
"""Refresh source-backed NC PFAS monitoring, news and comment records. Standard library only."""
import argparse
import csv
import fcntl
import gzip
import hashlib
import io
import json
import math
import os
import re
import shutil
import struct
import sys
import tempfile
import time
import zipfile
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from decimal import Decimal
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlencode, urljoin
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
EPA = "https://www.epa.gov/dwucmr/occurrence-data-unregulated-contaminant-monitoring-rule"
NC_BASE = "https://xapps.ncdenr.org/eh/pws/pwslist.do"
NEWS = "https://www.deq.nc.gov/news/press-release?field_agency_department_target_id=438"
FED = "https://www.federalregister.gov/api/v1/documents"
URLS = {
    "ucmr.zip": "https://www.epa.gov/system/files/other-files/2023-08/ucmr5-occurrence-data-by-state.zip",
    "sdwis.zip": "https://echo.epa.gov/files/echodownloads/SDWA_system_search_download.zip",
    "counties.zip": "https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_county_20m.zip",
    "nc-directory.html": NC_BASE + "?" + urlencode({"dispatch":"filterDetails", "searchCriteria(pwsId)":"",
                                                   "searchCriteria(pwsName)":"", "searchCriteria(countyName)":""}),
    "news.html": NEWS,
}
CHEMICALS = set("11Cl-PF3OUdS|4:2 FTS|6:2 FTS|8:2 FTS|9Cl-PF3ONS|ADONA|HFPO-DA|NEtFOSAA|NFDHA|NMeFOSAA|PFBA|PFBS|PFDA|PFDoA|PFEESA|PFHpA|PFHpS|PFHxA|PFHxS|PFMBA|PFMPA|PFNA|PFOA|PFOS|PFPeA|PFPeS|PFTA|PFTrDA|PFUnA".split("|"))
COLUMNS = ["collected","facility","point","sample","analyte","method","mrl_ug_l","sign","value_ug_l"]


def write_json(path, body, readable=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as out:
        json.dump(body, out, ensure_ascii=False, indent=2 if readable else None,
                  separators=None if readable else (",",":"), allow_nan=False)
        out.write("\n")


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


class Sources:
    """Stage inputs in a temporary directory; keep fetch dates and byte hashes."""
    def __init__(self, directory, as_of):
        self.directory = directory
        self.as_of = as_of
        self.receipts = {}

    def get(self, name, url, max_bytes=90_000_000):
        target = self.directory / name
        for attempt in range(3):
            try:
                req = Request(url, headers={"User-Agent":"NC-PFAS-Atlas/1.0 (public water data refresh)"})
                with urlopen(req, timeout=90) as response, target.open("wb") as out:
                    digest = hashlib.sha256()
                    size = 0
                    while chunk := response.read(262144):
                        size += len(chunk)
                        if size > max_bytes:
                            raise ValueError(f"{name} exceeded its expected download size")
                        digest.update(chunk)
                        out.write(chunk)
                    if not size:
                        raise ValueError(f"{name} is empty")
                    self.receipts[name] = {"url":url, "retrieved":self.as_of.isoformat(),
                                           "lastModified":response.headers.get("Last-Modified"),
                                           "bytes":size, "sha256":digest.hexdigest()}
                return target
            except OSError:
                if attempt == 2:
                    raise
                time.sleep(2 ** attempt)
        raise RuntimeError("Download failed")


class DirectoryTable(HTMLParser):
    """Extract the ID and county from the state PWS directory table."""
    def __init__(self):
        super().__init__()
        self.table = False
        self.cells = []
        self.cell = None
        self.rows = defaultdict(set)

    def handle_starttag(self, tag, attrs):
        if tag == "table" and dict(attrs).get("id") == "pwslist":
            self.table = True
        if not self.table:
            return
        if tag == "tr":
            self.cells = []
        elif tag == "td":
            self.cell = []

    def handle_data(self, text):
        if self.table and self.cell is not None:
            self.cell.append(text)

    def handle_endtag(self, tag):
        if not self.table:
            return
        if tag == "td" and self.cell is not None:
            self.cells.append(" ".join("".join(self.cell).split()))
            self.cell = None
        elif tag == "tr" and len(self.cells) >= 3 and re.fullmatch(r"\d{7}", self.cells[0]):
            key = "NC" + self.cells[0]
            county = self.cells[2]
            if county:
                self.rows[key].add(county)
        elif tag == "table":
            self.table = False


def census_map(path):
    """Read Census polygon and dBase records in matching shapefile record order."""
    with zipfile.ZipFile(path) as z:
        shp = z.read(next(n for n in z.namelist() if n.endswith(".shp")))
        dbf = z.read(next(n for n in z.namelist() if n.endswith(".dbf")))
    hlen, rlen = struct.unpack_from("<HH", dbf, 8)
    fields = [(dbf[i:i+11].strip(b"\0").decode("ascii"),dbf[i+16]) for i in range(32,hlen-1,32)]
    row_count = struct.unpack_from("<I", dbf, 4)[0]
    pos = 100
    counties = []
    for idx in range(row_count):
        start = hlen + idx * rlen + 1
        attrs = {}
        for field, width in fields:
            attrs[field] = dbf[start:start+width].decode("utf-8").strip()
            start += width
        length = struct.unpack_from(">I", shp, pos+4)[0] * 2
        body = pos + 8
        pos = body + length
        if attrs["STATEFP"] != "37":
            continue
        if struct.unpack_from("<I", shp, body)[0] != 5:
            raise ValueError(f"Expected polygon for {attrs['GEOID']}")
        parts, pts = struct.unpack_from("<II", shp, body+36)
        indices = list(struct.unpack_from("<"+"I"*parts, shp, body+44)) + [pts]
        offset = body+44+4*parts
        coords = [struct.unpack_from("<dd",shp,offset+16*i) for i in range(pts)]
        rings = [coords[i:j] for i,j in zip(indices, indices[1:])]
        counties.append((attrs["GEOID"],attrs["NAME"],rings))
    if len(counties) != 100 or len({c[0] for c in counties}) != 100:
        raise ValueError("Expected all 100 NC county polygons")
    points = [p for _,_,rings in counties for ring in rings for p in ring]
    minx = min(p[0] for p in points)
    maxx = max(p[0] for p in points)
    miny = min(p[1] for p in points)
    maxy = max(p[1] for p in points)
    # Local equirectangular projection for a statewide thematic locator.
    scale_x = 950 / (maxx-minx)
    scale_y = scale_x / math.cos(math.radians((miny+maxy)/2))
    paths = {}
    directory = {}
    for fips, name, rings in sorted(counties, key=lambda x: x[1]):
        path_parts = []
        for ring in rings:
            coords = [f"{5+(x-minx)*scale_x:.2f},{5+(maxy-y)*scale_y:.2f}" for x,y in ring]
            path_parts.append("M"+"L".join(coords)+"Z")
        paths[fips] = "".join(path_parts)
        directory[fips] = {"fips":fips, "name":name, "slug":re.sub(r"[^a-z0-9]+","-",name.lower()).strip("-"),
                           "systems":0, "withDetection":0, "results":0, "reported":0}
    return directory, {"viewBox":f"0 0 960 {math.ceil(10+(maxy-miny)*scale_y)}", "paths":paths}


def load_results(path, supplemental_ids):
    results = defaultdict(list)
    systems = {}
    seen = set()
    analytes = set()
    excluded = 0
    members = []
    with zipfile.ZipFile(path) as z:
        parts = [n for n in z.namelist() if re.fullmatch(r"(.*/)?UCMR5_All[^/]*\.txt", n, flags=re.I)]
        if not parts:
            raise ValueError("EPA analytical files not found")
        for member in sorted(parts):
            found = 0
            supplement = 0
            with z.open(member) as raw, io.TextIOWrapper(raw,encoding="cp1252",newline="") as rows:
                for r in csv.DictReader(rows,delimiter="\t"):
                    in_nc_release = r["State"] == "NC"
                    if not in_nc_release and r["PWSID"] not in supplemental_ids:
                        continue
                    if r["Contaminant"].lower() == "lithium":
                        excluded += int(in_nc_release)
                        continue
                    if r["Contaminant"] not in CHEMICALS or r["Units"] not in {"µg/L","μg/L"} or r["SamplePointType"] != "EP":
                        raise ValueError("Unexpected contaminant, unit or sample point type; review source schema")
                    sign, raw_value, mrl = r["AnalyticalResultsSign"], r["AnalyticalResultValue"].strip(), r["MRL"]
                    if sign not in {"<","="} or ((sign=="=") != bool(raw_value)):
                        raise ValueError("Unexpected EPA sign/value combination")
                    if Decimal(mrl)<=0 or (raw_value and Decimal(raw_value)<Decimal(mrl)):
                        raise ValueError("Unexpected reporting limit or value below the reportable limit")
                    pid = r["PWSID"]
                    if not re.fullmatch(r"NC[0-9]{7}" if in_nc_release else r"[A-Za-z0-9]{9}", pid):
                        raise ValueError(f"Unexpected NC PWSID {pid}")
                    key = (pid,r["FacilityID"],r["SamplePointID"],r["SampleID"],r["Contaminant"])
                    if key in seen:
                        raise ValueError(f"Duplicate EPA analytical result key {key}")
                    seen.add(key)
                    d = datetime.strptime(r["CollectionDate"],"%m/%d/%Y").date().isoformat()
                    results[pid].append([d,r["FacilityID"],r["SamplePointID"],r["SampleID"],r["Contaminant"],
                                         r["MethodID"],mrl,sign,raw_value or None])
                    systems[pid] = r["PWSName"]
                    analytes.add(r["Contaminant"])
                    found += int(in_nc_release)
                    supplement += int(not in_nc_release)
            if found or supplement:
                members.append({"name":member,"ncRows":found,"supplementalRows":supplement,"memberDate":date(*z.getinfo(member).date_time[:3]).isoformat()})
    if analytes != CHEMICALS or not excluded or not results:
        raise ValueError("Missing expected UCMR 5 analytes, lithium check or systems")
    return results, systems, excluded, members


def sdwis_crosswalk(path, county_ids):
    crosswalk = {}
    with zipfile.ZipFile(path) as z:
        name = next(n for n in z.namelist() if n.upper().endswith("SDWA_SYSTEM_SEARCH.CSV"))
        with z.open(name) as raw, io.TextIOWrapper(raw,encoding="cp1252",newline="") as rows:
            for row in csv.DictReader(rows):
                pid = row["PWSID"]
                fips = sorted(set(re.findall(r"(?<!\d)\d{5}(?!\d)",row["FIPS_CODES"])) & county_ids)
                if not (pid.startswith("NC") or row["STATE_CODE"]=="NC" or fips):
                    continue
                if pid in crosswalk:
                    raise ValueError(f"Duplicate SDWIS system {pid}")
                crosswalk[pid] = {"fips":fips,"echoCounties":row["COUNTIES_SERVED"],"echoFips":row["FIPS_CODES"],
                                  "echoReport":row["DFR_URL"],"echoName":row["PWS_NAME"],"stateCode":row["STATE_CODE"]}
        version = {"name":name,"memberDate":date(*z.getinfo(name).date_time[:3]).isoformat()}
    return crosswalk, version


def monitor(stage, sources):
    paths = {n:sources.get(n,URLS[n]) for n in ("ucmr.zip","sdwis.zip","counties.zip","nc-directory.html")}
    counties, geometry = census_map(paths["counties.zip"])
    crosswalk, echo_member = sdwis_crosswalk(paths["sdwis.zip"], set(counties))
    supplemental_ids = {k for k in crosswalk if not k.startswith("NC")}
    results, systems, lithium, parts = load_results(paths["ucmr.zip"], supplemental_ids)
    supplemental = []
    for pid in sorted(supplemental_ids & set(systems)):
        rows = sorted(results.pop(pid))
        name = systems.pop(pid)
        supplement = {"id":pid, "name":name,"results":len(rows),"reported":sum(r[7]=="=" for r in rows),
                      "first":rows[0][0],"last":rows[-1][0],"supplemental":True,"stateCounty":None, **crosswalk[pid]}
        supplemental.append(supplement)
        write_json(stage/"systems"/f"{pid}.json",{"id":pid,"columns":COLUMNS,"rows":rows})
    write_json(stage/"supplemental.json",supplemental)
    state = DirectoryTable()
    state.feed(paths["nc-directory.html"].read_text(encoding="utf-8",errors="replace"))
    if not state.rows:
        raise ValueError("NC directory table changed; previous edition retained")
    stats = {"systems":len(systems),"withDetection":0,"results":0,"reported":0,
             "analytes":len(CHEMICALS),"excludedLithium":lithium,"unmappedSystems":[],
             "stateDirectoryMatches":0,"stateDirectoryConflicts":[],"stateDirectoryMissing":[],
             "supplementalSystems":len(supplemental),"supplementalResults":sum(s["results"] for s in supplemental)}
    system_summaries = []
    first, last = None, None
    totals = Counter()
    ncsums = defaultdict(list)
    export = stage/"results.csv.gz"
    with export.open("wb") as binary, gzip.GzipFile(filename="",fileobj=binary,mode="wb",mtime=0) as gz, io.TextIOWrapper(gz,encoding="utf-8",newline="") as out:
        writer=csv.writer(out,lineterminator="\n")
        writer.writerow(["pwsid","system_name"]+COLUMNS)
        for pid, name in sorted(systems.items()):
            items = sorted(results[pid])
            geo = crosswalk.get(pid,{"fips":[],"echoCounties":None,"echoFips":None,"echoReport":None,"echoName":None})
            county_names = {counties[k]["name"].casefold() for k in geo["fips"]}
            nc_names = sorted(state.rows.get(pid,()))
            nc_county = ", ".join(nc_names) or None
            if nc_names:
                stats["stateDirectoryMatches"] += 1
                if {n.casefold() for n in nc_names} != county_names:
                    stats["stateDirectoryConflicts"].append(pid)
            else:
                stats["stateDirectoryMissing"].append(pid)
            if not geo["fips"]:
                stats["unmappedSystems"].append(pid)
            positives = [r for r in items if r[7]=="="]
            n, d = len(items), len(positives)
            stats["results"] += n
            stats["reported"] += d
            stats["withDetection"] += int(bool(d))
            first = min(first or items[0][0],items[0][0])
            last = max(last or items[-1][0],items[-1][0])
            for row in items:
                writer.writerow([pid,name]+row)
                totals[row[0][:4]] += 1
            system = {"id":pid,"name":name,"results":n,"reported":d,"first":items[0][0],"last":items[-1][0],
                      "stateCounty":nc_county, **geo}
            system_summaries.append(system)
            for k in geo["fips"]:
                county = counties[k]
                county["systems"] += 1
                county["withDetection"] += int(bool(d))
                county["results"] += n
                county["reported"] += d
                ncsums[k].append(system)
            write_json(stage/"systems"/f"{pid}.json",{"id":pid,"columns":COLUMNS,"rows":items})
    stats.update({"firstCollection":first,"lastCollection":last,"resultsByYear":dict(sorted(totals.items())),
                  "mappedCounties":sum(c["systems"]>0 for c in counties.values()),
                  "countiesWithDetection":sum(c["reported"]>0 for c in counties.values())})
    if sum(c["systems"]>0 for c in counties.values()) == 0 or len(state.rows)<len(systems):
        raise ValueError("Invalid directory or county join")
    province = {"asOf":sources.as_of.isoformat(),"sources":dict(sources.receipts),
                "analyticalMembers":parts,"sdwisMember":echo_member,"scope":"Main counts = UCMR5 State=NC; 29 PFAS; EP entry points. Supplemental = other UCMR primacy codes whose PWSID has NC state or NC county in SDWIS.",
                "outputSha256":hashlib.sha256(export.read_bytes()).hexdigest()}
    routes = []
    for k,c in counties.items():
        write_json(stage/"counties"/f"{k}.json",sorted(ncsums[k],key=lambda s:s["name"]))
        routes.append({"path":"counties/"+c["slug"],"title":c["name"]+" County drinking water",
                       "description":f"{c['systems']} reporting water systems linked to {c['name']} County. "
                                     f"{c['withDetection']} had at least one reportable UCMR 5 PFAS result."})
    write_json(stage/"monitoring.json",{"asOf":sources.as_of.isoformat(),"coverage":stats,"counties":list(counties.values())})
    write_json(stage/"geometry.json",geometry)
    write_json(stage/"provenance.json",province,True)
    write_json(stage/"systems.json",system_summaries)
    write_json(stage/"routes.json",routes)
    print(f"Built {stats['results']:,} analyte results, {stats['systems']} systems, {stats['mappedCounties']} linked counties.")


class NewsLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.url = None
        self.text = []
        self.items = {}

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            link = dict(attrs).get("href","")
            if re.match(r"^/news/press-releases/\d{4}/\d{2}/\d{2}/[^?#]+$", link):
                self.url = urljoin(NEWS,link)
                self.text = []

    def handle_data(self, text):
        if self.url:
            self.text.append(text)

    def handle_endtag(self, tag):
        if tag == "a" and self.url:
            label = " ".join("".join(self.text).split())
            if label:
                self.items[self.url] = label
            self.url = None


def water_news(stage, sources):
    source = sources.get("news.html", NEWS, 3_000_000)
    parser = NewsLinks()
    parser.feed(source.read_text(encoding="utf-8"))
    items = []
    for url,title in parser.items.items():
        day = re.search(r"/press-releases/(\d{4})/(\d{2})/(\d{2})/",url)
        published = date(*map(int,day.groups()))
        if published <= sources.as_of:
            items.append({"date":published.isoformat(),"title":title,"url":url})
    if not items:
        raise ValueError("No Water Resources news found; check the DEQ listing template")
    items.sort(key=lambda x:(x["date"],x["url"]),reverse=True)
    write_json(stage/"news.json",{"asOf":sources.as_of.isoformat(),"source":NEWS,"items":items[:20]},True)


def docket_discovery(stage, sources, editorial):
    """Fetch candidate metadata; only editorial decisions can change a published deadline."""
    warnings = []
    for item in editorial["dockets"]:
        if doc := item.get("doc"):
            remote = read_json(sources.get(f"{doc}.json",f"{FED}/{doc}.json",1_000_000))
            if remote["document_number"] != doc or item["id"] not in (remote.get("docket_ids") or []):
                raise ValueError(f"Federal Register identity mismatch on {doc}")
            if remote.get("comments_close_on") != item["closes"]:
                warnings.append({"document":doc,"publishedDeadline":item["closes"],
                                 "apiDeadline":remote.get("comments_close_on")})
    items = {}
    for term in ["PFAS","perfluoroalkyl","polyfluoroalkyl"]:
        params = [("conditions[agencies][]","environmental-protection-agency"),
                  ("conditions[term]",term),("conditions[publication_date][gte]",(sources.as_of-timedelta(days=90)).isoformat()),
                  ("conditions[publication_date][lte]",sources.as_of.isoformat()),("per_page","100"),("order","newest")]
        page = 1
        while True:
            query = f"{FED}.json?" + urlencode(params+[("page",page)])
            data = read_json(sources.get(f"fr-{term}-{page}.json",query,10_000_000))
            for row in data["results"]:
                items[row["document_number"]] = {k:row.get(k) for k in ["document_number","title","publication_date","type","html_url"]}
            if page >= data["total_pages"]:
                break
            page += 1
    write_json(stage/"federal-candidates.json",{"searched":sources.as_of.isoformat(),"scope":"EPA keyword matches in the past 90 days; editorial review required",
               "deadlineChangesToReview":warnings,"items":sorted(items.values(),key=lambda r:r["publication_date"],reverse=True)},True)
    for change in warnings:
        print("EDITOR REVIEW REQUIRED",change,file=sys.stderr)


def assemble(stage):
    # A refresh of one feed reuses the previously published versions of other feeds.
    def src(name):
        path=stage/name
        return read_json(path if path.exists() else DATA/name)
    monitoring=src("monitoring.json")
    news=src("news.json")
    editorial=src("editorial.json")
    write_json(stage/"site.json",{**monitoring,"sources":editorial["sources"],"dockets":editorial["dockets"],
                                  "docketReview":editorial["reviewed"],"news":news["items"],"newsAsOf":news["asOf"]})


def verify(staged=None):
    def path(name):
        candidate=staged/name if staged else None
        return candidate if candidate and candidate.is_file() else DATA/name
    site=read_json(path("site.json"))
    stats=site["coverage"]
    assert len(site["counties"]) == len(read_json(path("routes.json"))) == 100
    assert len(read_json(path("geometry.json"))["paths"]) == 100
    ss=read_json(path("systems.json"))
    assert len(ss)==stats["systems"] and sum(s["results"] for s in ss)==stats["results"]
    assert sum(s["reported"] for s in ss)==stats["reported"]
    assert sum(int(s["reported"]>0) for s in ss)==stats["withDetection"]
    by_id={s["id"]:s for s in ss}
    for c in site["counties"]:
        systems=read_json(path(f"counties/{c['fips']}.json"))
        assert systems==sorted([s for s in ss if c["fips"] in s["fips"]],key=lambda s:s["name"])
        assert len(systems)==c["systems"] and sum(s["reported"] for s in systems)==c["reported"]
        assert sum(s["results"] for s in systems)==c["results"]
        assert sum(s["reported"]>0 for s in systems)==c["withDetection"]
    for pid,s in by_id.items():
        data=read_json(path(f"systems/{pid}.json"))
        assert data["columns"]==COLUMNS and len(data["rows"])==s["results"]
        assert sum(row[7]=="=" for row in data["rows"])==s["reported"]
    with gzip.open(path("results.csv.gz"),mode="rt",encoding="utf-8",newline="") as inp:
        count=det=0
        for row in csv.DictReader(inp):
            assert row["pwsid"] in by_id and row["analyte"] in CHEMICALS
            count+=1
            det+=int(row["sign"]=="=")
    supplement=read_json(path("supplemental.json"))
    assert len(supplement)==stats["supplementalSystems"]
    assert not set(by_id).intersection(s["id"] for s in supplement)
    for s in supplement:
        extra=read_json(path(f"systems/{s['id']}.json"))["rows"]
        assert len(extra)==s["results"] and sum(r[7]=="=" for r in extra)==s["reported"]
    assert count==stats["results"] and det==stats["reported"]
    assert hashlib.sha256(path("results.csv.gz").read_bytes()).hexdigest()==read_json(path("provenance.json"))["outputSha256"]
    print(f"Verified all 100 county pages, {len(ss)} system files and the {count:,}-row download.")


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--mode",choices=["all","monitoring","news","dockets","validate"],default="all")
    args=ap.parse_args()
    if args.mode=="validate":
        verify()
        return
    today=datetime.now(ZoneInfo("America/New_York")).date()
    # A single local lock covers edition generation and the publication of checked-in data.
    # Git commits are made only after this command exits successfully.
    with (ROOT/".atlas-refresh.lock").open("a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        with tempfile.TemporaryDirectory(prefix=".atlas-stage-",dir=ROOT) as work:
            temp=Path(work)
            source_dir=temp/"sources"
            stage=temp/"edition"
            source_dir.mkdir()
            stage.mkdir()
            sources=Sources(source_dir,today)
            if args.mode in {"all","monitoring"}:
                monitor(stage,sources)
            if args.mode in {"all","news"}:
                water_news(stage,sources)
            if args.mode in {"all","dockets"}:
                docket_discovery(stage,sources,read_json(DATA/"editorial.json"))
            assemble(stage)
            verify(stage)
            outputs=sorted([p for p in stage.rglob("*") if p.is_file()],key=lambda p:(p.name=="site.json",p))
            for p in outputs:
                target=DATA/p.relative_to(stage)
                target.parent.mkdir(parents=True,exist_ok=True)
                os.replace(p,target)
            if args.mode in {"all","monitoring"}:
                live_ids={s["id"] for s in read_json(DATA/"systems.json")}
                live_ids.update(s["id"] for s in read_json(DATA/"supplemental.json"))
                for old in (DATA/"systems").glob("*.json"):
                    if old.stem not in live_ids:
                        old.unlink()


if __name__=="__main__":
    main()
