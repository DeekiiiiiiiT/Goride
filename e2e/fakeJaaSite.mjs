/** A pretend JAA site for the extension and saved-login checks (e2e/dominion-jaa-pull.spec.ts, dominion-jaa-login.spec.ts). Laid out like the real one, seen 23 Dec 2026. */
import { createServer } from "node:http";

/** JAA's own sign-in form, field for field, seen 24 Dec 2026. */
const form = (words) => `<form method="post" action="login.aspx" id="aspnetForm">${words}
<input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="/wEPDwUK+Mjk1/A==" />
<input type="hidden" name="__EVENTVALIDATION" id="__EVENTVALIDATION" value="/wEdAAU=" />
<input name="ctl00$MainContent$lgUserLogin$UserName" type="text" placeholder="Username" />
<input name="ctl00$MainContent$lgUserLogin$Password" type="password" />
<input type="submit" name="ctl00$MainContent$lgUserLogin$LoginButton" value="Log In" /></form>`;

/** A report page's own form, field for field, seen 24 Dec 2026 (the car makers' boxes stand in for the real one's 4,000). */
const reportForm = (dates) => `<form method="post" action="myreports.aspx" id="aspnetForm">
<input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="/wEPDwUK+Mjk1/A==" /><input type="hidden" name="ctl00$MainContent$note" value="a &amp; b" />
<select name="ctl00$MainContent$ddlReports"><option value="1">One</option><option selected="selected" value="2">Two</option></select>
${dates ? '<input name="ctl00$MainContent$fromDate" type="text" value="09/24/2026" /><input name="ctl00$MainContent$toDate" type="text" value="12/24/2026" />' : '<input id="m0" type="checkbox" name="ctl00$MainContent$vehManufacturerUids$0" value="1" /><input id="m1" type="checkbox" name="ctl00$MainContent$vehManufacturerUids$1" checked="checked" value="2" />'}
<input type="submit" name="ctl00$MainContent$btnRunReport" value="Run Report" /><input type="submit" name="ctl00$MainContent$btnPostBack" value="Post" /></form>`;
const GAS_REPORTS = ["Company Transactions", "Company Payments", "Vehicle Balance", "Company Balance"];

