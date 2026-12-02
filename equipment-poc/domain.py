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
        try:
            detail=json.loads(e.read())
            print("Cloudflare error codes:", [(x.get("code"),str(x.get("message",""))[:200]) for x in detail.get("errors",[])])
        except Exception:
            pass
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
host="equipment-demo.longislandphotoco.com"
zone="longislandphotoco.com"
domains=api(f"/accounts/{account}/workers/domains")["result"]
for d in domains:
    if d.get("hostname")==host:
        if d.get("service")==service:
            print("Existing prototype domain: https://"+host)
            raise SystemExit(0)
        raise SystemExit("Requested hostname already belongs to another Worker; no changes made")
zones=pages("/zones?"+urllib.parse.urlencode({"account.id":account,"status":"active","name":zone}))
matches=[z for z in zones if z["name"]==zone]
if len(matches)!=1: raise SystemExit("Requested zone not accessible")
zid=matches[0]["id"]
records=pages(f"/zones/{zid}/dns_records")
if any(r.get("name") in (host,"*."+zone) for r in records):
    raise SystemExit("Existing hostname or wildcard DNS record detected; no changes made")
routes=api(f"/zones/{zid}/workers/routes")["result"]
import fnmatch
for r in routes:
    p=r.get("pattern","").split("://")[-1].split("/")[0]
    if fnmatch.fnmatch(host,p):
        raise SystemExit("Existing Worker route overlaps requested hostname; no changes made")
result=api(f"/accounts/{account}/workers/domains","PUT",{"hostname":host,"service":service,"zone_id":zid,"environment":"production"})["result"]
if result.get("hostname")!=host or result.get("service")!=service: raise SystemExit("Unexpected custom domain response")
print("Prototype domain attached: https://"+host)
