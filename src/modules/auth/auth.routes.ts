import { Router } from "express";
import { loginRateLimiter, passwordChangeRateLimiter, refreshRateLimiter } from "../../shared/middleware/rateLimiter.middleware";
import { accountController } from "./controllers/account.controller";
import { validateRequest } from "../../shared/middleware/requestValidator.middleware";
import { authController } from "./controllers/auth.controller";
import { otpController } from "./controllers/otp.controller";
import { demoController } from "./controllers/demo.controller";
import { googleOAuthController } from "./controllers/google-oauth.controller";
import { loginSchema, logoutSchema, refreshTokenSchema, registerSchema, resendVerificationSchema, verifyEmailSchema } from "./validators/auth.validator";
import { authMiddleware } from "../../shared/middleware/auth.middleware";


const router = Router();

router.post(
  "/register",
  validateRequest(registerSchema),
  authController.register.bind(authController)
);

router.post(
    "/login",
    loginRateLimiter,
    validateRequest(loginSchema),
    authController.login.bind(authController)
);

router.post(
  "/refresh",
  refreshRateLimiter,
  validateRequest(refreshTokenSchema),
  authController.refresh.bind(authController)
);


router.post(
  "/verify-email",
  validateRequest(verifyEmailSchema, "body"),
  authController.verifyEmail.bind(authController)
);

router.post(
  "/verify-email-otp",
  authController.verifyEmailOtp.bind(authController)
);

router.post(
  "/resend-email-verification-otp",
  authController.resendEmailVerificationOtp.bind(authController)
);

/**
 * Verification links opened straight from an email arrive as a GET with the
 * token in the query string. The controller reads `validatedQuery` for GET and
 * `body` for POST, so both entry points share one handler.
 */
router.get(
  "/verify-email",
  validateRequest(verifyEmailSchema, "query"),
  authController.verifyEmail.bind(authController)
);

router.post(
  "/logout",
  validateRequest(logoutSchema),
  authController.logout.bind(authController)
);

router.post(
  "/otp/generate",
  authMiddleware,
  otpController.generate.bind(otpController)
);

router.post(
  "/otp/verify",
  authMiddleware,
  otpController.verify.bind(otpController)
);

router.get(
  "/me",
  authMiddleware,
  authController.me.bind(authController)
)

// Self-service account changes (authenticated).
router.patch(
  "/me",
  authMiddleware,
  accountController.updateProfile.bind(accountController)
);

router.post(
  "/password/change",
  authMiddleware,
  passwordChangeRateLimiter,
  accountController.requestPasswordChange.bind(accountController)
);

router.post(
  "/password/change/confirm",
  authMiddleware,
  passwordChangeRateLimiter,
  accountController.confirmPasswordChange.bind(accountController)
);

router.post(
  "/logout-all",
  authMiddleware,
  authController.logoutAll.bind(authController)
)

router.post(
  "/resend-verification",
  validateRequest(resendVerificationSchema),
  authController.resendVerificationEmail.bind(authController)
)

router.post(
  "/forgot-password",
  authController.forgotPassword.bind(authController)
);

router.post(
  "/verify-password-reset-otp",
  authController.verifyPasswordResetOtp.bind(authController)
);

router.post(
  "/reset-password",
  authController.resetPassword.bind(authController)
);

// Google OAuth endpoints
router.get(
  "/google",
  googleOAuthController.initiateOAuth.bind(googleOAuthController)
);

router.get(
  "/google/callback",
  googleOAuthController.handleCallback.bind(googleOAuthController)
);

// Demo mode endpoints
router.post(
  "/demo",
  demoController.createDemoAccount.bind(demoController)
);

router.post(
  "/demo/reset",
  authMiddleware,
  demoController.resetDemoAccount.bind(demoController)
);

export default router;