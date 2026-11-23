const RemindInExcel = (() => {
  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i += 1) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function xmlText(value) {
    return String(value ?? "")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
      .slice(0, 32000)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function columnName(index) {
    let n = index + 1;
    let name = "";
    while (n > 0) {
      const rem = (n - 1) % 26;
      name = String.fromCharCode(65 + rem) + name;
      n = Math.floor((n - 1) / 26);
    }
    return name;
  }

  function cell(value, ref) {
    const text = xmlText(value);
    if (!text) return `<c r="${ref}"/>`;
    const space = /^\s|\s$|\n/.test(text) ? ' xml:space="preserve"' : "";
    return `<c r="${ref}" t="inlineStr"><is><t${space}>${text}</t></is></c>`;
  }

  function worksheet(rows) {
    const lines = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>',
    ];
    rows.forEach((row, rowIndex) => {
      const r = rowIndex + 1;
      const cells = row.map((value, columnIndex) => cell(value, `${columnName(columnIndex)}${r}`)).join("");
      lines.push(`<row r="${r}">${cells}</row>`);
    });
    lines.push("</sheetData></worksheet>");
    return lines.join("");
  }

  function workbookFiles(rows) {
    return [
      {
        name: "[Content_Types].xml",
        text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`,
      },
      {
        name: "_rels/.rels",
        text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
      },
      {
        name: "xl/workbook.xml",
        text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Saved posts" sheetId="1" r:id="rId1"/></sheets>
</workbook>`,
      },
      {
        name: "xl/_rels/workbook.xml.rels",
        text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`,
      },
      { name: "xl/worksheets/sheet1.xml", text: worksheet(rows) },
    ];
  }

  function u16(view, offset, value) {
    view.setUint16(offset, value, true);
  }

  function u32(view, offset, value) {
    view.setUint32(offset, value, true);
  }

  function zip(files) {
    const encoder = new TextEncoder();
    const now = new Date();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const parts = [];
    const central = [];
    let offset = 0;

    files.forEach((file) => {
      const name = encoder.encode(file.name);
      const data = encoder.encode(file.text);
      const crc = crc32(data);
      const local = new DataView(new ArrayBuffer(30));
      u32(local, 0, 0x04034b50);
      u16(local, 4, 20);
      u16(local, 8, 0);
      u16(local, 10, time);
      u16(local, 12, date);
      u32(local, 14, crc);
      u32(local, 18, data.length);
      u32(local, 22, data.length);
      u16(local, 26, name.length);
      parts.push(new Uint8Array(local.buffer), name, data);

      const header = new DataView(new ArrayBuffer(46));
      u32(header, 0, 0x02014b50);
      u16(header, 4, 20);
      u16(header, 6, 20);
      u16(header, 10, 0);
      u16(header, 12, time);
      u16(header, 14, date);
      u32(header, 16, crc);
      u32(header, 20, data.length);
      u32(header, 24, data.length);
      u16(header, 28, name.length);
      u32(header, 42, offset);
      central.push(new Uint8Array(header.buffer), name);
      offset += 30 + name.length + data.length;
    });

    const centralStart = offset;
    central.forEach((part) => {
      parts.push(part);
      offset += part.length;
    });
    const end = new DataView(new ArrayBuffer(22));
    u32(end, 0, 0x06054b50);
    u16(end, 8, files.length);
    u16(end, 10, files.length);
    u32(end, 12, offset - centralStart);
    u32(end, 16, centralStart);
    parts.push(new Uint8Array(end.buffer));

    const size = parts.reduce((sum, part) => sum + part.length, 0);
    const out = new Uint8Array(size);
    let cursor = 0;
    parts.forEach((part) => {
      out.set(part, cursor);
      cursor += part.length;
    });
    return out;
  }

  function build(rows) {
    return zip(workbookFiles(rows));
  }

  return { build };
})();
