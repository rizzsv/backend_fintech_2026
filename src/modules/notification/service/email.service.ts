import { transporter } from "../providers/nodemailer.provider";

import { BusinessLogger } from "../../../shared/logger/business-logger";
import { emailCounter } from "../../../shared/metrics/metrics";
import { env } from "../../../shared/config/env";


export class EmailService {

    /**
     * `SMTP_FROM` is the canonical sender. It used to be read as `SMTP_EMAIL`,
     * a name that appeared in neither the schema nor any env file, so mail went
     * out with an undefined sender.
     */
    private readonly from = env.SMTP_FROM;

    async send(
        to: string,
        subject: string,
        html: string
    ) {

        /**
         * `ENABLE_EMAIL=false` turns email delivery off at the single point
         * every message passes through. Returning a skipped result instead of
         * sending keeps callers working; nothing is queued or transmitted.
         */
        if (!env.ENABLE_EMAIL) {

            emailCounter.inc({
                status: "skipped",
            });

            BusinessLogger.info(
                "Email skipped (ENABLE_EMAIL is false)",
                {
                    to,
                    subject,
                }
            );

            return { skipped: true as const };

        }

        try {

            const result =
                await transporter.sendMail({
                    from: this.from,
                    to,
                    subject,
                    html,
                });

            emailCounter.inc({
                status: "success",
            });

            BusinessLogger.info(
                "Email sent",
                {
                    to,
                    subject,
                    messageId: result.messageId,
                }
            );

            return result;

        } catch (error) {

            emailCounter.inc({
                status: "failed",
            });

            BusinessLogger.error(
                "Email failed",
                {
                    to,
                    subject,
                    error: error instanceof Error
                        ? error.message
                        : String(error),
                }
            );

            throw error;

        }

    }

}

export const emailService =
    new EmailService();