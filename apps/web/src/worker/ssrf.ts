const BLOCKED_HOSTS = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata.google.com",
  "instance-data",
]);

export class SsrfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SsrfError";
  }
}

export function parsePublicHttpsUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SsrfError("URL is not valid");
  }
  if (url.protocol !== "https:") {
    throw new SsrfError("Only HTTPS URLs are allowed");
  }
  if (url.username || url.password) {
    throw new SsrfError("URLs with credentials are not allowed");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host) throw new SsrfError("URL host is required");
  if (BLOCKED_HOSTS.has(host) || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new SsrfError("Host is not allowed");
  }
  if (isBlockedIp(host)) {
    throw new SsrfError("Private, loopback, and metadata addresses are not allowed");
  }
  return url;
}

export function isBlockedIp(host: string): boolean {
  if (host.includes(":")) return isBlockedIpv6(host);
  const parts = host.split(".").map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isBlockedIpv6(host: string): boolean {
  const h = host.toLowerCase();
  if (h === "::1" || h === "::") return true;
  if (h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80")) return true;
  if (h.startsWith("::ffff:")) return isBlockedIp(h.slice(7));
  return false;
}

export async function assertResolvedPublic(url: URL, fetchImpl: typeof fetch): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isBlockedIp(host) || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(":")) {
    if (isBlockedIp(host)) throw new SsrfError("Private, loopback, and metadata addresses are not allowed");
    return;
  }
  const answers = await resolveHost(host, fetchImpl);
  if (answers.length === 0) throw new SsrfError("Host did not resolve");
  for (const ip of answers) {
    if (isBlockedIp(ip)) throw new SsrfError("Host resolves to a private or metadata address");
  }
}

async function resolveHost(host: string, fetchImpl: typeof fetch): Promise<string[]> {
  const ips: string[] = [];
  for (const type of ["A", "AAAA"]) {
    const res = await fetchImpl(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, {
      headers: { accept: "application/dns-json" },
    });
    if (!res.ok) continue;
    const body = (await res.json()) as { Answer?: Array<{ data?: string; type?: number }> };
    for (const answer of body.Answer ?? []) {
      if (answer.data && (answer.type === 1 || answer.type === 28 || !answer.type)) {
        ips.push(answer.data.replace(/\.$/, ""));
      }
    }
  }
  return ips;
}

export async function fetchSafe(
  rawUrl: string,
  fetchImpl: typeof fetch,
  options: { maxBytes: number; maxRedirects?: number } ,
): Promise<{ url: string; content: string; contentType: string }> {
  let current = parsePublicHttpsUrl(rawUrl);
  const maxRedirects = options.maxRedirects ?? 3;
  for (let i = 0; i <= maxRedirects; i++) {
    await assertResolvedPublic(current, fetchImpl);
    const res = await fetchImpl(current.toString(), {
      redirect: "manual",
      headers: { "user-agent": "skillscan-web/0.1", accept: "text/plain, application/json, text/markdown, */*" },
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) throw new SsrfError("Redirect missing Location");
      current = parsePublicHttpsUrl(new URL(location, current).toString());
      continue;
    }
    if (!res.ok) throw new Error(`Fetch failed with HTTP ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > options.maxBytes) throw new Error(`Response exceeds ${options.maxBytes} byte limit`);
    return {
      url: current.toString(),
      content: new TextDecoder().decode(buf),
      contentType: res.headers.get("content-type") ?? "",
    };
  }
  throw new SsrfError("Too many redirects");
}
