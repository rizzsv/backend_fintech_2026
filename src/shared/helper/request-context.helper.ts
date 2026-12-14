/**
 * Human-readable request context for security emails and audit metadata.
 * Only coarse, recognisable facts leave this helper: a browser/OS phrase and a
 * partially masked IP - never the raw user-agent string or a full address.
 */

export function describeUserAgent(userAgent?: string | null): string | null {
    if (!userAgent) return null;
    const ua = userAgent;

    const browser =
        /Edg\//.test(ua) ? "Edge"
        : /OPR\/|Opera/.test(ua) ? "Opera"
        : /SamsungBrowser\//.test(ua) ? "Samsung Internet"
        : /Firefox\//.test(ua) ? "Firefox"
        : /Chrome\//.test(ua) ? "Chrome"
        : /Safari\//.test(ua) ? "Safari"
        : null;

    const os =
        /Windows/.test(ua) ? "Windows"
        : /Android/.test(ua) ? "Android"
        : /iPhone|iPad|iPod/.test(ua) ? "iOS"
        : /Mac OS X|Macintosh/.test(ua) ? "macOS"
        : /Linux/.test(ua) ? "Linux"
        : null;

    if (browser && os) return `${browser} di ${os}`;
    return browser ?? os ?? null;
}

/** "203.0.113.42" -> "203.0.113.•"; IPv6 keeps the first three groups. */
export function maskIp(ip?: string | null): string | null {
    if (!ip) return null;
    const clean = ip.replace(/^::ffff:/, "");
    if (/^\d+\.\d+\.\d+\.\d+$/.test(clean)) {
        return clean.replace(/\.\d+$/, ".•");
    }
    if (clean.includes(":")) {
        return `${clean.split(":").slice(0, 3).join(":")}:••••`;
    }
    return null;
}
