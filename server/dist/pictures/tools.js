import { readFile, stat, open, unlink } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { z } from "zod";
import { cropPdf } from "../pdf/reader.js";
import { pdfKey } from "../questions/sources.js";
import { figureJob } from "./figure-tools.js";
import { findJob } from "../questions/jobs.js";
import { enforced, assertMethod, drawnError, drawnForPhoto, findFigure, figuresAt, referenceKind, requireFigure, sourcePdf } from "./figures.js";
import { UserFacingError } from "../errors.js";
import { CandidateStore, REFERENCE_KINDS, classifyReference, referenceProvenance, pngImage,
    updateRecord, containsPicture, rasterEvidence, reviewMismatch, reviewedTreeHash, reviewedChoice, namesKey, bareAnswer, needsExpert, signedReview, unsignedReview } from "./workflow.js";
import { generateWithProvider, IMAGE_PROVIDERS, providerOptions } from "./providers.js";
import { ask } from "../approval/queue.js";
import { ASK_NEXT, spendPermission } from "../approval/tools.js";

const SAYS_SYNTHETIC=/\b(?:computer|AI)[- ]generated\b|\bsimulated\b|\bsynthetic\b/i;
const box = z.object({left:z.number().min(0).max(1),top:z.number().min(0).max(1),
    right:z.number().min(0).max(1),bottom:z.number().min(0).max(1)});
const reference = {path:z.string().min(1).max(2000),page:z.number().int().min(1),box,
    reference_kind:z.enum(REFERENCE_KINDS),visual_brief:z.string().min(20).max(1500),
    job_code:z.string().regex(/^jb-[0-9a-f]{6}$/i).optional().describe("The job the picture is for."),
    figure_id:z.string().max(20).optional().describe("The recorded source figure it is made for. Left out, the server finds it from the crop.")};
/** The recorded figures of the job that a crop shows, each one allowed to be made this way. Its recorded kind wins over the one sent. */
export async function linkFigures(ctx,args,method) {
    if(!args.job_code) return {};
    const own=await findJob(ctx.config.stateDir,args.job_code);
    if(!enforced(own) || !sourcePdf(own)) return {job_id:own.code};
    const job=await figureJob(ctx,args.job_code);
    const at=pdfKey(args.path)===sourcePdf(job) ? figuresAt(job,args.page,args.box) : [];
    const figures=args.figure_id ? [requireFigure(job,args.figure_id)] : at;
    if(args.figure_id && !at.includes(figures[0]))
        throw new UserFacingError(`The crop does not show source figure ${args.figure_id} (page ${figures[0].page}). Crop that figure.`);
    for(const f of figures) assertMethod(job,f,method);
    return {job_id:job.code,figures:figures.map(f=>f.id),...(figures.length ? {reference_kind:referenceKind(figures[0].category)} : {})};
}
const identity = {candidate_id:z.string().uuid(),sha256:z.string().regex(/^[a-f0-9]{64}$/)};
const store = ctx => new CandidateStore(ctx.config.stateDir);
const result = (data,images=[]) => ({text:JSON.stringify(data),structuredContent:data,
    images:images.map(data=>({data,mimeType:"image/png"}))});
const preview = (record,dir,source,generated) => result({
    ...record, local_candidate_path:join(dir,"candidate.png"),
    status:"Preview only. Compare the source and candidate at full resolution, then request explicit human review."
},[source,generated]);

