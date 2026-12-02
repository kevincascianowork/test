// On-device serial OCR: isolate label regions, deskew, boost contrast and rank
// actual high-confidence readings. Never invent, edit or fuzzy-correct serial characters.
import {serialCandidates,printedModel} from './vision.js';
const normalize=s=>String(s??'').trim().toUpperCase();
export const OCR_PASSES=[
  {key:'full',crop:[0,0,1,1],angle:0,scale:1,contrast:false},
  {key:'center',crop:[.05,.32,.95,.68],angle:0,scale:1.65,contrast:true},
  {key:'lower-right',crop:[.167,.424,.935,.771],angle:20,scale:2,contrast:true},
  {key:'lower-right-inverted',crop:[.16,.42,.94,.78],angle:20,scale:2,contrast:true,invert:true},
  {key:'lower-left',crop:[.16,.42,.94,.78],angle:-20,scale:2,contrast:true},
  {key:'center-right',crop:[.05,.28,.95,.76],angle:20,scale:1.65,contrast:true},
  {key:'center-left',crop:[.05,.28,.95,.76],angle:-20,scale:1.65,contrast:true},
  {key:'wide-right',crop:[.16,.42,.94,.78],angle:24,scale:2,contrast:true}
];
export function makeOcrCanvas(source,pass,create=()=>document.createElement('canvas')){
  const [l,t,r,b]=pass.crop,sw=Math.round(source.width*(r-l)),sh=Math.round(source.height*(b-t));
  const rad=pass.angle*Math.PI/180,absCos=Math.abs(Math.cos(rad)),absSin=Math.abs(Math.sin(rad));
  const baseW=sw*absCos+sh*absSin,baseH=sw*absSin+sh*absCos;
  const scale=Math.min(pass.scale,2600/Math.max(baseW,baseH)),w=Math.max(1,Math.round(sw*scale)),h=Math.max(1,Math.round(sh*scale));
  const c=create();c.width=Math.max(1,Math.ceil(w*absCos+h*absSin));c.height=Math.max(1,Math.ceil(w*absSin+h*absCos));
  const ctx=c.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#808080';ctx.fillRect(0,0,c.width,c.height);
  ctx.save();ctx.translate(c.width/2,c.height/2);ctx.rotate(rad);
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
  ctx.drawImage(source,Math.round(source.width*l),Math.round(source.height*t),sw,sh,-w/2,-h/2,w,h);ctx.restore();
  if(pass.contrast){
    const im=ctx.getImageData(0,0,c.width,c.height),d=im.data,hist=new Uint32Array(256);
    for(let i=0;i<d.length;i+=4){const v=Math.round(.299*d[i]+.587*d[i+1]+.114*d[i+2]);d[i]=d[i+1]=d[i+2]=v;hist[v]++}
    const clip=d.length/4*.01;let lo=0,hi=255,total=0;
    while(lo<254&&total+hist[lo]<clip){total+=hist[lo++]}total=0;
    while(hi>lo+1&&total+hist[hi]<clip){total+=hist[hi--]}
    const range=Math.max(24,hi-lo);
    for(let i=0;i<d.length;i+=4){let v=Math.max(0,Math.min(255,Math.round((d[i]-lo)*255/range)));if(pass.invert)v=255-v;d[i]=d[i+1]=d[i+2]=v}
    ctx.putImageData(im,0,0);
  }
  return c;
}
export function tsvWords(tsv){
  return String(tsv||'').split(/\r?\n/).slice(1).flatMap(row=>{
    const a=row.split('\t');if(a.length<12||a[0]!=='5'||!a[11])return [];
    return [{value:normalize(a.slice(11).join('\t')).replace(/[,;:]+$/,''),confidence:Number(a[10]),line:a.slice(1,5).join(':'),left:Number(a[6]),top:Number(a[7]),width:Number(a[8]),height:Number(a[9])}];
  });
}
// Reject dimensions, voltages, model codes and short incidental digits. Clearly labelled
// short serials are still allowed, but unlabelled serial suggestions require stronger evidence.
export function isSerialToken(value,{labelled=false}={}){
  const s=normalize(value);
  if(!/^[A-Z0-9][A-Z0-9._/-]{3,63}$/.test(s)||!/[0-9]/.test(s))return false;
  if(/^(?:\d+(?:\.\d+)?(?:[-–]\d+(?:\.\d+)?)?(?:MM|CM|M|FT|IN|HZ|KHZ|MHZ|V|W|MAH|AH|MA|G|KG|X|F|M\/|FT\/))$/i.test(s))return false;
  if(/\d+\.\d+/.test(s)&&!labelled)return false;
  if(labelled)return true;
  if(/^\d{6,20}$/.test(s))return true;
  const digits=(s.match(/\d/g)||[]).length;
  return /^[A-Z0-9-]{6,24}$/.test(s)&&digits>=4&&digits/s.length>=.5;
}
export function rankOcrReads(reads,{knownSerials=[]}={}){
  const known=new Set(knownSerials.map(normalize)),byValue=new Map();
  function add(value,confidence,labelled,pass){
    const s=normalize(value),c=Number(confidence);
    if(!isSerialToken(s,{labelled})&&!known.has(s))return;
    if(!Number.isFinite(c)||c<55)return;
    const old=byValue.get(s)||{value:s,max:0,passes:new Set(),labelled:false};
    old.max=Math.max(old.max,c);old.passes.add(pass);old.labelled||=labelled;byValue.set(s,old);
  }
  for(const read of reads){
    const words=tsvWords(read.tsv),labelled=new Set(serialCandidates(read.text).filter(v=>isSerialToken(v,{labelled:true})));
    const model=normalize(printedModel(read.text));
    for(const w of words){
      if(model&&model.includes(w.value)&&!labelled.has(w.value))continue;
      add(w.value,w.confidence,labelled.has(w.value),read.key);
    }
    // When metadata is missing or a serial label spans text tokens, preserve only
    // explicitly labelled values, never arbitrary raw strings.
    for(const value of labelled){
      const matching=words.filter(w=>w.value===value);
      const conf=matching.length?Math.max(...matching.map(w=>w.confidence)):Number(read.confidence??(words.length?55:75));
      add(value,conf,true,read.key);
    }
  }
  let all=[...byValue.values()].filter(x=>x.labelled?x.max>=60:(x.max>=80||x.passes.size>=2&&x.max>=60));
  // A partial OCR result may be a prefix/suffix of a fuller strong read. Prefer
  // the complete observed token; never pad or synthesize missing characters.
  all=all.filter(x=>x.labelled||!all.some(y=>y!==x&&y.value.length>x.value.length&&(y.max>=85||y.passes.size>=2&&y.max>=60)&&(y.value.startsWith(x.value)||y.value.endsWith(x.value))));
  const candidates=all.map(x=>({...x,count:x.passes.size,score:x.max+Math.min(3,x.passes.size-1)*9+(x.labelled?28:0)+(known.has(x.value)?8:0)})).sort((a,b)=>b.score-a.score||b.value.length-a.value.length);
  const top=candidates[0],second=candidates[1],unique=top&&(!second||top.score-second.score>=15);
  return {candidates:candidates.slice(0,3).map(x=>({value:x.value,confidence:x.max,count:x.count,labelled:x.labelled,source:x.labelled?'Labelled serial':x.count>=2?'Repeated OCR read':'High-confidence OCR — verify'})),
    prefill:unique&&(top.labelled&&top.max>=65||top.count>=2&&top.max>=85)?top.value:null,
    ambiguous:candidates.length>1&&!unique};
}
export async function scanSerialImage(source,{photo=false,onProgress=()=>{},shouldContinue=()=>true,knownSerials=[]}={}){
  const T=await import('https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/+esm'),worker=await T.createWorker('eng');
  const reads=[];
  try{
    await worker.setParameters({tessedit_pageseg_mode:'11',user_defined_dpi:'300'});
    // Start with the full label for model text, then prioritize the selected region.
    const list=photo?[0,2,3,7,4,1,5,6]:[0,1,2,3,4,5,6,7];
    for(let i=0;i<list.length;i++){
      if(!shouldContinue())break;
      const p=OCR_PASSES[list[i]];onProgress(i+1,list.length);
      const canvas=makeOcrCanvas(source,p);
      const {data}=await worker.recognize(canvas,{}, {text:true,tsv:true});
      reads.push({key:p.key,text:data.text||'',tsv:data.tsv||'',confidence:data.confidence});
      canvas.width=canvas.height=1;
      const ranked=rankOcrReads(reads,{knownSerials});
      // Explicitly labelled strong readings need not run every angle; otherwise
      // obtain independent passes before trusting an unlabelled engraving.
      if(ranked.prefill&&(ranked.candidates[0]?.labelled||(i>=3&&ranked.candidates[0]?.count>=2)))break;
    }
  }finally{await worker.terminate()}
  const result=rankOcrReads(reads,{knownSerials});
  const text=reads.find(r=>printedModel(r.text))?.text||reads[0]?.text||'';
  return {...result,raw:text,passes:reads.length};
}

