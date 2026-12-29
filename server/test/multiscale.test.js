import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createCanvas,loadImage} from '@napi-rs/canvas';
import {multiscaleSimilarity} from '../dist/pictures/multiscale.js';
import {classifyReference} from '../dist/pictures/workflow.js';

async function texture(seed) {
  const small=createCanvas(32,32),g=small.getContext('2d'),pixels=g.createImageData(32,32);
  let n=seed;
  for(let i=0;i<pixels.data.length;i+=4) {
    n=(Math.imul(n,1664525)+1013904223)>>>0;
    const v=n>>>24; pixels.data.set([v,v,v,255],i);
  }
  g.putImageData(pixels,0,0);
  const big=createCanvas(128,128);big.getContext('2d').drawImage(small,0,0,128,128);
  return big.encode('png');
}
async function transformed(bytes,{mirror=false,rotate=false,angle=0,colour=false}={}) {
  const im=await loadImage(bytes),c=createCanvas(128,128),g=c.getContext('2d');
  g.fillStyle='white';g.fillRect(0,0,128,128);
  g.save();g.translate(56,64);
  if(rotate) g.rotate(Math.PI/2);
  if(angle) g.rotate(angle*Math.PI/180);
  if(mirror) g.scale(-1,1);
  g.drawImage(im,20,20,64,64,-40,-40,80,80);g.restore();
  if(colour) {
    const p=g.getImageData(0,0,128,128);
    for(let i=0;i<p.data.length;i+=4) {
      const v=p.data[i];p.data[i]=Math.min(255,v*.8+25);p.data[i+1]=Math.min(255,v*.9+12);p.data[i+2]=v;
    }
    g.putImageData(p,0,0);
  }
  return c.encode('png');
}
test('multiscale finds cropped, resized, moved and transformed details',async()=>{
  const source=await texture(12);
  for(const options of [{},{mirror:true},{rotate:true},{angle:45},{angle:30},{mirror:true,rotate:true,colour:true}]) {
    const r=await multiscaleSimilarity(source,await transformed(source,options));
    assert.equal(r.suspicious,true,JSON.stringify({options,r}));
    assert.ok(r.matched_regions>=3);
  }
});
test('independent textures do not count as a coherent copied object',async()=>{
  assert.equal((await multiscaleSimilarity(await texture(1),await texture(83))).suspicious,false);
});
test('smooth illumination gradients do not count as copied specimens',async()=>{
  const c=createCanvas(128,128),g=c.getContext('2d');
  const gradient=g.createLinearGradient(0,0,128,128);
  gradient.addColorStop(0,'black');gradient.addColorStop(1,'white');
  g.fillStyle=gradient;g.fillRect(0,0,128,128);
  const bytes=await c.encode('png');
  assert.equal((await multiscaleSimilarity(bytes,bytes)).suspicious,false);
});
test('host visual reports cannot downgrade a photo and conflicting diagrams need review',()=>{
  assert.equal(classifyReference('Photograph of a stem','scientific_diagram',undefined,
    {kind:'scientific_diagram',features:'Visible cells and tissue layers'}).method,'reference_image');
  assert.equal(classifyReference('A diagram','graph',undefined,
    {kind:'circuit_diagram',features:'A battery and connected wires'}).method,'review');
  assert.equal(classifyReference('A circuit diagram',undefined,undefined,
    {kind:'graph',features:'An axis with a line plotted'}).method,'review');
  const r=classifyReference('A cross section',undefined,undefined,
    {kind:'micrograph',features:'Visible cells and tissue layers'});
  assert.equal(r.method,'reference_image');assert.equal(r.visual_basis,'host_reported');
});
