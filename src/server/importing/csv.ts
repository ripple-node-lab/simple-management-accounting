export type CsvEncoding = "utf-8" | "shift_jis";

export function decodeCsv(bytes: Uint8Array, encoding: CsvEncoding): string {
  const decoder = new TextDecoder(encoding === "shift_jis" ? "shift_jis" : "utf-8", {
    fatal: false,
  });
  return decoder.decode(bytes).replace(/^\uFEFF/, "");
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let quoteClosed = false;
  let fieldStarted = false;

  function finishField(): void {
    row.push(field);
    field = "";
    fieldStarted = false;
    quoteClosed = false;
  }

  function finishRow(): void {
    finishField();
    rows.push(row);
    row = [];
  }

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];

    if (inQuotes) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
          quoteClosed = true;
        }
      } else {
        field += character;
      }
      continue;
    }

    if (quoteClosed) {
      if (character === ",") {
        finishField();
        continue;
      }
      if (character === "\n" || character === "\r") {
        finishRow();
        if (character === "\r" && text[index + 1] === "\n") {
          index += 1;
        }
        continue;
      }
      throw new Error("CSVの引用符の後に不正な文字があります。");
    }

    if (character === '"' && field === "" && !fieldStarted) {
      inQuotes = true;
      fieldStarted = true;
      continue;
    }
    if (character === ",") {
      finishField();
      continue;
    }
    if (character === "\n" || character === "\r") {
      finishRow();
      if (character === "\r" && text[index + 1] === "\n") {
        index += 1;
      }
      continue;
    }

    field += character;
    fieldStarted = true;
  }

  if (inQuotes) {
    throw new Error("CSVの引用符が閉じられていません。");
  }
  if (fieldStarted || field !== "" || row.length > 0) {
    finishRow();
  }

  return rows;
}
