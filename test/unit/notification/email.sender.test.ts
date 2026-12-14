import { beforeEach, describe, expect, it, vi } from "vitest";

const sendMail = vi.fn();
const mockEnv = { SMTP_FROM: "no-reply@example.com", ENABLE_EMAIL: true };

vi.mock("../../../src/modules/notification/providers/nodemailer.provider", () => ({
    transporter: { sendMail: (...args: unknown[]) => sendMail(...args) },
}));

vi.mock("../../../src/shared/config/env", () => ({ env: mockEnv }));

const { EmailService } = await import("../../../src/modules/notification/service/email.service");

describe("EmailService sender", () => {
    beforeEach(() => {
        sendMail.mockReset();
        sendMail.mockResolvedValue({ messageId: "msg-1" });
        mockEnv.ENABLE_EMAIL = true;
        mockEnv.SMTP_FROM = "no-reply@example.com";
    });

    it("sends from SMTP_FROM, the canonical sender variable", async () => {
        const service = new EmailService();

        await service.send("user@example.com", "Subject", "<p>hi</p>");

        expect(sendMail).toHaveBeenCalledTimes(1);
        expect(sendMail.mock.calls[0][0]).toMatchObject({
            from: "no-reply@example.com",
            to: "user@example.com",
            subject: "Subject",
        });
    });

    it("never reads a SMTP_EMAIL variable", async () => {
        // The old code used process.env.SMTP_EMAIL, which was absent from both
        // the schema and every env file, so the sender arrived undefined.
        process.env.SMTP_EMAIL = "legacy@example.com";

        await new EmailService().send("user@example.com", "S", "<p>x</p>");

        expect(sendMail.mock.calls[0][0].from).toBe("no-reply@example.com");

        delete process.env.SMTP_EMAIL;
    });
});

describe("EmailService when ENABLE_EMAIL is false", () => {
    beforeEach(() => {
        sendMail.mockReset();
        sendMail.mockResolvedValue({ messageId: "msg-1" });
        mockEnv.ENABLE_EMAIL = false;
    });

    it("transmits nothing", async () => {
        await new EmailService().send("user@example.com", "Subject", "<p>hi</p>");

        expect(sendMail).not.toHaveBeenCalled();
    });

    it("reports the skip instead of throwing, so callers keep working", async () => {
        const result = await new EmailService().send("user@example.com", "Subject", "<p>hi</p>");

        expect(result).toEqual({ skipped: true });
    });
});
