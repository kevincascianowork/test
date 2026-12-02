// Browser-local inference. The models and runtime are downloaded as static assets;
// only numerical visual references, never photographs, are sent when teaching.
export const MODEL='mobilenet-v3-small-float32-v1';
const BASE='/vision-runtime';
let runtime, embedder, classifier;
async function engine(){
  if(!runtime) runtime=(async()=>{
    const lib=await import(BASE+'/vision_bundle.mjs');
    const files=await lib.FilesetResolver.forVisionTasks(BASE+'/wasm');
    return {lib,files};
  })().catch(e=>{runtime=null;throw e});
  return runtime;
}
async function getEmbedder(){
  if(!embedder) embedder=(async()=>{
    const {lib,files}=await engine();
    return lib.ImageEmbedder.createFromOptions(files,{baseOptions:{modelAssetPath:BASE+'/embedder.tflite',delegate:'CPU'},runningMode:'IMAGE',l2Normalize:true,quantize:false});
  })().catch(e=>{embedder=null;throw e});
  return embedder;
}
async function getClassifier(){
  if(!classifier) classifier=(async()=>{
    const {lib,files}=await engine();
    return lib.ImageClassifier.createFromOptions(files,{baseOptions:{modelAssetPath:BASE+'/classifier.tflite',delegate:'CPU'},runningMode:'IMAGE',maxResults:3,scoreThreshold:0.20});
  })().catch(e=>{classifier=null;throw e});
  return classifier;
}
export async function embedding(image){
  const e=await getEmbedder(),result=e.embed(image);
  const vector=result.embeddings?.[0]?.floatEmbedding;
  if(!vector?.length)throw Error('No visual features detected.');
  return Array.from(vector,x=>Math.round(x*100000)/100000);
}
export async function classify(image){
  const c=await getClassifier(),result=c.classify(image);
  return (result.classifications?.[0]?.categories||[]).map(x=>({label:x.displayName||x.categoryName,score:x.score})).filter(x=>x.label);
}
export function cosine(a,b){
  if(!Array.isArray(a)||!Array.isArray(b)||a.length!==b.length||!a.length)return -1;
  let dot=0,x=0,y=0;
  for(let i=0;i<a.length;i++){dot+=a[i]*b[i];x+=a[i]*a[i];y+=b[i]*b[i]}
  return x&&y?dot/Math.sqrt(x*y):-1;
}
export function rankReferences(vector,references,assets){
  const byId=new Map(assets.map(a=>[a.id,a])), models=new Map();
  for(const ref of references){
    const a=byId.get(ref.asset_id);
    if(!a||ref.model!==MODEL)continue;
    const key=JSON.stringify([a.name.toUpperCase(),a.category]);
    const score=cosine(vector,ref.vector),previous=models.get(key);
    if(!previous||score>previous.score)models.set(key,{name:a.name,category:a.category,score,key});
  }
  return [...models.values()].sort((a,b)=>b.score-a.score);
}
// These conservative prototype thresholds are not calibrated probabilities.
export function visualSuggestion(ranked){
  const top=ranked[0],runner=ranked[1];
  if(!top||top.score<.78)return null;
  if(runner&&top.score-runner.score<.06)return {ambiguous:true,candidates:ranked.filter(r=>top.score-r.score<.06).slice(0,3)};
  return {name:top.name,category:top.category,score:top.score};
}
export function gearCategory(label){
  const s=String(label||'').toLowerCase();
  if(/^(camera|lens|audio|lighting|support|computer|other)$/.test(s))return s.charAt(0).toUpperCase()+s.slice(1);
  if(/camera lens|camera lens cap|zoom lens|lens cap/.test(s))return 'Lens';
  if(/reflex camera|digital camera|polaroid camera|photographic camera|video camera|^camera$|camcorder/.test(s))return 'Camera';
  if(/microphone|loudspeaker|headphone|earphone/.test(s))return 'Audio';
  if(/spotlight|studio light|flashlight|lamp/.test(s))return 'Lighting';
  if(/tripod|monopod/.test(s))return 'Support';
  if(/laptop|notebook computer|desktop computer|computer|monitor|keyboard/.test(s))return 'Computer';
  return '';
}
export function serialCandidates(raw){
  const found=new Set();
  for(const line of String(raw||'').split(/\r?\n/)){
    const match=line.match(/(?:\bS\s*[/.-]?\s*N\b|\bSERIAL(?:\s*(?:NUMBER|NO\.?|#))?)(?:\s*[:#=.-]?\s*)([A-Z0-9][A-Z0-9._/-]{3,63})(?![A-Z0-9._/-])/i);
    if(match&&/\d/.test(match[1]))found.add(match[1].toUpperCase());
  }
  return [...found];
}
export function exactSerialMatches(assets,values,text=''){
  const norm=s=>String(s).trim().toUpperCase();
  const valuesSet=new Set(values.map(norm));
  // Whole token boundaries avoid matching a substring of a longer serial.
  const tokens=new Set(String(text).toUpperCase().match(/[A-Z0-9][A-Z0-9._/-]*/g)||[]);
  const labelled=new Set(serialCandidates(text));
  return assets.filter(a=>{const s=norm(a.serial);return valuesSet.has(s)||labelled.has(s)||tokens.has(s)});
}

// Intake must not silently confuse UPC/GTIN barcodes with manufacturer serials.
// Explicitly labelled serials can prefill; other decoded values are selectable suggestions.
export function intakeSerials(raw,barcodes=[]){
  const clean=s=>String(s??'').trim().toUpperCase();
  const valid=s=>/^[A-Z0-9][A-Z0-9 ._/-]{0,63}$/.test(s)&&/\d/.test(s);
  const labelled=serialCandidates(raw);
  const suggested=new Map();
  const add=(value,source)=>{value=clean(value);if(valid(value)&&!suggested.has(value))suggested.set(value,{value,source})};
  labelled.forEach(s=>add(s,'Labelled serial'));
  barcodes.forEach(s=>add(s,'Barcode — verify this is the serial'));
  // Unlabelled OCR tokens are not auto-filled, but useful for engraved serials.
  for(const token of String(raw||'').toUpperCase().match(/[A-Z0-9][A-Z0-9._/-]{3,63}/g)||[]){
    if(/\d/.test(token))add(token,'Printed text — verify');
  }
  return {prefill:labelled.length===1?labelled[0]:null,candidates:[...suggested.values()].slice(0,8),ambiguous:labelled.length>1};
}
export function printedModel(raw){
  const lines=String(raw||'').split(/\r?\n/),models=new Set();
  for(const line of lines){
    const m=line.match(/\bMODEL(?:\s+(?:NO\.?|NUMBER))?\s*[:#]?\s*([A-Z0-9][A-Z0-9._/-]{1,31}(?:\s+[A-Z0-9][A-Z0-9._/-]{0,15})?)/i);
    if(m){let val=m[1].trim().replace(/\s+(?:S\/N|SERIAL|SN|INPUT|MADE|FCC)$/i,'');if(/\d/.test(val))models.add(val)}
  }
  if(models.size!==1)return '';
  // Prefix only a brand actually present in OCR text; do not invent a manufacturer.
  const brands=String(raw).match(/\b(?:SONY|NIKON|CANON|FUJIFILM|PANASONIC|OLYMPUS|TAMRON|SIGMA|GODOX|APUTURE|SENNHEISER|SHURE|RODE|DJI|MANFROTTO|ZOOM|BLACKMAGIC)\b/gi)||[];
  const uniques=[...new Set(brands.map(s=>s.toUpperCase()))],model=[...models][0];
  return uniques.length===1&&!model.toUpperCase().startsWith(uniques[0])?uniques[0]+' '+model:model;
}
