// Mind Vault — request guard for the local API.
//
// The app has no authentication: anything that can reach the API can read
// decrypted secrets. Binding to 127.0.0.1 stops other machines, but not web
// pages opened in the user's own browser. This guard blocks both browser
// routes to the API:
//   - DNS rebinding: a foreign domain that resolves to 127.0.0.1 still sends
//     its own name in `Host`, so only known local hosts are accepted.
//   - Cross-site requests: rejected through `Sec-Fetch-Site` / `Origin`, and
//     by requiring JSON bodies ("simple" text/plain requests skip CORS
//     preflight).

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

function hostnameOf(host: string): string | null {
  try {
    return new URL(`http://${host}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Check whether an API request may proceed.
 * @param extraHosts Comma-separated hostnames allowed besides localhost
 *   (`MINDVAULT_ALLOWED_HOSTS`, for a trusted reverse proxy).
 * @returns null when allowed, otherwise the status and message to answer with.
 */
export function checkApiRequest(
  method: string,
  headers: Headers,
  extraHosts = ""
): { status: number; error: string } | null {
  const host = headers.get("host") ?? "";
  const hostname = hostnameOf(host);
  const allowed = new Set([
    ...LOCAL_HOSTS,
    ...extraHosts.split(",").map((h) => h.trim().toLowerCase()).filter(Boolean),
  ]);
  if (!hostname || !allowed.has(hostname)) {
    return { status: 403, error: "Host is not allowed" };
  }

  // Sent by every modern browser; absent for curl, health checks and scripts.
  const site = headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return { status: 403, error: "Cross-site requests are not allowed" };
  }

  const origin = headers.get("origin");
  if (origin) {
    let originHost: string | null = null;
    try {
      originHost = new URL(origin).host.toLowerCase();
    } catch {
      // "null" or malformed origin — treated as foreign.
    }
    if (originHost !== host.toLowerCase()) {
      return { status: 403, error: "Cross-site requests are not allowed" };
    }
  }

  if (method === "POST" || method === "PUT" || method === "PATCH") {
    const type = (headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (type !== "application/json") {
      return { status: 415, error: "Content-Type must be application/json" };
    }
  }

  return null;
}
