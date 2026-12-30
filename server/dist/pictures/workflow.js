import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rename, stat } from "node:fs/promises";
import { join, isAbsolute } from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { UserFacingError } from "../errors.js";
import { multiscaleSimilarity } from "./multiscale.js";
import { sign, verified } from "../approval/signing.js";

export const REFERENCE_KINDS = ["photograph", "micrograph", "biological_specimen", "laboratory_apparatus",
    "scientific_diagram", "graph", "mathematical_diagram", "circuit_diagram", "unknown",
    "chemical_structure", "table", "map", "mixed"];
const REALISTIC = new Set(REFERENCE_KINDS.slice(0, 4));
export const hashBytes = bytes => createHash("sha256").update(bytes).digest("hex");

// Normalize luminance before comparison so exposure and contrast changes do not hide copies.
export async function perceptualSimilarity(a,b) {
    async function sample(bytes, inset=0) {
        const im=await loadImage(bytes), c=createCanvas(32,32), g=c.getContext("2d");
        g.drawImage(im,im.width*inset,im.height*inset,im.width*(1-2*inset),im.height*(1-2*inset),0,0,32,32);
        const {data}=g.getImageData(0,0,32,32), v=[];
        for(let i=0;i<data.length;i+=4) v.push(.299*data[i]+.587*data[i+1]+.114*data[i+2]);
        const mean=v.reduce((x,y)=>x+y,0)/v.length;
        const sd=Math.sqrt(v.reduce((x,y)=>x+(y-mean)**2,0)/v.length);
        return sd<1 ? null : v.map(x=>(x-mean)/sd);
    }
    const x=await sample(a); if(!x) return {score:0,suspicious:false};
    let score=-1;
    for(const inset of [0,.025,.05,.1]) {
        const y=await sample(b,inset), z=await sample(a,inset);
        if(y) score=Math.max(score,x.reduce((s,n,i)=>s+n*y[i],0)/x.length);
        const base=await sample(b);
        if(z && base) score=Math.max(score,z.reduce((s,n,i)=>s+n*base[i],0)/z.length);
    }
    return {score:Math.round(Math.max(0,score)*1000)/1000,suspicious:score>=.94};
}

// Screen for relocated or reflected local details. Scores are review signals only.
export async function regionSimilarity(a,b) {
    const size=96, patch=8;
    async function gray(bytes) {
        const image=await loadImage(bytes), canvas=createCanvas(size,size), ctx=canvas.getContext("2d");
        ctx.drawImage(image,0,0,size,size);
        const {data}=ctx.getImageData(0,0,size,size);
        return Float64Array.from({length:size*size},(_,i)=>.299*data[4*i]+.587*data[4*i+1]+.114*data[4*i+2]);
    }
    const [source,candidate]=await Promise.all([gray(a),gray(b)]);
    function sample(p,x,y,turn=0,mirror=false) {
        const values=[];
        for(let j=0;j<patch;j++) for(let i=0;i<patch;i++) {
            let u=mirror?patch-1-i:i,v=j;
            for(let r=0;r<turn;r++) [u,v]=[v,patch-1-u];
            values.push(p[(y+v)*size+x+u]);
        }
        const mean=values.reduce((s,n)=>s+n,0)/values.length;
        const sd=Math.sqrt(values.reduce((s,n)=>s+(n-mean)**2,0));
        return sd<80?null:values.map(n=>(n-mean)/sd);
    }
    const targets=[];
    for(let y=0;y<=size-patch;y+=4) for(let x=0;x<=size-patch;x+=4) {
        const p=sample(candidate,x,y); if(p) targets.push(p);
    }
    let matches=0, eligible=0, max=0;
    for(let y=0;y<=size-patch;y+=22) for(let x=0;x<=size-patch;x+=22) {
        if(!sample(source,x,y)) continue;
        eligible++;
        let best=0;
        for(let turn=0;turn<4;turn++) for(const mirror of [false,true]) {
            const p=sample(source,x,y,turn,mirror);
            for(const q of targets) {
                let dot=0; for(let k=0;k<p.length;k++) dot+=p[k]*q[k];
                if(dot>best) best=dot;
            }
        }
        max=Math.max(max,best); if(best>=.985) matches++;
    }
    return {matched_regions:matches,eligible_regions:eligible,max_correlation:Math.round(max*1000)/1000,
        suspicious:matches>=3};
}

