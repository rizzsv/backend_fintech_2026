import { z } from "zod";

/**
 * Self-service account changes: personal information and password.
 *
 * Messages are user-facing (Indonesian, like the web app) because the
 * controller returns the first failing message verbatim, with the field name
 * in `details.field` so the form can point at the right input.
 */

/** Letters (any script), spaces, apostrophes, dots and hyphens. */
const NAME_PATTERN = /^[\p{L}][\p{L}\p{M} .'-]*$/u;

const name = (label: string) =>
    z
        .string()
        .trim()
        .min(1, `${label} wajib diisi.`)
        .max(50, `${label} maksimal 50 karakter.`)
        .regex(NAME_PATTERN, `${label} hanya boleh berisi huruf, spasi, titik, apostrof, atau tanda hubung.`);

/**
 * Indonesian mobile numbers, accepted as typed ("0812-3456 7890", "+62 812…")
 * and normalised to the local `08…` form the rest of the system stores.
 */
export function normalizePhoneNumber(raw: string): string {
    const compact = raw.replace(/[\s().-]/g, "");
    if (compact.startsWith("+62")) return `0${compact.slice(3)}`;
    if (compact.startsWith("62")) return `0${compact.slice(2)}`;
    return compact;
}

export const updateProfileSchema = z
    .object({
        firstName: name("Nama depan"),
        // Last name is optional; an empty value clears it.
        lastName: z
            .string()
            .trim()
            .max(50, "Nama belakang maksimal 50 karakter.")
            .refine((v) => v === "" || NAME_PATTERN.test(v), {
                message: "Nama belakang hanya boleh berisi huruf, spasi, titik, apostrof, atau tanda hubung.",
            })
            .optional()
            .default(""),
        phoneNumber: z
            .string()
            .transform(normalizePhoneNumber)
            .refine((v) => /^08\d{8,12}$/.test(v), {
                message: "Nomor telepon harus nomor seluler Indonesia, 10-14 digit, diawali 08 atau +62.",
            }),
    })
    .strict();

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

/**
 * Password policy for a NEW password. The web app shows the same rules as a
 * live checklist (`features/account/password-policy.ts`) - keep the two in sync.
 *
 *  - 10+ characters (login still accepts the old 8+ minimum, so existing
 *    passwords keep working);
 *  - at most 72 bytes - bcrypt silently ignores anything beyond that, so a
 *    longer password would give a false sense of strength;
 *  - at least one letter and one digit;
 *  - must not contain the account's email name.
 */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_BYTES = 72;

export function passwordPolicyViolation(password: string, email: string): string | null {
    if (password.length < PASSWORD_MIN_LENGTH) {
        return `Kata sandi baru minimal ${PASSWORD_MIN_LENGTH} karakter.`;
    }
    if (Buffer.byteLength(password, "utf8") > PASSWORD_MAX_BYTES) {
        return `Kata sandi baru terlalu panjang (maksimal ${PASSWORD_MAX_BYTES} byte).`;
    }
    if (!/\p{L}/u.test(password) || !/\d/.test(password)) {
        return "Kata sandi baru harus berisi huruf dan angka.";
    }
    const local = email.split("@")[0]?.toLowerCase() ?? "";
    if (local.length >= 4 && password.toLowerCase().includes(local)) {
        return "Kata sandi baru tidak boleh memuat nama email Anda.";
    }
    return null;
}

export const requestPasswordChangeSchema = z
    .object({
        currentPassword: z.string().min(1, "Kata sandi saat ini wajib diisi."),
        newPassword: z.string().min(1, "Kata sandi baru wajib diisi."),
    })
    .strict();

export const confirmPasswordChangeSchema = z
    .object({
        otp: z.string().regex(/^\d{6}$/, "Kode verifikasi harus 6 digit angka."),
        newPassword: z.string().min(1, "Kata sandi baru wajib diisi."),
    })
    .strict();
