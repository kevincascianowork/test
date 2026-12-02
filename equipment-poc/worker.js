const accounts={manager:{role:'manager',salt:'2ec6d3ba8a943447a302a66bd51fb58e',hash:'a9d15f54286d7bb84487b44fd2c4adeb5f3b1065fccc09de33e93fdd36306ef1'},member:{role:'member',salt:'d95a3b4ff36f33db727e1999faf75756',hash:'c9f1feab7bc8ff77af5161d22a2991da47d82a087ce89a02dd000dc4d588c93e'}};
const enc=new TextEncoder(),hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join(''),bytes=s=>Uint8Array.from(s.match(/../g),x=>parseInt(x,16));
const digest=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
const json=(body,status=200,headers={})=>Response.json(body,{status,headers:{'Cache-Control':'no-store',...headers}});
const cookie=(v,max)=>'equipment_session='+v+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+max;
async function identity(req,db){const t=req.headers.get('Cookie')?.match(/(?:^|; )equipment_session=([a-f0-9]{64})(?:;|$)/)?.[1];if(!t)return null;const s=await db.prepare('SELECT username FROM live_sessions WHERE token_hash=? AND expires>?').bind(await digest(t),Date.now()).first();return s&&accounts[s.username]?{username:s.username,role:accounts[s.username].role,token:t}:null}
export default {async fetch(req,env){
 const u=new URL(req.url),db=env.DB;
 if(!u.pathname.startsWith('/api/'))return env.ASSETS.fetch(req);
 try{
 if(req.method==='POST'&&req.headers.get('Origin')!==u.origin)return json({error:'Origin rejected'},403);
 if(req.method==='POST'&&u.pathname==='/api/login'){
 const {username,password}=await req.json();if(typeof username!=='string'||typeof password!=='string'||password.length>200)return json({error:'Invalid credentials'},400);
 const ip=await digest(req.headers.get('CF-Connecting-IP')||'unknown'),now=Date.now();
 const attempt=await db.prepare('INSERT INTO login_attempts(ip_hash,count,window) VALUES(?,1,?) ON CONFLICT(ip_hash) DO UPDATE SET count=CASE WHEN window<? THEN 1 ELSE count+1 END,window=CASE WHEN window<? THEN excluded.window ELSE window END RETURNING count').bind(ip,now,now-900000,now-900000).first();
 if(attempt.count>12)return json({error:'Too many login attempts. Try in 15 minutes.'},429);
 const a=accounts[username];if(!a)return json({error:'Invalid credentials'},401);
 const k=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);const h=hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:bytes(a.salt),iterations:100000},k,256));
 if(h!==a.hash)return json({error:'Invalid credentials'},401);
 const token=hex(crypto.getRandomValues(new Uint8Array(32)));await db.prepare('INSERT INTO live_sessions VALUES(?,?,?)').bind(await digest(token),username,now+86400000).run();return json({username,role:a.role},200,{'Set-Cookie':cookie(token,86400)});
 }
 const me=await identity(req,db);
 if(!me)return json({error:'Sign in required'},401);
 if(req.method==='GET'&&u.pathname==='/api/me')return json({username:me.username,role:me.role});
 if(req.method==='POST'&&u.pathname==='/api/logout'){await db.prepare('DELETE FROM live_sessions WHERE token_hash=?').bind(await digest(me.token)).run();return json({ok:true},200,{'Set-Cookie':cookie('',0)});}
 if(req.method==='GET'&&u.pathname==='/api/inventory'){const a=await db.prepare('SELECT * FROM live_assets ORDER BY name').all();const h=await db.prepare('SELECT live_events.*,live_assets.name FROM live_events JOIN live_assets ON live_assets.id=live_events.asset_id ORDER BY at DESC,id DESC LIMIT 100').all();return json({assets:a.results,history:h.results});}
 if(req.method==='GET'&&u.pathname==='/api/vision'){
 const rows=await db.prepare('SELECT id,asset_id,model,vector FROM live_vision_refs ORDER BY created_at,id LIMIT 400').all();
 return json({references:rows.results.map(r=>({...r,vector:JSON.parse(r.vector)}))});
 }
 if(req.method==='POST'&&u.pathname==='/api/vision'){
 if(me.role!=='manager')return json({error:'Manager access required'},403);
 const {assetId,model,vector}=await req.json();
 if(typeof assetId!=='string'||model!=='mobilenet-v3-small-float32-v1'||!Array.isArray(vector)||vector.length<16||vector.length>2048||vector.some(v=>typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>1.01))return json({error:'Invalid visual reference'},400);
 const norm=vector.reduce((n,v)=>n+v*v,0);
 if(norm<0.8||norm>1.2)return json({error:'Invalid visual reference normalization'},400);
 const id=crypto.randomUUID(),result=await db.prepare('INSERT INTO live_vision_refs(id,asset_id,model,vector) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM live_assets WHERE id=?) AND (SELECT count(*) FROM live_vision_refs WHERE asset_id=?)<4 AND (SELECT count(*) FROM live_vision_refs)<400').bind(id,assetId,model,JSON.stringify(vector),assetId,assetId).run();
 if(!result.meta.changes)return json({error:'Asset not found or reference limit reached (4 per asset, 400 total).'},409);
 return json({ok:true,id},201);
 }
 if(req.method==='POST'&&u.pathname==='/api/assets'){
 if(me.role!=='manager')return json({error:'Manager access required'},403);
 const {name,serial,category}=await req.json();
 if(typeof name!=='string'||name.trim().length<2||name.length>80||typeof serial!=='string'||!/^[A-Z0-9][A-Z0-9 ._\/-]{0,63}$/.test(serial)||!['Camera','Lens','Audio','Lighting','Support','Computer','Other'].includes(category))return json({error:'Enter a valid equipment name, serial and category.'},400);
 const id=crypto.randomUUID(),result=await db.prepare('INSERT INTO live_assets(id,name,serial,category) SELECT ?,?,?,? WHERE (SELECT count(*) FROM live_assets)<1000 AND NOT EXISTS(SELECT 1 FROM live_assets WHERE serial=? AND name=? COLLATE NOCASE) ON CONFLICT(name,serial) DO NOTHING').bind(id,name.trim(),serial,category,serial,name.trim()).run();
 if(!result.meta.changes)return json({error:'Asset already exists or inventory limit reached.'},409);return json({ok:true,id},201);
 }
 if(req.method==='POST'&&u.pathname==='/api/transaction'){
 const {id,action,requestId}=await req.json(),actor=me.username;
 if(!['checkout','return'].includes(action)||typeof id!=='string'||typeof requestId!=='string'||!/^[a-f0-9-]{36}$/.test(requestId))return json({error:'Invalid request'},400);
 const existing=await db.prepare('SELECT * FROM live_events WHERE id=?').bind(requestId).first();if(existing)return existing.asset_id===id&&existing.actor===actor&&existing.action===action?json({ok:true,replayed:true}):json({error:'Request ID conflict'},409);
 const next=action==='checkout'?actor:null,predicate=action==='checkout'?'holder IS NULL':'holder = ?',params=action==='checkout'?[requestId,id,actor,action,id]:[requestId,id,actor,action,id,actor];
 const insert=db.prepare('INSERT INTO live_events(id,asset_id,actor,action) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM live_assets WHERE id=? AND '+predicate+') ON CONFLICT(id) DO NOTHING').bind(...params);
 const update=db.prepare('UPDATE live_assets SET holder=? WHERE id=? AND changes()=1 AND EXISTS(SELECT 1 FROM live_events WHERE id=? AND asset_id=? AND actor=? AND action=?)').bind(next,id,requestId,id,actor,action);
 const result=await db.batch([insert,update]);if(result[0].meta.changes===1)return json({ok:true});
 const replay=await db.prepare('SELECT * FROM live_events WHERE id=?').bind(requestId).first();if(replay&&replay.asset_id===id&&replay.actor===actor&&replay.action===action)return json({ok:true,replayed:true});
 return json({error:'Equipment unavailable or not assigned to you. Refresh and retry.'},409);
 }
 return json({error:'Not found'},404);
 }catch(e){return json({error:'Service unavailable. No successful transaction was confirmed.'},500);}
}};