export function fakeJaa(port) {
  // signedIn: a person signed in, in the browser. login: what the saved login must match; tries counts passwords sent.
  const jaa = { csv: "", mode: "ok", signedIn: false, hits: [], login: { user: "", pass: "" }, tries: 0,
    // The four gas card reports: their files, the dates asked for, and one report to break ("down", "changed", "error page", "signed out", "slow").
    reports: {}, asked: {}, breaks: {} };
  const VIEWSTATE = "/wEPDwUK+Mjk1/A==";
  const server = createServer(async (req, res) => {
    const u = new URL(req.url, `http://127.0.0.1:${port}`);
    jaa.hits.push(`${req.method} ${u.pathname}${u.searchParams.get("report") ? "?report" : ""}`);
    const html = (body) => res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><title>JAA</title><body>${body}</body>`);
    const go = (to) => res.writeHead(302, { location: to }).end();
    const cookie = req.headers.cookie ?? "";
    if (u.pathname === "/login.aspx") {
      if (jaa.mode === "login down") return res.writeHead(503).end("down");
      if (jaa.mode === "login changed") return html('<form><input type="password" name="pin"></form>');
      if (req.method === "POST") {
        let body = "";
        for await (const part of req) body += part;
        const f = new URLSearchParams(body);
        const name = "ctl00$MainContent$lgUserLogin$";
        if (f.has(`${name}UserName`)) {
          jaa.tries++;
          const right = f.get(`${name}UserName`) === jaa.login.user && f.get(`${name}Password`) === jaa.login.pass &&
            f.get("__VIEWSTATE") === VIEWSTATE && f.get(`${name}LoginButton`) === "Log In" && cookie.includes("ASP.NET_SessionId=s1");
          if (right) return res.writeHead(302, { location: "/default.aspx", "set-cookie": ".ASPXAUTH=good; path=/; HttpOnly" }).end();
          if (jaa.mode === "slow login") await new Promise((r) => setTimeout(r, 4000));
          if (jaa.mode === "new cookie") res.setHeader("set-cookie", "ASP.NET_SessionId=s2; path=/; HttpOnly");
          return html(form("Your login attempt was not successful."));
        }
        jaa.signedIn = true;
        return go("/default.aspx");
      }
      res.setHeader("set-cookie", "ASP.NET_SessionId=s1; path=/; HttpOnly");
      return html(form(""));
    }
    if (!jaa.signedIn && !(cookie.includes(".ASPXAUTH=good") && cookie.includes("ASP.NET_SessionId=s1"))) return go("/login.aspx?ReturnUrl=x");
    if (u.pathname === "/reports/myreports.aspx" && u.searchParams.get("report") === "Fuel Prices") {
      if (jaa.mode === "down") return res.writeHead(503).end("down");
      if (jaa.mode === "changed") return html("<h1>New look</h1>");
      const base = "/Reserved.ReportViewerWebControl.axd?ReportSession=a1&OpType=Export&FileName=Fuel+Prices&ContentDisposition=OnlyHtmlInline&Format=";
      return html(`<h1>Reports</h1><script>window.x={"ExportUrlBase":"${base.replaceAll("&", "\\u0026")}"}</script>`);
    }
    const asked = u.searchParams.get("report") ?? u.searchParams.get("FileName"), name = asked === "Company Vehicles V2" ? "Vehicle Balance" : asked;
    if (GAS_REPORTS.includes(name)) {
      const broken = jaa.breaks[name];
      if (u.pathname === "/Reserved.ReportViewerWebControl.axd") {
        if (broken === "error page") return html("<h1>Report error</h1>");
        return void setTimeout(() => res.writeHead(200, { "content-type": "text/csv" }).end("\uFEFF" + jaa.reports[name]), broken === "slow" ? 4000 : 20);
      }
      if (broken === "down") return res.writeHead(503).end("down");
      if (broken === "changed") return html("<h1>New look</h1>");
      if (broken === "signed out") return go("/login.aspx?ReturnUrl=x");
      const dates = name === GAS_REPORTS[0] || name === GAS_REPORTS[1];
      if (req.method === "GET") return html(reportForm(dates));
      let body = "";
      for await (const part of req) body += part;
      const f = new URLSearchParams(body), at = "ctl00$MainContent$";
      jaa.asked[name] = [f.get(`${at}fromDate`), f.get(`${at}toDate`)];
      const right = f.get("__VIEWSTATE") === VIEWSTATE && f.get(`${at}note`) === "a & b" && f.get(`${at}ddlReports`) === "2" && f.get(`${at}btnRunReport`) === "Run Report" &&
        !f.has(`${at}btnPostBack`) && !f.has(`${at}vehManufacturerUids$0`) && (dates || f.get(`${at}vehManufacturerUids$1`) === "2");
      if (!right) return html("<h1>Something went wrong</h1>");
      const base = `/Reserved.ReportViewerWebControl.axd?ReportSession=a1&OpType=Export&FileName=${name === "Vehicle Balance" ? "Company+Vehicles+V2" : name.replace(" ", "+")}&ContentDisposition=OnlyHtmlInline&Format=`;
      return html(`${reportForm(dates)}<script>window.x={"ExportUrlBase":"${base.replaceAll("&", "\\u0026")}"}</script>`);
    }
    if (u.pathname === "/Reserved.ReportViewerWebControl.axd") {
      if (jaa.mode === "error page") return html("<h1>Report error</h1>");
      return void setTimeout(() => res.writeHead(200, { "content-type": "text/csv" }).end("\uFEFF" + jaa.csv), jaa.mode === "very slow" ? 36000 : jaa.mode === "slow" ? 4000 : 300);
    }
    return html("<h1>Welcome</h1>");
  });
  return new Promise((ok) => server.listen(port, "127.0.0.1", () => ok({ jaa, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) })));
}
