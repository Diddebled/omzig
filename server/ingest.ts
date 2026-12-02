import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { extractText, getDocumentProxy } from "unpdf";
import { HttpError } from "./http.ts";

/**
 * Turns what the user handed in (pasted text, uploaded files, a web address) into material for
 * the AI: plain text plus photos as data URLs, and a short label saying where it came from.
 */

export type Upload = { originalname: string; mimetype: string; buffer: Buffer };
export type Material = { text: string; images: string[]; sourceLabel: string };

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_PAGE_BYTES = 10 * 1024 * 1024;

async function fileText(file: Upload): Promise<string> {
  const name = file.originalname.toLowerCase();
  if (file.mimetype === "application/pdf" || name.endsWith(".pdf")) {
    try {
      const pdf = await getDocumentProxy(new Uint8Array(file.buffer));
      const { text } = await extractText(pdf, { mergePages: true });
      return text;
    } catch {
      throw new HttpError(400, "unreadable_file", `Couldn't read ${file.originalname}. Is it a working PDF?`);
    }
  }
  if (file.mimetype.startsWith("text/") || /\.(txt|md|markdown)$/.test(name)) return file.buffer.toString("utf8");
  throw new HttpError(415, "unsupported_file", `Omzig can't read ${file.originalname}. Use a PDF, a text file, or a photo.`);
}

/** Fetches a web page and keeps its main article, without menus, ads and footers. */
export async function fetchArticle(address: string): Promise<{ title: string; text: string }> {
  let url: URL;
  try {
    url = new URL(address.trim());
  } catch {
    throw new HttpError(400, "bad_url", "That doesn't look like a web address.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new HttpError(400, "bad_url", "Use a web address that starts with http or https.");

  let html: string;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { accept: "text/html,*/*" } });
    if (!res.ok) throw new Error(String(res.status));
    const body = await res.arrayBuffer();
    if (body.byteLength > MAX_PAGE_BYTES) throw new HttpError(413, "page_too_big", "That page is too big to read.");
    html = new TextDecoder().decode(body);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, "page_unreachable", `Couldn't open ${url.host}. Check the address, or paste the text instead.`);
  }
  const { document } = parseHTML(html);
  const article = new Readability(document as unknown as Document).parse();
  const text = (article?.textContent ?? "").replace(/\n\s*\n\s*/g, "\n\n").trim();
  if (!text) throw new HttpError(422, "page_empty", `Couldn't find any text on ${url.host}. Paste the text instead.`);
  return { title: article?.title?.trim() || url.host, text };
}

export async function gatherMaterial(input: { text?: string; url?: string; files: Upload[] }, maxChars: number): Promise<Material> {
  const parts: string[] = [];
  const images: string[] = [];
  const labels: string[] = [];

  for (const file of input.files) {
    labels.push(file.originalname);
    if (IMAGE_TYPES.has(file.mimetype)) images.push(`data:${file.mimetype};base64,${file.buffer.toString("base64")}`);
    else parts.push(await fileText(file));
  }
  if (input.url?.trim()) {
    const article = await fetchArticle(input.url);
    labels.push(article.title);
    parts.push(article.text);
  }
  if (input.text?.trim()) {
    labels.push("Pasted text");
    parts.push(input.text.trim());
  }

  const text = parts.map((p) => p.trim()).filter(Boolean).join("\n\n");
  if (!text && images.length === 0) throw new HttpError(400, "no_material", "Add some material first: paste text, upload a file, or give a web address.");
  if (text.length > maxChars) {
    throw new HttpError(
      413,
      "material_too_long",
      `That's ${text.length.toLocaleString("en")} characters, over the ${maxChars.toLocaleString("en")} limit. Split it into chapters and make a deck from each.`,
    );
  }
  const sourceLabel = labels.length > 1 ? `${labels[0]} + ${labels.length - 1} more` : labels[0]!;
  return { text, images, sourceLabel: sourceLabel.slice(0, 120) };
}
