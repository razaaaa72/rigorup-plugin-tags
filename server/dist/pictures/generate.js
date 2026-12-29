import { createCanvas, loadImage } from "@napi-rs/canvas";
import { UserFacingError } from "../errors.js";

const GOOGLE_INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
export const DEFAULT_GEMINI_IMAGE_MODEL = "gemini-nano-banana-3";
const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 30 * 1024 * 1024;
const MAX_IMAGE_SIDE = 8192;
const PREVIEW_SIDE = 900;

/** Generates a distinct image from a local PDF crop without uploading anything to Rigorup. */
export async function generateSimilarPicture({ sourcePng, visualBrief, apiKey, model = DEFAULT_GEMINI_IMAGE_MODEL, fetchImpl = fetch, descriptionOnly = false }) {
    const started = Date.now();
    if (typeof apiKey !== "string" || !apiKey.trim() || /^\$\{[^}]+\}$/.test(apiKey.trim()))
        throw new UserFacingError("Realistic image generation is not configured. Use configure_image_generation or set GEMINI_API_KEY in the MCP server environment. No image was sent or uploaded.");
    if (!Buffer.isBuffer(sourcePng) || sourcePng.length === 0 || sourcePng.length > MAX_SOURCE_BYTES)
        throw new UserFacingError("The selected source crop is empty or too large for image generation.");
    if (typeof visualBrief !== "string" || !visualBrief.trim())
        throw new UserFacingError("Describe the educational image that should be generated.");
    if (typeof model !== "string" || !/^[A-Za-z0-9_.-]{2,128}$/.test(model))
        throw new UserFacingError("RIGORUP_GEMINI_IMAGE_MODEL must be a model name, not a URL or path.");

    let source;
    try {
        source = await loadImage(sourcePng);
    }
    catch {
        throw new UserFacingError("The source crop could not be read as an image. Nothing was sent to Google.");
    }
    if (!source.width || !source.height || source.width > MAX_IMAGE_SIDE || source.height > MAX_IMAGE_SIDE)
        throw new UserFacingError("The source crop dimensions are outside the supported range.");

    const prompt = [
        descriptionOnly ? "Create an original, realistic educational image using only the following written brief." :
            "Create an original, realistic educational image that is visibly different from the supplied crop, which is a visual reference only.",
        "Preserve the relevant subject, visible scientific stage or phenomenon, and exam-useful composition.",
        "Make it clearly different from the source by creating a new specimen or scene and changing incidental visual details. Do not copy the exact source image.",
        "Do not turn a photograph or micrograph into a schematic, chart, icon, or cartoon. Do not add labels, captions, numbers, borders, or text unless the reviewer brief explicitly requires them.",
        "The result will be used in a student question. Keep the relevant visible features clear and avoid decorative details that could change the answer.",
        `Reviewer brief: ${visualBrief.trim()}`,
    ].join("\n");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 120_000);
    let response;
    try {
        response = await fetchImpl(GOOGLE_INTERACTIONS_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": apiKey.trim(),
                "Api-Revision": "2026-05-20",
            },
            body: JSON.stringify({
                model,
                input: [
                    { type: "text", text: prompt },
                    ...(descriptionOnly ? [] : [{ type: "image", mime_type: "image/png", data: sourcePng.toString("base64") }]),
                ],
                response_format: { type: "image", mime_type: "image/png", image_size: "1K" },
            }),
            signal: controller.signal,
        });
    }
    catch (error) {
        if (controller.signal.aborted)
            throw new UserFacingError("Google image generation timed out. No image was uploaded. Check before retrying because Google may still have processed the request.");
        throw new UserFacingError("Could not reach Google's image-generation API. No image was uploaded. Check the connection and retry manually.");
    }
    finally {
        clearTimeout(timeout);
    }
    if (!response.ok)
        throw new UserFacingError(`Google image generation failed with HTTP ${response.status}. Check the API key, model access and quota. No image was uploaded.`);

    let result;
    try {
        result = await response.json();
    }
    catch {
        throw new UserFacingError("Google returned an unreadable image-generation response. No image was uploaded.");
    }
    const generated = result?.output_image?.data ?? result?.steps?.flatMap((step) => step?.type === "model_output" ? step.content ?? [] : []).find((item) => item?.type === "image")?.data;
    if (typeof generated !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(generated) || generated.length > MAX_OUTPUT_BYTES * 4 / 3)
        throw new UserFacingError("Google did not return a valid image. No image was uploaded.");

    let image;
    try {
        image = await loadImage(Buffer.from(generated, "base64"));
    }
    catch {
        throw new UserFacingError("Google returned image data that could not be decoded. No image was uploaded.");
    }
    if (!image.width || !image.height || image.width > MAX_IMAGE_SIDE || image.height > MAX_IMAGE_SIDE)
        throw new UserFacingError("Google returned an image with unsupported dimensions. No image was uploaded.");

    const output = createCanvas(image.width, image.height);
    output.getContext("2d").drawImage(image, 0, 0);
    const png = await output.encode("png");
    const scale = Math.min(1, PREVIEW_SIDE / Math.max(image.width, image.height));
    const previewCanvas = createCanvas(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
    previewCanvas.getContext("2d").drawImage(image, 0, 0, previewCanvas.width, previewCanvas.height);
    return { png, preview: await previewCanvas.encode("png"), width: image.width, height: image.height,
        metadata: {model, elapsed_ms:Date.now()-started, usage:result.usage ?? null} };
}