// Reuse one OCR worker for continuous scanning; manual scans are independent.
// Frame evidence is accumulated over bounded recent time, never across sessions.
let liveWorker=null,liveQueue=Promise.resolve(),liveFailuresUntil=0;
function getLiveWorker(){
  if(Date.now()<liveFailuresUntil)return Promise.reject(Error('OCR warming up'));
  if(!liveWorker)liveWorker=(async()=>{
    const T=await import('https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/+esm');
    const w=await T.createWorker('eng');
    await w.setParameters({tessedit_pageseg_mode:'11',user_defined_dpi:'300'});
    return w;
  })().catch(e=>{liveWorker=null;liveFailuresUntil=Date.now()+15000;throw e});
  return liveWorker;
}
export function warmOcr(){getLiveWorker().catch(()=>{})}
export function liveOcr(source,iteration=0){
  const task=async()=>{
    const w=await getLiveWorker();
    // Alternate full, center, and tilted passes. Every frame is an independent
    // observation; keep the source at camera resolution before cropping.
    const specs=[
      {crop:[0,0,1,1],angle:0,scale:1,contrast:true},
      {crop:[.04,.23,.96,.77],angle:0,scale:1.4,contrast:true},
      {crop:[.05,.23,.95,.82],angle:20,scale:1.35,contrast:true},
      {crop:[.05,.23,.95,.82],angle:-20,scale:1.35,contrast:true}
    ];
    const c=makeOcrCanvas(source,specs[iteration%specs.length]);
    try{
      const {data}=await w.recognize(c,{}, {text:true,tsv:true});
      return {key:'live-'+iteration,text:data.text||'',tsv:data.tsv||'',confidence:data.confidence};
    }finally{c.width=c.height=1}
  };
  const result=liveQueue.then(task,task);liveQueue=result.catch(()=>{});return result;
}
export function liveEvidence(reads,knownSerials=[]){
  const ranked=rankOcrReads(reads,{knownSerials});
  // New serials must be explicitly labelled or repeatedly observed. A single
  // noisy number can never trigger an intake or a transaction.
  const forKnown=ranked.candidates.filter(c=>knownSerials.includes(c.value)&&(c.count>=2||c.labelled&&c.confidence>=85));
  return {...ranked,known:forKnown.length===1?forKnown[0].value:null};
}
