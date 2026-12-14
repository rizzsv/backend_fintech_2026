import { beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "crypto";
import { OtpPurpose } from "@prisma/client";

vi.mock("../../../src/modules/auth/repositories/account.repository", () => ({
    accountRepository: {
        findUser: vi.fn(),
        findUserIdByPhoneNumber: vi.fn(),
        updateProfile: vi.fn(),
        commitPasswordChange: vi.fn(),
    },
}));

vi.mock("../../../src/modules/auth/repositories/otp.repository", () => ({
    otpRepository: {
        findActive: vi.fn(),
        invalidateActive: vi.fn(),
        create: vi.fn(),
        incrementAttempts: vi.fn(),
        markUsed: vi.fn(),
    },
}));

vi.mock("../../../src/modules/notification/service/notification.service", () => ({
    notificationService: {
        sendPasswordChangeOtp: vi.fn(),
        sendPasswordChangedAlert: vi.fn(),
        createNotification: vi.fn(),
    },
}));

vi.mock("../../../src/modules/audit/services/audit.services", () => ({
    auditService: { log: vi.fn().mockResolvedValue(undefined) },
}));

vi.mock("../../../src/modules/auth/services/auth.service", () => ({
    authService: { me: vi.fn().mockResolvedValue({ id: "user-1" }) },
}));

vi.mock("../../../src/shared/utils/password.utils", () => ({
    // "hash:<password>" keeps the tests fast and readable.
    hashPassword: vi.fn(async (p: string) => `hash:${p}`),
    comparePassword: vi.fn(async (p: string, h: string) => h === `hash:${p}`),
}));

import { accountService } from "../../../src/modules/auth/services/account.service";
import { accountRepository } from "../../../src/modules/auth/repositories/account.repository";
import { otpRepository } from "../../../src/modules/auth/repositories/otp.repository";
import { notificationService } from "../../../src/modules/notification/service/notification.service";
import {
    normalizePhoneNumber,
    passwordPolicyViolation,
    updateProfileSchema,
} from "../../../src/modules/auth/validators/account.validator";

const USER = {
    id: "user-1",
    email: "rizq.valeant@example.com",
    passwordHash: "hash:OldPassword1",
    firstName: "Rizq",
    lastName: "Valeant",
    phoneNumber: "081234567890",
    isActive: true,
    isDemo: false,
};

const META = { ip: "203.0.113.42", userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36" };
const STRONG = "NewSecret2026";

const hmac = (otp: string) =>
    crypto.createHmac("sha256", process.env.JWT_SECRET!).update(`${OtpPurpose.PASSWORD_CHANGE}:user-1:${otp}`).digest("hex");

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(accountRepository.findUser).mockResolvedValue({ ...USER } as any);
    vi.mocked(otpRepository.findActive).mockResolvedValue(null);
    vi.mocked(otpRepository.create).mockResolvedValue({ id: "otp-1" } as any);
    vi.mocked(notificationService.sendPasswordChangeOtp).mockResolvedValue({} as any);
});

describe("password policy", () => {
    it("enforces length, letters+digits, bcrypt byte limit and email name", () => {
        expect(passwordPolicyViolation("short1", USER.email)).toMatch(/minimal 10/);
        expect(passwordPolicyViolation("onlyletterslong", USER.email)).toMatch(/huruf dan angka/);
        expect(passwordPolicyViolation("1234567890123", USER.email)).toMatch(/huruf dan angka/);
        expect(passwordPolicyViolation(`a1${"x".repeat(80)}`, USER.email)).toMatch(/72 byte/);
        expect(passwordPolicyViolation("Rizq.Valeant99", USER.email)).toMatch(/nama email/);
        expect(passwordPolicyViolation(STRONG, USER.email)).toBeNull();
    });
});

