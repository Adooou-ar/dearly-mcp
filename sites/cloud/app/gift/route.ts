import { documentHtml } from "../../lib/gift-view.mjs";
export const dynamic="force-dynamic";
export function GET(){
  return new Response(documentHtml,{headers:{
    "Content-Type":"text/html; charset=utf-8",
    "Cache-Control":"private, no-store",
    "Referrer-Policy":"no-referrer",
    "Permissions-Policy":"camera=(), microphone=(), geolocation=(), payment=()",
    "X-Content-Type-Options":"nosniff",
    "Content-Security-Policy":"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src 'self' about:; object-src 'none'; base-uri 'none'; form-action 'none'"
  }});
}
