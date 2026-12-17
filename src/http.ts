const HEADERS = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };
const csp = (form: string) => `default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action ${form}; frame-ancestors 'none'`;

export const send = (body: string, type: string, status = 200, extra: Record<string, string> = {}) =>
  new Response(body, { status, headers: { "content-type": `${type}; charset=utf-8`, ...HEADERS, ...extra } });
export const json = (data: unknown, status = 200) => send(JSON.stringify(data), "application/json", status);
export const html = (page: string, status = 200, form = "'none'") => send(page, "text/html", status, { "content-security-policy": csp(form) });
