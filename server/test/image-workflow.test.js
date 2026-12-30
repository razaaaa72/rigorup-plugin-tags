import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../dist/server.js';
import { pdfBytes } from './helpers/pdf.js';
import { person, TEACHER } from './helpers/person.js';

async function fixture(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'rigorup-images-test-'));
  const pdf = join(dir, 'source.pdf'), image = join(dir, 'candidate.png');
  writeFileSync(pdf, pdfBytes([['Fig 1 Acorn photograph']]));
  const canvas = createCanvas(80, 60);
  const g = canvas.getContext('2d'); g.fillStyle = '#8b512f'; g.fillRect(10, 10, 45, 40);
  const bytes = await canvas.encode('png'); writeFileSync(image, bytes);
  const uploads = [];
  const ctx = {
    config: {env:'test', apiHost:'api.example.test', apiUrl:'https://api.example.test',
      supabaseUrl:'https://sb.example.test', supabaseAnonKey:'synthetic', stateDir:dir,
      geminiApiKey:'synthetic', geminiImageModel:'gemini-nano-banana-3'},
    session: {status:async()=>({signedIn:true,profile:{userId:'synthetic'}})},
    api: {uploadPicture:async b=>{uploads.push(Buffer.from(b));return 'https://sb.example.test/storage/v1/object/public/question-images/test.png';}},
    googleFetch: async()=>new Response(JSON.stringify({output_image:{data:bytes.toString('base64')}}))
  };
  const human = person(ctx,{user:{...TEACHER,organization_id:null}});
  const server = createServer(()=>ctx,null);
  const [a,b] = InMemoryTransport.createLinkedPair(); await server.connect(a);
  const client = new Client({name:'image-test',version:'1'}); await client.connect(b);
  const call = async (name, args) => {
    const r = await client.callTool({name,arguments:args});
    return {error:r.isError === true, text:r.content.filter(x=>x.type==='text').map(x=>x.text).join('\n'), content:r.content, data:r.structuredContent};
  };
  try { await fn({call, pdf, image, bytes, uploads, dir,ctx,human}); }
  finally { await client.close(); rmSync(dir,{recursive:true,force:true}); }
}
const reference = pdf => ({path:pdf,page:1,box:{left:0.1,top:0.1,right:0.9,bottom:0.9},
  origin:'manual',reference_kind:'biological_specimen',visual_brief:'Preserve the visible differences in the acorn cupules.'});
const data = r => r.data ?? JSON.parse(r.text);

test('local reference preview and host observation use the MCP schema',async()=>fixture(async({call,image})=>{
  const preview=await call('inspect_picture_reference',{image_path:image});
  assert.equal(preview.error,false,preview.text);
  assert.equal(preview.content.filter(x=>x.type==='image').length,1);
  assert.equal(data(preview).width,80);
  assert.equal((await call('inspect_picture_reference',{})).error,true);
  const classified=await call('classify_picture_reference',{description:'A cross section',
    visual_observation:{kind:'micrograph',features:'Visible cells and vascular bundles'}});
  assert.equal(data(classified).method,'reference_image');
  assert.equal(data(classified).visual_basis,'host_reported');
}));

test('imported local candidate needs scientific approval and uploads exact reviewed bytes', async()=>fixture(async({human,call,pdf,image,bytes,uploads})=>{
  const imported = await call('import_picture_candidate',{...reference(pdf),image_path:image});
  assert.equal(imported.error,false,imported.text);
  const candidate = data(imported);
  assert.equal(imported.content.filter(x=>x.type==='image').length,2);
  assert.match(candidate.sha256,/^[a-f0-9]{64}$/);
  assert.equal((await call('upload_picture_candidate',{confirmed_upload:true,candidate_id:candidate.candidate_id,sha256:candidate.sha256})).error,true);
  const review = await call('review_picture_candidate',{candidate_id:candidate.candidate_id,sha256:candidate.sha256,
    assessed_features_preserved:true,
    labels_correct:true,scale_accurate:true,answer_consistent:true,question_text:'Compare the computer-generated acorn cupules.',expected_answer:'The cupules differ in shape.',notes:'Reviewed acorn features and question.'});
  assert.equal(review.error,false,review.text);
  await human.approve(call);
  const uploaded = await call('upload_picture_candidate',{confirmed_upload:true,candidate_id:candidate.candidate_id,sha256:candidate.sha256});
  assert.equal(uploaded.error,false,uploaded.text);
  assert.deepEqual(uploads,[bytes]);
}));

