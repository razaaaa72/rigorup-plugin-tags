import { generateSimilarPicture } from "./generate.js";
import { UserFacingError } from "../errors.js";

export const IMAGE_PROVIDERS = ["google","openai","flux","huggingface","freellmapi"];
const fail = message => { throw new UserFacingError(message); };
const need = (v,name) => typeof v === "string" && v.trim() ? v.trim() : fail(name+" is not configured.");
const MAX = 30 * 1024 * 1024;
async function request(fetchImpl,url,init) {
    let res;
    try { res = await fetchImpl(url,{...init,redirect:"error",signal:AbortSignal.timeout(120000)}); }
    catch { return fail("Image provider request failed or timed out. Check the provider before retrying."); }
    if (!res.ok) return fail("Image provider returned HTTP "+res.status+". No automatic retry was made.");
    return res;
}
async function bytesOf(res) {
    const size = Number(res.headers.get("content-length") || 0);
    if (size > MAX) return fail("Provider image exceeds the size limit.");
    const reader = res.body?.getReader();
    if (!reader) return fail("Provider returned an empty response.");
    const chunks=[]; let sizeRead=0;
    for (;;) {
        const {done,value}=await reader.read();
        if (done) break;
        sizeRead+=value.length;
        if (sizeRead>MAX) { await reader.cancel(); return fail("Provider image exceeds the size limit."); }
        chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
}
function base64Image(value) {
    if (typeof value !== "string" || value.length > MAX*4/3+4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value))
        return fail("Provider did not return a base64 image.");
    return Buffer.from(value,"base64");
}
async function json(res) {
    try { return JSON.parse((await bytesOf(res)).toString("utf8")); }
    catch { return fail("Provider returned an invalid response."); }
}
function safeEndpoint(raw,kind) {
    let u;
    try { u = new URL(raw); } catch { return fail("Invalid image provider endpoint."); }
    if (u.username || u.password || u.search || u.hash) return fail("Invalid image provider endpoint.");
    const local = ["127.0.0.1","localhost","[::1]"].includes(u.hostname);
    const hf = u.protocol === "https:" && (u.hostname.endsWith(".endpoints.huggingface.cloud") || u.hostname === "router.huggingface.co");
    if ((kind === "gateway" && !local) || (kind === "hf" && !hf)) return fail("Image provider endpoint is not allowed.");
    if (kind === "gateway" && !["http:","https:"].includes(u.protocol)) return fail("Invalid gateway protocol.");
    return u.href.replace(/\/$/,"");
}
const brief = text => [
    "Create a realistic educational photograph based on the reference. Preserve the assessed structures and visible differences.",
    "Do not replace the photograph with a diagram or cartoon. Do not invent scale bars, magnification, measurements or labels.",
    "Preserve only scientifically verified labels. The output requires subject-expert review.",
    "Brief: "+text
].join("\n");

