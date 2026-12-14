import { NextFunction, Request, Response } from "express";
import { z } from "zod";

import { AppError } from "../../../shared/errors/AppError";
import { AuthError } from "../../../shared/errors/AuthError";
import { ResponseUtils } from "../../../shared/utils/response.utils";
import { accountService, RequestMeta } from "../services/account.service";
import {
    confirmPasswordChangeSchema,
    requestPasswordChangeSchema,
    updateProfileSchema,
} from "../validators/account.validator";

/**
 * Parses with the account schemas and surfaces the FIRST issue as a readable
 * message plus the offending field, so forms can mark the right input. (The
 * shared `validateRequest` only says "Invalid request data".)
 */
function parse<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
    const result = schema.safeParse(body);
    if (!result.success) {
        const issue = result.error.issues[0];
        const field = typeof issue?.path?.[0] === "string" ? issue.path[0] : undefined;
        throw new AppError(issue?.message ?? "Data tidak valid.", 400, "VALIDATION_ERROR", field ? { field } : undefined);
    }
    return result.data;
}

function meta(req: Request): RequestMeta {
    return {
        ip: req.ip ?? null,
        userAgent: req.get("user-agent") ?? null,
        requestId: req.requestId,
    };
}

function currentUser(req: Request) {
    if (!req.user) throw new AuthError("Unauthorized", "UNAUTHORIZED", 401);
    return req.user;
}

export class AccountController {
    async updateProfile(req: Request, res: Response, next: NextFunction) {
        try {
            const { id } = currentUser(req);
            const input = parse(updateProfileSchema, req.body);
            const profile = await accountService.updateProfile(id, input, meta(req));
            return ResponseUtils.success(res, profile, "Profil diperbarui");
        } catch (error) {
            next(error);
        }
    }

    async requestPasswordChange(req: Request, res: Response, next: NextFunction) {
        try {
            const { id } = currentUser(req);
            const input = parse(requestPasswordChangeSchema, req.body);
            const result = await accountService.requestPasswordChange(id, input, meta(req));
            return ResponseUtils.success(res, result, "Kode verifikasi dikirim");
        } catch (error) {
            next(error);
        }
    }

    async confirmPasswordChange(req: Request, res: Response, next: NextFunction) {
        try {
            const { id, sessionId } = currentUser(req);
            const input = parse(confirmPasswordChangeSchema, req.body);
            const result = await accountService.confirmPasswordChange(id, sessionId, input, meta(req));
            return ResponseUtils.success(res, result, "Kata sandi diganti");
        } catch (error) {
            next(error);
        }
    }
}

export const accountController = new AccountController();
