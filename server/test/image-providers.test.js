import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCanvas } from '@napi-rs/canvas';

const bytes = await createCanvas(24, 20).encode('png');
const request = {sourcePng:bytes,visualBrief:'Preserve the visible features.'};

test('OpenAI edit sends a reference image and decodes the returned PNG', async()=>{
  const {generateWithProvider} = await import('../dist/pictures/providers.js');
  let sent;
  const result=await generateWithProvider('openai',request,{openaiKey:'synthetic',fetchImpl:async(url,init)=>{
    sent={url,init}; return Response.json({data:[{b64_json:bytes.toString('base64')}]});
  }});
  assert.equal(sent.url,'https://api.openai.com/v1/images/edits');
  assert.ok(sent.init.body instanceof FormData);
  assert.ok(sent.init.body.get('image') instanceof Blob);
  assert.deepEqual(result,bytes);
});

test('gateway refuses auto routing and never falls back to text-only generation',async()=>{
  const {generateWithProvider}=await import('../dist/pictures/providers.js');
  let calls=0;
  await assert.rejects(generateWithProvider('freellmapi',request,{gatewayUrl:'http://127.0.0.1:3001',gatewayModel:'auto',
    gatewayKey:'synthetic',fetchImpl:async()=>{calls++;}}),/model/i);
  assert.equal(calls,0);
});

test('provider failure returns an error without retrying or exposing response secrets',async()=>{
  const {generateWithProvider}=await import('../dist/pictures/providers.js');
  let calls=0;
  await assert.rejects(generateWithProvider('openai',request,{openaiKey:'synthetic',fetchImpl:async()=>{
    calls++; return new Response('sensitive provider error',{status:429});
  }}), e=>/429/.test(e.message)&&!/sensitive/.test(e.message));
  assert.equal(calls,1);
});

test('FLUX follows only an approved polling URL and downloads the image without credentials',async()=>{
  const {generateWithProvider}=await import('../dist/pictures/providers.js');
  const calls=[];
  const output=await generateWithProvider('flux',request,{fluxKey:'synthetic',fetchImpl:async(url,init)=>{
    calls.push({url,init});
    if(calls.length===1) return Response.json({id:'job',polling_url:'https://api.bfl.ai/v1/get_result?id=job'});
    if(calls.length===2) return Response.json({status:'Ready',result:{sample:'https://delivery.bfl.ai/image.png'}});
    return new Response(bytes,{headers:{'content-type':'image/png'}});
  }});
  assert.deepEqual(output,bytes);
  assert.equal(JSON.parse(calls[0].init.body).input_image,bytes.toString('base64'));
  assert.equal(calls[2].init.headers,undefined);
});

test('FLUX cannot send credentials to an untrusted polling host',async()=>{
  const {generateWithProvider}=await import('../dist/pictures/providers.js');
  let count=0;
  await assert.rejects(generateWithProvider('flux',request,{fluxKey:'synthetic',fetchImpl:async()=>{
    count++; return Response.json({polling_url:'https://example.test/poll'});
  }}),/polling URL/);
  assert.equal(count,1);
});

test('Hugging Face image endpoint receives the reference and returns image bytes',async()=>{
  const {generateWithProvider}=await import('../dist/pictures/providers.js');
  let body;
  const output=await generateWithProvider('huggingface',request,{
    hfKey:'synthetic',hfEndpoint:'https://example.endpoints.huggingface.cloud',
    fetchImpl:async(_,init)=>{body=JSON.parse(init.body);return new Response(bytes,{headers:{'content-type':'image/png'}});}
  });
  assert.equal(body.inputs,bytes.toString('base64'));
  assert.deepEqual(output,bytes);
});

test('FreeLLMAPI requests a reference edit using the selected local gateway model',async()=>{
  const {generateWithProvider}=await import('../dist/pictures/providers.js');
  let sent;
  const output=await generateWithProvider('freellmapi',request,{gatewayUrl:'http://127.0.0.1:3001',
    gatewayModel:'configured-image-editor',gatewayKey:'synthetic',fetchImpl:async(url,init)=>{
      sent={url,body:JSON.parse(init.body)};return Response.json({data:[{b64_json:bytes.toString('base64')}]});
    }});
  assert.equal(sent.url,'http://127.0.0.1:3001/v1/images/generations');
  assert.equal(sent.body.image,bytes.toString('base64'));
  assert.equal(sent.body.model,'configured-image-editor');
  assert.deepEqual(output,bytes);
});