/** Classifies the observed description. Ambiguous references require visual review. */
export function classifyReference(description, kind, evidence, observation) {
    if (kind !== undefined && !REFERENCE_KINDS.includes(kind)) throw new UserFacingError("Unknown reference kind.");
    const text = String(description ?? "").toLowerCase();
    const rules = [
        ["micrograph", /micrograph|microscopy|(?:(?:under|through|down) (?:an? |the )?|(?:with|using|by) (?:an? |the ))(?:\w+ ){0,2}microscope|microscope (?:image|photo|picture|slide|view)|microscopic (?:image|photo|picture|view)|histolog|tissue section/],
        ["biological_specimen", /specimen|photograph of (?:an? )?(?:acorn|leaf|flower|organism|plant|animal)/],
        ["laboratory_apparatus", /\b(?:photo(?:graph)?|realistic|real)\b.*(?:apparatus|laboratory|equipment)/],
        ["photograph", /\bphoto(?:s|graph\w*)?\b|photoreal|realistic image|camera image/],
        ["mixed", /mixed.content|combined photograph and diagram|composite figure/],
        ["chemical_structure", /chemical structure|molecular structure|structural formula/],
        ["table", /\btable\b|tabulated data/],
        ["map", /geographic map|atlas map|choropleth/],
        ["circuit_diagram", /circuit|electrical schematic/],
        ["graph", /\bgraph\b|bar chart|line chart|histogram|scatter plot/],
        ["mathematical_diagram", /geometry|geometric|triangle|number line|coordinate plane/],
        ["scientific_diagram", /schematic|scientific diagram|line diagram|diagram/],
    ];
    const detected = rules.find(([, re]) => re.test(text))?.[0];
    // A description indicating a photograph must never be downgraded to a drawing.
    const observed=observation?.kind;
    if(observed && !REFERENCE_KINDS.includes(observed)) throw new UserFacingError("Unknown visual observation kind.");
    const effective = detected && REALISTIC.has(detected) ? detected :
        observed && REALISTIC.has(observed) ? observed : observed ?? kind ?? detected ?? "unknown";
    const visualBasis=observation ? {visual_basis:"host_reported",visual_observation:observation} : {};
    if(observed && !REALISTIC.has(effective) &&
        ((kind && observed!==kind) || (detected && observed!==detected)))
        return {kind:"unknown",method:"review",needs_visual_confirmation:true,...visualBasis};
    if (evidence?.continuous_tone && !REALISTIC.has(effective))
        return {kind:"unknown",method:"review",needs_visual_confirmation:true,evidence,...visualBasis};
    const method=REALISTIC.has(effective) ? "reference_image" :
        effective==="table" ? "structured_table" :
        ["unknown","chemical_structure","map","mixed"].includes(effective) ? "review" : "draw";
    return {kind:effective, method,
        needs_visual_confirmation:true,...visualBasis,...(evidence ? {evidence} : {})};
}

export function assertDrawingKind(kind) {
    if (kind && (REALISTIC.has(kind) || kind === "unknown"))
        throw new UserFacingError("A photographic or uncertain reference cannot be replaced with an SVG. Use generate_reference_picture or import_picture_candidate.");
}

