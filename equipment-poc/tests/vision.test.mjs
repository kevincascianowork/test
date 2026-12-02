import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MODEL,cosine,rankReferences,visualSuggestion,gearCategory,serialCandidates,exactSerialMatches} from '../public/vision.js';
const assets=[
 {id:'a',name:'Camera Model A',category:'Camera',serial:'000123'},
 {id:'b',name:'Camera Model A',category:'Camera',serial:'000124'},
 {id:'c',name:'Camera Model B',category:'Camera',serial:'000123'},
 {id:'d',name:'Lens',category:'Lens',serial:'AB.42/01'},
];
test('visual score is not an individual asset selector',()=>{
 const rs=[{asset_id:'a',model:MODEL,vector:[1,0]},{asset_id:'b',model:MODEL,vector:[1,0]},{asset_id:'c',model:MODEL,vector:[0,1]}];
 const ranked=rankReferences([1,0],rs,assets);
 assert.equal(ranked.length,2);assert.equal(visualSuggestion(ranked).name,'Camera Model A');assert.equal(visualSuggestion(ranked).id,undefined);
});
test('similar models and unknown items are rejected as exact visual matches',()=>{
 assert.equal(visualSuggestion([{name:'A',score:.9},{name:'B',score:.86}]).ambiguous,true);
 assert.equal(visualSuggestion([{name:'A',score:.55}]),null);
 assert.equal(cosine([1,0],[0,1]),0);
 assert.equal(cosine([1,0],[1]),-1);
});
test('old model embeddings are ignored',()=>{
 assert.deepEqual(rankReferences([1,0],[{asset_id:'a',model:'old',vector:[1,0]}],assets),[]);
});
test('serial matches preserve leading zeros and ambiguity',()=>{
 assert.deepEqual(exactSerialMatches(assets,['000123']).map(a=>a.id),['a','c']);
 assert.deepEqual(exactSerialMatches(assets,['123']),[]);
 assert.deepEqual(exactSerialMatches(assets,[],'S/N 0001234'),[]);
 assert.deepEqual(exactSerialMatches(assets,[],'Serial: AB.42/01').map(a=>a.id),['d']);
 assert.deepEqual(exactSerialMatches(assets,[],'serial: 000124').map(a=>a.id),['b']);
});
test('recognize only labelled serials for intake',()=>{
 assert.deepEqual(serialCandidates('MODEL 24-70\nS/N: 000124'),['000124']);
 assert.deepEqual(serialCandidates('Serial Number: 000123\nS/N: 000124'),['000123','000124']);
 assert.deepEqual(serialCandidates('1234567'),[]);
});
test('generic category suggestion does not invent model',()=>{assert.equal(gearCategory('reflex camera'),'Camera');assert.equal(gearCategory('camera lens'),'Lens');assert.equal(gearCategory('cat'),'')});
test('UI bindings refer to existing controls',()=>{
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
 for(const [,id] of app.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.has(id),'Missing control: '+id);
});

test('manager intake does not mistake a product barcode for a serial',async()=>{
 const {intakeSerials}=await import('../public/vision.js');
 const r=intakeSerials('MODEL ILCE-7RM4\nS/N: 00001234',['012345678905']);
 assert.equal(r.prefill,'00001234');
 assert.ok(r.candidates.some(x=>x.value==='012345678905'&&x.source.startsWith('Barcode')));
 const UPC=intakeSerials('',['012345678905']);
 assert.equal(UPC.prefill,null);assert.equal(UPC.candidates[0].value,'012345678905');
 const multi=intakeSerials('S/N: 000123\nSerial Number: 000124');
 assert.equal(multi.prefill,null);assert.equal(multi.ambiguous,true);
 assert.equal(intakeSerials('AB.42/01').prefill,null);
});
test('printed model suggestion preserves actual markings without inventing a brand',async()=>{
 const {printedModel}=await import('../public/vision.js');
 assert.equal(printedModel('SONY\nMODEL: ILCE-7RM4\nSERIAL: 00001234'),'SONY ILCE-7RM4');
 assert.equal(printedModel('Model No. Z8'),'Z8');
 assert.equal(printedModel('Camera lens 35mm'),'');
 assert.equal(printedModel('MODEL A123\nMODEL B456'),'');
});
test('equipment-only semantic recognition rejects unknown or ambiguous categories',async()=>{
 const {semanticCategory,badgeModel}=await import('../public/equipment-labels.js');
 assert.equal(semanticCategory([1,0],[{category:'Camera',vector:[1,0]},{category:'',vector:[0,1]}]).category,'Camera');
 assert.equal(semanticCategory([0,1],[{category:'Camera',vector:[1,0]},{category:'',vector:[0,1]}]),null);
 assert.equal(semanticCategory([1,0],[{category:'Camera',vector:[1,0]},{category:'Lens',vector:[1,0]}]),null);
 assert.equal(gearCategory('joystick'),'');
 assert.deepEqual(badgeModel('NIKON\nZ 8'),{name:'NIKON Z8',category:'Camera'});
 assert.equal(badgeModel('Z8'),null);
 assert.equal(badgeModel('NIKON 24-70mm'),null);
});
