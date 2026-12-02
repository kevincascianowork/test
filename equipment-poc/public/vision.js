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
  const s=label.toLowerCase();
  if(/camera lens|camera lens cap|zoom lens|lens cap/.test(s))return 'Lens';
  if(/reflex camera|digital camera|polaroid camera|camera|camcorder/.test(s))return 'Camera';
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
