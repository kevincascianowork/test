import {MODEL,embedding,classify,rankReferences,visualSuggestion,gearCategory,serialCandidates,exactSerialMatches} from './vision.js';
const $=id=>document.getElementById(id);
let assets=[],history=[],references=[],mode='checkout',view='scan',stream=null,working=false,me=null;
let epoch=0,liveTimer=null,liveBusy=false,referenceFiles=[],intakeFile=null,intakeBusy=false,teaching=false,referenceError='';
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
    if(r.status===401){stop();me=null;assets=[];references=[];history=[];$('app').hidden=true;$('login').hidden=false;return;}
    if(!r.ok)throw Error('Inventory unavailable');
    const d=await r.json();assets=d.assets;history=d.history;render();
  }catch(e){status(e.message)}
}
function render(){
  $('admin').hidden=view!=='all'||me?.role!=='manager';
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
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{
  view=b.dataset.view;document.querySelectorAll('nav button').forEach(n=>n.setAttribute('aria-pressed',n===b));$('scanScreen').hidden=view!=='scan';$('listScreen').hidden=view==='scan';
  $('pageTitle').textContent={scan:'Scan',all:'Inventory',mine:'My Gear',history:'History'}[view];if(view!=='scan')stop();$('search').value='';render();window.scrollTo(0,0);
});
function showVision(title,detail){$('visionResult').hidden=false;$('visionTitle').textContent=title;$('visionDetail').textContent=detail}
function frame(){
  const v=$('video');if(!v.videoWidth)return null;
  const c=document.createElement('canvas');const scale=Math.min(1,1600/Math.max(v.videoWidth,v.videoHeight));c.width=Math.round(v.videoWidth*scale);c.height=Math.round(v.videoHeight*scale);c.getContext('2d').drawImage(v,0,0,c.width,c.height);return c;
}
async function fileCanvas(file){
  const url=URL.createObjectURL(file);try{
    const img=new Image();img.src=url;await img.decode();const c=document.createElement('canvas'),scale=Math.min(1,1800/Math.max(img.naturalWidth,img.naturalHeight));
    c.width=Math.round(img.naturalWidth*scale);c.height=Math.round(img.naturalHeight*scale);if(!c.width||!c.height)throw Error('Invalid photo');
    c.getContext('2d').drawImage(img,0,0,c.width,c.height);return c;
  }finally{URL.revokeObjectURL(url)}
}
function stop(){
  epoch++;clearTimeout(liveTimer);liveTimer=null;
  stream?.getTracks().forEach(t=>t.stop());stream=null;$('video').srcObject=null;$('cameraFrame').hidden=true;$('captureActions').hidden=true;$('camera').hidden=false;
}
$('stop').onclick=()=>{stop();status('Camera closed. You can enter a serial manually.')};
window.addEventListener('pagehide',stop);document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
$('camera').onclick=async()=>{
  if(working||stream)return;stop();const token=epoch;$('matches').replaceChildren();$('serial').value='';$('camera').disabled=true;
  showVision('Starting AI vision','The first scan loads the local AI models. No camera image is uploaded.');
  try{
    const next=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
    if(token!==epoch||view!=='scan'){next.getTracks().forEach(t=>t.stop());return}
    stream=next;lastVisual=null;lastVisionTime=0;$('video').srcObject=stream;$('cameraFrame').hidden=false;$('captureActions').hidden=false;$('camera').hidden=true;await $('video').play();
    status('Start with the entire item, then move to the serial number.');$('cameraState').textContent='LIVE · ON DEVICE';
    await loadReferences();if(token===epoch)liveScan(token);
  }catch(e){if(token===epoch){stop();$('visionResult').hidden=true;status('Camera unavailable. Use a photo or manual serial entry.')}}finally{$('camera').disabled=false}
};
let lastVisual=null,lastVisionTime=0;
async function inspect(c){
  let suggestion=null,labels=[],failures=0;
  if(references.length){try{suggestion=visualSuggestion(rankReferences(await embedding(c),references,assets))}catch{failures++}}
  if(!suggestion||suggestion.ambiguous){try{labels=await classify(c)}catch{failures++}}
  return {suggestion,labels,failures};
}
function describeVision(result){
  const {suggestion,labels,failures}=result;
  if(suggestion?.ambiguous)return ['Similar registered models',suggestion.candidates.map(c=>c.name).join(' · ')+'. Read the serial to identify the item.'];
  if(suggestion?.name)return [suggestion.name,'Visual match suggestion, not verified. Move to the serial number and tap Read.'];
  if(labels.length){const label=labels[0].label.replace(/_/g,' ');return [label.charAt(0).toUpperCase()+label.slice(1),'AI category guess. Read the manufacturer serial for a verified match.']}
  if(failures)return ['AI vision unavailable','Try again or use serial scanning. '+referenceError];
  return ['No confident visual match','Center one item in good light. '+(references.length?'Read its serial number.':'A manager can teach the app reference photos.')];
}
async function liveScan(token){
  if(token!==epoch||!stream)return;
  if(working||liveBusy){liveTimer=setTimeout(()=>liveScan(token),1400);return}
  liveBusy=true;
  try{
    const c=frame();if(!c)return;
    // Barcode detection is continuous when the browser provides it.
    if('BarcodeDetector' in window){
      try{const values=(await new BarcodeDetector().detect(c)).map(x=>x.rawValue);
        if(token!==epoch||!stream)return;
        const found=exactSerialMatches(assets,values);
        if(found.length&&new Set(found.map(a=>normalize(a.serial))).size===1){stop();lookup(found[0].serial);return}
      }catch{}
    }
    if(token!==epoch||!stream)return;
    const result=await inspect(c);
    if(token!==epoch||!stream||working)return;
    const [title,detail]=describeVision(result);const key=title+'|'+detail;
    // Avoid flooding screen readers and layout with repeated identical labels.
    if(key!==lastVisual||Date.now()-lastVisionTime>15000){showVision(title,detail);lastVisual=key;lastVisionTime=Date.now()}
  }catch{if(token===epoch)showVision('AI vision unavailable','Serial scanning and manual entry still work.')}
  finally{liveBusy=false;if(token===epoch&&stream)liveTimer=setTimeout(()=>liveScan(token),1400)}
}
async function barcodeValues(c){
  let values=[];if('BarcodeDetector'in window){try{values=(await new BarcodeDetector().detect(c)).map(x=>x.rawValue)}catch{}}
  if(!values.length){try{const {BrowserMultiFormatReader}=await import('https://cdn.jsdelivr.net/npm/@zxing/browser@0.1.5/+esm');const img=new Image();img.src=c.toDataURL();await img.decode();const r=await new BrowserMultiFormatReader().decodeFromImageElement(img);values=[r.getText()]}catch{}}
  return values;
}
async function textRecognition(c){
  const T=await import('https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/+esm'),worker=await T.createWorker('eng');try{return (await worker.recognize(c)).data.text}finally{await worker.terminate()}
}
async function read(c,includeVisual=false){
  if(working)return;working=true;const token=epoch;
  $('matches').replaceChildren();$('serial').value='';$('capture').disabled=true;status('Reading serial / barcode on this device…');
  try{
    if(includeVisual){showVision('Analyzing photo…','AI is looking for a category or registered model.');await loadReferences();const v=await inspect(c);if(token!==epoch)return;showVision(...describeVision(v))}
    const values=await barcodeValues(c);if(token!==epoch)return;
    let found=exactSerialMatches(assets,values);
    if(!found.length){status('Reading printed text…');const raw=await textRecognition(c);if(token!==epoch)return;found=exactSerialMatches(assets,values,raw);const labelled=serialCandidates(raw);if(!found.length&&labelled.length===1)$('serial').value=labelled[0]}
    const serials=[...new Set(found.map(a=>normalize(a.serial)))];
    if(serials.length===1){stop();lookup(serials[0]);}
    else status(serials.length?'Multiple serials detected. Scan just one item or enter its serial.':'No exact serial match. Check the label in good light or enter it manually.');
  }catch{if(token===epoch)status('Serial scanner unavailable. Use manual serial lookup.')}
  finally{working=false;$('capture').disabled=false}
}
$('capture').onclick=async()=>{const c=frame();if(c)await read(c)};
$('photo').onchange=async()=>{const f=$('photo').files[0];if(!f)return;try{if(working)return;stop();$('matches').replaceChildren();await read(await fileCanvas(f),true)}catch{status('Unable to read photo. Try a new photo or enter the serial manually.')}finally{$('photo').value=''}};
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
$('intakePhoto').onchange=async()=>{
  const f=$('intakePhoto').files[0];if(!f||intakeBusy)return;intakeBusy=true;intakeFile=null;$('intakeResult').hidden=false;$('intakeResult').textContent='Analyzing on this device…';
  const save=$('addForm').querySelector('button[type=submit]');save.disabled=true;
  try{
    const c=await fileCanvas(f);await loadReferences();const result=await inspect(c),[title,detail]=describeVision(result);
    let raw='',values=[];try{values=await barcodeValues(c);raw=await textRecognition(c)}catch{}
    if(me?.role!=='manager')return;
    const label=result.labels[0]?.label||'',category=result.suggestion?.category||gearCategory(label),serials=serialCandidates(raw);
    if(result.suggestion?.name&&!$('assetName').value)$('assetName').value=result.suggestion.name;
    if(category)$('assetCategory').value=category;
    if(serials.length===1&&!$('assetSerial').value)$('assetSerial').value=serials[0];
    intakeFile=f;
    $('intakeResult').textContent=title+'\n'+detail+(serials.length===1?'\nSuggested serial: '+serials[0]:'')+(values.length?'\nBarcode read: '+values.slice(0,3).join(', ')+' (verify it is the serial).':'')+(raw.trim()?'\nPrinted text: '+raw.trim().slice(0,240):'')+'\nVerify all fields before saving. This photo will teach AI.';
  }catch(e){$('intakeResult').textContent='Unable to analyze photo. '+e.message}
  finally{intakeBusy=false;save.disabled=false;$('intakePhoto').value=''}
};
$('referencePhotos').onchange=()=>{
  referenceFiles=[...$('referencePhotos').files].slice(0,4);
  $('referenceStatus').textContent=referenceFiles.length?referenceFiles.length+' photo(s) selected. Add equipment to save visual references.':'Up to 4 photos from different angles. Only visual feature vectors are saved.';
};
$('addForm').onsubmit=async(e)=>{
  e.preventDefault();if(intakeBusy||teaching)return;const b=e.submitter;b.disabled=true;teaching=true;
  try{
    const d=await api('/api/assets',{name:$('assetName').value.trim(),serial:normalize($('assetSerial').value),category:$('assetCategory').value});
    const files=[...referenceFiles];if(intakeFile&&!files.includes(intakeFile))files.unshift(intakeFile);
    $('addForm').reset();$('intakeResult').hidden=true;referenceFiles=[];intakeFile=null;$('referenceStatus').textContent='Up to 4 photos from different angles. Only visual feature vectors are saved.';
    $('addStatus').textContent='Equipment added.';
    if(files.length){
      try{const n=await teach(d.id,files,t=>$('addStatus').textContent='Equipment added. '+t);$('addStatus').textContent='Equipment added with '+n+' AI reference photo(s).'}
      catch(e){$('addStatus').textContent='Equipment added; AI teaching was incomplete. Use Teach AI on the inventory item. '+e.message}
    }
    await loadReferences();await refresh();
  }catch(e){$('addStatus').textContent=e.message}finally{teaching=false;b.disabled=false;render()}
};
async function enter(){try{me=await api('/api/me');$('accountLabel').textContent=me.role==='manager'?'Manager account':'Member account';$('login').hidden=true;$('app').hidden=false;await loadReferences();await refresh()}catch{$('login').hidden=false;$('app').hidden=true}}
$('loginForm').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await api('/api/login',{username:$('username').value.trim().toLowerCase(),password:$('password').value});$('password').value='';$('loginStatus').textContent='';await enter()}catch(e){$('loginStatus').textContent=e.message}finally{b.disabled=false}};
$('logout').onclick=async()=>{try{await fetch('/api/logout',{method:'POST'})}finally{stop();location.reload()}};
enter();setInterval(()=>{if(me)refresh()},15000);
