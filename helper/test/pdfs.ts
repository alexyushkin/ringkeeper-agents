// A small real PDF made here, with one list of lines for each page.
export function makePdf(pages: string[][], title = ""): Buffer {
  const text = (s: string) => `(${s.replace(/[\\()]/g, "\\$&")})`;
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>", `<< /Title ${text(title)} >>`];
  const kids: string[] = [];
  for (const lines of pages) {
    const s = `BT /F1 12 Tf 72 720 Td 16 TL ${lines.map((l) => `${text(l)} Tj T*`).join(" ")} ET`;
    objects.push(`<< /Length ${s.length} >>\nstream\n${s}\nendstream`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length} 0 R >>`);
    kids.push(`${objects.length} 0 R`);
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${kids.length} >>`;
  let out = "%PDF-1.4\n";
  const at = objects.map((o, i) => {
    const here = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return here;
  });
  const end = out.length;
  out += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${at.length + 1} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${end}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
