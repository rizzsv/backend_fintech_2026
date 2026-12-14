export class AppError extends Error {
    constructor(
        public message: string,
        public statusCode: number,
        public code?: string,
        /**
         * Optional machine-readable context for the client (e.g. remaining OTP
         * attempts, seconds until a resend is allowed, the field that failed).
         * Never put secrets or PII here - it is returned verbatim.
         */
        public details?: Record<string, unknown>,
    ) {
        super(message);

        Error.captureStackTrace(this, this.constructor);
    }
}
