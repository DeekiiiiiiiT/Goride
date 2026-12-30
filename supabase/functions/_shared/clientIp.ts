/**
 * Which connection a call came from, for limits. One rule for every function.
 *
 * `cf-connecting-ip` is written by Cloudflare over whatever the caller sent. Without it (a computer's own stack) we take
 * the last address in `x-forwarded-for` that is on the internet: each proxy adds the address it saw at the end, so
 * the ones before it can be typed by anyone and are never used.
 */
/** What Cloudflare writes when one of its own workers called: the same for everyone, so it says nothing. */
const A_WORKER = "2a06:98c0:3600::103";
const INSIDE = /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|f[cd][0-9a-f]{2}:|fe80:)/;
const ADDRESS = /^[0-9a-f.:]{3,45}$/;

/** An IPv6 home has millions of addresses: its first half counts. */
function whole(ip: string): string {
  if (!ip.includes(":")) return ip;
  if (ip.startsWith("::ffff:")) return ip.slice(7);
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [], right = tail ? tail.split(":") : [];
  const all = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return all.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":");
}

export function clientIp(headers: Headers): string {
  const tidy = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();
  const cf = tidy(headers.get("cf-connecting-ip"));
  if (ADDRESS.test(cf) && cf !== A_WORKER) return whole(cf);
  const hops = tidy(headers.get("x-forwarded-for")).split(",").map((x) => x.trim()).filter((x) => ADDRESS.test(x));
  const last = hops.findLast((x) => !INSIDE.test(x.replace(/^::ffff:/, ""))) ?? hops.at(-1);
  return last ? whole(last) : "unknown";
}
