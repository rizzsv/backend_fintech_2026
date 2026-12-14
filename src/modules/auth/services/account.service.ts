import crypto from "crypto";
import { NotificationChannel, OtpPurpose, Prisma } from "@prisma/client";

import { env } from "../../../shared/config/env";
import { AppError } from "../../../shared/errors/AppError";
import { NotFoundError } from "../../../shared/errors/NotFoundError";
import { BusinessLogger } from "../../../shared/logger/business-logger";
import { comparePassword, hashPassword } from "../../../shared/utils/password.utils";
import { describeUserAgent, maskIp } from "../../../shared/helper/request-context.helper";
import { auditService } from "../../audit/services/audit.services";
import { AuditAction, AuditResource, AuditStatus } from "../../audit/constant/audit.constan";
import { notificationService } from "../../notification/service/notification.service";
import { NotificationType } from "../../notification/types/notification.types";
import { maskEmail } from "../../notification/templates/security-email.layout";
import { accountRepository } from "../repositories/account.repository";
import { otpRepository } from "../repositories/otp.repository";
import { authService } from "./auth.service";
import { passwordPolicyViolation, UpdateProfileInput } from "../validators/account.validator";

export interface RequestMeta {
    ip?: string | null;
    userAgent?: string | null;
    requestId?: string;
}

const PURPOSE = OtpPurpose.PASSWORD_CHANGE;
const OTP_TTL_MINUTES = 10;
const RESEND_COOLDOWN_SECONDS = 60;
/** Mirrors the `attempts < 5` filter in `otpRepository.findActive`. */
const MAX_ATTEMPTS = 5;

/**
 * Self-service account changes.
 *
 * Password change is a two-step, authenticated flow:
 *  1. `requestPasswordChange` - proves knowledge of the current password,
 *     checks the new one against the policy, then emails a 6-digit code;
 *  2. `confirmPasswordChange` - proves control of the inbox with that code and
 *     commits the change, signing out every other device.
 * The new password is re-validated at step 2 because the client sends it again
 * (it is never stored server-side between the steps).
 */
export class AccountService {
    /**
     * Keyed with the server secret and bound to user + purpose, so a leaked
     * `otp_codes` table cannot be brute-forced offline (a plain hash of six
     * digits can), and a code can never verify for another user or flow.
     */
    private hashOtp(userId: string, otp: string) {
        return crypto
            .createHmac("sha256", env.JWT_SECRET)
            .update(`${PURPOSE}:${userId}:${otp}`)
            .digest("hex");
    }

    private generateOtp() {
        return crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
    }

    private context(meta: RequestMeta) {
        return {
            at: new Date(),
            device: describeUserAgent(meta.userAgent),
            ip: maskIp(meta.ip),
        };
    }

    private async loadUser(userId: string) {
        const user = await accountRepository.findUser(userId);
        if (!user || !user.isActive) throw new NotFoundError("User not found");
        return user;
    }

    private assertNotDemo(user: { isDemo: boolean }) {
        if (user.isDemo) {
            throw new AppError(
                "Akun demo tidak dapat mengganti kata sandi karena tidak memiliki email yang dapat menerima kode.",
                403,
                "DEMO_ACCOUNT"
            );
        }
    }

    private async assertNewPassword(user: { email: string; passwordHash: string }, newPassword: string) {
        const violation = passwordPolicyViolation(newPassword, user.email);
        if (violation) {
            throw new AppError(violation, 400, "WEAK_PASSWORD", { field: "newPassword" });
        }
        if (await comparePassword(newPassword, user.passwordHash)) {
            throw new AppError(
                "Kata sandi baru harus berbeda dari kata sandi saat ini.",
                400,
                "PASSWORD_REUSED",
                { field: "newPassword" }
            );
        }
    }

