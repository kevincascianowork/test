import os,json,urllib.request,urllib.error,urllib.parse
account=os.environ["CLOUDFLARE_ACCOUNT_ID"]
token=os.environ["CLOUDFLARE_API_TOKEN"]
base="https://api.cloudflare.com/client/v4"
service="equipment-checkout-poc"
def api(path,method="GET",payload=None):
    req=urllib.request.Request(base+path,data=json.dumps(payload).encode() if payload is not None else None,method=method,headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"})
    try:
        with urllib.request.urlopen(req,timeout=30) as r: d=json.load(r)
    except urllib.error.HTTPError as e:
        raise SystemExit(f"Cloudflare API {method} {path.split(chr(63))[0].replace(account, chr(42)*3)} failed: HTTP {e.code}; refusing to modify domains.") from None
    if not d.get("success"): raise SystemExit("Cloudflare API rejected request")
    return d
def pages(path):
    result=[]
    for page in range(1,101):
        d=api(path+("&" if "?" in path else "?")+f"page={page}&per_page=100")
        result.extend(d["result"])
        info=d.get("result_info",{})
        if page>=info.get("total_pages",1): return result
    raise SystemExit("Pagination limit; refusing to modify domains")
domains=api(f"/accounts/{account}/workers/domains")["result"]
existing=[x for x in domains if x.get("service")==service]
if existing:
    print("Existing prototype domain: https://"+existing[0]["hostname"])
    raise SystemExit(0)
zones=pages("/zones?"+urllib.parse.urlencode({"account.id":account,"status":"active"}))
candidates=[]
for z in zones:
    name=z["name"]
    if any(x in name.lower() for x in ("easternlight","longislandphoto","kevincasciano","landsystems")): continue
    zid=z["id"]
    try:
        records=pages(f"/zones/{zid}/dns_records")
        routes=api(f"/zones/{zid}/workers/routes")["result"]
    except SystemExit as e:
        if "HTTP 403" not in str(e): raise
        print("Skipping a zone without sufficient DNS/route read permission.")
        continue
    if routes or any(d.get("zone_id")==zid for d in domains): continue
    if any(r["type"] in ("A","AAAA","CNAME","HTTPS","SVCB") for r in records): continue
    host="equipment-demo."+name
    if any(r.get("name") in (host,"*."+name) for r in records): continue
    candidates.append((len(records),name,zid,host))
if not candidates:
    print("No clearly unused active zone found. Existing sites and DNS have not been modified.")
    raise SystemExit(0)
_,name,zid,host=sorted(candidates)[0]
result=api(f"/accounts/{account}/workers/domains","PUT",{"hostname":host,"service":service,"zone_id":zid,"environment":"production"})["result"]
if result.get("hostname")!=host or result.get("service")!=service: raise SystemExit("Unexpected custom domain response")
print("Prototype domain attached: https://"+host)
