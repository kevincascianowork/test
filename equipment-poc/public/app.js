import {MODEL,embedding,classify,rankReferences,visualSuggestion,gearCategory,exactSerialMatches,printedModel} from './vision.js';
import {scanSerialImage,warmOcr,liveOcr,liveEvidence} from './ocr.js';
import {warmSemantic,semanticInspect,semanticReady} from './semantic.js';
import {badgeModel} from './equipment-labels.js';
const $=id=>document.getElementById(id);
let assets=[],history=[],references=[],mode='checkout',view='scan',stream=null,working=false,me=null;
let epoch=0,liveTimer=null,liveBusy=false,referenceFiles=[],intakeFile=null,intakeBusy=false,teaching=false,referenceError='';
let intakeStream=null,intakeEpoch=0,intakeStage='equipment',intakeOpening=false;
let intakeTimer=null,intakeAutoBusy=false,intakeReads=[],intakeIteration=0,intakeSeen=null,intakeVisualBusy=false;
let liveReads=[],liveIteration=0,liveVisualBusy=false;
const actor=()=>me?.username||'';
const status=t=>$('status').textContent=t;
const normalize=s=>String(s??'').trim().toUpperCase();
function el(tag,text='',cls){const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n}
async function api(url,data){
  const r=await fetch(url,data===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const d=await r.json();if(!r.ok)throw Error(d.error||'Request failed');return d;
}
async function loadReferences(){
  try{references=(await api('/api/vision')).references;referenceError='';}
  catch{references=[];referenceError='Reference library unavailable.';}
}
async function refresh(){
  try{const r=await fetch('/api/inventory',{cache:'no-store'});
    if(r.status===401){stop();stopIntake();me=null;assets=[];references=[];history=[];$('app').hidden=true;$('login').hidden=false;return;}
    if(!r.ok)throw Error('Inventory unavailable');
    const d=await r.json();assets=d.assets;history=d.history;render();
  }catch(e){status(e.message)}
}
function render(){
  $('admin').hidden=view!=='all'||me?.role!=='manager';$('addShortcut').hidden=me?.role!=='manager';
  $('available').textContent=assets.filter(a=>!a.holder).length;$('mine').textContent=assets.filter(a=>a.holder===actor()).length;$('issued').textContent=assets.filter(a=>a.holder).length;
  const list=$('list');list.replaceChildren();$('viewTitle').textContent=view==='history'?'Transaction history':view==='mine'?'My equipment':'Inventory';
  const q=normalize($('search').value),items=view==='history'?history:assets.filter(a=>view!=='mine'||a.holder===actor());
  for(const a of items){
    if(!normalize([a.name,a.serial,a.actor,a.holder,a.action].filter(Boolean).join(' ')).includes(q))continue;
    const row=el('div','','item'),left=el('div'),right=el('div','','itemRight');
    left.append(el('strong',a.name),el('small',view==='history'?a.actor+' · '+a.at:a.category+' · '+a.serial));
    right.append(el('span',view==='history'?a.action:a.holder||'Available','pill'+(a.holder?' busy':'')));
    if(view==='all'&&me?.role==='manager'){
      const count=references.filter(r=>r.asset_id===a.id).length,btn=el('button',count>=4?'4 photos added':`Teach AI · ${count}/4`,'teach');
      btn.disabled=teaching||count>=4;btn.onclick=()=>chooseReferences(a);
      right.append(btn);
    }
    row.append(left,right);list.append(row);
  }
  if(!list.children.length)list.append(el('p','No matching records.'));
  showDuplicateWarning();
}
function lookup(value){
  $('matches').replaceChildren();const serial=normalize(value);$('serial').value=serial;
  if(!serial){status('Enter a serial number.');return;}
  const found=assets.filter(a=>normalize(a.serial)===serial);
  if(!found.length){status('No exact serial match. Verify the characters or try a different angle.');return}
  status(found.length>1?'Multiple records have this serial. Verify the correct equipment model.':'Serial matched. Confirm the equipment.');
  for(const a of found){
    const card=el('div','','result');card.append(el('strong',a.name),el('p',a.serial+' · '+(a.holder||'Available')));
    const b=el('button',mode==='checkout'?'Check out to me':'Return equipment','primary');
    b.disabled=mode==='checkout'?!!a.holder:a.holder!==actor();b.onclick=()=>transact(a,b);card.append(b);$('matches').append(card);
  }
}
async function transact(a,b){
  if(working)return;working=true;b.disabled=true;
  const requestId=crypto.randomUUID(),transactionMode=mode;
  try{await api('/api/transaction',{id:a.id,action:transactionMode,requestId});
    $('matches').replaceChildren();$('serial').value='';$('visionResult').hidden=true;status(transactionMode==='checkout'?'Checked out successfully.':'Returned successfully.');await refresh();
  }catch(e){await refresh();lookup(a.serial);status(e.message)}finally{working=false}
}
function setMode(m){mode=m;$('out').setAttribute('aria-pressed',m==='checkout');$('in').setAttribute('aria-pressed',m==='return');$('matches').replaceChildren();$('serial').value='';status('')}
$('out').onclick=()=>setMode('checkout');$('in').onclick=()=>setMode('return');
const manualLookup=()=>{if(working)return;stop();$('visionResult').hidden=true;lookup($('serial').value)};
$('find').onclick=manualLookup;$('serial').onkeydown=e=>{if(e.key==='Enter')manualLookup()};$('search').oninput=render;
function navigate(next){
  view=next;document.querySelectorAll('nav button').forEach(n=>n.setAttribute('aria-pressed',n.dataset.view===view));$('scanScreen').hidden=view!=='scan';$('listScreen').hidden=view==='scan';
  $('pageTitle').textContent={scan:'Scan',all:'Inventory',mine:'My Gear',history:'History'}[view];if(view!=='scan')stop();if(view!=='all')stopIntake();$('search').value='';render();window.scrollTo(0,0);
}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>navigate(b.dataset.view));
$('addShortcut').onclick=()=>{if(me?.role==='manager'){navigate('all');startIntakeCamera()}};
function showVision(title,detail){$('visionResult').hidden=false;$('visionTitle').textContent=title;$('visionDetail').textContent=detail}
function frame(v=$('video'),limit=1600){
  if(!v.videoWidth)return null;
  const c=document.createElement('canvas');
  const ratio=(v.clientWidth&&v.clientHeight)?v.clientWidth/v.clientHeight:v.videoWidth/v.videoHeight;
  let w=v.videoWidth,h=v.videoHeight;if(w/h>ratio)w=Math.round(h*ratio);else h=Math.round(w/ratio);
  const scale=Math.min(1,limit/Math.max(w,h));c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(h*scale));
  c.getContext('2d').drawImage(v,(v.videoWidth-w)/2,(v.videoHeight-h)/2,w,h,0,0,c.width,c.height);return c;
}
async function fileCanvas(file,limit=1800){
  const url=URL.createObjectURL(file);try{
    const img=new Image();img.src=url;await img.decode();const c=document.createElement('canvas'),scale=Math.min(1,limit/Math.max(img.naturalWidth,img.naturalHeight));
    c.width=Math.round(img.naturalWidth*scale);c.height=Math.round(img.naturalHeight*scale);if(!c.width||!c.height)throw Error('Invalid photo');
    c.getContext('2d').drawImage(img,0,0,c.width,c.height);return c;
  }finally{URL.revokeObjectURL(url)}
}
async function configureCamera(media){
  const track=media.getVideoTracks()[0],caps=track?.getCapabilities?.();
  if(caps?.focusMode?.includes('continuous')){try{await track.applyConstraints({advanced:[{focusMode:'continuous'}]})}catch{}}
}
function stop(){
  epoch++;clearTimeout(liveTimer);liveTimer=null;liveReads=[];liveIteration=0;
  $('scanScreen').classList.remove('camera-open');
  stream?.getTracks().forEach(t=>t.stop());stream=null;$('video').srcObject=null;$('cameraFrame').hidden=true;$('captureActions').hidden=true;$('camera').hidden=false;
}
$('stop').onclick=()=>{stop();$('visionResult').hidden=true;status('Camera closed. You can enter a serial manually.')};
window.addEventListener('pagehide',()=>{stop();stopIntake()});document.addEventListener('visibilitychange',()=>{if(document.hidden){stop();stopIntake()}});
$('camera').onclick=async()=>{
  if(working||stream)return;stop();const token=epoch;$('matches').replaceChildren();$('serial').value='';$('camera').disabled=true;
  showVision('Starting AI vision','The first scan loads the local AI models. No camera image is uploaded.');
  try{
    const next=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1440}},audio:false});
    if(token!==epoch||view!=='scan'){next.getTracks().forEach(t=>t.stop());return}
    stream=next;configureCamera(next);lastVisual=null;lastVisionTime=0;$('video').srcObject=stream;$('cameraFrame').hidden=false;$('captureActions').hidden=false;$('camera').hidden=true;await $('video').play();
    $('scanScreen').classList.add('camera-open');
    $('cameraFrame').scrollIntoView({block:'center',behavior:'smooth'});
    showVision('Looking for equipment','Point at your gear or bring the printed serial into the center.');
    status('Scanning automatically…');$('cameraState').textContent='LIVE · AUTO SCAN';
    warmOcr();warmSemantic();await loadReferences();if(token===epoch)liveScan(token);
  }catch(e){if(token===epoch){stop();$('visionResult').hidden=true;status('Camera unavailable. Use a photo or manual serial entry.')}}finally{$('camera').disabled=false}
};
let lastVisual=null,lastVisionTime=0;
async function inspect(c){
  let suggestion=null,labels=[],failures=0;
  if(references.length){try{suggestion=visualSuggestion(rankReferences(await embedding(c),references,assets))}catch{failures++}}
  if(!suggestion?.name){
    const domain=await semanticInspect(c);
    if(domain)labels=[{label:domain.category,score:domain.score,domain:true}];
    else if(!semanticReady())try{
      // The legacy classifier is only a temporary fallback while the dedicated
      // visual language model initializes. NEVER surface an unrelated guess.
      const guesses=await classify(c);
      const top=guesses[0],cat=top&&gearCategory(top.label);
      if(cat&&top.score>=.45)labels=[{label:cat,score:top.score}];
    }catch{failures++}
  }
  return {suggestion,labels,failures};
}
function describeVision(result){
  const {suggestion,labels}=result;
  if(suggestion?.ambiguous&&!labels.length)return ['Similar registered models','Show the printed serial number.'];
  if(suggestion?.name)return [suggestion.name+' · likely match','Now show the serial to identify this exact item.'];
  if(labels.length)return [labels[0].label+' detected','Move closer to the manufacturer serial. Scanning continues automatically.'];
  return ['Looking for equipment','Center one item, or move closer to the serial number.'];
}
function showLiveVision(token,c){
  if(liveVisualBusy||Date.now()-lastVisionTime<2400)return;
  liveVisualBusy=true;lastVisionTime=Date.now();
  inspect(c).then(result=>{
    if(token!==epoch||!stream||working||$('cameraFrame').hidden)return;
    const [title,detail]=describeVision(result);
    if(title!==lastVisual){lastVisual=title;showVision(title,detail)}
  }).catch(()=>{}).finally(()=>liveVisualBusy=false);
}
function rememberRead(list,read){
  const now=Date.now();list.push({...read,at:now});
  return list.filter(r=>now-r.at<20000).slice(-5);
}
function matched(serial){stop();$('visionResult').hidden=true;lookup(serial);$('matches').scrollIntoView({block:'center',behavior:'smooth'});navigator.vibrate?.(45)}
async function liveScan(token){
  if(token!==epoch||!stream)return;
  if(working||liveBusy){liveTimer=setTimeout(()=>liveScan(token),500);return}
  liveBusy=true;
  try{
    const c=frame($('video'),1920);if(!c)return;
    showLiveVision(token,c);
    const values=await barcodeValues(c);
    if(token!==epoch||!stream||working)return;
    const serials=[...new Set(exactSerialMatches(assets,values).map(a=>normalize(a.serial)))];
    if(serials.length===1){matched(serials[0]);return}
    const read=await liveOcr(c,liveIteration++);
    if(token!==epoch||!stream||working)return;
    liveReads=rememberRead(liveReads,read);
    const evidence=liveEvidence(liveReads,assets.map(a=>normalize(a.serial)));
    const badge=badgeModel(read.text);
    if(badge){lastVisual=badge.name;showVision(badge.name,'Printed model detected. Show the serial number.')}
    if(evidence.known){matched(evidence.known);return}
    if(evidence.prefill){
      $('serial').value=evidence.prefill;
      status('Serial read: '+evidence.prefill+'. Not in inventory. '+(me?.role==='manager'?'Use Scan to add inventory.':'Ask your manager to register it.'));
    }else if(evidence.candidates.length)status('Reading the label… hold steady to verify every character.');
    else status('Scanning automatically · bring the serial number into focus.');
  }catch{if(token===epoch)status('Still scanning. Use the close-up photo option if the label is difficult to read.')}
  finally{liveBusy=false;if(token===epoch&&stream)liveTimer=setTimeout(()=>liveScan(token),600)}
}
async function barcodeValues(c){
  let values=[];if('BarcodeDetector'in window){try{values=(await new BarcodeDetector().detect(c)).map(x=>x.rawValue)}catch{}}
  if(!values.length){try{const {BrowserMultiFormatReader}=await import('https://cdn.jsdelivr.net/npm/@zxing/browser@0.1.5/+esm');const r=await new BrowserMultiFormatReader().decodeFromCanvas(c);values=[r.getText()]}catch{}}
  return values;
}
async function read(c,includeVisual=false){
  if(working)return;working=true;const token=epoch;
  $('matches').replaceChildren();$('serial').value='';$('capture').disabled=true;status('Reading serial / barcode on this device…');
  try{
    if(includeVisual){showVision('Analyzing photo…','AI is looking for a category or registered model.');await loadReferences();const v=await inspect(c);if(token!==epoch)return;showVision(...describeVision(v))}
    const values=await barcodeValues(c);if(token!==epoch)return;
    let found=exactSerialMatches(assets,values);
    if(!found.length){
      const ocr=await scanSerialImage(c,{photo:includeVisual,knownSerials:assets.map(a=>a.serial),onProgress:(i,n)=>status('Reading serial · pass '+i+' of '+n+'…'),shouldContinue:()=>token===epoch});
      if(token!==epoch)return;
      found=exactSerialMatches(assets,ocr.candidates.map(x=>x.value));
      if(!found.length&&ocr.prefill)$('serial').value=ocr.prefill;
    }
    const serials=[...new Set(found.map(a=>normalize(a.serial)))];
    if(serials.length===1){stop();lookup(serials[0]);}
    else status(serials.length?'Multiple serials detected. Scan just one item or enter its serial.':'No exact serial match. Check the label in good light or enter it manually.');
  }catch{if(token===epoch)status('Serial scanner unavailable. Use manual serial lookup.')}
  finally{working=false;$('capture').disabled=false}
}
$('capture').onclick=async()=>{const c=frame($('video'),2560);if(c)await read(c)};
$('photo').onchange=async()=>{const f=$('photo').files[0];if(!f)return;try{if(working)return;stop();$('matches').replaceChildren();await read(await fileCanvas(f,2560),true)}catch{status('Unable to read photo. Try a new photo or enter the serial manually.')}finally{$('photo').value=''}};
async function teach(assetId,files,onProgress){
  let count=0;for(const f of files.slice(0,4)){
    onProgress(`Learning photo ${count+1} of ${Math.min(files.length,4)}…`);
    const vector=await embedding(await fileCanvas(f));await api('/api/vision',{assetId,model:MODEL,vector});count++;
  }return count;
}
function chooseReferences(a){
  if(teaching||me?.role!=='manager')return;
  const remaining=4-references.filter(r=>r.asset_id===a.id).length,input=document.createElement('input');
  input.type='file';input.accept='image/*';input.multiple=true;
  input.onchange=async()=>{
    const fs=[...input.files].slice(0,remaining);if(!fs.length)return;teaching=true;render();
    try{await teach(a.id,fs,t=>$('addStatus').textContent=t);$('addStatus').textContent='AI reference photos saved for '+a.name+'.'}
    catch(e){$('addStatus').textContent='Could not finish teaching: '+e.message}
    finally{teaching=false;await loadReferences();render()}
  };input.click();
}
function showDuplicateWarning(){
  const serial=normalize($('assetSerial').value),name=normalize($('assetName').value);
  const existing=serial?assets.filter(a=>normalize(a.serial)===serial):[];
  $('duplicateWarning').hidden=!existing.length;
  $('duplicateWarning').textContent=existing.length?(existing.some(a=>normalize(a.name)===name)?'This model and serial already exist. It cannot be added twice.':'This serial is already registered to '+existing.map(a=>a.name).join(', ')+'. Verify that this is a different model.'):'';
}
$('assetSerial').oninput=showDuplicateWarning;$('assetName').oninput=showDuplicateWarning;
function intakeStep(next){
  intakeStage=next;intakeReads=[];intakeIteration=0;intakeSeen=null;
  const order=['equipment','serial','review'],active=order.indexOf(next);
  for(let i=0;i<3;i++)$('intakeStep'+(i+1)).className=i===active?'current':i<active?'done':'';
  $('intakeCameraPanel').classList.toggle('serial-mode',next==='serial');
  $('intakeCapture').textContent=next==='equipment'?'Capture item now':'Scan label now';
  $('intakeSkip').textContent=next==='equipment'?'Skip to serial label':'Back: capture equipment';
  $('intakeSkip').hidden=next==='review';
  $('intakeGuide').textContent=next==='equipment'?'Point at the equipment. AI will identify it automatically.':next==='serial'?'Move close to the printed serial. Hold steady; it will be read automatically.':'Review the equipment details below, then save.';
}
function stopIntake(){
  intakeEpoch++;clearTimeout(intakeTimer);intakeTimer=null;intakeReads=[];intakeSeen=null;$('listScreen').classList.remove('intake-open');intakeStream?.getTracks().forEach(t=>t.stop());intakeStream=null;
  $('intakeVideo').srcObject=null;$('intakeCameraPanel').hidden=true;$('intakeCamera').hidden=false;
}
function setIntakeBusy(b){
  intakeBusy=b;$('intakeCapture').disabled=b;$('intakeSkip').disabled=b;$('intakePhoto').disabled=b;$('intakeLabelPhoto').disabled=b;
  $('addForm').querySelector('button[type=submit]').disabled=b||teaching;
}
async function startIntakeCamera(){
  if(me?.role!=='manager'||view!=='all'||intakeBusy||intakeOpening||teaching||intakeStream)return;
  stop();stopIntake();const token=intakeEpoch;intakeOpening=true;$('intakeCamera').disabled=true;$('scanNext').hidden=true;
  $('addStatus').textContent='Opening rear camera…';
  try{
    const next=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1440}},audio:false});
    if(token!==intakeEpoch||view!=='all'||me?.role!=='manager'){next.getTracks().forEach(t=>t.stop());return}
    intakeStream=next;configureCamera(next);$('intakeVideo').srcObject=next;$('intakeCameraPanel').hidden=false;$('intakeCamera').hidden=true;intakeStep('equipment');await $('intakeVideo').play();
    $('addStatus').textContent='';$('listScreen').classList.add('intake-open');$('intakeCameraPanel').scrollIntoView({block:'start',behavior:'smooth'});warmOcr();warmSemantic();intakeTimer=setTimeout(()=>autoIntake(token),500);
  }catch(e){if(token===intakeEpoch){stopIntake();$('addStatus').textContent='Camera unavailable. Use Identify from photo or enter details manually.'}}
  finally{intakeOpening=false;$('intakeCamera').disabled=false}
}
$('intakeCamera').onclick=startIntakeCamera;$('scanNext').onclick=startIntakeCamera;
$('intakeClose').onclick=()=>{stopIntake();$('addStatus').textContent='Camera closed. You can review the scanned details or enter them manually.'};
$('intakeSkip').onclick=()=>{if(!intakeBusy)intakeStep(intakeStage==='equipment'?'serial':'equipment')};
function canvasBlob(c){return new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('Could not capture reference image')),'image/jpeg',.85))}
async function readIntakeLabel(c,{photo=false,token=intakeEpoch}={}){
  const progress=(i,n)=>{if(token!==intakeEpoch)return;const text='Reading serial · pass '+i+' of '+n+'…';if(photo){$('intakeResult').hidden=false;$('intakeResult').textContent=text}else $('intakeGuide').textContent=text};
  const [bar,ocr]=await Promise.allSettled([barcodeValues(c),scanSerialImage(c,{photo,onProgress:progress,shouldContinue:()=>token===intakeEpoch})]);
  return {values:bar.status==='fulfilled'?bar.value:[],ocr:ocr.status==='fulfilled'?ocr.value:{raw:'',candidates:[],prefill:null,ambiguous:false},ocrFailed:ocr.status==='rejected'};
}
function applyIntake(result,ocr,values,ocrFailed,stage){
  const raw=ocr.raw||'',badge=badgeModel(raw),model=printedModel(raw)||badge?.name||'',name=$('assetName'),serial=$('assetSerial'),category=$('assetCategory');
  const visualName=result?.suggestion?.name||'',label=result?.labels?.[0]?.label||'',cat=badge?.category||result?.suggestion?.category||gearCategory(label);
  if(!name.value&&(visualName||model))name.value=model||visualName;
  if(cat&&category.value==='Other')category.value=cat;
  if(ocr.prefill&&!serial.value)serial.value=ocr.prefill;
  const choices=$('intakeChoices');choices.replaceChildren();
  const names=[...new Set([visualName,model].filter(Boolean))];
  for(const n of names)if(normalize(n)!==normalize(name.value)){
    const b=el('button','Use model: '+n);b.type='button';b.onclick=()=>{name.value=n;showDuplicateWarning()};choices.append(b);
  }
  const suggestions=[...(ocr.candidates||[])];
  for(const value of values){const v=normalize(value);if(/^[A-Z0-9][A-Z0-9 ._/-]{0,63}$/.test(v)&&!suggestions.some(s=>s.value===v))suggestions.push({value:v,source:'Barcode · verify it is a serial'})}
  for(const item of suggestions.slice(0,4)){
    const b=el('button','Use serial: '+item.value+' · '+item.source);b.type='button';b.onclick=()=>{serial.value=item.value;showDuplicateWarning();$('assetSerial').scrollIntoView({block:'center',behavior:'smooth'});};choices.append(b);
  }
  choices.hidden=!choices.children.length;
  let text=stage==='equipment'?'Equipment captured.':'Serial scan complete.';
  if(result){const [title]=describeVision(result);text+='\nAI: '+title;}
  if(model)text+='\nPrinted model: '+model;
  if(ocr.prefill)text+='\nSuggested serial: '+ocr.prefill+' — check every character.';
  else if(ocr.ambiguous)text+='\nMultiple plausible readings. Select only the exact printed serial.';
  else if(stage!=='equipment')text+=suggestions.length?'\nSelect a candidate only if it matches the printed serial.':'\nNo reliable serial reading. Move closer, avoid glare or use a clear photo.';
  if(ocrFailed)text+='\nPrinted-text recognition unavailable; barcode or manual entry still works.';
  $('intakeResult').hidden=false;$('intakeResult').textContent=text;showDuplicateWarning();
}
// Automatic manager workflow: category/model evidence first, then serial.
async function autoIntake(token){
  if(token!==intakeEpoch||!intakeStream||intakeStage==='review')return;
  if(intakeBusy||intakeAutoBusy){intakeTimer=setTimeout(()=>autoIntake(token),600);return}
  intakeAutoBusy=true;
  const stage=intakeStage;
  try{
    const c=frame($('intakeVideo'),1920);if(!c)return;
    if(stage==='equipment'&&!intakeVisualBusy){
      intakeVisualBusy=true;
      // Semantic inference can take longer than OCR, so don't stop serial reading.
      inspect(c).then(async result=>{
        if(token!==intakeEpoch||intakeStage!=='equipment'||intakeBusy)return;
        const category=result.suggestion?.category||gearCategory(result.labels?.[0]?.label);
        if(!category)return;
        const key=result.suggestion?.name||category;
        intakeSeen=intakeSeen?.key===key?{key,count:intakeSeen.count+1}:{key,count:1};
        $('intakeGuide').textContent=(result.suggestion?.name||category)+' detected. Hold still…';
        if(intakeSeen.count>=2){
          const blob=await canvasBlob(c);
          if(token!==intakeEpoch||intakeStage!=='equipment'||intakeBusy)return;
          intakeFile=blob;applyIntake(result,{raw:'',candidates:[],prefill:null},[],false,'equipment');intakeStep('serial');
          navigator.vibrate?.(30);
        }
      }).catch(()=>{}).finally(()=>intakeVisualBusy=false);
    }
    const values=stage==='serial'?await barcodeValues(c):[];
    if(token!==intakeEpoch||intakeStage!==stage||intakeBusy)return;
    const read=await liveOcr(c,intakeIteration++);
    if(token!==intakeEpoch||intakeStage!==stage||intakeBusy)return;
    intakeReads=rememberRead(intakeReads,read);
    const model=printedModel(read.text)||badgeModel(read.text)?.name;
    if(stage==='equipment'&&model){
      const blob=await canvasBlob(c);if(token!==intakeEpoch||intakeStage!==stage||intakeBusy)return;
      intakeFile=blob;applyIntake(null,{raw:read.text,candidates:[],prefill:null},[],false,'equipment');intakeStep('serial');navigator.vibrate?.(30);return;
    }
    if(stage==='serial'){
      const evidence=liveEvidence(intakeReads);
      const raw=intakeReads.find(r=>printedModel(r.text)||badgeModel(r.text))?.text||read.text;
      if(evidence.prefill){applyIntake(null,{...evidence,raw},values,false,'serial');
        intakeStep('review');stopIntake();$('assetName').scrollIntoView({block:'center',behavior:'smooth'});$('addStatus').textContent='Serial captured. Review and save.';navigator.vibrate?.(45);return}
      if(evidence.candidates.length||values.length){
        applyIntake(null,{...evidence,raw},values,false,'serial');
        $('intakeGuide').textContent='Reading the serial… hold steady for verification.';
      }
    }
  }catch{if(token===intakeEpoch)$('intakeGuide').textContent='Still scanning. Hold steady, or use a close-up photo.'}
  finally{intakeAutoBusy=false;if(token===intakeEpoch&&intakeStream&&intakeStage!=='review')intakeTimer=setTimeout(()=>autoIntake(token),600)}
}
$('intakeCapture').onclick=async()=>{
  if(intakeBusy||!intakeStream||me?.role!=='manager')return;
  const c=frame($('intakeVideo'),intakeStage==='serial'?2560:1600);if(!c){$('intakeGuide').textContent='Wait for the camera preview, then try again.';return}
  const token=intakeEpoch,stage=intakeStage;setIntakeBusy(true);
  $('intakeGuide').textContent=stage==='equipment'?'Recognizing the item on this phone…':'Reading manufacturer markings. Keep the item steady…';
  try{
    if(stage==='equipment'){
      const [result,blob]=await Promise.all([inspect(c),canvasBlob(c)]);
      if(token!==intakeEpoch||view!=='all'||me?.role!=='manager')return;
      intakeFile=blob;applyIntake(result,{raw:'',candidates:[],prefill:null},[],false,'equipment');intakeStep('serial');
    }else{
      const {ocr,values,ocrFailed}=await readIntakeLabel(c,{token});
      if(token!==intakeEpoch||view!=='all'||me?.role!=='manager')return;
      applyIntake(null,ocr,values,ocrFailed,'serial');
      // Keep the camera open so a poor serial read can be retried immediately.
      $('intakeGuide').textContent=$('assetSerial').value?'Serial suggested. Verify every character below.':'Review reliable candidates below, or retry with the serial centered in the box.';
      $('intakeStep3').className='current';$('intakeStep2').className='done';
      if($('assetSerial').value){intakeStep('review');stopIntake();$('assetName').scrollIntoView({block:'center',behavior:'smooth'});}
    }
  }catch(e){if(token===intakeEpoch)$('intakeGuide').textContent='Scan unsuccessful. Try again or enter the fields manually.'}
  finally{setIntakeBusy(false)}
};
$('intakePhoto').onchange=async()=>{
  const f=$('intakePhoto').files[0];if(!f||intakeBusy||teaching||me?.role!=='manager')return;
  stopIntake();const token=intakeEpoch;setIntakeBusy(true);$('intakeResult').hidden=false;$('intakeResult').textContent='Analyzing on this device…';
  try{
    const c=await fileCanvas(f,2560),[result,label]=await Promise.all([inspect(c),readIntakeLabel(c,{photo:true,token})]);
    if(token!==intakeEpoch||view!=='all'||me?.role!=='manager')return;
    intakeFile=f;applyIntake(result,label.ocr,label.values,label.ocrFailed,'photo');
  }catch(e){if(token===intakeEpoch)$('intakeResult').textContent='Unable to analyze photo. '+e.message}
  finally{setIntakeBusy(false);$('intakePhoto').value=''}
};
$('intakeLabelPhoto').onchange=async()=>{
  const f=$('intakeLabelPhoto').files[0];if(!f||intakeBusy||teaching||me?.role!=='manager')return;
  stopIntake();const token=intakeEpoch;setIntakeBusy(true);
  $('intakeResult').hidden=false;$('intakeResult').textContent='Reading serial photo on this device…';
  try{
    const c=await fileCanvas(f,2560),label=await readIntakeLabel(c,{photo:true,token});
    if(token!==intakeEpoch||view!=='all'||me?.role!=='manager')return;
    applyIntake(null,label.ocr,label.values,label.ocrFailed,'serial');
  }catch(e){if(token===intakeEpoch)$('intakeResult').textContent='Unable to read the photo. Try again or enter the serial manually.'}
  finally{setIntakeBusy(false);$('intakeLabelPhoto').value=''}
};
$('referencePhotos').onchange=()=>{
  referenceFiles=[...$('referencePhotos').files].slice(0,4);
  $('referenceStatus').textContent=referenceFiles.length?referenceFiles.length+' photo(s) selected. Add equipment to save visual references.':'Up to 4 photos from different angles. Only visual feature vectors are saved.';
};
$('addForm').onsubmit=async(e)=>{
  e.preventDefault();if(intakeBusy||teaching||me?.role!=='manager')return;const b=e.submitter;b.disabled=true;teaching=true;stopIntake();$('scanNext').hidden=true;
  try{
    const d=await api('/api/assets',{name:$('assetName').value.trim(),serial:normalize($('assetSerial').value),category:$('assetCategory').value});
    const files=[...referenceFiles];if(intakeFile&&!files.includes(intakeFile))files.unshift(intakeFile);
    $('addForm').reset();$('intakeResult').hidden=true;$('intakeChoices').hidden=true;$('intakeChoices').replaceChildren();$('duplicateWarning').hidden=true;referenceFiles=[];intakeFile=null;$('referenceStatus').textContent='Up to 4 photos from different angles. Only visual feature vectors are saved.';
    $('addStatus').textContent='Equipment added.';
    if(files.length){
      try{const n=await teach(d.id,files,t=>$('addStatus').textContent='Equipment added. '+t);$('addStatus').textContent='Equipment added with '+n+' AI reference photo(s).'}
      catch(e){$('addStatus').textContent='Equipment added; AI teaching was incomplete. Use Teach AI on the inventory item. '+e.message}
    }
    await loadReferences();await refresh();$('scanNext').hidden=false;
  }catch(e){$('addStatus').textContent=e.message}finally{teaching=false;b.disabled=false;render()}
};
async function enter(){try{me=await api('/api/me');$('accountLabel').textContent=me.role==='manager'?'Manager account':'Member account';$('login').hidden=true;$('app').hidden=false;await loadReferences();await refresh()}catch{$('login').hidden=false;$('app').hidden=true}}
$('loginForm').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await api('/api/login',{username:$('username').value.trim().toLowerCase(),password:$('password').value});$('password').value='';$('loginStatus').textContent='';await enter()}catch(e){$('loginStatus').textContent=e.message}finally{b.disabled=false}};
$('logout').onclick=async()=>{try{await fetch('/api/logout',{method:'POST'})}finally{stop();stopIntake();location.reload()}};
enter();setInterval(()=>{if(me)refresh()},15000);