    private audit(
        userId: string,
        action: string,
        meta: RequestMeta,
        status: string = AuditStatus.SUCCESS,
        metadata?: Prisma.InputJsonValue
    ) {
        // Audit must never break the user's action.
        return auditService
            .log({
                userId,
                action,
                resource: AuditResource.AUTH,
                entityId: userId,
                status,
                requestId: meta.requestId,
                ipAddress: meta.ip ?? undefined,
                userAgent: meta.userAgent ?? undefined,
                metadata,
            })
            .catch((error: unknown) =>
                BusinessLogger.error("account audit log failed", {
                    action,
                    error: error instanceof Error ? error.message : String(error),
                })
            );
    }

    async updateProfile(userId: string, input: UpdateProfileInput, meta: RequestMeta) {
        const user = await this.loadUser(userId);

        const next = {
            firstName: input.firstName,
            lastName: input.lastName ? input.lastName : null,
            phoneNumber: input.phoneNumber,
        };

        const changed = (Object.keys(next) as Array<keyof typeof next>).filter(
            (key) => (user[key] ?? null) !== next[key]
        );

        if (changed.length === 0) return authService.me(userId);

        if (changed.includes("phoneNumber")) {
            const owner = await accountRepository.findUserIdByPhoneNumber(next.phoneNumber);
            if (owner && owner.id !== userId) {
                throw new AppError("Nomor telepon ini sudah dipakai akun lain.", 409, "PHONE_IN_USE", {
                    field: "phoneNumber",
                });
            }
        }

        try {
            await accountRepository.updateProfile(userId, next);
        } catch (error) {
            // Race with another account claiming the same number.
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
                throw new AppError("Nomor telepon ini sudah dipakai akun lain.", 409, "PHONE_IN_USE", {
                    field: "phoneNumber",
                });
            }
            throw error;
        }

        // Field names only - the values are personal data.
        await this.audit(userId, AuditAction.PROFILE_UPDATED, meta, AuditStatus.SUCCESS, { fields: changed });