export async function pngImage(bytes) {
    if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 30 * 1024 * 1024)
        throw new UserFacingError("Image is empty or exceeds 30 MB.");
    const isPng = bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const webp = bytes.toString("ascii",0,4) === "RIFF" && bytes.toString("ascii",8,12) === "WEBP";
    if (!isPng && !jpeg && !webp) throw new UserFacingError("Use a raster PNG, JPEG or WebP image. SVG cannot replace a photograph.");
    let image;
    try { image = await loadImage(bytes); } catch { throw new UserFacingError("Image could not be decoded."); }
    if (!image.width || !image.height || image.width > 8192 || image.height > 8192 || image.width * image.height > 32_000_000)
        throw new UserFacingError("Image dimensions are unsupported.");
    const canvas = createCanvas(image.width, image.height);
    canvas.getContext("2d").drawImage(image, 0, 0);
    const png = await canvas.encode("png");
    if (png.length > 30 * 1024 * 1024) throw new UserFacingError("Encoded image exceeds 30 MB.");
    const scale = Math.min(1, 900 / Math.max(image.width, image.height));
    const preview = createCanvas(Math.max(1,Math.round(image.width*scale)),Math.max(1,Math.round(image.height*scale)));
    preview.getContext("2d").drawImage(image,0,0,preview.width,preview.height);
    return {png, preview:await preview.encode("png"), width:image.width, height:image.height};
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export class CandidateStore {
    constructor(stateDir) { this.stateDir = stateDir; this.root = join(stateDir, "image-candidates"); }
    directory(id) {
        if (typeof id !== "string" || !ID.test(id)) throw new UserFacingError("Invalid candidate ID.");
        return join(this.root, id);
    }
    async create({sourcePng, image, provenance}) {
        const id = randomUUID(), dir = this.directory(id);
        const decoded = await pngImage(image);
        const normalizedSource = await pngImage(sourcePng);
        if (hashBytes(decoded.png) === hashBytes(normalizedSource.png))
            throw new UserFacingError("The candidate is the same as the source. Use crop_pdf_picture for an exact copy.");
        const similarity=await perceptualSimilarity(sourcePng,decoded.png);
        if(similarity.suspicious) throw new UserFacingError("Suspicious near-copy of the source. Review the reference and generate a genuinely different specimen.");
        const regions=await regionSimilarity(sourcePng,decoded.png);
        const multiscale=await multiscaleSimilarity(sourcePng,decoded.png);
        regions.multiscale=multiscale;
        regions.suspicious ||= multiscale.suspicious;
        const record = {candidate_id:id, sha256:hashBytes(decoded.png), source_sha256:hashBytes(sourcePng),
            width:decoded.width, height:decoded.height, similarity, regions, created_at:new Date().toISOString(), provenance, review:null};
        await mkdir(this.root,{recursive:true,mode:0o700});
        await mkdir(dir,{mode:0o700});
        await writeFile(join(dir,"source.png"),sourcePng,{mode:0o600,flag:"wx"});
        await writeFile(join(dir,"candidate.png"),decoded.png,{mode:0o600,flag:"wx"});
        await writeFile(join(dir,"record.json"),JSON.stringify(record,null,2),{mode:0o600,flag:"wx"});
        return {record, preview:decoded.preview};
    }
    async load(id, sha256) {
        const dir = this.directory(id);
        let record, png, source;
        try {
            [record,png,source] = await Promise.all([readFile(join(dir,"record.json"),"utf8").then(JSON.parse),
                readFile(join(dir,"candidate.png")),readFile(join(dir,"source.png"))]);
        } catch { throw new UserFacingError("Candidate could not be read."); }
        if (record.candidate_id !== id || record.sha256 !== sha256 || hashBytes(png) !== sha256 ||
            hashBytes(source) !== record.source_sha256) throw new UserFacingError("Candidate or source hash changed. Create and review a new candidate.");
        return {record,png,source,dir};
    }
    /** Checks what the AI prepared for the person who will look at this candidate. It approves nothing. */
    async prepareReview(id, sha256, review) {
        const {record,dir} = await this.load(id,sha256);
        if (!review.question_text?.trim() || !review.expected_answer?.trim())
            throw new UserFacingError("Record the question and expected answer reviewed with this image.");
        if (!review.assessed_features_preserved || !review.labels_correct ||
            !review.scale_accurate || !review.answer_consistent || !review.notes?.trim())
            throw new UserFacingError("Compare the candidate with its source first: only a picture whose assessed features, labels, scale and question/answer agree, with notes, goes to a person.");
        if (record.regions?.suspicious && !review.originality_checked)
            throw new UserFacingError("Possible duplicated details: check the picture's originality first and say so with originality_checked.");
        // Sent back with corrected wording: it waits for a person again, and no other picture is asked for.
        if (record.rejected) await updateRecord(dir,{...record,rejected:null});
        return record;
    }
    /** Stores a person's signed approval of exactly these bytes. */
    async review(id, sha256, human) {
        const {record,dir} = await this.load(id,sha256);
        const updated = {...record, review:{sha256, reviewed_at:human?.payload?.at, human}, rejected:null};
        if (!await signedReview(this.stateDir, updated)) throw new UserFacingError("Only a person's signed approval can be recorded for a picture.");
        await updateRecord(dir,updated);
        return updated;
    }
    async reject(id, sha256, {reviewer,note,at}) {
        const {record,dir} = await this.load(id,sha256);
        await updateRecord(dir,{...record,review:null,rejected:{reviewer:reviewer.name,note,at}});
    }
    /** Ties the approval to the question it was given for, once that question has an id. */
    async bind(record, question_id) {
        const review = await signedReview(this.stateDir, record);
        if (!review || review.question_id) return;
        const dir = this.directory(record.candidate_id);
        await updateRecord(dir,{...record,review:{...record.review,bound:await sign(this.stateDir,{v:1,kind:"binding",candidate_id:record.candidate_id,sha256:record.sha256,approval:record.review.human.mac,question_id})}});
    }
    async approved(id, sha256) {
        const {record,png} = await this.load(id,sha256);
        if (!await signedReview(this.stateDir, record)) throw new UserFacingError("No person has approved this exact picture. Call review_picture_candidate, then request_human_approval.");
        return png;
    }
}

