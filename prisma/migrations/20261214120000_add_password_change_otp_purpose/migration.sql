-- AlterEnum
-- Add PASSWORD_CHANGE: OTP for an authenticated user changing their own password.
-- Kept separate from PASSWORD_RESET so a code issued by one flow can never be
-- consumed by the other. Additive only - no existing row is touched.
ALTER TYPE "OtpPurpose" ADD VALUE IF NOT EXISTS 'PASSWORD_CHANGE';
