import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createCanvas} from '@napi-rs/canvas';
import {PictureRequests} from '../dist/pictures/requests.js';
import {regionSimilarity,CandidateStore,classifyReference} from '../dist/pictures/workflow.js';
import {generateSimilarPicture} from '../dist/pictures/generate.js';

async function texture(seed,mirror=false) {
  const c=createCanvas(96,96),g=c.getContext('2d'),pixels=g.createImageData(96,96);
  let n=seed;
  for(let y=0;y<96;y++) for(let x=0;x<96;x++) {
    n=(Math.imul(n,1664525)+1013904223)>>>0;
    const i=4*(y*96+(mirror?95-x:x)),v=n>>>24;
    pixels.data.set([v,v,v,255],i);
  }
  g.putImageData(pixels,0,0); return c.encode('png');
}
test('regional screen detects reflected details and separates independent texture',async()=>{
  const source=await texture(1);
  assert.equal((await regionSimilarity(source,await texture(1,true))).suspicious,true);
  assert.equal((await regionSimilarity(source,await texture(42))).suspicious,false);
});
test('host request is claimed once, recovered locally and cannot impersonate Google',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'rigorup-request-'));
  try {
    const path=join(dir,'source.png'); await writeFile(path,await texture(1));
    const store=new PictureRequests(dir);
    const r=await store.prepare({job_id:'job',question_target:'2(b)',reference_path:path,
      reference_kind:'micrograph',brief:'Preserve the ring of vascular bundles.',strategy:'description',provider:'host'});
    await assert.rejects(store.finish(r.request_id,await texture(42),'host_assisted'));
    await store.claim(r.request_id);
    await assert.rejects(store.claim(r.request_id));
    await assert.rejects(store.finish(r.request_id,await texture(42),'google'));
    const done=await store.finish(r.request_id,await texture(42),'host_assisted');
    assert.equal(done.status,'completed');
    assert.equal((await store.list('job'))[0].candidate_id,done.candidate_id);
    assert.equal((await store.finish(r.request_id,await texture(43),'host_assisted')).candidate_id,done.candidate_id);
  } finally {await rm(dir,{recursive:true,force:true});}
});
test('description-first Google request sends no source pixels and does not retry',async()=>{
  const source=await texture(1),result=await texture(42); let calls=0;
  await generateSimilarPicture({sourcePng:source,visualBrief:'Show a young dicot stem with inward xylem.',
    apiKey:'synthetic',descriptionOnly:true,fetchImpl:async(_url,init)=>{
      calls++; const body=JSON.parse(init.body);
      assert.equal(body.input.length,1); assert.equal(body.input[0].type,'text');
      return Response.json({output_image:{data:result.toString('base64')}});
    }});
  assert.equal(calls,1);
});
test('flagged reflected regions require explicit expert originality review',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'rigorup-regions-'));
  try {
    const store=new CandidateStore(dir);
    const {record}=await store.create({sourcePng:await texture(1),image:await texture(1,true),
      provenance:{reference_kind:'micrograph',provider:'synthetic-test'}});
    assert.equal(record.regions.suspicious,true);
    const review={assessed_features_preserved:true,
      labels_correct:true,scale_accurate:true,answer_consistent:true,question_text:'Which tissue is visible?',
      expected_answer:'Xylem',notes:'Reviewed repeated details.'};
    await assert.rejects(store.prepareReview(record.candidate_id,record.sha256,review),/duplicated details/);
    await store.prepareReview(record.candidate_id,record.sha256,{...review,originality_checked:true});
    // Only a signed approval is stored, whatever the assistant says.
    await assert.rejects(store.review(record.candidate_id,record.sha256,{...review,confirmed_human_review:true}),/signed approval/);
  } finally {await rm(dir,{recursive:true,force:true});}
});
test('unsupported precise figures are routed for review or structured tables',()=>{
  assert.equal(classifyReference('Chemical structure of ethanol').method,'review');
  assert.equal(classifyReference('Table of results').method,'structured_table');
  assert.equal(classifyReference('Geographic map of rainfall').method,'review');
});
