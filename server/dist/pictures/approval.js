import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { hashBytes, reviewMismatch, CandidateStore } from './workflow.js';

export async function registerPicture(stateDir,url) {
    const dir=join(stateDir,'picture-receipts');
    await mkdir(dir,{recursive:true,mode:0o700});
    await writeFile(join(dir,hashBytes(url)+'.json'),JSON.stringify({url}),{mode:0o600});
}
function urls(node, out=new Set()) {
    if(!node || typeof node!=='object') return out;
    if(Array.isArray(node)) { for(const n of node) urls(n,out); return out; }
    for(const [k,v] of Object.entries(node)) {
        if(['image_url','image','base_image','url'].includes(k) && typeof v==='string' && v) out.add(v);
        else if(['images','scheme_images'].includes(k) && Array.isArray(v)) {
            for(const item of v) typeof item==='string' ? out.add(item) : urls(item,out);
        } else urls(v,out);
    }
    return out;
}
export async function approvalProblems(stateDir,question,previous=null) {
    const existing=urls(previous), incoming=urls(question), problems=[];
    const root=join(stateDir,'image-candidates');
    const ids=await readdir(root).catch(()=>[]), candidates=new Map();
    const store=new CandidateStore(stateDir);
    for(const id of ids) {
        try {
            const record=JSON.parse(await readFile(join(root,id,'record.json'),'utf8'));
            if(record.upload?.url) candidates.set(record.upload.url,record);
        } catch { /* incomplete candidate */ }
    }
    for(const url of incoming) {
        const record=candidates.get(url);
        if(record) {
            try { await store.approved(record.candidate_id,record.sha256); }
            catch { problems.push('Image approval or stored provenance is invalid.'); continue; }
            const mismatch=reviewMismatch(question,url,record.review);
            if(mismatch) problems.push(`Image review does not match the question and answer: ${mismatch}. Restore the reviewed version, or have a person review the picture with the current question.`);
        } else if(!existing.has(url)) {
            const receipt=await readFile(join(stateDir,'picture-receipts',hashBytes(url)+'.json'),'utf8').catch(()=>null);
            if(!receipt || JSON.parse(receipt).url!==url) problems.push('Unverified image URL. Use the crop, draw or reviewed candidate workflow.');
        }
    }
    return problems;
}
