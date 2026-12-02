// This worker receives a tiny local image buffer; it does not send photos to a
// server. Remote requests are read-only downloads of pinned model/runtime files.
import {SEMANTIC_MODEL,SEMANTIC_REVISION,semanticCategory} from './equipment-labels.js';
let engine;
async function init(){
  if(!engine)engine=(async()=>{
    const {env,AutoProcessor,SiglipVisionModel,RawImage}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js');
    env.allowLocalModels=false;
    env.useBrowserCache=true;
    env.backends.onnx.wasm.numThreads=1;
    const [processor,model,labels]=await Promise.all([
      AutoProcessor.from_pretrained(SEMANTIC_MODEL,{revision:SEMANTIC_REVISION}),
      SiglipVisionModel.from_pretrained(SEMANTIC_MODEL,{revision:SEMANTIC_REVISION,dtype:'q8',device:'wasm'}),
      fetch('/vision-runtime/equipment-vectors.json').then(r=>{if(!r.ok)throw Error('Semantic catalog missing');return r.json()})
    ]);
    return {processor,model,labels,RawImage};
  })().catch(e=>{engine=null;throw e});
  return engine;
}
self.onmessage=async({data})=>{
  try{
    const {processor,model,labels,RawImage}=await init();
    if(data.type==='warm'){self.postMessage({id:data.id,ready:true});return;}
    const input=new RawImage(new Uint8ClampedArray(data.pixels),data.width,data.height,4);
    const {pooler_output}=await model(await processor(input));
    self.postMessage({id:data.id,result:semanticCategory(pooler_output.data,labels)});
  }catch(e){self.postMessage({id:data.id,error:String(e.message||e)})}
};
