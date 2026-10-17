import { decodeHTML } from "entities";

export interface ExtractedBody {
  date: string; // YYYY-MM-DD
  title: string;
  lines: string[]; // 空行を除いた本文の行（正規化前）
}

const ENTRY_PATTERN =
  /<p class="entry_date">\s*(\d{4})\/(\d{1,2})\/(\d{1,2})\s*<\/p>[\s\S]*?<h2[^>]*>([\s\S]*?)<\/h2>([\s\S]*?)<div class="fc2_footer"/;
const LINE_BREAKS = /<br\s*\/?>|<\/?div[^>]*>|<\/?p[^>]*>/gi;
const TAGS = /<[^>]+>/g;

function toText(html: string): string {
  return decodeHTML(html.replace(TAGS, ""));
}

// 記事 HTML から日付・タイトル・本文の行を取り出す。記事の形でなければ null。
export function extractBody(html: string): ExtractedBody | null {
  const match = ENTRY_PATTERN.exec(html);
  if (!match) return null;
  const [, year, month, day, titleHtml = "", bodyHtml = ""] = match;
  const date = `${year}-${month!.padStart(2, "0")}-${day!.padStart(2, "0")}`;
  const lines = toText(bodyHtml.replace(LINE_BREAKS, "\n"))
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return { date, title: toText(titleHtml).trim(), lines };
}