test('generation returns local previews without uploading and requires provider consent', async()=>fixture(async({human,call,pdf,uploads})=>{
  const denied=await call('generate_reference_picture',{...reference(pdf),provider:'google',confirmed_external_processing:false});
  assert.equal(denied.error,true);
  // The assistant saying "confirmed" sends nothing: a person allows the one request on the approval page.
  const unsigned=await call('generate_reference_picture',{...reference(pdf),provider:'google',confirmed_external_processing:true});
  assert.equal(unsigned.error,true); assert.match(unsigned.text,/Nothing was sent/);
  await human.approve(call);
  const generated=await call('generate_reference_picture',{...reference(pdf),provider:'google',confirmed_external_processing:true});
  assert.equal(generated.error,false,generated.text);
  assert.match(data(generated).sha256,/^[a-f0-9]{64}$/);
  assert.equal(uploads.length,0);
  const twice=await call('generate_reference_picture',{...reference(pdf),provider:'google',confirmed_external_processing:true});
  assert.match(twice.text,/Nothing was sent/,'one permission is one request');
}));

test('a changed candidate cannot be uploaded after review', async()=>fixture(async({human,call,pdf,image,dir,bytes})=>{
  const imported=data(await call('import_picture_candidate',{...reference(pdf),image_path:image}));
  const review=await call('review_picture_candidate',{candidate_id:imported.candidate_id,sha256:imported.sha256,
    assessed_features_preserved:true,
    labels_correct:true,scale_accurate:true,answer_consistent:true,question_text:'Compare the computer-generated acorn cupules.',expected_answer:'The cupules differ in shape.',notes:'Reviewed.'});
  assert.equal(review.error,false,review.text);
  const file=join(dir,'image-candidates',imported.candidate_id,'candidate.png'), upload=()=>call('upload_picture_candidate',{confirmed_upload:true,candidate_id:imported.candidate_id,sha256:imported.sha256});
  writeFileSync(file,'tampered');
  await assert.rejects(human.approve(call),/could not be shown, so it cannot be approved/);
  assert.equal((await upload()).error,true);
  writeFileSync(file,bytes);
  await human.approve(call);
  writeFileSync(file,'tampered');
  assert.equal((await upload()).error,true);
}));

test('classification routes microscopy and photographs away from SVG', async()=>fixture(async({call})=>{
  for (const description of ['Light micrograph of plant stem cross-section','Photograph of an acorn specimen','Photograph of laboratory apparatus']) {
    const r=await call('classify_picture_reference',{description});
    assert.equal(r.error,false,r.text);
    assert.equal(data(r).method,'reference_image');
  }
  const graph=await call('classify_picture_reference',{description:'Line graph of temperature against time'});
  assert.equal(data(graph).method,'draw');
}));