describe("profile validation", () => {
    it("normalises Indonesian phone formats to 08…", () => {
        expect(normalizePhoneNumber("+62 812-3456-7890")).toBe("081234567890");
        expect(normalizePhoneNumber("6281234567890")).toBe("081234567890");
        expect(normalizePhoneNumber("0812 3456 7890")).toBe("081234567890");
    });

    it("rejects non-mobile numbers and bad names, accepts real ones", () => {
        expect(updateProfileSchema.safeParse({ firstName: "Rizq", phoneNumber: "021555123" }).success).toBe(false);
        expect(updateProfileSchema.safeParse({ firstName: "R1zq", phoneNumber: "081234567890" }).success).toBe(false);
        const ok = updateProfileSchema.safeParse({ firstName: " Siti ", lastName: "Nur'aini", phoneNumber: "+6281234567890" });
        expect(ok.success && ok.data).toEqual({ firstName: "Siti", lastName: "Nur'aini", phoneNumber: "081234567890" });
    });
});

describe("updateProfile", () => {
    it("rejects a phone number owned by another account", async () => {
        vi.mocked(accountRepository.findUserIdByPhoneNumber).mockResolvedValue({ id: "someone-else" });
        await expect(
            accountService.updateProfile("user-1", { firstName: "Rizq", lastName: "Valeant", phoneNumber: "089999999999" }, META)
        ).rejects.toMatchObject({ statusCode: 409, code: "PHONE_IN_USE", details: { field: "phoneNumber" } });
        expect(accountRepository.updateProfile).not.toHaveBeenCalled();
    });

    it("writes only when something changed, and clears an empty last name", async () => {
        await accountService.updateProfile("user-1", { firstName: "Rizq", lastName: "Valeant", phoneNumber: USER.phoneNumber }, META);
        expect(accountRepository.updateProfile).not.toHaveBeenCalled();

        await accountService.updateProfile("user-1", { firstName: "Rizqi", lastName: "", phoneNumber: USER.phoneNumber }, META);
        expect(accountRepository.updateProfile).toHaveBeenCalledWith("user-1", {
            firstName: "Rizqi",
            lastName: null,
            phoneNumber: USER.phoneNumber,
        });
    });
});

describe("requestPasswordChange", () => {
    const request = (overrides: Partial<{ currentPassword: string; newPassword: string }> = {}) =>
        accountService.requestPasswordChange("user-1", { currentPassword: "OldPassword1", newPassword: STRONG, ...overrides }, META);

    it("refuses a wrong current password without issuing a code", async () => {
        await expect(request({ currentPassword: "nope" })).rejects.toMatchObject({
            code: "INVALID_CURRENT_PASSWORD",
            details: { field: "currentPassword" },
        });
        expect(otpRepository.create).not.toHaveBeenCalled();
        expect(notificationService.sendPasswordChangeOtp).not.toHaveBeenCalled();
    });

    it("refuses reusing the current password", async () => {
        await expect(request({ newPassword: "OldPassword1" })).rejects.toMatchObject({ code: "PASSWORD_REUSED" });
    });

    it("refuses demo accounts", async () => {
        vi.mocked(accountRepository.findUser).mockResolvedValue({ ...USER, isDemo: true } as any);
        await expect(request()).rejects.toMatchObject({ statusCode: 403, code: "DEMO_ACCOUNT" });
    });

    it("enforces the resend cooldown", async () => {
        vi.mocked(otpRepository.findActive).mockResolvedValue({ createdAt: new Date(Date.now() - 20_000) } as any);
        await expect(request()).rejects.toMatchObject({ statusCode: 429, code: "OTP_COOLDOWN" });
        const error = await request().catch((e) => e);
        expect(error.details.retryAfterSeconds).toBeGreaterThan(30);
        expect(error.details.retryAfterSeconds).toBeLessThanOrEqual(40);
    });

    it("stores only an HMAC of the code and emails the plain code with context", async () => {
        const result = await request();

        const created = vi.mocked(otpRepository.create).mock.calls[0][0] as any;
        const sent = vi.mocked(notificationService.sendPasswordChangeOtp).mock.calls[0][0];

        expect(sent.otp).toMatch(/^\d{6}$/);
        expect(created.otpHash).toBe(hmac(sent.otp));
        expect(created.otpHash).not.toContain(sent.otp);
        expect(created.purpose).toBe(OtpPurpose.PASSWORD_CHANGE);
        expect(otpRepository.invalidateActive).toHaveBeenCalledWith("user-1", OtpPurpose.PASSWORD_CHANGE);
        expect(sent.context).toMatchObject({ device: "Chrome di Windows", ip: "203.0.113.•" });
        expect(result.sentTo).toBe("ri••••••••••@example.com");
    });

    it("withdraws the code when the email cannot be sent", async () => {
        vi.mocked(notificationService.sendPasswordChangeOtp).mockRejectedValue(new Error("smtp down"));
        await expect(request()).rejects.toMatchObject({ statusCode: 502, code: "OTP_DELIVERY_FAILED" });
        expect(otpRepository.markUsed).toHaveBeenCalledWith("otp-1");
    });
});