async function saveCandidate(ctx,args,source,image,provider,linked) {
    if(linked?.figures?.length) {
        const job=await figureJob(ctx,args.job_code), {png}=await pngImage(image);
        for(const id of linked.figures) if(await drawnForPhoto(findFigure(job,id),png)) throw drawnError(findFigure(job,id));
    }
    const {reference_kind=args.reference_kind,...link}=linked ?? {};
    const provenance={...await referenceProvenance({...args,path:pdfKey(args.path),reference_kind},source,provider),...link,
        ...(provider==="authentic" ? {authentic:{credit:args.credit.trim(),licence:args.licence.trim()}} : {synthetic:true})};
    const s=store(ctx);
    const {record,preview:generated}=await s.create({sourcePng:source.png,image,provenance});
    return preview(record,s.directory(record.candidate_id),source.preview,generated);
}
export async function generateReference(ctx,args,provider) {
    if (!args.confirmed_external_processing)
        throw new UserFacingError("Ask the reviewer to explicitly approve sending this crop to the selected provider first. Nothing was sent.");
    if (args.reference_kind === "unknown")
        throw new UserFacingError("Confirm the reference kind before generating an image.");
    const linked=await linkFigures(ctx,args,"REFERENCE_GUIDED_GENERATION");
    const source=await cropPdf(args.path,args.page,args.box);
    const options=providerOptions(ctx);
    if (provider === "google") {
        options.googleKey=ctx.config.geminiApiKey || await ctx.geminiKeyStore?.load();
        options.fetchImpl=ctx.googleFetch ?? ctx.imageFetch;
    }
    if (provider === "google" && !options.googleKey) throw new UserFacingError("Realistic image generation is not configured. Use configure_image_generation or set GEMINI_API_KEY. Nothing was sent.");
    await spendPermission(ctx,{provider,model:provider === "google" ? ctx.config.geminiImageModel ?? null : null,pdf:pdfKey(args.path),page:args.page,box:args.box,png:source.png,job_code:linked.job_id ?? null,notes:args.visual_brief});
    const image=await generateWithProvider(provider,{sourcePng:source.png,visualBrief:args.visual_brief},options);
    return saveCandidate(ctx,args,source,image,provider,linked);
}
export function registerImageTools(server,runTool) {
    server.registerTool("inspect_picture_reference",{
        title:"Preview a local reference",
        description:"Preview a local raster or PDF crop for a vision-capable host. Inspect only material authorised for the host's processing. Text-only hosts should request visual confirmation.",
        inputSchema:{image_path:z.string().min(1).max(2000).optional(),
            source:z.object({path:z.string().min(1).max(2000),page:z.number().int().min(1),box}).optional()},
        annotations:{readOnlyHint:true}
    },args=>runTool(async()=>{
        if(Boolean(args.image_path)===Boolean(args.source)) throw new UserFacingError("Provide one local image or PDF crop.");
        let bytes;
        if(args.source) bytes=(await cropPdf(args.source.path,args.source.page,args.source.box)).png;
        else {
            if(!isAbsolute(args.image_path)) throw new UserFacingError("Use an absolute local image path.");
            const info=await stat(args.image_path);
            if(!info.isFile() || info.size>30*1024*1024) throw new UserFacingError("Invalid image file.");
            bytes=await readFile(args.image_path);
        }
        const image=await pngImage(bytes), evidence=await rasterEvidence(image.png);
        return result({width:image.width,height:image.height,evidence,
            next_action:"If the host can inspect images, report observed kind and visible features to classify_picture_reference. Otherwise request visual confirmation."},[image.preview]);
    }));
    server.registerTool("classify_picture_reference",{
        title:"Classify a reference description",
        description:"Classify the observed visual description before choosing a method. Inspect the PDF image first. This text classifier cannot inspect pixels. Unknown or conflicting references need human review.",
        inputSchema:{description:z.string().min(3).max(1500),kind:z.enum(REFERENCE_KINDS).optional(),
            visual_observation:z.object({kind:z.enum(REFERENCE_KINDS),features:z.string().min(10).max(1500)}).optional(),
            source:z.object({path:z.string().min(1).max(2000),page:z.number().int().min(1),box}).optional()},
        annotations:{readOnlyHint:true}
    },args=>runTool(async()=>{
        const crop=args.source ? await cropPdf(args.source.path,args.source.page,args.source.box) : null;
        const evidence=crop ? await rasterEvidence(crop.png) : undefined;
        return result(classifyReference(args.description,args.kind,evidence,args.visual_observation));
    }));
    server.registerTool("generate_reference_picture",{
        title:"Generate a local reference picture candidate",
        description:"Generate a realistic candidate from a PDF crop. Select a configured provider explicitly. Ask the reviewer before sending the crop to that provider, including possible charges. Returns local previews only. Never substitute an SVG for a photograph.",
        inputSchema:{...reference,provider:z.enum(IMAGE_PROVIDERS),confirmed_external_processing:z.boolean()},
        annotations:{openWorldHint:true}
    },args=>runTool(ctx=>generateReference(ctx,args,args.provider)));
    server.registerTool("import_picture_candidate",{
        title:"Import a local picture",
        description:"Import a raster image already saved on this computer: made by the host's image generator (origin antigravity), by a person (manual), or a real licensed photograph or micrograph (authentic, with credit and licence). Supply the source PDF crop for provenance. No image is sent or uploaded.",
        inputSchema:{...reference,image_path:z.string().min(1).max(2000),origin:z.enum(["antigravity","manual","authentic"]),
            credit:z.string().max(300).optional().describe("authentic: who made the image and where it is from."),
            licence:z.string().max(300).optional().describe("authentic: the licence that allows its use.")},
        annotations:{openWorldHint:false}
    },args=>runTool(async ctx=>{
        if (!isAbsolute(args.image_path)) throw new UserFacingError("Use an absolute local image path.");
        if(args.origin==="authentic" && (!args.credit?.trim() || !args.licence?.trim()))
            throw new UserFacingError("An authentic image needs credit (who made it, where it is from) and licence. Without them send it as manual.");
        const linked=await linkFigures(ctx,args,args.origin==="authentic" ? "APPROVED_AUTHENTIC_IMAGE" : "REFERENCE_GUIDED_GENERATION");
        const info=await stat(args.image_path);
        if (!info.isFile() || info.size>30*1024*1024) throw new UserFacingError("Local image is too large or is not a file.");
        const image=await readFile(args.image_path);
        const source=await cropPdf(args.path,args.page,args.box);
        return saveCandidate(ctx,args,source,image,args.origin,linked);
    }));
    server.registerTool("inspect_picture_candidate",{
        title:"Inspect a local picture candidate",
        description:"Show the saved source and candidate previews with the full-resolution local candidate path.",
        inputSchema:identity,annotations:{readOnlyHint:true}
    },args=>runTool(async ctx=>{
        const {record,dir,source,png}=await store(ctx).load(args.candidate_id,args.sha256);
        return preview(record,dir,(await pngImage(source)).preview,(await pngImage(png)).preview);
    }));
    server.registerTool("review_picture_candidate",{
        title:"Prepare a picture for a person's approval",
        description:"After you compared the candidate with its source yourself, puts it with its question and answer in the list a person decides (request_human_approval). It approves nothing: only a person can, on the approval page. Check structures, labels, scale and the actual question and answer first. If the question changes later, prepare it again.",
        inputSchema:{...identity,question_key:z.string().min(1).max(100).optional().describe("The question's key in the job. Needed for a picture of a job."),
            assessed_features_preserved:z.boolean(),labels_correct:z.boolean(),scale_accurate:z.boolean(),
            originality_checked:z.boolean().optional(),
            answer_consistent:z.boolean(),question_text:z.string().min(1).max(10000),
            expected_answer:z.string().min(1).max(10000).describe("The correct answer for the new picture, e.g. the correct option's letter or text."),notes:z.string().min(1).max(1500).describe("What you compared, and anything the person should look at."),
            reviewed_question:z.record(z.string(),z.unknown()).optional().describe("Always send it: the question the picture belongs to, exactly as it will be saved. Multiple choice: content, question_type, answer_options and correct_answers. Written: content and its mark scheme or model answer. With parts: the complete tree.")},
        annotations:{openWorldHint:false}
    },args=>runTool(async ctx=>{
        const {reviewed_question,question_key,...review}=args;
        const normal=s=>typeof s==='string'?s.trim().replace(/\s+/g,' '):'';
        if(reviewed_question) {
            const parts=Array.isArray(reviewed_question.parts) && reviewed_question.parts.length>0;
            const choice=parts ? null : reviewedChoice(reviewed_question);
            const isChoice=["multiple_choice","multi_select"].includes(reviewed_question.question_type??reviewed_question.type);
            const complete=n=>n && normal(n.content) && (Array.isArray(n.parts) && n.parts.length ? n.parts.every(complete) :
                Boolean(normal(n.explanation)||normal(n.expected_answer)||normal(n.model_answer)||normal(n.rubric?.model_answer)||
                    n.rubric?.marking_scheme?.length||n.marking_scheme?.length));
            if(normal(reviewed_question.content)!==normal(review.question_text))
                throw new UserFacingError('question_text must be the content of reviewed_question.');
            if(!parts && isChoice && !choice)
                throw new UserFacingError('Provide the reviewed multiple-choice question with all its answer_options and its correct_answers (positions from 0).');
            if(!choice && !complete(reviewed_question))
                throw new UserFacingError('Provide the reviewed question, and every child question if it has parts, with their answers or marking schemes.');
            if(choice && !namesKey(choice,review.expected_answer))
                throw new UserFacingError('expected_answer is not the correct option of reviewed_question. Check the answer key first.');
            if(choice) review.reviewed_choice=choice;
            else review.reviewed_tree_sha256=reviewedTreeHash(reviewed_question);
        } else if(bareAnswer(review.expected_answer))
            throw new UserFacingError('A letter, row or number alone does not show which answer was reviewed. Send reviewed_question: the question exactly as it will be saved (content, question_type, answer_options, correct_answers).');
        const loaded=(await store(ctx).load(args.candidate_id,args.sha256)).record;
        if(loaded.provenance.synthetic && (needsExpert(loaded.provenance.reference_kind) || ['mixed','unknown'].includes(loaded.provenance.reference_kind)) && !SAYS_SYNTHETIC.test(review.question_text))
            throw new UserFacingError('This picture is computer-generated, so the question must say so and not present it as a real one, e.g. "The computer-generated image represents a transmission electron micrograph of ...". Change the question text, then send it again. Keep the picture.');
        const record=await store(ctx).prepareReview(args.candidate_id,args.sha256,review);
        const job_code=/^jb-[0-9a-f]{6}$/i.test(record.provenance.job_id ?? '') ? record.provenance.job_id.toLowerCase() : null;
        if(job_code && !question_key?.trim() && enforced(await findJob(ctx.config.stateDir,job_code)))
            throw new UserFacingError('Send question_key: the key of the question this picture is for. The approval holds for that question only.');
        const item=await ask(ctx.config.stateDir,{id:`picture:${record.candidate_id}`,kind:'picture',job_code,snapshot:{
            candidate_id:record.candidate_id,sha256:record.sha256,source_sha256:record.source_sha256,reference_kind:record.provenance.reference_kind,
            question_key:question_key?.trim() || null,figures:record.provenance.figures ?? [],question_text:review.question_text,expected_answer:review.expected_answer,
            reviewed_choice:review.reviewed_choice,reviewed_tree_sha256:review.reviewed_tree_sha256,question:reviewed_question ?? null,
            notes:review.notes,synthetic:Boolean(record.provenance.synthetic),originality_warning:Boolean(record.regions?.suspicious)}});
        return result({candidate_id:record.candidate_id,sha256:record.sha256,reviewed:false,status:'PENDING_HUMAN_APPROVAL',approval_id:item.id,next_action:ASK_NEXT});
    }));
    server.registerTool("upload_picture_candidate",{
        title:"Upload the reviewed picture",
        description:"Upload exactly the bytes a person approved on the approval page to RigorUp storage; that approval covers the upload. Refused without it. No generation occurs.",
        inputSchema:{...identity,confirmed_upload:z.boolean().optional().default(false).describe("true once request_human_approval shows this picture as approved.")},
        annotations:{openWorldHint:true}
    },args=>runTool(async ctx=>{
        if (!args.confirmed_upload) throw new UserFacingError("Explicit approval to upload to RigorUp is required.");
        const s=store(ctx), dir=s.directory(args.candidate_id);
        await s.approved(args.candidate_id,args.sha256);
        const lockPath=join(dir,"upload.lock");
        let lock;
        try { lock=await open(lockPath,"wx",0o600); }
        catch { throw new UserFacingError("Candidate upload is already in progress. Check the previous upload."); }
        try {
            const {record,png}=await s.load(args.candidate_id,args.sha256);
            if (record.upload?.url) return result({candidate_id:record.candidate_id,sha256:record.sha256,url:record.upload.url});
            if (record.upload?.pending) throw new UserFacingError("Previous upload outcome is uncertain. Check RigorUp storage before retrying.");
            record.upload={pending:true};
            await updateRecord(dir,record);
            const url=await ctx.api.uploadPicture(png);
            record.upload={url,uploaded_at:new Date().toISOString()};
            await updateRecord(dir,record);
            return result({candidate_id:record.candidate_id,sha256:record.sha256,url});
        } finally { await lock.close(); await unlink(lockPath).catch(()=>{}); }
    }));
    server.registerTool("verify_picture_attachment",{
        title:"Verify a question attachment",
        description:"Check that the uploaded candidate URL is attached to a flat or nested question payload. Inspect the intended node separately when a tree has multiple parts.",
        inputSchema:{...identity,question:z.record(z.string(),z.unknown())},annotations:{readOnlyHint:true}
    },args=>runTool(async ctx=>{
        const {record}=await store(ctx).load(args.candidate_id,args.sha256);
        if (!record.upload?.url) throw new UserFacingError("This candidate has no confirmed upload.");
        const mismatch=reviewMismatch(args.question,record.upload.url,await signedReview(ctx.config.stateDir,record) ?? unsignedReview(record));
        return result({attached:containsPicture(args.question,record.upload.url),url:record.upload.url,
            review_matches:mismatch===null,...(mismatch?{mismatch}:{}),
            note:mismatch?"Restore the reviewed version of the question, or have a person review the picture with the current one.":"The picture, question and answer are the reviewed ones."});
    }));
}
