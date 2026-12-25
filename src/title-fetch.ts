// Copyright 2026 Oddbit (https://oddbit.id)
// SPDX-License-Identifier: Apache-2.0

/** Redirect hops fetchPageTitle() follows before giving up. */
const MAX_REDIRECTS = 5;

/**
 * Decides whether the server may fetch this URL on the user's behalf.
 *
 * Link URLs are user-supplied, so this fetch is a server-side request
 * forgery surface: without a guard, a link pointing at a loopback, RFC 1918,
 * link-local or cloud-metadata address would have the Worker fetch it and
 * store the response's <title> where the link's owner can read it.
 * Cloudflare Workers already refuse most such destinations, but the guard
 * does not rely on that: only http(s) URLs whose host is a public name or
 * a public IP literal pass.
 *
 * Hostnames are not resolved here (Workers expose no DNS lookup), so a
 * public name that resolves to a private address is not caught. That gap
 * is closed by the platform's own egress restrictions.
 */
export function isPublicHttpUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;

  // A fully qualified name carries a trailing root dot that the WHATWG
  // parser keeps verbatim, while DNS resolves "name." to the same address
  // as "name". Strip it, or "metadata.google.internal." walks straight
  // past every name comparison below.
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return false;

  if (host.startsWith("[") && host.endsWith("]")) {
    const groups = parseIPv6(host.slice(1, -1));
    return groups !== null && !isReservedIPv6(groups);
  }

  // URL parsing already normalized decimal, octal and hex IPv4 spellings
  // (2130706433, 0x7f.0.0.1, 0177.0.0.1) into dotted quads, so one check
  // on the normalized form covers every spelling.
  const octets = parseIPv4(host);
  if (octets) return !isReservedIPv4(octets);

  if (host === "localhost" || host.endsWith(".localhost")) return false;
  if (host.endsWith(".internal") || host.endsWith(".local")) return false;
  return true;
}

function parseIPv4(host: string): number[] | null {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const octets = m.slice(1).map(Number);
  return octets.every((o) => o <= 255) ? octets : null;
}

function isReservedIPv4([a, b]: number[]): boolean {
  if (a === 0) return true; // 0.0.0.0/8 "this" network
  if (a === 10) return true; // RFC 1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 shared address space
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local, cloud metadata endpoints
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC 1918
  if (a === 192 && b === 0) return true; // 192.0.0.0/24 IETF protocol assignments, 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return true; // RFC 1918
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a >= 224) return true; // multicast, reserved, broadcast
  return false;
}

