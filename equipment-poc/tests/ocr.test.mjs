import test from 'node:test';
import assert from 'node:assert/strict';
import {isSerialToken,rankOcrReads,tsvWords} from '../public/ocr.js';
const tsv=(...rows)=>['level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext',...rows.map(([v,c],i)=>['5','1','1','1',String(i+1),'1','20','20','100','30',String(c),v].join('\t'))].join('\n');
test('reject focus distance, focal length, units, short fragments and noisy OCR',()=>{
 for(const value of ['0.35M/','1.15FT','32353','35MM','18.0','24-70MM','ILCE-7RM4'])assert.equal(isSerialToken(value),false,value);
 assert.equal(isSerialToken('00345678'),true);
 assert.equal(isSerialToken('12345',{labelled:true}),true);
 const result=rankOcrReads([{key:'full',text:'focus 0.35m/ 32353',tsv:tsv(['0.35M/',89],['32353',95],['000111222',39])}]);
 assert.deepEqual(result.candidates,[]);
});
test('prefer complete repeated serial over a confident truncated prefix',()=>{
 const result=rankOcrReads([
  {key:'full',text:'4069823',tsv:tsv(['4069823',96],['0.35M/',90])},
  {key:'deskew',text:'40698231',tsv:tsv(['40698231',92])},
  {key:'contrast',text:'40698231,',tsv:tsv(['40698231,',68])}
 ]);
 assert.equal(result.prefill,'40698231');
 assert.deepEqual(result.candidates.map(x=>x.value),['40698231']);
});
test('uncertain competing complete serials do not prefill',()=>{
 const result=rankOcrReads([{key:'first',text:'00345678',tsv:tsv(['00345678',91])},{key:'second',text:'00345878',tsv:tsv(['00345878',92])}]);
 assert.equal(result.prefill,null);assert.equal(result.ambiguous,true);assert.equal(result.candidates.length,2);
});
test('explicitly labelled and leading-zero serial is preserved',()=>{
 const result=rankOcrReads([{key:'full',text:'MODEL Z8\nS/N: 00001234',tsv:tsv(['00001234',90])}]);
 assert.equal(result.prefill,'00001234');
 assert.equal(tsvWords(tsv(['00001234',90]))[0].confidence,90);
});
test('a single plausible unlabelled number is only a suggestion',()=>{
 const result=rankOcrReads([{key:'deskew',text:'REG 00345678',tsv:tsv(['00345678',94])}]);
 assert.equal(result.prefill,null);assert.equal(result.candidates[0].value,'00345678');
});
test('live OCR requires repeated exact known serials or a strong labelled read',async()=>{
 const {liveEvidence}=await import('../public/ocr.js');
 const read={key:'live-1',text:'00001234',tsv:tsv(['00001234',95])};
 assert.equal(liveEvidence([read],['00001234']).known,null);
 assert.equal(liveEvidence([read,{...read,key:'live-2'}],['00001234']).known,'00001234');
 assert.equal(liveEvidence([read,{...read,key:'live-2'}],['0000123']).known,null);
 assert.equal(liveEvidence([{...read,text:'S/N: 00001234'}],['00001234']).known,'00001234');
});
