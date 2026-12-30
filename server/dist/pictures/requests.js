import {mkdir,readFile,writeFile,rename,open,unlink,stat,readdir} from 'node:fs/promises';
import {join,isAbsolute} from 'node:path';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {CandidateStore,hashBytes,pngImage,REFERENCE_KINDS} from './workflow.js';
import {UserFacingError} from '../errors.js';
import {generateSimilarPicture,DEFAULT_GEMINI_IMAGE_MODEL} from './generate.js';
import {cropPdf} from '../pdf/reader.js';
import {pdfKey} from '../questions/sources.js';
import {spendPermission} from '../approval/tools.js';

const idSchema=z.string().uuid();
const fail=message=>{throw new UserFacingError(message);};
/** Tries of one failed request, the first included, and the wait after a rate limit. */
const MAX_TRIES=3, WAIT_MS=60_000;
export class PictureRequests {
    constructor(stateDir){this.root=join(stateDir,'picture-requests'); this.candidates=new CandidateStore(stateDir);}
    dir(id){if(!idSchema.safeParse(id).success) return fail('Invalid picture request ID.'); return join(this.root,id);}
    async prepare(args){
        if(Boolean(args.reference_path)===Boolean(args.pdf_source)) return fail('Provide either a raster reference or a PDF crop.');
        const path=args.pdf_source?.path ?? args.reference_path;
        if(!isAbsolute(path)) return fail('Use an absolute local reference path.');
        const info=await stat(path);
        if(!info.isFile() || info.size>30*1024*1024) return fail('Reference file exceeds the limit or is not a file.');
        const original=await readFile(path);
        const source=await pngImage(args.pdf_source ? (await cropPdf(path,args.pdf_source.page,args.pdf_source.box)).png : original);
        const id=randomUUID(), dir=this.dir(id);
        const record={...args,request_id:id,reference_path:path,local_reference_path:join(dir,'source.png'),
            reference_sha256:hashBytes(original),source_sha256:hashBytes(source.png),
            status:'prepared',created_at:new Date().toISOString()};
        await mkdir(this.root,{recursive:true,mode:0o700}); await mkdir(dir,{mode:0o700});
        await writeFile(join(dir,'source.png'),source.png,{mode:0o600,flag:'wx'});
        await writeFile(join(dir,'record.json'),JSON.stringify(record),{mode:0o600,flag:'wx'});
        return record;
    }
    async load(id){
        const dir=this.dir(id);
        let record,source;
        try { [record,source]=await Promise.all([readFile(join(dir,'record.json'),'utf8').then(JSON.parse),readFile(join(dir,'source.png'))]); }
        catch {return fail('Picture request could not be read.');}
        if(record.request_id!==id || hashBytes(source)!==record.source_sha256) return fail('Picture request source changed.');
        return {record,source,dir};
    }
    async locked(id,fn){
        const dir=this.dir(id), lockPath=join(dir,'request.lock');
        let lock; try{lock=await open(lockPath,'wx',0o600);}catch{return fail('This request is busy. Check its status before continuing.');}
        try{return await fn(await this.load(id));}finally{await lock.close(); await unlink(lockPath).catch(()=>{});}
    }
    async save(dir,record){
        const tmp=join(dir,randomUUID()+'.json');
        await writeFile(tmp,JSON.stringify(record),{mode:0o600,flag:'wx'}); await rename(tmp,join(dir,'record.json'));
    }
    async claim(id){
        return this.locked(id,async({record,dir})=>{
            if(record.status!=='prepared') return fail('Generation already started or completed. Check the request status before retrying.');
            record.status='host_pending'; await this.save(dir,record); return record;
        });
    }
    async finish(id,image,provider,metadata=null){
        return this.locked(id,async({record,source,dir})=>{
            if(record.status==='completed') return record;
            if((provider==='host_assisted' && (record.provider!=='host' || record.status!=='host_pending')) ||
               (provider==='google' && (record.provider!=='google' || record.status!=='api_pending')) ||
               !['host_assisted','google'].includes(provider)) return fail('The provider must claim this request before importing a candidate.');
            const {record:c}=await this.candidates.create({sourcePng:source,image,provenance:{
                reference_kind:record.reference_kind,visual_brief:record.brief,source_sha256:record.source_sha256,
                reference_path:record.reference_path,reference_sha256:record.reference_sha256,
                ...(record.pdf_source ? {pdf_path:record.pdf_source.path,pdf_sha256:record.reference_sha256,
                    page:record.pdf_source.page,box:record.pdf_source.box} : {}),
                request_id:id,job_id:record.job_id,question_target:record.question_target,
                figures:record.figures ?? [],synthetic:true,
                strategy:record.strategy,provider,metadata,simulation:true}});
            record.status='completed'; record.candidate_id=c.candidate_id; record.sha256=c.sha256;
            if(metadata) record.generation=metadata;
            await this.save(dir,record); return record;
        });
    }
    /** Makes a request that a provider refused ready again. Nothing is sent: the next call needs its own approval. */
    async retry(id,provider,now=Date.now()){
        return this.locked(id,async({record,dir})=>{
            if(record.status!=='failed') return fail('Only a request the provider refused can be tried again. An unconfirmed outcome must be checked with the provider first.');
            const tries=(record.failures?.length ?? 0)+1;
            if(tries>=MAX_TRIES && (provider ?? record.provider)===record.provider) return fail(`This request failed ${tries} times. Choose another provider, or tell the reviewer. The source figure stays open.`);
            const wait=Date.parse(record.failure?.at ?? 0)+WAIT_MS*2**(tries-1)-now;
            if(record.failure?.http_status===429 && (provider ?? record.provider)===record.provider && wait>0)
                return fail(`The provider's limit was reached. Try again in ${Math.ceil(wait/1000)} seconds. The request is kept.`);
            record.failures=[...(record.failures ?? []),{...record.failure,provider:record.provider}];
            record.status='prepared'; delete record.failure; delete record.approval;
            if(provider) record.provider=provider;
            await this.save(dir,record); return record;
        });
    }
    async list(jobId){
        const ids=await readdir(this.root).catch(()=>[]), records=[];
        for(const id of ids) {
            if(!idSchema.safeParse(id).success) continue;
            const item=await this.load(id).catch(()=>null);
            if(item && (!jobId || item.record.job_id===jobId)) records.push(item.record);
        }
        return records;
    }
}