/** Expands an IPv6 literal (without brackets) into eight 16-bit groups. */
function parseIPv6(host: string): number[] | null {
  // Embedded dotted-quad tail (::ffff:127.0.0.1): fold it into two groups.
  const lastColon = host.lastIndexOf(":");
  const tail = host.slice(lastColon + 1);
  if (tail.includes(".")) {
    const octets = parseIPv4(tail);
    if (!octets) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    host = `${host.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = host.split("::");
  if (halves.length > 2) return null;
  const toGroups = (part: string): number[] | null => {
    if (part === "") return [];
    const out: number[] = [];
    for (const g of part.split(":")) {
      if (!/^[0-9a-f]{1,4}$/i.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };
  const head = toGroups(halves[0]);
  const rest = halves.length === 2 ? toGroups(halves[1]) : [];
  if (!head || !rest) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const missing = 8 - head.length - rest.length;
  if (missing < 1) return null;
  return [...head, ...new Array(missing).fill(0), ...rest];
}

function isReservedIPv6(g: number[]): boolean {
  const leadingZero = g.slice(0, 5).every((x) => x === 0);
  // :: (unspecified) and ::1 (loopback)
  if (leadingZero && g[5] === 0 && g[6] === 0 && (g[7] === 0 || g[7] === 1)) return true;
  // ::ffff:a.b.c.d IPv4-mapped: judge the embedded IPv4 address
  if (leadingZero && g[5] === 0xffff) return isReservedIPv4(groupsToIPv4(g[6], g[7]));
  // ::a.b.c.d IPv4-compatible (deprecated, still routed by some stacks):
  // the parser normalizes it to plain hex groups, so ::127.0.0.1 arrives
  // as ::7f00:1 and neither special case above fires. Judge the embedded
  // address. The `!== 0` test keeps :: and ::1 with the branch above.
  if (leadingZero && g[5] === 0 && (g[6] | g[7]) !== 0) {
    return isReservedIPv4(groupsToIPv4(g[6], g[7]));
  }
  // 2002::/16 6to4: bits 16-47 are the IPv4 address of the relay endpoint,
  // so 2002:7f00:1:: wraps 127.0.0.1. Judge that address.
  if (g[0] === 0x2002) return isReservedIPv4(groupsToIPv4(g[1], g[2]));
  // 64:ff9b::/96 NAT64: same, the last 32 bits are an IPv4 address
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) {
    return isReservedIPv4(groupsToIPv4(g[6], g[7]));
  }
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local (deprecated)
  if ((g[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
}

function groupsToIPv4(hi: number, lo: number): number[] {
  return [hi >>> 8, hi & 0xff, lo >>> 8, lo & 0xff];
}

/**
 * Fetches the page at the given URL and extracts the <title> content.
 * Returns null if the page cannot be fetched, points at a non-public
 * address, or has no title. Redirects are followed by hand so every hop
 * passes the same public-address check as the starting URL.
 */
export async function fetchPageTitle(url: string): Promise<string | null> {
  try {
    let current = url;
    let res: Response | null = null;
    // One deadline for the whole chain, built once. A signal per hop would
    // give each of the MAX_REDIRECTS + 1 requests its own budget, so a
    // server answering every request with a slow 302 could hold
    // autoLabelLink's waitUntil for six times this long.
    const deadline = AbortSignal.timeout(5000);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!isPublicHttpUrl(current)) return null;
      const candidate = await fetch(current, {
        headers: { "User-Agent": "Shrtnr/1.0 (link preview)" },
        redirect: "manual",
        signal: deadline,
      });
      if (candidate.status < 300 || candidate.status > 399) {
        res = candidate;
        break;
      }
      await candidate.body?.cancel();
      const location = candidate.headers.get("location");
      if (!location) return null;
      current = new URL(location, current).toString();
    }
    if (!res) return null;

    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("text/html") && !contentType.includes("application/xhtml")) {
      // Drain the body instead of abandoning it: most destination URLs are
      // not HTML (APIs, PDFs, images, ...), and this runs on every link
      // creation, so leaving the stream open here leaks it on the common path.
      await res.body?.cancel();
      return null;
    }

    // Read only the first 16KB to find the title without downloading the full page
    const reader = res.body?.getReader();
    if (!reader) return null;

    let html = "";
    const decoder = new TextDecoder();
    const maxBytes = 16384;
    let totalBytes = 0;

    while (totalBytes < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value, { stream: true });
      totalBytes += value.byteLength;

      // Stop early once we pass </head> or find a </title>
      if (html.includes("</title>") || html.includes("</head>")) break;
    }
    reader.cancel();

    return extractTitle(html);
  } catch {
    return null;
  }
}

export function extractTitle(html: string): string | null {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match) return null;

  // HTML 4 named character references plus &apos;, and the uppercase forms
  // HTML defines for amp, lt, gt and quot. Names are case-sensitive.
  const named: Record<string, string> = {
  AElig: "\u00c6",
  Aacute: "\u00c1",
  Acirc: "\u00c2",
  Agrave: "\u00c0",
  Alpha: "\u0391",
  Aring: "\u00c5",
  Atilde: "\u00c3",
  Auml: "\u00c4",
  Beta: "\u0392",
  Ccedil: "\u00c7",
  Chi: "\u03a7",
  Dagger: "\u2021",
  Delta: "\u0394",
  ETH: "\u00d0",
  Eacute: "\u00c9",
  Ecirc: "\u00ca",
  Egrave: "\u00c8",
  Epsilon: "\u0395",
  Eta: "\u0397",
  Euml: "\u00cb",
  Gamma: "\u0393",
  Iacute: "\u00cd",
  Icirc: "\u00ce",
  Igrave: "\u00cc",
  Iota: "\u0399",
  Iuml: "\u00cf",
  Kappa: "\u039a",
  Lambda: "\u039b",
  Mu: "\u039c",
  Ntilde: "\u00d1",
  Nu: "\u039d",
  OElig: "\u0152",
  Oacute: "\u00d3",
  Ocirc: "\u00d4",
  Ograve: "\u00d2",
  Omega: "\u03a9",
  Omicron: "\u039f",
  Oslash: "\u00d8",
  Otilde: "\u00d5",
  Ouml: "\u00d6",
  Phi: "\u03a6",
  Pi: "\u03a0",
  Prime: "\u2033",
  Psi: "\u03a8",
  Rho: "\u03a1",
  Scaron: "\u0160",
  Sigma: "\u03a3",
  THORN: "\u00de",
  Tau: "\u03a4",
  Theta: "\u0398",
  Uacute: "\u00da",
  Ucirc: "\u00db",
  Ugrave: "\u00d9",
  Upsilon: "\u03a5",
  Uuml: "\u00dc",
  Xi: "\u039e",
  Yacute: "\u00dd",
  Yuml: "\u0178",
  Zeta: "\u0396",
  aacute: "\u00e1",
  acirc: "\u00e2",
  acute: "\u00b4",
  aelig: "\u00e6",
  agrave: "\u00e0",
  alefsym: "\u2135",
  alpha: "\u03b1",
  amp: "&",
  and: "\u2227",
  ang: "\u2220",
  apos: "'",
  aring: "\u00e5",
  asymp: "\u2248",
  atilde: "\u00e3",
  auml: "\u00e4",
  bdquo: "\u201e",
  beta: "\u03b2",
  brvbar: "\u00a6",
  bull: "\u2022",
  cap: "\u2229",
  ccedil: "\u00e7",
  cedil: "\u00b8",
  cent: "\u00a2",
  chi: "\u03c7",
  circ: "\u02c6",
  clubs: "\u2663",
  cong: "\u2245",
  copy: "\u00a9",
  crarr: "\u21b5",
  cup: "\u222a",
  curren: "\u00a4",
  dArr: "\u21d3",
  dagger: "\u2020",
  darr: "\u2193",
  deg: "\u00b0",
  delta: "\u03b4",
  diams: "\u2666",
  divide: "\u00f7",
  eacute: "\u00e9",
  ecirc: "\u00ea",
  egrave: "\u00e8",
  empty: "\u2205",
  emsp: "\u2003",
  ensp: "\u2002",
  epsilon: "\u03b5",
  equiv: "\u2261",
  eta: "\u03b7",
  eth: "\u00f0",
  euml: "\u00eb",
  euro: "\u20ac",
  exist: "\u2203",
  fnof: "\u0192",
  forall: "\u2200",
  frac12: "\u00bd",
  frac14: "\u00bc",
  frac34: "\u00be",
  frasl: "\u2044",
  gamma: "\u03b3",
  ge: "\u2265",
  gt: ">",
  hArr: "\u21d4",
  harr: "\u2194",
  hearts: "\u2665",
  hellip: "\u2026",
  iacute: "\u00ed",
  icirc: "\u00ee",
  iexcl: "\u00a1",
  igrave: "\u00ec",
  image: "\u2111",
  infin: "\u221e",
  int: "\u222b",
  iota: "\u03b9",
  iquest: "\u00bf",
  isin: "\u2208",
  iuml: "\u00ef",
  kappa: "\u03ba",
  lArr: "\u21d0",
  lambda: "\u03bb",
  lang: "\u2329",
  laquo: "\u00ab",
  larr: "\u2190",
  lceil: "\u2308",
  ldquo: "\u201c",
  le: "\u2264",
  lfloor: "\u230a",
  lowast: "\u2217",
  loz: "\u25ca",
  lrm: "\u200e",
  lsaquo: "\u2039",
  lsquo: "\u2018",
  lt: "<",
  macr: "\u00af",
  mdash: "\u2014",
  micro: "\u00b5",
  middot: "\u00b7",
  minus: "\u2212",
  mu: "\u03bc",
  nabla: "\u2207",
  nbsp: "\u00a0",
  ndash: "\u2013",
  ne: "\u2260",
  ni: "\u220b",
  not: "\u00ac",
  notin: "\u2209",
  nsub: "\u2284",
  ntilde: "\u00f1",
  nu: "\u03bd",
  oacute: "\u00f3",
  ocirc: "\u00f4",
  oelig: "\u0153",
  ograve: "\u00f2",
  oline: "\u203e",
  omega: "\u03c9",
  omicron: "\u03bf",
  oplus: "\u2295",
  or: "\u2228",
  ordf: "\u00aa",
  ordm: "\u00ba",
  oslash: "\u00f8",
  otilde: "\u00f5",
  otimes: "\u2297",
  ouml: "\u00f6",
  para: "\u00b6",
  part: "\u2202",
  permil: "\u2030",
  perp: "\u22a5",
  phi: "\u03c6",
  pi: "\u03c0",
  piv: "\u03d6",
  plusmn: "\u00b1",
  pound: "\u00a3",
  prime: "\u2032",
  prod: "\u220f",
  prop: "\u221d",
  psi: "\u03c8",
  quot: "\"",
  rArr: "\u21d2",
  radic: "\u221a",
  rang: "\u232a",
  raquo: "\u00bb",
  rarr: "\u2192",
  rceil: "\u2309",
  rdquo: "\u201d",
  real: "\u211c",
  reg: "\u00ae",
  rfloor: "\u230b",
  rho: "\u03c1",
  rlm: "\u200f",
  rsaquo: "\u203a",
  rsquo: "\u2019",
  sbquo: "\u201a",
  scaron: "\u0161",
  sdot: "\u22c5",
  sect: "\u00a7",
  shy: "\u00ad",
  sigma: "\u03c3",
  sigmaf: "\u03c2",
  sim: "\u223c",
  spades: "\u2660",
  sub: "\u2282",
  sube: "\u2286",
  sum: "\u2211",
  sup: "\u2283",
  sup1: "\u00b9",
  sup2: "\u00b2",
  sup3: "\u00b3",
  supe: "\u2287",
  szlig: "\u00df",
  tau: "\u03c4",
  there4: "\u2234",
  theta: "\u03b8",
  thetasym: "\u03d1",
  thinsp: "\u2009",
  thorn: "\u00fe",
  tilde: "\u02dc",
  times: "\u00d7",
  trade: "\u2122",
  uArr: "\u21d1",
  uacute: "\u00fa",
  uarr: "\u2191",
  ucirc: "\u00fb",
  ugrave: "\u00f9",
  uml: "\u00a8",
  upsih: "\u03d2",
  upsilon: "\u03c5",
  uuml: "\u00fc",
  weierp: "\u2118",
  xi: "\u03be",
  yacute: "\u00fd",
  yen: "\u00a5",
  yuml: "\u00ff",
  zeta: "\u03b6",
  zwj: "\u200d",
  zwnj: "\u200c",
  AMP: "&",
  LT: "<",
  GT: ">",
  QUOT: '"',
  };
  // One pass, so "&amp;lt;" decodes to the text "&lt;" and not to "<".
  const raw = match[1]
    .replace(/\s+/g, " ")
    .replace(/&(?:#[xX]([0-9a-fA-F]+)|#(\d+)|([A-Za-z][A-Za-z0-9]*));/g, (whole, hex, dec, name) => {
      if (name) return Object.hasOwn(named, name) ? named[name] : whole;
      const point = hex ? parseInt(hex, 16) : parseInt(dec, 10);
      return point <= 0x10ffff ? String.fromCodePoint(point) : whole;
    })
    .trim();

  return raw || null;
}
