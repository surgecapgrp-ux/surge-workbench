import type {Page} from '@playwright/test';

// Shared by the Mac OCR specs: a one-page Courier text PDF built from positioned runs, the page
// JSON mac_ocr_server.py returns for the same runs, and a stub of the server on 127.0.0.1:8091
// (nothing listens there in CI; the stub is routed before Settings or OCR are touched).

export const CW = 5.4;   // Courier advance at 9 pt (600/1000 em)
export const right = (s: string, x: number) => x - s.length * CW;

export type Run = [text: string, x: number, y: number];

// One Letter page in Courier (a base font: nothing embedded, WinAnsi), xref offsets computed.
export function textPdf(lines: Run[]): Buffer {
  const esc = (s: string) => s.replace(/[\\()]/g, m => '\\' + m);
  const stream = 'BT /F1 9 Tf\n' + lines.map(([t, x, y]) => `1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${esc(t)}) Tj`).join('\n') + '\nET';
  const objs = [
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>',
    `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Page /Parent 4 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 1 0 R >> >> /Contents 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Catalog /Pages 4 0 R >>',
  ];
  let out = '%PDF-1.4\n';
  const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

// What mac_ocr_server.py returns for a page (visionToPage input): pixel boxes, top-left origin.
// A run listed in `alts` is one word carrying the helper's other readings of it ("alts"); every
// other run is a line with no word boxes, as before alternatives were kept.
export const PX = 2;
export function vision(lines: Run[], alts: Record<string, string[]> = {}) {
  return {
    w: 612 * PX, h: 792 * PX, pxPerPt: PX, heightPt: 792,
    lines: lines.map(([t, x, y]) => {
      const box = {x: x * PX, y: (792 - y - 7) * PX, w: t.length * CW * PX, h: 10 * PX};
      return alts[t] ? {t, ...box, words: [{t, ...box, alts: alts[t]}]} : {t, ...box};
    }),
  };
}

export type Stub = {
  /** The POST /pdf reply; add dpi: [150, 450] for a server that draws pages at other sizes. */
  upload?: Record<string, unknown>;
  /** GET /pdf/fb1/0 replies by query string ('' for none, '?dpi=360'); a missing one answers 404. */
  pages: Record<string, unknown>;
};

// Stubs every request to the Mac OCR helper and records them ("GET /health", "POST /pdf",
// "GET /pdf/fb1/0?dpi=360", ...), query string included.
export async function stubMacOcr(page: Page, stub: Stub) {
  const calls: string[] = [];
  const cors = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type'};
  await page.route('http://127.0.0.1:8091/**', async route => {
    const req = route.request(), url = new URL(req.url()), method = req.method();
    if (method === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    calls.push(`${method} ${url.pathname}${url.search}`);
    const json = (body: unknown) => route.fulfill({status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(body)});
    if (method === 'GET' && url.pathname === '/health') return json({status: 'healthy', engine: 'mac-vision', pdf: true, ...(stub.upload?.dpi ? {dpi: stub.upload.dpi} : {})});
    if (method === 'POST' && url.pathname === '/pdf') return json(stub.upload || {id: 'fb1', pages: 1});
    if (method === 'GET' && url.pathname === '/pdf/fb1/0' && url.search in stub.pages) return json(stub.pages[url.search]);
    if (method === 'DELETE' && url.pathname === '/pdf/fb1') return json({});
    return route.fulfill({status: 404, headers: cors, body: ''});
  });
  return calls;
}