test('drawing refuses a photographic reference even when SVG is supplied',async()=>fixture(async({call})=>{
  const r=await call('draw_picture',{layout:'single',reference_kind:'photograph',panels:[{kind:'diagram',
    svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="90" height="90"/></svg>'}]});
  assert.equal(r.error,true);
  assert.match(r.text,/photographic|reference/i);
}));

test('attachment verification finds the reviewed URL at the correct nested node',async()=>fixture(async({human,call,pdf,image})=>{
  const c=data(await call('import_picture_candidate',{...reference(pdf),image_path:image}));
  await call('review_picture_candidate',{candidate_id:c.candidate_id,sha256:c.sha256,assessed_features_preserved:true,labels_correct:true,scale_accurate:true,
    answer_consistent:true,question_text:'Compare the computer-generated acorn cupules.',expected_answer:'The cupules differ in shape.',notes:'Reviewed.'});
  await human.approve(call);
  const u=data(await call('upload_picture_candidate',{confirmed_upload:true,candidate_id:c.candidate_id,sha256:c.sha256}));
  for (const [question,expected] of [[{image_url:u.url},true],[{parts:[{images:[{url:u.url}]}]},true],
    [{parts:[{images:[{url:'https://example.test/other.png'}]}]},false]]) {
    const r=await call('verify_picture_attachment',{candidate_id:c.candidate_id,sha256:c.sha256,question});
    assert.equal(data(r).attached,expected);
  }
}));

test('scientific review rejects an unchecked scale or missing question context',async()=>fixture(async({human,call,pdf,image})=>{
  const c=data(await call('import_picture_candidate',{...reference(pdf),image_path:image}));
  const base={candidate_id:c.candidate_id,sha256:c.sha256,assessed_features_preserved:true,labels_correct:true,
    scale_accurate:false,answer_consistent:true,question_text:'Compare the computer-generated cupules.',
    expected_answer:'They differ in shape.',notes:'Scale is unclear.'};
  assert.equal((await call('review_picture_candidate',base)).error,true);
  assert.equal((await call('review_picture_candidate',{...base,scale_accurate:true,question_text:''})).error,true);
  // Someone who does not say they are qualified in the subject cannot approve a specimen's photograph.
  assert.equal((await call('review_picture_candidate',{...base,scale_accurate:true})).error,false);
  await call('request_human_approval');
  const unqualified=await human.decide({expert:false});
  assert.equal(unqualified.status,400); assert.match(unqualified.html,/qualified in the subject/);
  assert.equal((await call('upload_picture_candidate',{candidate_id:c.candidate_id,sha256:c.sha256,confirmed_upload:true})).error,true);
}));

test('a local SVG cannot be imported as a photographic candidate',async()=>fixture(async({call,pdf,dir})=>{
  const image_path=join(dir,'diagram.svg');
  writeFileSync(image_path,'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="90" height="90"/></svg>');
  assert.equal((await call('import_picture_candidate',{...reference(pdf),image_path})).error,true);
}));

test('an unchanged source cannot masquerade as a new candidate',async()=>{
  const {CandidateStore}=await import('../dist/pictures/workflow.js');
  const dir=mkdtempSync(join(tmpdir(),'rigorup-identical-'));
  try {
    const source=await createCanvas(24,20).encode('png');
    await assert.rejects(new CandidateStore(dir).create({sourcePng:source,image:source,provenance:{}}),/same as the source/i);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

test('raster evidence keeps continuous-tone images out of drawing routes',async()=>{
  const {rasterEvidence,classifyReference}=await import('../dist/pictures/workflow.js');
  const canvas=createCanvas(128,128), g=canvas.getContext('2d');
  const gradient=g.createLinearGradient(0,0,128,128);
  gradient.addColorStop(0,'#182c37'); gradient.addColorStop(1,'#e9e5cc');
  g.fillStyle=gradient; g.fillRect(0,0,128,128);
  const evidence=await rasterEvidence(await canvas.encode('png'));
  assert.equal(evidence.continuous_tone,true);
  assert.equal(classifyReference('Photograph of two acorn specimens',undefined,evidence).method,'reference_image');
  assert.equal(classifyReference('Diagram',undefined,evidence).method,'review');
});

test('changed question text invalidates a recorded scientific review',async()=>fixture(async({human,call,pdf,image})=>{
  const c=data(await call('import_picture_candidate',{...reference(pdf),image_path:image}));
  await call('review_picture_candidate',{candidate_id:c.candidate_id,sha256:c.sha256,assessed_features_preserved:true,labels_correct:true,scale_accurate:true,
    answer_consistent:true,question_text:'Compare the computer-generated acorn cupules.',expected_answer:'The cupules differ.',notes:'Checked.'});
  await human.approve(call);
  const u=data(await call('upload_picture_candidate',{confirmed_upload:true,candidate_id:c.candidate_id,sha256:c.sha256}));
  const check=question=>call('verify_picture_attachment',{candidate_id:c.candidate_id,sha256:c.sha256,question});
  const valid=data(await check({content:'Compare the computer-generated acorn cupules.',explanation:'The cupules differ.',image_url:u.url}));
  assert.equal(valid.review_matches,true);
  const changed=data(await check({content:'Calculate the magnification.',explanation:'The cupules differ.',image_url:u.url}));
  assert.equal(changed.review_matches,false);
}));

test('save validation checks flat and nested image links',async()=>{
  const {pictureProblems}=await import('../dist/questions/save.js');
  const base='https://storage.example.test', url=base+'/storage/v1/object/public/question-images/a.png';
  assert.deepEqual(pictureProblems({image_url:url,parts:[{images:[{url}]}]},base,'q'),[]);
  assert.ok(pictureProblems({parts:[{images:['https://outside.example/image.png']}]},base,'q').length);
});

test('perceptual comparison detects resized images with changed exposure',async()=>{
  const {perceptualSimilarity}=await import('../dist/pictures/workflow.js');
  const a=createCanvas(100,80), g=a.getContext('2d');
  const gradient=g.createLinearGradient(0,0,100,80); gradient.addColorStop(0,'#203040'); gradient.addColorStop(1,'#c0b090');
  g.fillStyle=gradient; g.fillRect(0,0,100,80); g.fillStyle='#556677'; g.fillRect(15,12,35,40);
  const b=createCanvas(200,160), h=b.getContext('2d'); h.filter='brightness(1.12)'; h.drawImage(a,0,0,200,160);
  assert.equal((await perceptualSimilarity(await a.encode('png'),await b.encode('png'))).suspicious,true);
});

test('save approval rejects direct URLs and checks reviewed question context',async()=>fixture(async({human,call,pdf,image,dir})=>{
  const {approvalProblems}=await import('../dist/pictures/approval.js');
  assert.ok((await approvalProblems(dir,{image_url:'https://sb.example.test/storage/v1/object/public/question-images/direct.png'})).length);
  const c=data(await call('import_picture_candidate',{...reference(pdf),image_path:image}));
  await call('review_picture_candidate',{candidate_id:c.candidate_id,sha256:c.sha256,assessed_features_preserved:true,labels_correct:true,scale_accurate:true,
    answer_consistent:true,question_text:'Compare the computer-generated cupules.',expected_answer:'They differ.',notes:'Checked.'});
  await human.approve(call);
  const u=data(await call('upload_picture_candidate',{confirmed_upload:true,candidate_id:c.candidate_id,sha256:c.sha256}));
  assert.deepEqual(await approvalProblems(dir,{content:'Compare the computer-generated cupules.',explanation:'They differ.',image_url:u.url}),[]);
  assert.ok((await approvalProblems(dir,{content:'Calculate magnification.',explanation:'10',image_url:u.url})).length);
}));

test('each nested use of a reviewed image must match its own reviewed question',async()=>{
  const {matchesReviewedQuestion}=await import('../dist/pictures/workflow.js');
  const url='https://example.test/image.png',review={question_text:'Compare cells.',expected_answer:'They differ.'};
  const part={content:'Compare cells.',explanation:'They differ.',image_url:url};
  assert.equal(matchesReviewedQuestion({parts:[part]},url,review),true);
  assert.equal(matchesReviewedQuestion({...part,parts:[{...part,content:'Calculate magnification.'}]},url,review),false);
  assert.equal(matchesReviewedQuestion({parts:[part,{...part,explanation:'They are identical.'}]},url,review),false);
});

test('an uncertain upload cannot be retried automatically',async()=>fixture(async({human,call,pdf,image,ctx})=>{
  const c=data(await call('import_picture_candidate',{...reference(pdf),image_path:image}));
  const identity={candidate_id:c.candidate_id,sha256:c.sha256};
  const review=await call('review_picture_candidate',{...identity,assessed_features_preserved:true,labels_correct:true,scale_accurate:true,
    answer_consistent:true,question_text:'Compare computer-generated cupules.',expected_answer:'They differ.',notes:'Mock review.'});
  assert.equal(review.error,false,review.text);
  let attempts=0;ctx.api.uploadPicture=async()=>{attempts++;throw new Error('Connection lost');};
  await human.approve(call);
  assert.equal((await call('upload_picture_candidate',{...identity,confirmed_upload:true})).error,true);
  const retry=await call('upload_picture_candidate',{...identity,confirmed_upload:true});
  assert.equal(retry.error,true);assert.match(retry.text,/uncertain/i);assert.equal(attempts,1);
}));

test('nested replacement requires review of the replacement on its intended part',async()=>fixture(async({human,call,pdf,image,dir})=>{
  const {approvalProblems}=await import('../dist/pictures/approval.js');
  const c=data(await call('import_picture_candidate',{...reference(pdf),image_path:image}));
  const identity={candidate_id:c.candidate_id,sha256:c.sha256};
  await call('review_picture_candidate',{...identity,assessed_features_preserved:true,labels_correct:true,scale_accurate:true,answer_consistent:true,
    question_text:'Compare the computer-generated cupules.',expected_answer:'They differ.',notes:'Mock review.'});
  await human.approve(call);
  const url=data(await call('upload_picture_candidate',{...identity,confirmed_upload:true})).url;
  const previous={content:'Parent figure',image_url:'https://example.test/legacy.png',parts:[{content:'Old part'}]};
  const part={content:'Compare the computer-generated cupules.',explanation:'They differ.',image_url:url};
  assert.deepEqual(await approvalProblems(dir,{...previous,parts:[part]},previous),[]);
  assert.ok((await approvalProblems(dir,{...previous,parts:[{...part,content:'Calculate scale.'}]},previous)).length);
}));

test('a parent image binds all child questions and marking schemes during review',async()=>fixture(async({human,call,pdf,image,dir})=>{
  const {approvalProblems}=await import('../dist/pictures/approval.js');
  const c=data(await call('import_picture_candidate',{...reference(pdf),image_path:image}));
  const identity={candidate_id:c.candidate_id,sha256:c.sha256};
  const tree={content:'Use the computer-generated stem image.',parts:[{part_label:'a',content:'Name the tissue.',
    rubric:{marking_scheme:[{description:'Xylem',marks:1}]}}]};
  const review={...identity,assessed_features_preserved:true,labels_correct:true,scale_accurate:true,answer_consistent:true,
    question_text:tree.content,expected_answer:'Part a: xylem.',notes:'Mock parent review.'};
  const bad=await call('review_picture_candidate',{...review,reviewed_question:{...tree,parts:[{content:'Name the tissue.'}]}});
  assert.equal(bad.error,true);
  const approved=await call('review_picture_candidate',{...review,reviewed_question:tree});
  assert.equal(approved.error,false,approved.text);
  await human.approve(call);
  const url=data(await call('upload_picture_candidate',{...identity,confirmed_upload:true})).url;
  const attached={...tree,image_url:url};
  assert.deepEqual(await approvalProblems(dir,attached),[]);
  assert.ok((await approvalProblems(dir,{...attached,parts:[{...tree.parts[0],content:'Name the cell.'}]})).length);
  assert.ok((await approvalProblems(dir,{...attached,parts:[{...tree.parts[0],rubric:{marking_scheme:[{description:'Phloem',marks:1}]}}]})).length);
}));

test('prepared host handoff imports locally and requires a single claim',async()=>fixture(async({call,image,dir,uploads})=>{
  const source=join(dir,'white.png'),canvas=createCanvas(80,60),g=canvas.getContext('2d');
  g.fillStyle='white';g.fillRect(0,0,80,60);writeFileSync(source,await canvas.encode('png'));
  const prepared=await call('prepare_picture_request',{job_id:'test-job',question_target:'1(a)',
    reference_path:source,reference_kind:'micrograph',brief:'Show the vascular bundles of a young stem.',
    strategy:'description',provider:'host'});
  assert.equal(prepared.error,false,prepared.text);
  const request_id=data(prepared).request_id;
  assert.equal((await call('import_prepared_picture',{request_id,image_path:image})).error,true);
  assert.equal((await call('claim_host_picture_request',{request_id,confirmed_host_processing:false})).error,true);
  assert.equal((await call('claim_host_picture_request',{request_id,confirmed_host_processing:true})).error,false);
  assert.equal((await call('claim_host_picture_request',{request_id,confirmed_host_processing:true})).error,true);
  const imported=await call('import_prepared_picture',{request_id,image_path:image});
  assert.equal(imported.error,false,imported.text);
  assert.equal(imported.content.filter(x=>x.type==='image').length,2);
  assert.equal(data(await call('picture_request_status',{request_id})).status,'completed');
  assert.equal(uploads.length,0);
}));

test('Google rejection is recorded and unknown server outcomes cannot be retried',async()=>fixture(async({human,call,image,ctx})=>{
  for(const [status,expected] of [[429,'failed'],[403,'failed'],[502,'api_pending']]) {
    let calls=0;
    ctx.googleFetch=async()=>{calls++;return new Response('private error',{status});};
    const p=await call('prepare_picture_request',{job_id:'test-job',question_target:'1(a)',
      reference_path:image,reference_kind:'micrograph',brief:'Show a young dicot stem in transverse section.',
      strategy:'description',provider:'google'});
    const request_id=data(p).request_id;
    const args={request_id,confirmed_billing:true,confirmed_external_processing:true,approved_max_inr:10,estimated_max_inr:5,
      approved_model:'gemini-nano-banana-3',approved_source_sha256:data(p).source_sha256};
    assert.equal((await call('generate_prepared_google_picture',{...args,approved_source_sha256:'0'.repeat(64)})).error,true);
    assert.match((await call('generate_prepared_google_picture',args)).text,/Nothing was sent/);
    assert.equal(calls,0);
    await human.approve(call);
    const rejected=await call('generate_prepared_google_picture',args);
    assert.equal(rejected.error,true);
    assert.doesNotMatch(rejected.text,/private error/);
    assert.equal(data(await call('picture_request_status',{request_id})).status,expected);
    assert.equal((await call('generate_prepared_google_picture',args)).error,true);
    assert.equal(calls,1);
  }
}));

const approval=c=>({candidate_id:c.candidate_id,sha256:c.sha256,assessed_features_preserved:true,labels_correct:true,scale_accurate:true,answer_consistent:true,notes:'Checked.'});
const choice={content:'Which row describes the computer-generated cupules?',question_type:'multiple_choice',
  answer_options:[{text:'both smooth'},{text:'both scaly'},{text:'one smooth, one scaly'},{text:'neither visible'}],
  correct_answers:[2],explanation:'Concept: cupules. Therefore, The correct answer is C.'};

test('a flat multiple-choice review binds the question, options and key, not the wording of the explanation',async()=>fixture(async({human,call,pdf,image,dir})=>{
  const {approvalProblems}=await import('../dist/pictures/approval.js');
  const c=data(await call('import_picture_candidate',{...reference(pdf),image_path:image}));
  const recorded=await call('review_picture_candidate',{...approval(c),question_text:choice.content,expected_answer:'C',reviewed_question:choice});
  assert.equal(recorded.error,false,recorded.text);
  await human.approve(call);
  const url=data(await call('upload_picture_candidate',{candidate_id:c.candidate_id,sha256:c.sha256,confirmed_upload:true})).url;
  const saved={...choice,type:'multiple_choice',question_type:undefined,id:'x',images:[{url}],explanation:'Reworded. Therefore, The correct answer is C.'};
  assert.deepEqual(await approvalProblems(dir,saved),[]);
  for(const [change,reason] of [[{correct_answers:[1]},/correct answer/],[{content:'Name the cupule.'},/question text/],
    [{answer_options:[...choice.answer_options.slice(0,3),{text:'changed'}]},/options/]]) {
    const [problem]=await approvalProblems(dir,{...saved,...change});
    assert.match(problem,reason);
    const checked=data(await call('verify_picture_attachment',{candidate_id:c.candidate_id,sha256:c.sha256,question:{...saved,...change}}));
    assert.equal(checked.review_matches,false);
    assert.match(checked.mismatch,reason);
  }
}));

test('a bare option letter is refused at review time, with what to send instead',async()=>fixture(async({call,pdf,image})=>{
  const c=data(await call('import_picture_candidate',{...reference(pdf),image_path:image}));
  for(const expected_answer of ['C','Row C','Option C.','[2]']) {
    const r=await call('review_picture_candidate',{...approval(c),question_text:choice.content,expected_answer});
    assert.equal(r.error,true,expected_answer);
    assert.match(r.text,/reviewed_question/);
  }
  const wrongKey=await call('review_picture_candidate',{...approval(c),question_text:choice.content,expected_answer:'B',reviewed_question:choice});
  assert.equal(wrongKey.error,true);
  assert.match(wrongKey.text,/expected_answer/);
  const noKey=await call('review_picture_candidate',{...approval(c),question_text:choice.content,expected_answer:'C',reviewed_question:{...choice,correct_answers:[]}});
  assert.equal(noKey.error,true);
}));

test('a flat written question is bound to its mark scheme',async()=>fixture(async({human,call,pdf,image,dir})=>{
  const {approvalProblems}=await import('../dist/pictures/approval.js');
  const c=data(await call('import_picture_candidate',{...reference(pdf),image_path:image}));
  const q={content:'Describe the computer-generated cupules.',question_type:'open_ended',points:1,marking_scheme:[{description:'scaly',marks:1}]};
  const r=await call('review_picture_candidate',{...approval(c),question_text:q.content,expected_answer:'They are scaly.',reviewed_question:q});
  assert.equal(r.error,false,r.text);
  await human.approve(call);
  const url=data(await call('upload_picture_candidate',{candidate_id:c.candidate_id,sha256:c.sha256,confirmed_upload:true})).url;
  assert.deepEqual(await approvalProblems(dir,{...q,image_url:url}),[]);
  assert.match((await approvalProblems(dir,{...q,image_url:url,marking_scheme:[{description:'smooth',marks:1}]}))[0],/mark scheme/);
}));

test('a shaded line diagram can be drawn once its crop was looked at, a photograph never',async()=>fixture(async({call,ctx})=>{
  const {pdfWithGradient}=await import('./helpers/pdf.js');
  const path=pdfWithGradient();
  const base={layout:'single',upload:false,reference_kind:'scientific_diagram',
    reference_crop:{path,page:1,box:{left:0,top:0,right:1,bottom:1}},
    panels:[{kind:'diagram',svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect x="20" y="20" width="160" height="160" fill="none" stroke="black"/><text x="60" y="100" font-size="20">Xylem</text></svg>'}]};
  const refused=await call('draw_picture',base);
  assert.equal(refused.error,true);
  assert.match(refused.text,/crop_shows/);
  const photo=await call('draw_picture',{...base,crop_shows:'A light micrograph of a stem section'});
  assert.equal(photo.error,true);
  const drawn=await call('draw_picture',{...base,crop_shows:'A shaded line diagram of a stem with ruled outlines'});
  assert.equal(drawn.error,false,drawn.text);
}));