describe("confirmPasswordChange", () => {
    const confirm = (otp: string, newPassword = STRONG) =>
        accountService.confirmPasswordChange("user-1", "session-keep", { otp, newPassword }, META);

    it("reports remaining attempts on a wrong code and locks at the fifth", async () => {
        vi.mocked(otpRepository.findActive).mockResolvedValue({ id: "otp-1", otpHash: hmac("123456"), attempts: 0 } as any);

        vi.mocked(otpRepository.incrementAttempts).mockResolvedValueOnce({ attempts: 1 } as any);
        await expect(confirm("000000")).rejects.toMatchObject({ code: "INVALID_OTP", details: { attemptsRemaining: 4 } });

        vi.mocked(otpRepository.incrementAttempts).mockResolvedValueOnce({ attempts: 5 } as any);
        await expect(confirm("000000")).rejects.toMatchObject({ code: "OTP_LOCKED", details: { attemptsRemaining: 0 } });

        expect(accountRepository.commitPasswordChange).not.toHaveBeenCalled();
    });

    it("rejects when no active code exists", async () => {
        await expect(confirm("123456")).rejects.toMatchObject({ code: "OTP_EXPIRED" });
    });

    it("commits with the right code, keeps the current session and alerts the owner", async () => {
        vi.mocked(otpRepository.findActive).mockResolvedValue({ id: "otp-1", otpHash: hmac("123456"), attempts: 0 } as any);
        vi.mocked(accountRepository.commitPasswordChange).mockResolvedValue({ revokedSessions: 2 });

        const result = await confirm("123456");

        expect(result).toEqual({ revokedSessions: 2 });
        expect(accountRepository.commitPasswordChange).toHaveBeenCalledWith({
            userId: "user-1",
            otpId: "otp-1",
            passwordHash: `hash:${STRONG}`,
            keepSessionId: "session-keep",
        });
        expect(notificationService.sendPasswordChangedAlert).toHaveBeenCalledWith(
            expect.objectContaining({ email: USER.email, revokedSessions: 2 })
        );
    });

    it("still succeeds if the alert email fails after the commit", async () => {
        vi.mocked(otpRepository.findActive).mockResolvedValue({ id: "otp-1", otpHash: hmac("123456"), attempts: 0 } as any);
        vi.mocked(accountRepository.commitPasswordChange).mockResolvedValue({ revokedSessions: 0 });
        vi.mocked(notificationService.sendPasswordChangedAlert).mockRejectedValue(new Error("smtp down"));

        await expect(confirm("123456")).resolves.toEqual({ revokedSessions: 0 });
    });

    it("treats a code consumed concurrently as expired", async () => {
        vi.mocked(otpRepository.findActive).mockResolvedValue({ id: "otp-1", otpHash: hmac("123456"), attempts: 0 } as any);
        vi.mocked(accountRepository.commitPasswordChange).mockResolvedValue(null);
        await expect(confirm("123456")).rejects.toMatchObject({ code: "OTP_EXPIRED" });
    });
});
