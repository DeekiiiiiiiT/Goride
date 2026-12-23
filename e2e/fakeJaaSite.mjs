/** A pretend JAA site for the extension checks (e2e/dominion-jaa-pull.spec.ts). Laid out like the real one, seen 23 Dec 2026. */
import { createServer } from "node:http";

export function fakeJaa(port) {
  const jaa = { csv: "", mode: "ok", signedIn: false, hits: [] };
  const server = createServer((req, res) => {
    const u = new URL(req.url, `http://127.0.0.1:${port}`);
    jaa.hits.push(`${req.method} ${u.pathname}${u.searchParams.get("report") ? "?report" : ""}`);
    const html = (body) => res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><title>JAA</title><body>${body}</body>`);
    const go = (to) => res.writeHead(302, { location: to }).end();
    if (u.pathname === "/login.aspx") {
      if (req.method === "POST") {
        jaa.signedIn = true;
        return go("/default.aspx");
      }
      return html('<form method="post"><input name="u"><input type="password" name="p"><button>Log In</button></form>');
    }
    if (!jaa.signedIn) return go("/login.aspx?ReturnUrl=x");
    if (u.pathname === "/reports/myreports.aspx" && u.searchParams.get("report") === "Fuel Prices") {
      if (jaa.mode === "down") return res.writeHead(503).end("down");
      if (jaa.mode === "changed") return html("<h1>New look</h1>");
      const base = "/Reserved.ReportViewerWebControl.axd?ReportSession=a1&OpType=Export&FileName=Fuel+Prices&ContentDisposition=OnlyHtmlInline&Format=";
      return html(`<h1>Reports</h1><script>window.x={"ExportUrlBase":"${base.replaceAll("&", "\\u0026")}"}</script>`);
    }
    if (u.pathname === "/Reserved.ReportViewerWebControl.axd") {
      if (jaa.mode === "error page") return html("<h1>Report error</h1>");
      return void setTimeout(() => res.writeHead(200, { "content-type": "text/csv" }).end("\uFEFF" + jaa.csv), jaa.mode === "slow" ? 4000 : 300);
    }
    return html("<h1>Welcome</h1>");
  });
  return new Promise((ok) => server.listen(port, "127.0.0.1", () => ok({ jaa, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) })));
}
