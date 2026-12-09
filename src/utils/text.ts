export const TELEGRAM_MAX_MESSAGE_LENGTH = 4096;

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

// Extrae solo los bloques de texto de un `content` de LangChain. Ignora tool
// calls, razonamiento y cualquier otro bloque que no sea texto.
export function extractText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";

  return content
    .map((block) => {
      if (typeof block === "string") return block;

      if (typeof block === "object" && block !== null) {
        const record = block as { type?: unknown; text?: unknown };
        if (record.type === "text" && typeof record.text === "string") return record.text;
      }

      return "";
    })
    .join("");
}

function findCut(text: string, limit: number): number {
  // Incluimos el carácter siguiente para no perder un separador justo en el límite.
  const window = text.slice(0, limit + 1);

  for (const separator of ["\n\n", "\n", " "]) {
    const index = window.lastIndexOf(separator);
    if (index > 0) return index;
  }

  return limit;
}

function avoidSurrogateSplit(text: string, cut: number): number {
  if (cut <= 0 || cut >= text.length) return cut;

  const previous = text.charCodeAt(cut - 1);
  const next = text.charCodeAt(cut);

  if (isHighSurrogate(previous) && isLowSurrogate(next)) {
    return cut > 1 ? cut - 1 : cut + 1;
  }

  return cut;
}

// Parte un texto en mensajes de hasta `limit` caracteres, prefiriendo cortar en
// párrafos, luego en líneas y luego en espacios. Si una palabra sola supera el
// límite, se corta igual pero sin partir un par surrogate (emojis).
export function splitMessage(text: string, limit = TELEGRAM_MAX_MESSAGE_LENGTH): string[] {
  if (limit < 2) throw new RangeError("limit must be at least 2");
  if (!text) return [];

  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > limit) {
    let cut = avoidSurrogateSplit(remaining, findCut(remaining, limit));
    if (cut <= 0) cut = limit;

    const chunk = remaining.slice(0, cut);
    if (chunk.trim()) chunks.push(chunk.trimEnd());

    remaining = remaining.slice(cut).replace(/^\s+/, "");
  }

  if (remaining.trim()) chunks.push(remaining.trimEnd());

  return chunks;
}