/** Is a subject expert needed to approve a picture of this kind? */
/** The bytes of a picture on this computer, or a refusal that says what to do about it. */
export async function readLocalImage(path) {
    if (!isAbsolute(path)) throw new UserFacingError("Use an absolute local image path.");
    let info;
    try { info = await stat(path); }
    catch (error) {
        throw new UserFacingError(["ENOENT", "ENOTDIR"].includes(error.code)
            ? `No file at ${path}. Nothing was changed. Check that it was made and saved there, then send its full path; if no picture was made, the source picture stays open.`
            : `The file ${path} could not be opened (${error.code}). Nothing was changed. Check that this computer lets the plugin read it.`);
    }
    if (!info.isFile() || !info.size || info.size > 30 * 1024 * 1024) throw new UserFacingError("The file is empty, too large (over 30 MB) or not a file.");
    return readFile(path).catch((error) => { throw new UserFacingError(`The file ${path} could not be read (${error.code}). Nothing was changed. Check that this computer lets the plugin read it.`); });
}
export const needsExpert = (kind) => REALISTIC.has(kind);
/**
 * The approval a person signed for exactly this picture, or null. Read from the signed text only: nothing else in the
 * record, and nothing an AI or a file says about an approval, counts.
 */
export async function signedReview(stateDir, record) {
    const p = await verified(stateDir, record?.review?.human, "picture"), s = p?.snapshot;
    if (!s || p.decision !== "approve" || s.candidate_id !== record.candidate_id || s.sha256 !== record.sha256 || s.source_sha256 !== record.source_sha256) return null;
    const bound = await verified(stateDir, record.review.bound, "binding");
    return {question_text:s.question_text,expected_answer:s.expected_answer,reviewed_choice:s.reviewed_choice,reviewed_tree_sha256:s.reviewed_tree_sha256,
        question_key:s.question_key ?? null,job_code:p.job_code ?? null,sha256:record.sha256,reviewed_at:p.at,reviewer:p.reviewer,note:p.note,
        reviewer_type:p.subject_expert ? "subject_expert" : "reviewer",
        question_id:bound && bound.candidate_id === record.candidate_id && bound.approval === record.review.human.mac ? bound.question_id : null};
}
/** An approval an earlier release recorded, without a signature: it stands only for the question that already has the picture. */
export const unsignedReview = (record) => record?.review && !record.review.human && record.review.sha256 === record.sha256 ? record.review : null;

export async function referenceProvenance({path,page,box,reference_kind,visual_brief}, crop, provider) {
    if (!isAbsolute(path)) throw new UserFacingError("Use an absolute PDF path.");
    const pdf = await readFile(path);
    return {pdf_path:path,pdf_sha256:hashBytes(pdf),page,box,reference_kind,visual_brief,
        source_sha256:hashBytes(crop.png),provider};
}

export async function updateRecord(dir, record) {
    const temp = join(dir, randomUUID()+".json");
    await writeFile(temp,JSON.stringify(record,null,2),{mode:0o600,flag:"wx"});
    await rename(temp,join(dir,"record.json"));
}

/** Checks image fields at any depth, including part, option and rubric images. */
export function containsPicture(value, url) {
    if (!value || typeof value !== "object") return false;
    if (Array.isArray(value)) return value.some(v => containsPicture(v,url));
    return Object.entries(value).some(([key,v]) =>
        (["image_url","image","base_image","url"].includes(key) && v === url) ||
        (key === "scheme_images" && Array.isArray(v) && v.includes(url)) ||
        (key === "images" && Array.isArray(v) && v.includes(url)) || containsPicture(v,url));
}

/** Conservative raster signal. Continuous tones can also occur in shaded diagrams. */
export async function rasterEvidence(bytes) {
    const image=await loadImage(bytes);
    const w=128,h=128, canvas=createCanvas(w,h), g=canvas.getContext("2d");
    g.fillStyle="white"; g.fillRect(0,0,w,h); g.drawImage(image,0,0,w,h);
    const {data}=g.getImageData(0,0,w,h), bins=new Set();
    let mid=0;
    for (let i=0;i<data.length;i+=4) {
        const l=Math.round(data[i]*0.3+data[i+1]*0.59+data[i+2]*0.11);
        if (l>20 && l<235) { mid++; bins.add(Math.floor(l/8)); }
    }
    const fraction=mid/(w*h);
    return {continuous_tone:bins.size>=12 && fraction>=0.12,
        midtone_fraction:Math.round(fraction*1000)/1000,midtone_bins:bins.size};
}

