import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, StandardFonts, decodePDFRawStream, rgb } from "npm:pdf-lib@1.17.1";

const MODEL_STREAMS = new Set([
  "18c4025e4de27799e0cbb23b90f6dfcfef93f22621620a237e81339cf47e3d4e",
  "e052160311e1c0a0e7823ecbd75448b066e26f2db10a831e2604e48c0da9ee76",
]);
const name = PDFName.of;
const ascii = new TextDecoder("latin1");
const encode = new TextEncoder();
const MAX_PDF = 15 * 1024 * 1024;
const invalid = () => new Error("CUSTOMER_PDF_LAYOUT_UNVERIFIED");
function digestHex(bytes) {
  return crypto.subtle.digest("SHA-256", bytes).then(hash =>
    Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, "0")).join(""));
}
function decodeStream(stream) {
  if (!(stream instanceof PDFRawStream)) throw invalid();
  return decodePDFRawStream(stream).decode();
}
function decodeCardText(page, fontName, hex) {
  const fonts = page.node.Resources()?.lookupMaybe(name("Font"), PDFDict);
  const font = fonts?.lookupMaybe(name(fontName), PDFDict);
  if (!font || !/^(?:[0-9a-f]{2})+$/i.test(hex)) throw invalid();
  const cmap = font.lookupMaybe(name("ToUnicode"), PDFRawStream);
  if (!cmap) {
    if (!/^\/(?:Helvetica|Helvetica-Bold)$/.test(String(font.get(name("BaseFont"))))) throw invalid();
    return hex.match(/../g).map(x => String.fromCharCode(parseInt(x, 16))).join("");
  }
  const glyphs = new Map();
  for (const section of ascii.decode(decodeStream(cmap)).matchAll(/beginbfchar\b([\s\S]*?)endbfchar\b/g)) {
    for (const pair of section[1].matchAll(/<([0-9a-f]{4})>\s*<([0-9a-f]{4,})>/gi)) {
      glyphs.set(pair[1].toUpperCase(), pair[2].match(/.{4}/g).map(x => String.fromCharCode(parseInt(x, 16))).join(""));
    }
  }
  if (!/^(?:[0-9a-f]{4})+$/i.test(hex)) throw invalid();
  return hex.match(/.{4}/g).map(x => {
    const mapped = glyphs.get(x.toUpperCase());
    if (mapped === undefined) throw invalid();
    return mapped;
  }).join("");
}

export async function makeCustomerCopy(source, storedLast4) {
  if (source.length < 500 || source.length > MAX_PDF) throw invalid();
  const doc = await PDFDocument.load(source, { updateMetadata: false, throwOnInvalidObject: true });
  if (doc.getPageCount() < 2 || doc.getPageCount() > 3) throw invalid();
  const page = doc.getPage(0);
  const contents = page.node.Contents();
  if (!(contents instanceof PDFArray)) throw invalid();
  const handles = contents.asArray();
  let templateCount = 0, overlayCount = 0, cardCount = 0, expiryCount = 0, last4 = "";
  for (const handle of handles) {
    const stream = decodeStream(doc.context.lookup(handle));
    const s = ascii.decode(stream);
    // PDF-lib wraps the trusted template in separate graphics-state streams.
    if (/^\s*[qQ]\s*$/.test(s)) continue;
    if (MODEL_STREAMS.has(await digestHex(stream))) {
      if (overlayCount || ++templateCount !== 1) throw invalid();
      continue;
    }
    if (templateCount !== 1 || ++overlayCount !== 1 ||
        !/^[\x09\x0A\x0D\x20-\x7E]+$/.test(s) || !s.includes("BT\n")) throw invalid();
    let seenText = 0;
    const clean = s.replace(/^q\nBT\n([\s\S]*?)\nET\nQ\n/gm, (block, instructions) => {
      seenText++;
      const matrix = instructions.match(/^1 0 0 1 (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) Tm$/gm);
      if (matrix?.length !== 1 || (instructions.match(/(?:^|\n)<[0-9a-f]+> Tj(?=\n|$)/ig) || []).length !== 1 ||
          /(^|\n)(?:BT|ET)(?=\n|$)/.test(instructions)) throw invalid();
      const xy = matrix[0].split(" ");
      const x = Number(xy[4]), y = Number(xy[5]);
      if (y === 708 && x === 72) {
        if (++cardCount !== 1) throw invalid();
        const font = instructions.match(/^\/([^\s]+) [\d.]+ Tf$/m);
        const value = instructions.match(/^<([0-9a-f]+)> Tj$/im);
        if (!font || !value) throw invalid();
        try {
          const digits = decodeCardText(page, font[1], value[1]).replace(/[^0-9]/g, "");
          if (digits.length >= 4) last4 = digits.slice(-4);
        } catch {
          if (/^[0-9]{4}$/.test(String(storedLast4))) last4 = String(storedLast4);
          else throw invalid();
        }
        return "";
      }
      if (y === 703 && x >= 286 && x < 320) {
        if (++expiryCount !== 1) throw invalid();
        return "";
      }
      return block;
    });
    if (!seenText || (s.match(/^BT$/gm) || []).length !== seenText ||
        (s.match(/^ET$/gm) || []).length !== seenText ||
        /^(?:1 0 0 1 72 708|1 0 0 1 2(?:8[6-9]|9\d)(?:\.\d+)? 703|1 0 0 1 3(?:0\d|1\d)(?:\.\d+)? 703) Tm$/m.test(clean)) throw invalid();
    doc.context.assign(handle, doc.context.flateStream(encode.encode(clean)));
  }
  if (templateCount !== 1 || overlayCount !== 1) throw invalid();
  if (last4) {
    const font = await doc.embedFont(StandardFonts.Helvetica);
    page.drawText("**** " + last4, { x: 72, y: 708, size: 7.2, font, color: rgb(0.03, 0.03, 0.03) });
  }
  return doc.save();
}


/** Protect the original agreement first, then append only the single generated extension page. */
export async function makeCustomerExtensionCopy(baseSource, combinedSource, storedLast4) {
  const protectedBase = await makeCustomerCopy(baseSource, storedLast4);
  const baseDoc = await PDFDocument.load(protectedBase, { updateMetadata: false, throwOnInvalidObject: true });
  const combinedDoc = await PDFDocument.load(combinedSource, { updateMetadata: false, throwOnInvalidObject: true });
  const basePages = baseDoc.getPageCount();
  if (basePages < 2 || basePages > 3 || combinedDoc.getPageCount() !== basePages + 1) throw invalid();
  const addedPage = combinedDoc.getPage(basePages);
  if (Math.abs(addedPage.getWidth() - 595.28) > 1 || Math.abs(addedPage.getHeight() - 841.89) > 1) throw invalid();
  const [copiedPage] = await baseDoc.copyPages(combinedDoc, [basePages]);
  baseDoc.addPage(copiedPage);
  return baseDoc.save();
}