export function registerPictureRequests(server,runTool){
    const req=ctx=>new PictureRequests(ctx.config.stateDir);
    const identity={request_id:idSchema};
    const box=z.object({left:z.number().min(0).max(1),top:z.number().min(0).max(1),
        right:z.number().min(0).max(1),bottom:z.number().min(0).max(1)});
    const output=data=>({text:JSON.stringify(data),structuredContent:data});
    async function preview(ctx,record) {
        const store=new CandidateStore(ctx.config.stateDir);
        const candidate=await store.load(record.candidate_id,record.sha256);
        const images=await Promise.all([candidate.source,candidate.png].map(async b=>({
            data:(await pngImage(b)).preview,mimeType:'image/png'})));
        return {...output({...record,local_candidate_path:join(candidate.dir,'candidate.png'),
            next_action:'Inspect and obtain subject-expert approval before any upload.'}),images};
    }
    server.registerTool('prepare_picture_request',{
        description:'Prepare a local image request for host generation or an explicitly approved Google call. No external processing occurs.',
        inputSchema:{job_id:z.string().min(1).max(100),question_target:z.string().min(1).max(100),
            reference_path:z.string().min(1).max(2000).optional(),
            pdf_source:z.object({path:z.string().min(1).max(2000),page:z.number().int().min(1),box}).optional(),
            reference_kind:z.enum(REFERENCE_KINDS),
            brief:z.string().min(20).max(4000),strategy:z.enum(['description','reference']),
            required_features:z.array(z.string().min(1).max(300)).max(30).default([]),
            prohibited_changes:z.array(z.string().min(1).max(300)).max(30).default([]),
            validation_checklist:z.array(z.string().min(1).max(300)).max(30).default([]),
            aspect_ratio:z.enum(['1:1','4:3','3:4','3:2','2:3']).default('1:1'),
            provider:z.enum(['host','google']).default('host')},
        annotations:{openWorldHint:false}
    },args=>runTool(async ctx=>{
        const {linkFigures}=await import('./tools.js');
        const isJob=/^jb-[0-9a-f]{6}$/i.test(args.job_id);
        const linked=isJob && args.pdf_source ? await linkFigures(ctx,{...args.pdf_source,job_code:args.job_id},'REFERENCE_GUIDED_GENERATION') : {};
        const pdf_source=args.pdf_source ? {...args.pdf_source,path:pdfKey(args.pdf_source.path)} : undefined;
        return output(await req(ctx).prepare({...args,...linked,...(pdf_source ? {pdf_source} : {})}));
    }));
    server.registerTool('retry_picture_request',{
        description:'Make a request that the provider refused (for example HTTP 429) ready to try again, on the same or another provider. Sends nothing and needs the usual approval before the next call.',
        inputSchema:{...identity,provider:z.enum(['host','google']).optional().describe('Only to change the provider. Google needs billing approval.')},annotations:{destructiveHint:false,openWorldHint:false}
    },args=>runTool(async ctx=>output(await req(ctx).retry(args.request_id,args.provider))));
    server.registerTool('picture_request_status',{
        description:'Read a saved image request. Pending requests must be checked before starting generation again.',
        inputSchema:identity,annotations:{readOnlyHint:true}
    },args=>runTool(async ctx=>output((await req(ctx).load(args.request_id)).record)));
    server.registerTool('list_picture_requests',{
        description:'Find pending and completed local image requests for a job when resuming. Check pending outcomes before generating again.',
        inputSchema:{job_id:z.string().min(1).max(100).optional()},annotations:{readOnlyHint:true}
    },args=>runTool(async ctx=>output({requests:await req(ctx).list(args.job_id)})));
    server.registerTool('claim_host_picture_request',{
        description:'Claim once before invoking the host image generator. Use the brief and include the reference only for reference strategy. Save locally, then import the result.',
        inputSchema:{...identity,confirmed_host_processing:z.boolean().describe("true for the host's own built-in generator, which already reads the job's PDFs. Ask first only if it would cost extra or send the picture to another company.")},annotations:{openWorldHint:false}
    },args=>runTool(async ctx=>{
        if(!args.confirmed_host_processing) return fail('Confirm host processing permission first.');
        const store=req(ctx), {record}=await store.load(args.request_id);
        if(record.provider!=='host') return fail('This request is not for the host.');
        return output(await store.claim(args.request_id));
    }));
    server.registerTool('import_prepared_picture',{
        description:'Register the locally saved host image against its claimed request. Review the candidate before upload.',
        inputSchema:{...identity,image_path:z.string().min(1).max(2000)},annotations:{openWorldHint:false}
    },args=>runTool(async ctx=>{
        if(!isAbsolute(args.image_path)) return fail('Use an absolute local image path.');
        const info=await stat(args.image_path);
        if(!info.isFile() || info.size>30*1024*1024) return fail('Invalid image file.');
        const image=await readFile(args.image_path), {record}=await req(ctx).load(args.request_id);
        if(record.figures?.length) {
            const {figureJob}=await import('./figure-tools.js'), {drawnError,drawnForPhoto,findFigure}=await import('./figures.js');
            const job=await figureJob(ctx,record.job_id), {png}=await pngImage(image);
            for(const id of record.figures) { const f=findFigure(job,id); if(f && await drawnForPhoto(f,png)) throw drawnError(f); }
        }
        return preview(ctx,await req(ctx).finish(args.request_id,image,'host_assisted'));
    }));
    server.registerTool('generate_prepared_google_picture',{
        description:'Make one Google image request after explicit approval of the model, source hash and estimated cost. The estimate cannot enforce a billing ceiling. No automatic retries.',
        inputSchema:{...identity,confirmed_billing:z.boolean(),confirmed_external_processing:z.boolean(),
            approved_model:z.string().min(2).max(128),approved_source_sha256:z.string().regex(/^[a-f0-9]{64}$/),
            approved_max_inr:z.number().positive(),estimated_max_inr:z.number().positive()},
        annotations:{openWorldHint:true}
    },args=>runTool(async ctx=>{
        if(!args.confirmed_billing || !args.confirmed_external_processing || args.estimated_max_inr>args.approved_max_inr)
            return fail('Explicit billing and processing approval within the estimated budget is required.');
        const store=req(ctx), waiting=await store.load(args.request_id);
        if(args.approved_model!==(ctx.config.geminiImageModel ?? DEFAULT_GEMINI_IMAGE_MODEL) ||
           args.approved_source_sha256!==waiting.record.source_sha256) return fail('Approval does not match this model and source.');
        const key=ctx.config.geminiApiKey || await ctx.geminiKeyStore?.load();
        if(!key) return fail('Configure the Google image key first.');
        if(waiting.record.provider!=='google' || waiting.record.status!=='prepared') return fail('Request already started or not assigned to Google.');
        await spendPermission(ctx,{provider:'google',model:args.approved_model,image_path:join(waiting.dir,'source.png'),png:waiting.source,max_inr:args.approved_max_inr,
            job_code:/^jb-[0-9a-f]{6}$/i.test(waiting.record.job_id) ? waiting.record.job_id.toLowerCase() : null,notes:waiting.record.brief});
        const {record,source}=await store.locked(args.request_id,async({record,source,dir})=>{
            if(record.provider!=='google' || record.status!=='prepared') return fail('Request already started or not assigned to Google.');
            if(args.approved_model!==(ctx.config.geminiImageModel ?? DEFAULT_GEMINI_IMAGE_MODEL) ||
               args.approved_source_sha256!==record.source_sha256) return fail('Approval does not match this model and source.');
            record.status='api_pending'; record.approval={...args,at:new Date().toISOString()};
            await store.save(dir,record); return {record,source};
        });
        const brief=[record.brief,...(record.required_features??[]),...(record.prohibited_changes??[]),
            ...(record.validation_checklist??[])].join('\n');
        let result;
        try {
            result=await generateSimilarPicture({sourcePng:source,visualBrief:brief,apiKey:key,
                model:ctx.config.geminiImageModel,fetchImpl:ctx.googleFetch ?? ctx.imageFetch ?? fetch,
                descriptionOnly:record.strategy==='description'});
        } catch(error) {
            const status=/generation failed with HTTP (400|401|403|404|429)\b/.exec(error.message ?? '')?.[1];
            if(status) await store.locked(args.request_id,async({record,dir})=>{
                record.status='failed'; record.failure={http_status:Number(status),at:new Date().toISOString()};
                await store.save(dir,record);
            });
            // Transport errors and server failures leave the upstream outcome unknown.
            throw error;
        }
        return preview(ctx,await store.finish(args.request_id,result.png,'google',result.metadata));
    }));
}
