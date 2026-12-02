const actors=new Set(['Demo Member A','Demo Member B','Demo Manager']);
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export default {async fetch(req,env){
 const u=new URL(req.url);
 if(!u.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
 try{
 if(req.method==='GET'&&u.pathname==='/api/inventory'){const a=await env.DB.prepare('SELECT * FROM assets ORDER BY name').all();const h=await env.DB.prepare('SELECT events.*, assets.name FROM events JOIN assets ON assets.id=events.asset_id ORDER BY at DESC,id DESC LIMIT 100').all();return json({assets:a.results,history:h.results});}
 if(req.method==='POST'&&u.pathname==='/api/assets'){
 if(req.headers.get('Origin')!==u.origin)return json({error:'Origin rejected'},403);
 const {actor,name,serial,category}=await req.json();
 if(actor!=='Demo Manager'||typeof name!=='string'||name.length<2||name.length>80||typeof serial!=='string'||!/^DEMO[A-Z0-9-]{4,24}$/.test(serial)||!['Camera','Lens','Audio','Lighting','Support','Computer','Other'].includes(category))return json({error:'Use the demo manager profile and a fictional DEMO-prefixed serial.'},400);
 const id=crypto.randomUUID();
 const result=await env.DB.prepare('INSERT INTO assets(id,name,serial,category) SELECT ?,?,?,? WHERE (SELECT count(*) FROM assets)<100 ON CONFLICT(name,serial) DO NOTHING').bind(id,name.trim(),serial,category).run();
 if(!result.meta.changes)return json({error:'Asset already exists or demo inventory limit reached.'},409);
 return json({ok:true,id},201);
 }
 if(req.method==='POST'&&u.pathname==='/api/transaction'){
 if(req.headers.get('Origin')!==u.origin)return json({error:'Origin rejected'},403);
 const {id,actor,action,requestId}=await req.json();
 if(!actors.has(actor)||!['checkout','return'].includes(action)||typeof id!=='string'||typeof requestId!=='string'||!/^[a-f0-9-]{36}$/.test(requestId))return json({error:'Invalid request'},400);
 const existing=await env.DB.prepare('SELECT * FROM events WHERE id=?').bind(requestId).first();
 if(existing)return existing.asset_id===id&&existing.actor===actor&&existing.action===action?json({ok:true,replayed:true}):json({error:'Request ID conflict'},409);
 const next=action==='checkout'?actor:null;
 const predicate=action==='checkout'?'holder IS NULL':'holder = ?';
 const params=action==='checkout'?[requestId,id,actor,action,id]:[requestId,id,actor,action,id,actor];
 const insert=env.DB.prepare('INSERT INTO events(id,asset_id,actor,action) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM assets WHERE id=? AND '+predicate+') ON CONFLICT(id) DO NOTHING').bind(...params);
 const update=env.DB.prepare('UPDATE assets SET holder=? WHERE id=? AND changes()=1 AND EXISTS(SELECT 1 FROM events WHERE id=? AND asset_id=? AND actor=? AND action=?)').bind(next,id,requestId,id,actor,action);
 const result=await env.DB.batch([insert,update]);
 if(result[0].meta.changes===1)return json({ok:true});
 const replay=await env.DB.prepare('SELECT * FROM events WHERE id=?').bind(requestId).first();
 if(replay&&replay.asset_id===id&&replay.actor===actor&&replay.action===action)return json({ok:true,replayed:true});
 return json({error:'Equipment unavailable or not assigned to you. Refresh and retry.'},409);
 }
 return json({error:'Not found'},404);
 }catch(e){return json({error:'Demo service unavailable. No successful transaction was confirmed.'},500);}
}};