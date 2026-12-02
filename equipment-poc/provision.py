import json, os, urllib.request, urllib.error
from pathlib import Path
account=os.environ["CLOUDFLARE_ACCOUNT_ID"]
token=os.environ["CLOUDFLARE_API_TOKEN"]
name="equipment-checkout-poc"
base=f"https://api.cloudflare.com/client/v4/accounts/{account}/d1/database"
def api(url, method="GET", payload=None):
    req=urllib.request.Request(url, data=json.dumps(payload).encode() if payload is not None else None, method=method, headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"})
    try:
        with urllib.request.urlopen(req,timeout=30) as res: data=json.load(res)
    except urllib.error.HTTPError as e:
        raise SystemExit(f"Cloudflare API request failed: HTTP {e.code}") from None
    if not data.get("success"): raise SystemExit("Cloudflare API rejected request")
    return data["result"]
matches=[d for d in api(base+"?name="+name) if d.get("name")==name]
if len(matches)>1: raise SystemExit("Ambiguous database name; refusing deployment")
db=matches[0] if matches else api(base,"POST",{"name":name})
if db.get("name")!=name or not db.get("uuid"): raise SystemExit("Invalid database response")
p=Path("wrangler.jsonc")
config=json.loads(p.read_text())
assert config["name"]==name and config["d1_databases"][0]["database_name"]==name
config["d1_databases"][0]["database_id"]=db["uuid"]
p.write_text(json.dumps(config,indent=2)+"\n")
print("Dedicated demo database configured; no DNS records changed.")