/** Exact text matching is deliberately conservative for structured answers. */
export function reviewedTreeHash(node) {
    // Exclude backend IDs and timestamps while binding the educational content of every part.
    const snapshot=n=>({content:n?.content??null,question_type:n?.question_type??n?.type??null,
        part_label:n?.part_label??null,points:n?.points??null,answer_options:n?.answer_options??null,
        correct_answers:n?.correct_answers??null,explanation:n?.explanation??null,
        expected_answer:n?.expected_answer??null,model_answer:n?.model_answer??null,
        rubric:n?.rubric??null,marking_scheme:n?.marking_scheme??null,
        parts:Array.isArray(n?.parts)?n.parts.map(snapshot):[]});
    const canonical=v=>Array.isArray(v)?v.map(canonical):v && typeof v==='object'?
        Object.fromEntries(Object.keys(v).filter(k=>!['id','created_at','updated_at'].includes(k)).sort().map(k=>[k,canonical(v[k])])):v;
    return hashBytes(JSON.stringify(canonical(snapshot(node))));
}
const normal = v => typeof v === "string" ? v.trim().replace(/\s+/g," ") : "";
const isChoice = node => ["multiple_choice","multi_select"].includes(node?.question_type ?? node?.type);
const optionTexts = node => (Array.isArray(node?.answer_options) ? node.answer_options : []).map(o => normal(typeof o === "string" ? o : o?.text));
const answerKey = node => [...new Set((Array.isArray(node?.correct_answers) ? node.correct_answers : []).map(Number))].sort((a,b) => a-b);
/** An answer that names an option or a mark without saying what it is: "C", "Row C", "[2]". */
export const bareAnswer = answer => /^(?:(?:row|option|answer|image)\s*)?[[(]?\s*[A-Z0-9]\s*[\])]?\.?$/i.test(normal(answer));
/** What the reviewer approved a flat multiple-choice question with. The explanation has its own review. */
export function reviewedChoice(node) {
    const options=optionTexts(node), key=answerKey(node);
    if (!isChoice(node) || options.length<2 || options.some(o => !o) || !key.length || key.some(k => !(k>=0 && k<options.length))) return null;
    return {options,key};
}
/** True when the expected answer names the key, by letter ("C", "Row C", "C: text") or by the option's text. */
export function namesKey(choice, answer) {
    const said=normal(answer).toLowerCase(), names=choice.key.map(k => String.fromCharCode(97+k));
    if (choice.key.some(k => said.includes(choice.options[k].toLowerCase()))) return true;
    const letters=said.replace(/\b(?:row|option|options|answer|image|and)\b/g," ").match(/[a-z]+|\d+/g) ?? [];
    return letters.length===names.length && names.every(n => letters.includes(n));
}
/** Why the picture's review does not cover this node, or null when it does. */
function nodeMismatch(node, review) {
    if (normal(node.content)!==normal(review.question_text)) return "the question text differs from the reviewed one";
    if (review.reviewed_choice) {
        const {options,key}=review.reviewed_choice;
        if (JSON.stringify(optionTexts(node))!==JSON.stringify(options)) return "the options differ from the reviewed ones";
        return JSON.stringify(answerKey(node))===JSON.stringify(key) ? null : "the correct answer differs from the reviewed one";
    }
    if (review.reviewed_tree_sha256)
        return reviewedTreeHash(node)===review.reviewed_tree_sha256 ? null : "an answer, a mark scheme or a part differs from the reviewed question";
    if (Array.isArray(node.parts) && node.parts.length) return "the question has parts, so its review needs the complete tree in reviewed_question";
    return [node.expected_answer,node.explanation,node.model_answer,node.rubric?.model_answer].some(
        answer => normal(answer) && normal(answer)===normal(review.expected_answer)) ? null :
        "the reviewed expected_answer is not the question's full explanation or model answer; record the review with reviewed_question instead";
}
export const matchesReviewedQuestion = (question, url, review) => reviewMismatch(question, url, review) === null;
/** Why a review does not cover every place the picture is used, or null when it does. */
export function reviewMismatch(question, url, review) {
    if (!review?.question_text || !review?.expected_answer) return "no question was recorded with the picture's review";
    let found=false, reason=null;
    const walk = node => {
        if (!node || typeof node !== "object") return;
        const own={image_url:node.image_url,image:node.image,base_image:node.base_image,images:node.images,
            scheme_images:node.scheme_images,response_spec:node.response_spec};
        if (containsPicture(own,url)) {
            found=true;
            reason??=nodeMismatch(node,review);
        }
        if (Array.isArray(node.parts)) node.parts.forEach(walk);
    };
    walk(question);
    return found ? reason : "the picture is not attached to this question";
}
