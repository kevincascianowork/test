let worker,ready=false,pending=new Map(),seq=0,failedUntil=0,warming=null,busy=false;
function request(data,transfer=[]){
  if(!worker){
    worker=new Worker(new URL('./semantic-worker.js',import.meta.url),{type:'module'});
    worker.onmessage=({data})=>{const p=pending.get(data.id);if(!p)return;pending.delete(data.id);clearTimeout(p.timer);data.error?p.reject(Error(data.error)):p.resolve(data)};
    worker.onerror=()=>reset(Error('Equipment AI unavailable'));
  }
  const id=++seq;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{reset(Error('Equipment AI timed out'))},180000);
    pending.set(id,{resolve,reject,timer});worker.postMessage({...data,id},transfer);
  });
}
function reset(error){worker?.terminate();worker=null;ready=false;failedUntil=Date.now()+60000;for(const p of pending.values()){clearTimeout(p.timer);p.reject(error)}pending.clear()}
export function warmSemantic(){
  if(ready)return Promise.resolve(true);
  if(Date.now()<failedUntil)return Promise.resolve(false);
  if(!warming)warming=Promise.resolve().then(()=>request({type:'warm'})).then(()=>{ready=true;return true}).catch(e=>{console.warn('Equipment AI model initialization:',e.message);failedUntil=Date.now()+60000;return false}).finally(()=>warming=null);
  return warming;
}
export function semanticReady(){return ready}
export async function semanticInspect(source){
  if(!ready){warmSemantic();return null;}
  if(busy)return null;
  busy=true;
  try{
    const c=document.createElement('canvas'),s=Math.min(1,320/Math.max(source.width,source.height));c.width=Math.max(1,Math.round(source.width*s));c.height=Math.max(1,Math.round(source.height*s));
    const ctx=c.getContext('2d');ctx.drawImage(source,0,0,c.width,c.height);
    const pixels=ctx.getImageData(0,0,c.width,c.height).data.buffer;
    return (await request({type:'inspect',pixels,width:c.width,height:c.height},[pixels])).result||null;
  }catch{return null}finally{busy=false}
}
