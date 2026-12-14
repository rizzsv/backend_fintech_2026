/**
 * Shared frame for VEYRA account-security emails (password change OTP,
 * password changed alert).
 *
 * Visual language mirrors the web app: warm paper canvas, one white card with
 * a hairline border, navy ink, sky-blue reserved for the brand mark and links,
 * red only for the "not you?" exception. Inter first in the stack (clients that
 * cannot load it fall back to the system UI face). Tables + inline styles only,
 * because that is what Gmail, Outlook and Apple Mail all render the same.
 */

export const palette = {
    canvas: "#F5F4F0",
    surface: "#FFFFFF",
    sunken: "#F9F8F5",
    hairline: "#E9E6DF",
    hairlineStrong: "#D8D4CA",
    ink: "#0D1B2A",
    ink2: "#434D5B",
    ink3: "#646C79",
    brand: "#2374C6",
    negative: "#C2372D",
} as const;

export const fontStack =
    "'Inter Variable',Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** Escapes text interpolated into HTML (user-agent derived strings, emails, IPs). */
export function escapeHtml(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

/** "ri****@gmail.com" - enough for the owner to recognise, not enough to harvest. */
export function maskEmail(email: string): string {
    const [local, domain] = email.split("@");
    if (!local || !domain) return email;
    const visible = local.slice(0, Math.min(2, local.length));
    return `${visible}${"•".repeat(Math.max(3, local.length - visible.length))}@${domain}`;
}

const jakarta = new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
});

const jakartaTime = new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
});

export const formatJakarta = (date: Date) => `${jakarta.format(date)} WIB`;
export const formatJakartaTime = (date: Date) => `${jakartaTime.format(date)} WIB`;

export interface RequestContext {
    at: Date;
    /** e.g. "Chrome di Windows" - from `describeUserAgent`, never the raw UA. */
    device?: string | null;
    /** Already masked, e.g. "203.0.113.•". */
    ip?: string | null;
}

/** A labelled row inside the "request details" block. */
export function contextRow(label: string, value: string) {
    return `<tr>
      <td style="padding:6px 0;font-size:13px;line-height:1.45;color:${palette.ink3};width:120px;vertical-align:top;">${escapeHtml(label)}</td>
      <td style="padding:6px 0;font-size:13px;line-height:1.45;color:${palette.ink};font-weight:600;vertical-align:top;">${escapeHtml(value)}</td>
    </tr>`;
}

export function securityEmailLayout(input: {
    title: string;
    preheader: string;
    eyebrow: string;
    heading: string;
    body: string;
}) {
    const year = new Date().getFullYear();

    return `<!doctype html>
<html lang="id">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="color-scheme" content="light">
    <meta name="supported-color-schemes" content="light">
    <title>${escapeHtml(input.title)}</title>
  </head>
  <body style="margin:0;padding:0;background:${palette.canvas};font-family:${fontStack};color:${palette.ink};-webkit-font-smoothing:antialiased;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(input.preheader)}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:${palette.canvas};">
      <tr><td align="center" style="padding:40px 16px 48px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;">

          <tr><td style="padding:0 4px 20px;">
            <!-- Text wordmark: images are blocked by default in most clients, and
                 the logo's two-tone V cannot be reproduced in live text. -->
            <span style="font-size:20px;font-weight:800;letter-spacing:-0.02em;color:${palette.ink};">VEYRA</span>
          </td></tr>

          <tr><td style="background:${palette.surface};border:1px solid ${palette.hairline};border-radius:20px;padding:36px 32px 32px;">
            <p style="margin:0 0 14px;font-size:11px;line-height:1.2;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:${palette.ink3};">${escapeHtml(input.eyebrow)}</p>
            <h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;font-weight:700;letter-spacing:-0.03em;color:${palette.ink};">${escapeHtml(input.heading)}</h1>
            ${input.body}
          </td></tr>

          <tr><td style="padding:24px 4px 0;">
            <p style="margin:0 0 8px;font-size:12.5px;line-height:1.5;color:${palette.ink3};">
              Tim VEYRA tidak pernah meminta kode verifikasi atau kata sandi Anda &mdash; tidak lewat telepon, chat, maupun email.
            </p>
            <p style="margin:0;font-size:12px;line-height:1.5;color:${palette.ink3};">Email keamanan otomatis &middot; &copy; ${year} VEYRA</p>
          </td></tr>

        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}
