const {chromium}=require('playwright');
const {createServer}=require('node:http');
const {createReadStream,existsSync,statSync}=require('node:fs');
const {resolve,extname}=require('node:path');
const assert=require('node:assert/strict');
const root=resolve(__dirname,'../public');
const photo=process.env.CAMERA_TEST_PHOTO;
const mime={'.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.html':'text/html','.json':'application/json','.jpg':'image/jpeg'};
const server=createServer((req,res)=>{
 const path=req.url==='/test-camera.jpg'?photo:resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(!path||path!==photo&&!path.startsWith(root+'/')||!existsSync(path)||!statSync(path).isFile()){res.writeHead(404);return res.end()}
 res.setHeader('Content-Type',mime[extname(path)]||'application/octet-stream');createReadStream(path).pipe(res);
});
(async()=>{
 if(!photo)throw Error('Missing licensed camera test fixture');
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 let browser;
 try{
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
  const page=await browser.newPage();
  page.on('pageerror',e=>console.error('Browser error:',e.message));
  page.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.log(m.text())});
  await page.goto('http://127.0.0.1:'+server.address().port+'/index.html');
  const result=await page.evaluate(async()=>{
    const {warmSemantic,semanticInspect}=await import('/semantic.js');
    const img=new Image();img.src='/test-camera.jpg';await img.decode();
    const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;c.getContext('2d').drawImage(img,0,0);
    const ready=await warmSemantic();if(!ready)throw Error('Semantic worker failed to initialize');
    return await semanticInspect(c);
  });
  console.log('Actual rear-view camera semantic inference:',JSON.stringify(result));
  assert.equal(result?.category,'Camera');
 }finally{if(browser)await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
