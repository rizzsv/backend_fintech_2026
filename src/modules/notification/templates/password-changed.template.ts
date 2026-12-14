import {
    contextRow,
    escapeHtml,
    formatJakarta,
    maskEmail,
    palette,
    RequestContext,
    securityEmailLayout,
} from "./security-email.layout";

/**
 * Alert after a password change has been committed. Sent to the account's
 * email so the owner hears about it even if the change was made by someone
 * holding a session on another device.
 */
export function passwordChangedTemplate(data: {
    email: string;
    revokedSessions: number;
    context: RequestContext;
    /** Absolute URL of the web app's password-recovery page, when configured. */
    recoveryUrl?: string | null;
}) {
    const sessions =
        data.revokedSessions === 0
            ? "Tidak ada perangkat lain yang masuk."
            : `${data.revokedSessions} perangkat lain telah dikeluarkan.`;

    const recovery = data.recoveryUrl
        ? `<p style="margin:12px 0 0;"><a href="${escapeHtml(data.recoveryUrl)}" style="font-size:14px;font-weight:700;color:${palette.brand};text-decoration:none;">Pulihkan akun &rarr;</a></p>`
        : "";

    const body = `
      <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:${palette.ink2};">
        Kata sandi akun <strong style="color:${palette.ink};font-weight:600;">${escapeHtml(maskEmail(data.email))}</strong>
        baru saja diganti. ${escapeHtml(sessions)} Perangkat yang dipakai untuk mengganti tetap masuk.
      </p>

      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 24px;background:${palette.sunken};border-radius:12px;">
        <tr><td style="padding:14px 18px;">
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
              Seseorang telah mengambil alih akses akun Anda. Atur ulang kata sandi lewat "Lupa kata sandi" sekarang
              dengan email ini, lalu periksa mutasi rekening Anda.
            </p>
            ${recovery}
          </td>
        </tr>
      </table>`;

    return securityEmailLayout({
        title: "Kata sandi diganti — VEYRA",
        preheader: `Kata sandi akun VEYRA Anda diganti pada ${formatJakarta(data.context.at)}.`,
        eyebrow: "Keamanan akun",
        heading: "Kata sandi Anda telah diganti",
        body,
    });
}
