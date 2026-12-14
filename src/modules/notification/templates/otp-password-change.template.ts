import {
    contextRow,
    escapeHtml,
    fontStack,
    formatJakarta,
    formatJakartaTime,
    maskEmail,
    palette,
    RequestContext,
    securityEmailLayout,
} from "./security-email.layout";

/**
 * OTP for an authenticated password change.
 *
 * The code is the one thing to read, so it is set as six cells grouped 3-3
 * ("482 913") - the grouping is how people actually hold six digits in their
 * head while typing them. Everything else answers "was this me?": exact expiry
 * time, when and from what the request came, and an honest consequence if it
 * was not - the request needed the current password, so a stranger reaching
 * this step means the password has already leaked.
 */
export function otpPasswordChangeTemplate(data: {
    otp: string;
    email: string;
    expiresAt: Date;
    expiresInMinutes: number;
    context: RequestContext;
}) {
    const digits = data.otp.split("");

    const cell = (d: string) =>
        `<td align="center" valign="middle" width="46" height="58" style="width:46px;height:58px;background:${palette.surface};border:1px solid ${palette.hairlineStrong};border-radius:10px;font-family:${fontStack};font-size:28px;line-height:58px;font-weight:700;color:${palette.ink};font-variant-numeric:tabular-nums;">${escapeHtml(d)}</td>`;

    const gap = (w: number) => `<td width="${w}" style="width:${w}px;font-size:0;line-height:0;">&nbsp;</td>`;

    const codeRow = digits
        .map((d, i) => cell(d) + (i === 2 ? gap(18) : i < digits.length - 1 ? gap(8) : ""))
        .join("");

    const body = `
      <p style="margin:0 0 28px;font-size:15px;line-height:1.6;color:${palette.ink2};">
        Masukkan kode ini di halaman <strong style="color:${palette.ink};font-weight:600;">Pengaturan &rsaquo; Keamanan</strong>
        untuk menyelesaikan penggantian kata sandi akun <strong style="color:${palette.ink};font-weight:600;">${escapeHtml(maskEmail(data.email))}</strong>.
      </p>

      <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 14px;">
        <tr>${codeRow}</tr>
      </table>
      <p style="margin:0 0 28px;font-size:13px;line-height:1.5;color:${palette.ink3};font-variant-numeric:tabular-nums;">
        Berlaku ${data.expiresInMinutes} menit &mdash; sampai <strong style="color:${palette.ink};font-weight:600;">${escapeHtml(formatJakartaTime(data.expiresAt))}</strong>. Hanya bisa dipakai sekali.
      </p>

      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 24px;background:${palette.sunken};border-radius:12px;">
        <tr><td style="padding:14px 18px;">
          <p style="margin:0 0 6px;font-size:11px;line-height:1.2;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:${palette.ink3};">Detail permintaan</p>
          <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="font-variant-numeric:tabular-nums;">
            ${contextRow("Waktu", formatJakarta(data.context.at))}
            ${data.context.device ? contextRow("Perangkat", data.context.device) : ""}
            ${data.context.ip ? contextRow("Alamat IP", data.context.ip) : ""}
          </table>
        </td></tr>
      </table>

      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
        <tr>
          <td width="2" style="width:2px;background:${palette.negative};border-radius:2px;">&nbsp;</td>
          <td style="padding:2px 0 2px 14px;">
            <p style="margin:0 0 4px;font-size:14px;line-height:1.5;font-weight:700;color:${palette.negative};">Bukan Anda?</p>
            <p style="margin:0;font-size:13.5px;line-height:1.55;color:${palette.ink2};">
              Jangan bagikan kode ini. Permintaan ini memerlukan kata sandi Anda saat ini &mdash; artinya orang lain
              kemungkinan sudah mengetahuinya. Tanpa kode ini kata sandi tidak akan berubah, tetapi segera masuk ke VEYRA
              dan ganti kata sandi Anda.
            </p>
          </td>
        </tr>
      </table>`;

    return securityEmailLayout({
        title: "Kode penggantian kata sandi — VEYRA",
        // The code itself is deliberately NOT in the preheader: inbox previews
        // and lock-screen notifications would show it to anyone nearby.
        preheader: `Berlaku sampai ${formatJakartaTime(data.expiresAt)}. Jangan bagikan kode ini kepada siapa pun.`,
        eyebrow: "Keamanan akun",
        heading: "Kode untuk mengganti kata sandi",
        body,
    });
}
