// Builds small real PDF files for tests: each page is a list of text lines (Helvetica). Not a test file itself.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const escape = (s) => String(s).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

/** PDF bytes for pages of text lines; one that starts with \r is printed over the line before; an empty page has no text layer, like a scan. */
export function pdfBytes(pages) {
    const objects = [];
    const add = (body) => {
        objects.push(body);
        return objects.length;
    };
    const catalog = add(null);
    const pagesObj = add(null);
    const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
    const kids = [];
    for (const lines of pages) {
        const ops = lines.length
            ? ["BT", "/F1 11 Tf", "14 TL", "50 780 Td", ...lines.map((l, i) => `${!i ? "" : l.startsWith("\r") ? "0 -1 Td " : "T* "}(${escape(l.replace("\r", ""))}) Tj`), "ET"].join("\n")
            : "";
        const content = add(`<< /Length ${Buffer.byteLength(ops)} >>\nstream\n${ops}\nendstream`);
        kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`));
    }
    objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
    objects[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
    let out = "%PDF-1.4\n";
    const offsets = [];
    objects.forEach((body, i) => {
        offsets.push(Buffer.byteLength(out));
        out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xref = Buffer.byteLength(out);
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
    out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(out, "latin1");
}

/** Writes the PDF to a new temporary folder and returns its full path. */
export function writePdf(name, pages) {
    const path = join(mkdtempSync(join(tmpdir(), "rigorup-pdf-")), name);
    writeFileSync(path, pdfBytes(pages));
    return path;
}

/** A one-page PDF covered by grey bands from dark to light: continuous tones, as in a shaded diagram or a photograph. */
export function pdfWithGradient() {
    const plain = pdfBytes([["x"]]).toString("latin1");
    const bands = Array.from({ length: 60 }, (_, i) => `${(0.1 + i / 75).toFixed(3)} g ${i * 10} 0 10 842 re f`).join("\n");
    const stream = `<< /Length ${bands.length} >>\nstream\n${bands}\nendstream`;
    const path = join(mkdtempSync(join(tmpdir(), "rigorup-pdf-")), "shaded.pdf");
    // Offsets move; PDF readers rebuild the table when the declared one does not fit.
    writeFileSync(path, Buffer.from(plain.replace(/<< \/Length \d+ >>\nstream[\s\S]*?endstream/, stream), "latin1"));
    return path;
}
