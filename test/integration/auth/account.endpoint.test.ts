import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";

import app from "../../helpers/app";
import { bearerToken, buildTestSession, TEST_SESSION_ID, TEST_USER_ID } from "../../helpers/auth";

vi.mock("../../../src/modules/auth/services/account.service", () => ({
    accountService: {
        updateProfile: vi.fn(),
        requestPasswordChange: vi.fn(),
        confirmPasswordChange: vi.fn(),
    },
}));

vi.mock("../../../src/modules/auth/repositories/auth.repository", () => ({
    authRepository: {
        findSessionById: vi.fn(),
    },
}));

import { accountService } from "../../../src/modules/auth/services/account.service";
import { authRepository } from "../../../src/modules/auth/repositories/auth.repository";
import { AppError } from "../../../src/shared/errors/AppError";

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(authRepository.findSessionById).mockResolvedValue(buildTestSession() as any);
});

describe("account endpoints", () => {
    it("require authentication", async () => {
        for (const [method, path] of [
            ["patch", "/api/v1/auth/me"],
            ["post", "/api/v1/auth/password/change"],
            ["post", "/api/v1/auth/password/change/confirm"],
        ] as const) {
            const res = await request(app)[method](path).send({});
            expect(res.status).toBe(401);
        }
        expect(accountService.updateProfile).not.toHaveBeenCalled();
    });

    it("PATCH /me returns the first validation message with its field", async () => {
        const res = await request(app)
            .patch("/api/v1/auth/me")
            .set("Authorization", bearerToken())
            .send({ firstName: "Rizq", phoneNumber: "12345" });

        expect(res.status).toBe(400);
        expect(res.body).toMatchObject({ code: "VALIDATION_ERROR", details: { field: "phoneNumber" } });
        expect(res.body.message).toMatch(/nomor seluler/i);
    });

    it("PATCH /me rejects unknown fields (email cannot be changed here)", async () => {
        const res = await request(app)
            .patch("/api/v1/auth/me")
            .set("Authorization", bearerToken())
            .send({ firstName: "Rizq", phoneNumber: "081234567890", email: "x@y.com" });

        expect(res.status).toBe(400);
        expect(accountService.updateProfile).not.toHaveBeenCalled();
    });

    it("PATCH /me passes normalised input to the service", async () => {
        vi.mocked(accountService.updateProfile).mockResolvedValue({ id: TEST_USER_ID } as any);

        const res = await request(app)
            .patch("/api/v1/auth/me")
            .set("Authorization", bearerToken())
            .send({ firstName: " Rizq ", lastName: "", phoneNumber: "+62 812 3456 7890" });

        expect(res.status).toBe(200);
        expect(accountService.updateProfile).toHaveBeenCalledWith(
            TEST_USER_ID,
            { firstName: "Rizq", lastName: "", phoneNumber: "081234567890" },
            expect.any(Object)
        );
    });

    it("confirm passes the caller's session so it is the one kept", async () => {
        vi.mocked(accountService.confirmPasswordChange).mockResolvedValue({ revokedSessions: 1 });

        const res = await request(app)
            .post("/api/v1/auth/password/change/confirm")
            .set("Authorization", bearerToken())
            .send({ otp: "123456", newPassword: "NewSecret2026" });

        expect(res.status).toBe(200);
        expect(res.body.data).toEqual({ revokedSessions: 1 });
        expect(accountService.confirmPasswordChange).toHaveBeenCalledWith(
            TEST_USER_ID,
            TEST_SESSION_ID,
            { otp: "123456", newPassword: "NewSecret2026" },
            expect.any(Object)
        );
    });

    it("confirm rejects a malformed code before reaching the service", async () => {
        const res = await request(app)
            .post("/api/v1/auth/password/change/confirm")
            .set("Authorization", bearerToken())
            .send({ otp: "12ab56", newPassword: "NewSecret2026" });

        expect(res.status).toBe(400);
        expect(res.body.details).toEqual({ field: "otp" });
        expect(accountService.confirmPasswordChange).not.toHaveBeenCalled();
    });

    it("error details reach the client (attempts remaining)", async () => {
        vi.mocked(accountService.confirmPasswordChange).mockRejectedValue(
            new AppError("Kode tidak cocok.", 400, "INVALID_OTP", { attemptsRemaining: 3 })
        );

        const res = await request(app)
            .post("/api/v1/auth/password/change/confirm")
            .set("Authorization", bearerToken())
            .send({ otp: "000000", newPassword: "NewSecret2026" });

        expect(res.status).toBe(400);
        expect(res.body).toMatchObject({ code: "INVALID_OTP", details: { attemptsRemaining: 3 } });
    });
});