        return authService.me(userId);
    }

    async requestPasswordChange(
        userId: string,
        input: { currentPassword: string; newPassword: string },
        meta: RequestMeta
    ) {
        const user = await this.loadUser(userId);
        this.assertNotDemo(user);

        if (!(await comparePassword(input.currentPassword, user.passwordHash))) {
            await this.audit(userId, AuditAction.PASSWORD_CHANGE_REQUESTED, meta, AuditStatus.FAILED, {
                reason: "INVALID_CURRENT_PASSWORD",
            });
            throw new AppError("Kata sandi saat ini salah.", 400, "INVALID_CURRENT_PASSWORD", {
                field: "currentPassword",
            });
        }

        await this.assertNewPassword(user, input.newPassword);

        const active = await otpRepository.findActive(userId, PURPOSE);
        if (active) {
            const elapsed = (Date.now() - active.createdAt.getTime()) / 1000;
            if (elapsed < RESEND_COOLDOWN_SECONDS) {
                const retryAfterSeconds = Math.ceil(RESEND_COOLDOWN_SECONDS - elapsed);
                throw new AppError(
                    `Tunggu ${retryAfterSeconds} detik sebelum meminta kode baru.`,
                    429,
                    "OTP_COOLDOWN",
                    { retryAfterSeconds }
                );
            }
        }

        // Only the newest code is ever valid.
        await otpRepository.invalidateActive(userId, PURPOSE);

        const otp = this.generateOtp();
        const createdAt = new Date();
        const expiresAt = new Date(createdAt.getTime() + OTP_TTL_MINUTES * 60 * 1000);

        const record = await otpRepository.create({
            user: { connect: { id: userId } },
            otpHash: this.hashOtp(userId, otp),
            purpose: PURPOSE,
            expiresAt,
        });

        try {
            await notificationService.sendPasswordChangeOtp({
                email: user.email,
                otp,
                expiresAt,
                expiresInMinutes: OTP_TTL_MINUTES,
                context: this.context(meta),
            });
        } catch (error) {
            // A code nobody received must not stay redeemable.
            try {
                await otpRepository.markUsed(record.id);
            } catch {
                // The original delivery error is the one worth reporting.
            }
            BusinessLogger.error("password change OTP email failed", {
                userId,
                error: error instanceof Error ? error.message : String(error),
            });
            throw new AppError(
                "Kode verifikasi gagal dikirim. Coba lagi dalam beberapa saat.",
                502,
                "OTP_DELIVERY_FAILED"
            );
        }

        await this.audit(userId, AuditAction.PASSWORD_CHANGE_REQUESTED, meta);

        return {
            sentTo: maskEmail(user.email),
            expiresAt: expiresAt.toISOString(),
            resendAvailableAt: new Date(createdAt.getTime() + RESEND_COOLDOWN_SECONDS * 1000).toISOString(),
            codeLength: 6,
        };
    }

    async confirmPasswordChange(
        userId: string,
        sessionId: string,
        input: { otp: string; newPassword: string },
        meta: RequestMeta
    ) {
        const user = await this.loadUser(userId);
        this.assertNotDemo(user);
        await this.assertNewPassword(user, input.newPassword);

        const record = await otpRepository.findActive(userId, PURPOSE);
        if (!record) {
            throw new AppError(
                "Kode sudah kedaluwarsa atau sudah dipakai. Minta kode baru.",
                400,
                "OTP_EXPIRED"
            );
        }

        const supplied = Buffer.from(this.hashOtp(userId, input.otp), "hex");
        const stored = Buffer.from(record.otpHash, "hex");
        const valid = supplied.length === stored.length && crypto.timingSafeEqual(supplied, stored);

        if (!valid) {
            const updated = await otpRepository.incrementAttempts(record.id);
            const attemptsRemaining = Math.max(0, MAX_ATTEMPTS - updated.attempts);

            await this.audit(userId, AuditAction.PASSWORD_CHANGED, meta, AuditStatus.FAILED, {
                reason: "INVALID_OTP",
                attemptsRemaining,
            });

            if (attemptsRemaining === 0) {
                throw new AppError(
                    "Terlalu banyak percobaan. Kode ini sudah tidak berlaku — minta kode baru.",
                    400,
                    "OTP_LOCKED",
                    { attemptsRemaining: 0 }
                );
            }

            throw new AppError("Kode tidak cocok.", 400, "INVALID_OTP", { attemptsRemaining });
        }

        const passwordHash = await hashPassword(input.newPassword);

        const committed = await accountRepository.commitPasswordChange({
            userId,
            otpId: record.id,
            passwordHash,
            keepSessionId: sessionId,
        });

        if (!committed) {
            throw new AppError(
                "Kode sudah kedaluwarsa atau sudah dipakai. Minta kode baru.",
                400,
                "OTP_EXPIRED"
            );
        }

        await this.audit(userId, AuditAction.PASSWORD_CHANGED, meta, AuditStatus.SUCCESS, {
            revokedSessions: committed.revokedSessions,
        });

        const context = this.context(meta);
        const recoveryUrl = env.FRONTEND_URL ? new URL("/forgot-password", env.FRONTEND_URL).toString() : null;

        // The change is committed; alerts are best-effort and must not turn a
        // successful change into an error response.
        await Promise.allSettled([
            notificationService.sendPasswordChangedAlert({
                email: user.email,
                revokedSessions: committed.revokedSessions,
                context,
                recoveryUrl,
            }),
            notificationService.createNotification({
                userId,
                type: NotificationType.PASSWORD_CHANGED,
                channel: NotificationChannel.IN_APP,
                title: "Kata sandi diganti",
                message:
                    committed.revokedSessions > 0
                        ? `Kata sandi Anda diganti. ${committed.revokedSessions} perangkat lain telah dikeluarkan.`
                        : "Kata sandi Anda diganti.",
                resource: "AUTH",
                entityId: userId,
            }),
        ]).then((results) =>
            results.forEach((result) => {
                if (result.status === "rejected") {
                    BusinessLogger.error("password changed alert failed", {
                        userId,
                        error: result.reason instanceof Error ? result.reason.message : String(result.reason),
                    });
                }
            })
        );

        return { revokedSessions: committed.revokedSessions };
    }
}

export const accountService = new AccountService();
