import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../worker.js';
const sq=new DatabaseSync(':memory:');
sq.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
const DB={prepare(sql){
 return {bind(...params){return {async first(){return sq.prepare(sql).get(...params)},async all(){return {results:sq.prepare(sql).all(...params)}},async run(){const r=sq.prepare(sql).run(...params);return {meta:{changes:Number(r.changes)}}}}},async all(){return {results:sq.prepare(sql).all()}}}
}};
const host='https://equipment.example';
const tok={manager:'a'.repeat(64),member:'b'.repeat(64)};
for(const [username,t] of Object.entries(tok)){
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(t))),v=>v.toString(16).padStart(2,'0')).join('');
 sq.prepare('INSERT INTO live_sessions VALUES(?,?,?)').run(hash,username,Date.now()+86400000);
}
async function request(path,role,body){return worker.fetch(new Request(host+path,{method:body===undefined?'GET':'POST',headers:{...(role?{Cookie:'equipment_session='+tok[role]}:{}),Origin:host,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),{DB})}
test('visual references require authentication and manager-only writes; no photo data',async()=>{
 const created=await request('/api/assets','manager',{name:'Local test camera',serial:'000123',category:'Camera'});
 assert.equal(created.status,201);const {id}=await created.json();
 const vector=Array(16).fill(.25),data={assetId:id,model:'mobilenet-v3-small-float32-v1',vector};
 assert.equal((await request('/api/vision',null)).status,401);
 assert.equal((await request('/api/vision','member',data)).status,403);
 assert.equal((await request('/api/vision','manager',{...data,vector:[1,2]})).status,400);
 assert.equal((await request('/api/vision','manager',{...data,assetId:'not-found'})).status,409);
 for(let i=0;i<4;i++)assert.equal((await request('/api/vision','manager',data)).status,201);
 assert.equal((await request('/api/vision','manager',data)).status,409);
 const r=await request('/api/vision','member');assert.equal(r.status,200);
 const {references}=await r.json();assert.equal(references.length,4);assert.equal(references[0].asset_id,id);assert.deepEqual(references[0].vector,vector);assert.equal(references[0].photo,undefined);
 const inv=await (await request('/api/inventory','member')).json();
 assert.equal(inv.assets.length,1);assert.equal(inv.assets[0].holder,null);assert.equal(inv.history.length,0);
});

test('only managers may add assets; duplicate model+serial is rejected case-insensitively',async()=>{
 const body={name:'Local test lens',serial:'000987',category:'Lens'};
 assert.equal((await request('/api/assets','member',body)).status,403);
 assert.equal((await request('/api/assets','manager',body)).status,201);
 assert.equal((await request('/api/assets','manager',{...body,name:'LOCAL TEST LENS'})).status,409);
 // The same serial on another model remains legitimate.
 assert.equal((await request('/api/assets','manager',{...body,name:'Different local model'})).status,201);
});