/** Explicit provider selection only. The caller must obtain consent before invoking this function. */
export async function generateWithProvider(provider,{sourcePng,visualBrief},options={}) {
    if (!IMAGE_PROVIDERS.includes(provider)) return fail("Unknown image provider.");
    if (!Buffer.isBuffer(sourcePng) || !sourcePng.length || sourcePng.length > 20*1024*1024 || !visualBrief?.trim())
        return fail("A reference PNG and visual brief are required.");
    const fetchImpl = options.fetchImpl ?? fetch, prompt=brief(visualBrief);
    if (provider === "google") {
        const result=await generateSimilarPicture({sourcePng,visualBrief:prompt,apiKey:options.googleKey,
            model:options.googleModel,fetchImpl});
        return result.png;
    }
    if (provider === "openai") {
        const key=need(options.openaiKey,"OpenAI image key");
        const form=new FormData();
        form.set("model",options.openaiModel || "gpt-image-2.6-sunburst");
        form.set("prompt",prompt);
        form.set("image",new Blob([sourcePng],{type:"image/png"}),"reference.png");
        const result=await json(await request(fetchImpl,"https://api.openai.com/v1/images/edits",
            {method:"POST",headers:{Authorization:"Bearer "+key},body:form}));
        return base64Image(result?.data?.[0]?.b64_json);
    }
    if (provider === "freellmapi") {
        const model=need(options.gatewayModel,"Gateway image model");
        if (model.toLowerCase()==="auto") return fail("Choose an explicit gateway image model, not auto.");
        const url=safeEndpoint(need(options.gatewayUrl,"Gateway URL"),"gateway");
        const key=need(options.gatewayKey,"Gateway key");
        const result=await json(await request(fetchImpl,url+"/v1/images/generations",{method:"POST",
            headers:{"Content-Type":"application/json",Authorization:"Bearer "+key},
            body:JSON.stringify({model,prompt,image:sourcePng.toString("base64"),response_format:"b64_json",n:1})}));
        return base64Image(result?.data?.[0]?.b64_json);
    }
    if (provider === "huggingface") {
        const url=safeEndpoint(need(options.hfEndpoint,"Hugging Face image-to-image endpoint"),"hf");
        const key=need(options.hfKey,"Hugging Face token");
        const res=await request(fetchImpl,url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+key},
            body:JSON.stringify({inputs:sourcePng.toString("base64"),parameters:{prompt}})});
        if (!res.headers.get("content-type")?.startsWith("image/")) return fail("Hugging Face endpoint did not return an image.");
        return bytesOf(res);
    }
    const key=need(options.fluxKey,"Black Forest Labs key");
    const headers={"Content-Type":"application/json","x-key":key};
    const job=await json(await request(fetchImpl,"https://api.bfl.ai/v1/flux-2-pro",{method:"POST",headers,
        body:JSON.stringify({prompt,input_image:sourcePng.toString("base64"),output_format:"png"})}));
    let poll;
    try { poll=new URL(job.polling_url); } catch { return fail("Invalid FLUX polling URL."); }
    if (poll.protocol!=="https:" || poll.hostname!=="api.bfl.ai" || poll.username || poll.password)
        return fail("Invalid FLUX polling URL.");
    for (let i=0;i<60;i++) {
        const result=await json(await request(fetchImpl,poll.href,{method:"GET",headers:{"x-key":key}}));
        if (result.status==="Ready") {
            let url;
            try { url=new URL(result.result?.sample); } catch { return fail("Invalid FLUX image URL."); }
            const host=url.hostname;
            if (url.protocol!=="https:" || url.username || url.password ||
                !(host==="bfl.ai" || host.endsWith(".bfl.ai") || host.endsWith(".bfl.ml") || host==="storage.googleapis.com"))
                return fail("FLUX returned an unapproved image host.");
            return bytesOf(await request(fetchImpl,url.href,{method:"GET"}));
        }
        if (!["Pending","Processing"].includes(result.status)) return fail("FLUX generation did not complete.");
        await new Promise(resolve=>setTimeout(resolve,2000));
    }
    return fail("FLUX generation timed out. Check the job before retrying.");
}

export function providerOptions(ctx) {
    const env=process.env;
    return {googleKey:ctx.config.geminiApiKey,googleModel:ctx.config.geminiImageModel,fetchImpl:ctx.imageFetch,
        openaiKey:env.RIGORUP_OPENAI_IMAGE_KEY,openaiModel:env.RIGORUP_OPENAI_IMAGE_MODEL,
        fluxKey:env.RIGORUP_BFL_IMAGE_KEY,hfKey:env.RIGORUP_HF_IMAGE_TOKEN,hfEndpoint:env.RIGORUP_HF_IMAGE_ENDPOINT,
        gatewayUrl:env.RIGORUP_FREELLMAPI_URL,gatewayKey:env.RIGORUP_FREELLMAPI_KEY,gatewayModel:env.RIGORUP_FREELLMAPI_IMAGE_MODEL};
}
