// Full browser intake flow with an isolated simulated camera/label and in-memory API.
const {chromium}=require('playwright');
const {createServer}=require('node:http');
const {createReadStream,existsSync,statSync}=require('node:fs');
const {resolve,extname}=require('node:path');
const assert=require('node:assert/strict');
const root=resolve(__dirname,'../public');
const mime={'.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.tflite':'application/octet-stream','.html':'text/html','.css':'text/css','.webmanifest':'application/manifest+json'};
const server=createServer((req,res)=>{
 const path=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(!path.startsWith(root+'/')||!existsSync(path)||!statSync(path).isFile()){res.writeHead(404);return res.end()}
 res.setHeader('Content-Type',mime[extname(path)]||'application/octet-stream');createReadStream(path).pipe(res);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port+'/index.html';
 let browser;
 try{
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']});
  const context=await browser.newContext({viewport:{width:390,height:844},permissions:['camera']});
  const page=await context.newPage(),inventory=[],refs=[],events=[];
  let role='manager';
  page.on('pageerror',e=>console.error('Browser error:',e.message));
  await page.addInitScript(()=>{window.BarcodeDetector=class{async detect(){return [{rawValue:'012345678905'}]}}});
  await page.route('https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/+esm',async route=>{
    await route.fulfill({status:200,contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:"export async function createWorker(){return {setParameters:async()=>{},recognize:async()=>({data:{text:'SONY\\nMODEL: ILCE-7RM4\\nS/N: 00001234',confidence:92}}),terminate:async()=>{}}}"});
  });
  await page.route('**/api/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname,method=req.method();
    const send=(json,status=200)=>route.fulfill({status,json});
    if(path==='/api/me')return send({username:role,role});
    if(path==='/api/inventory')return send({assets:inventory,history:[]});
    if(path==='/api/vision'&&method==='GET')return send({references:refs});
    if(path==='/api/assets'&&method==='POST'){
      assert.equal(role,'manager');const body=req.postDataJSON();events.push({path,body});
      const asset={id:'local-test-asset',...body,holder:null};inventory.push(asset);return send({id:asset.id},201);
    }
    if(path==='/api/transaction'&&method==='POST'){
      const body=req.postDataJSON();events.push({path,body});inventory[0].holder=body.action==='checkout'?role:null;return send({ok:true});
    }
    if(path==='/api/vision'&&method==='POST'){
      assert.equal(role,'manager');const body=req.postDataJSON();events.push({path,body});
      refs.push({asset_id:body.assetId,model:body.model,vector:body.vector});return send({id:'local-ref'},201);
    }
    return send({error:'Unexpected test API '+path},404);
  });
  await page.goto(url);
  await page.locator('#addShortcut').waitFor({state:'visible',timeout:30000});
  await page.locator('#addShortcut').click();
  await page.locator('#intakeCameraPanel').waitFor({state:'visible',timeout:30000});
  await page.waitForFunction(()=>document.getElementById('intakeVideo').videoWidth>0,{}, {timeout:30000});
  // No capture buttons: OCR sees the printed model, moves to the label, then prefills the serial.
  await page.waitForFunction(()=>document.getElementById('assetName').value==='SONY ILCE-7RM4',{}, {timeout:120000});
  await page.waitForFunction(()=>document.getElementById('assetSerial').value==='00001234',{}, {timeout:30000});
  assert.equal(await page.locator('#assetName').inputValue(),'SONY ILCE-7RM4');
  assert.notEqual(await page.locator('#assetSerial').inputValue(),'012345678905');
  await page.locator('#assetCategory').selectOption('Camera');
  await page.locator('#addForm button[type=submit]').click();
  await page.locator('#scanNext').waitFor({state:'visible',timeout:120000});
  assert.equal(inventory.length,1);
  assert.deepEqual(events[0].body,{name:'SONY ILCE-7RM4',serial:'00001234',category:'Camera'});
  assert.equal(events[1].path,'/api/vision');
  assert.ok(events[1].body.vector.length>=16);
  assert.equal(events[1].body.photo,undefined);
  assert.equal(await page.locator('#assetSerial').inputValue(),'');
  assert.equal(await page.locator('#intakeCameraPanel').isVisible(),false);
  await page.locator('#assetName').fill('SONY ILCE-7RM4');
  await page.locator('#assetSerial').fill('00001234');
  assert.match(await page.locator('#duplicateWarning').innerText(),/already exist/);
  await page.locator('#assetName').fill('');
  await page.locator('#assetSerial').fill('');
  await page.locator('#scanNext').click();
  await page.locator('#intakeCameraPanel').waitFor({state:'visible',timeout:30000});
  await page.locator('#intakeClose').click();
  assert.equal(await page.locator('#intakeCameraPanel').isVisible(),false);
  role='member';
  await page.reload();await page.locator('#accountLabel').waitFor({state:'visible',timeout:30000});
  await page.waitForFunction(()=>document.getElementById('accountLabel').textContent==='Member account');
  assert.equal(await page.locator('#addShortcut').isVisible(),false);
  await page.locator('nav button[data-view=all]').click();
  assert.equal(await page.locator('#admin').isVisible(),false);
  await page.locator('nav button[data-view=scan]').click();
  // A member opens the camera and reaches the exact match without tapping Scan now.
  await page.locator('#camera').click();
  await page.locator('#matches .result').waitFor({state:'visible',timeout:120000});
  assert.equal(await page.locator('#matches .result strong').innerText(),'SONY ILCE-7RM4');
  assert.equal(inventory[0].holder,null);
  await page.locator('#matches button').click();
  await page.waitForFunction(()=>document.getElementById('status').textContent.includes('Checked out successfully'));
  assert.equal(inventory[0].holder,'member');
  await page.locator('#in').click();
  await page.locator('#camera').click();
  await page.locator('#matches button').waitFor({state:'visible',timeout:120000});
  await page.locator('#matches button').click();
  await page.waitForFunction(()=>document.getElementById('status').textContent.includes('Returned successfully'));
  assert.equal(inventory[0].holder,null);
  console.log('Hands-free manager intake → save + numeric visual reference → member automatic exact-serial match → check out and return: passed');
  await context.close();
 }finally{if(browser)await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
