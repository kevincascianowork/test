// Exercise the actual pinned WASM and TFLite assets using the CI runner's Chrome.
// A simple drawing is used only as an inference input, never as an inventory record.
const {chromium}=require('playwright');
const {createServer}=require('node:http');
const {createReadStream,existsSync}=require('node:fs');
const {resolve,extname}=require('node:path');
const assert=require('node:assert/strict');
const root=resolve(__dirname,'../public');
const mime={'.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.tflite':'application/octet-stream','.html':'text/html','.css':'text/css'};
const server=createServer((req,res)=>{
 const path=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(!path.startsWith(root+'/')||!existsSync(path)){res.writeHead(404);return res.end()}
 res.setHeader('Content-Type',mime[extname(path)]||'application/octet-stream');
 createReadStream(path).pipe(res);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 let browser;
 try{
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
  const page=await browser.newPage();
  page.on('pageerror',e=>console.error('Browser error:',e.message));
  await page.goto('http://127.0.0.1:'+server.address().port+'/index.html');
  const result=await page.evaluate(async()=>{
    const {embedding,classify,cosine}=await import('/vision.js');
    const c=document.createElement('canvas');c.width=320;c.height=240;
    const g=c.getContext('2d');g.fillStyle='#d0d0d0';g.fillRect(0,0,320,240);g.fillStyle='#131313';g.fillRect(60,60,200,110);g.fillStyle='#555';g.beginPath();g.arc(160,115,43,0,2*Math.PI);g.fill();g.fillStyle='#222';g.beginPath();g.arc(160,115,32,0,2*Math.PI);g.fill();
    const a=await embedding(c),again=await embedding(c),labels=await classify(c);
    return {vectorLength:a.length,norm:a.reduce((n,v)=>n+v*v,0),repeatedSimilarity:cosine(a,again),classifierOutput:labels};
  });
  console.log(JSON.stringify(result));
  assert.ok(result.vectorLength>=16&&result.vectorLength<=2048);
  assert.ok(Math.abs(result.norm-1)<.02);
  assert.ok(result.repeatedSimilarity>.999);
  assert.ok(Array.isArray(result.classifierOutput));
 }finally{if(browser)await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
