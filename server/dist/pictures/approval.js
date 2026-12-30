import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { hashBytes, reviewMismatch, CandidateStore, signedReview, unsignedReview } from './workflow.js';

/**
 * The server's receipt of a picture it uploaded. png: the exact bytes, kept so a later comparison looks at what was
 * uploaded; facts: how it was made ({method, job, figures, pdf, page, box}). Receipts of earlier releases hold only
 * the link: they still show the link is ours, and nothing more.
 */
export async function registerPicture(stateDir,url,{png=null,...facts}={}) {
    const dir=join(stateDir,'picture-receipts');
    await mkdir(dir,{recursive:true,mode:0o700});
    const sha256=png ? hashBytes(png) : undefined;
    if(png) {
        const kept=join(stateDir,'picture-outputs');
        await mkdir(kept,{recursive:true,mode:0o700});
        await writeFile(join(kept,sha256+'.png'),png,{mode:0o600});
    }
    await writeFile(join(dir,hashBytes(url)+'.json'),JSON.stringify({url,...facts,...(sha256 ? {sha256,at:new Date().toISOString()} : {})}),{mode:0o600});
}
export async function listCandidates(store) {
    const records=[];
    for(const id of await readdir(store.root).catch(()=>[])) {
        try { records.push(JSON.parse(await readFile(join(store.root,id,'record.json'),'utf8'))); } catch { /* incomplete candidate */ }
    }
    return records;
}
/** How a picture was made, from the server's own records; null for a link it never uploaded. */
export async function pictureFacts(stateDir,url) {
    const candidate=(await listCandidates(new CandidateStore(stateDir))).find(r=>r.upload?.url===url);
    if(candidate) {
        const p=candidate.provenance ?? {};
        return {url,method:p.authentic ? 'APPROVED_AUTHENTIC_IMAGE' : 'REFERENCE_GUIDED_GENERATION',job:p.job_id ?? null,
            figures:p.figures ?? [],pdf:p.pdf_path ?? null,page:p.page ?? null,box:p.box ?? null,sha256:candidate.sha256,
            candidate_id:candidate.candidate_id,provider:p.provider ?? null,simulation:p.simulation ?? null,
            expert:(await signedReview(stateDir,candidate))?.reviewer_type==='subject_expert'};
    }
    const receipt=await readFile(join(stateDir,'picture-receipts',hashBytes(url)+'.json'),'utf8').then(JSON.parse).catch(()=>null);
    return receipt?.url===url ? {method:'UNRECORDED',figures:[],...receipt} : null;
}
/** The exact uploaded bytes of a picture, when this computer still has them unchanged. */
export async function pictureBytes(stateDir,facts) {
    if(!facts?.sha256) return null;
    const file=facts.candidate_id ? join(stateDir,'image-candidates',facts.candidate_id,'candidate.png') : join(stateDir,'picture-outputs',facts.sha256+'.png');
    const png=await readFile(file).catch(()=>null);
    return png && hashBytes(png)===facts.sha256 ? png : null;
}
export const treePictures = node => urls(node);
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
const sameKey=k=>String(k).trim().toLowerCase().replace(/^question\s*/,'');
/** After a save: the approvals of the pictures on this question now belong to its id. */
export async function bindApprovals(stateDir,question,question_id) {
    const wanted=urls(question); if(!wanted.size) return;
    const store=new CandidateStore(stateDir);
    for(const r of await listCandidates(store)) if(r.upload?.url && wanted.has(r.upload.url)) await store.bind(r,question_id);
}
/** Why a person's approval does not cover the pictures of a question. key, job_code: the question's place in its job, when it has one. */
export async function approvalProblems(stateDir,question,previous=null,{key=null,job_code=null}={}) {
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
            const review=await signedReview(stateDir,record) ?? (existing.has(url) ? unsignedReview(record) : null);
            try { await store.load(record.candidate_id,record.sha256); }
            catch { problems.push('Image approval or stored provenance is invalid.'); continue; }
            if(!review) { problems.push('Image approval is missing: no person has signed for this picture on the approval page. Call review_picture_candidate, then request_human_approval.'); continue; }
            const other=(review.question_id && question.id && review.question_id!==question.id) || (review.question_id && !question.id && !(review.question_key && key)) ? 'it was approved for another saved question' :
                review.question_key && key && sameKey(review.question_key)!==sameKey(key) ? `it was approved for question ${review.question_key}` :
                    review.job_code && job_code && review.job_code!==job_code ? `it was approved in job ${review.job_code}` : null;
            const mismatch=other ?? reviewMismatch(question,url,review);
            if(mismatch) problems.push(`Image review does not match the question and answer: ${mismatch}. Restore the reviewed version, or have a person review the picture with the current question.`);
        } else if(!existing.has(url)) {
            const receipt=await readFile(join(stateDir,'picture-receipts',hashBytes(url)+'.json'),'utf8').catch(()=>null);
            if(!receipt || JSON.parse(receipt).url!==url) problems.push('Unverified image URL. Use the crop, draw or reviewed candidate workflow.');
        }
    }
    return problems;
}
