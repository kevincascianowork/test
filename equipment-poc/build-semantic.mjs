// Generate small, static equipment text vectors at build time. The phone only
// loads the image encoder, not the language encoder. No user images are used.
import {AutoTokenizer,SiglipTextModel} from '@huggingface/transformers';
import {writeFile} from 'node:fs/promises';
import {LABELS,SEMANTIC_MODEL,SEMANTIC_REVISION} from './public/equipment-labels.js';
const tokenizer=await AutoTokenizer.from_pretrained(SEMANTIC_MODEL,{revision:SEMANTIC_REVISION});
const model=await SiglipTextModel.from_pretrained(SEMANTIC_MODEL,{revision:SEMANTIC_REVISION,dtype:'q8',device:'cpu'});
const inputs=tokenizer(LABELS.map(x=>'This is a photo of '+x[1]+'.'),{padding:'max_length',truncation:true});
const {pooler_output}=await model(inputs);
const rows=pooler_output.tolist();
if(rows.length!==LABELS.length||rows[0].length!==768||rows.some(r=>r.some(v=>!Number.isFinite(v))))throw Error('Invalid semantic text embeddings');
await writeFile('public/vision-runtime/equipment-vectors.json',JSON.stringify(rows.map((vector,i)=>({category:LABELS[i][0],vector:vector.map(v=>Math.round(v*1e6)/1e6)}))));
await model.dispose();
console.log('Equipment-only semantic catalog generated:',rows.length,'categories and negative prompts');
