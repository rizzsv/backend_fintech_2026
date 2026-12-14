import { prisma } from "../../../shared/config/database";

/**
 * Data access for self-service account changes (profile, password).
 * OTP rows themselves go through `otpRepository`; this repository owns the
 * user/session writes and the single transaction that commits a password
 * change.
 */
export class AccountRepository {
    /** The fields the account service needs - including the hash, never returned to clients. */
    async findUser(userId: string) {
        return prisma.user.findFirst({
            where: { id: userId, deletedAt: null },
            select: {
                id: true,
                email: true,
                passwordHash: true,
                firstName: true,
                lastName: true,
                phoneNumber: true,
                isActive: true,
                isDemo: true,
            },
        });
    }

    async findUserIdByPhoneNumber(phoneNumber: string) {
        return prisma.user.findFirst({
            where: { phoneNumber },
            select: { id: true },
        });
    }

    async updateProfile(
        userId: string,
        data: { firstName: string; lastName: string | null; phoneNumber: string }
    ) {
        return prisma.user.update({
            where: { id: userId },
            data,
            select: { id: true },
        });
    }

    /**
     * Commits a verified password change atomically:
     *  1. consume the OTP - guarded on `usedAt: null`, so two concurrent
     *     confirms with the same code cannot both succeed;
     *  2. store the new hash;
     *  3. revoke every other active session. The session that made the change
     *     stays signed in; `authMiddleware` checks `isActive` on each request,
     *     so revoked sessions lose access immediately, not at token expiry.
     *
     * Returns `null` when the OTP had already been consumed.
     */
    async commitPasswordChange(input: {
        userId: string;
        otpId: string;
        passwordHash: string;
        keepSessionId: string;
    }): Promise<{ revokedSessions: number } | null> {
        return prisma.$transaction(async (tx) => {
            const consumed = await tx.otpCode.updateMany({
                where: { id: input.otpId, userId: input.userId, usedAt: null },
                data: { usedAt: new Date() },
            });

            if (consumed.count !== 1) return null;

            await tx.user.update({
                where: { id: input.userId },
                data: { passwordHash: input.passwordHash },
            });

            const revoked = await tx.session.updateMany({
                where: {
                    userId: input.userId,
                    isActive: true,
                    id: { not: input.keepSessionId },
                },
                data: { isActive: false },
            });

            return { revokedSessions: revoked.count };
        });
    }
}

export const accountRepository = new AccountRepository();
