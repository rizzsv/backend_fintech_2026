import {
    KycRequest,
    KycStatus,
    NotificationChannel,
} from "@prisma/client";

import {
    KycRepository,
} from "../repositories/kyc.repository";



import {
    KycUploadValidator,
} from "../validators/kyc-upload.validator";

import {
    UploadKycDocumentsInput,
    KycDocumentResponse,
} from "../types/kyc.types";
import { KycStorage } from "../storage/kyc.storage";
import { PrismaKycRepository } from "../repositories/prisma-kyc.repository";
import { kycStorage } from "../storage/local-kyc.storage";
import { AppError } from "../../../shared/errors/AppError";
import { notificationService } from "../../notification/service/notification.service";
import { NotificationType } from "../../notification/types/notification.types";


export class KycService {

    constructor(
        private readonly kycRepository: KycRepository,

        private readonly kycStorage: KycStorage,

        private readonly kycUploadValidator:
            KycUploadValidator
    ) {}


    async uploadDocuments(
        input: UploadKycDocumentsInput
    ): Promise<KycDocumentResponse> {

        const {
            userId,
            document,
            selfie,
        } = input;

        if (!document) {
            throw new AppError(
                "KYC document is required",
                400,
                "VALIDATION_ERROR"
            );
        }

        /**
         * 1. Validate document
         */
        this.kycUploadValidator
            .validateDocument(
                document
            );


        /**
         * 2. Validate selfie
         */
        this.kycUploadValidator
            .validateSelfie(
                selfie
            );


        /**
         * 3. Check existing KYC request
         */
        const existing =
            await this.kycRepository
                .findByUserId(userId);


        if (existing) {
            if (
                existing.status ===
                KycStatus.PENDING
            ) {
                throw new AppError(
                    "KYC request is already pending",
                    409,
                    "KYC_ALREADY_PENDING"
                );
            }

            if (
                existing.status ===
                KycStatus.VERIFIED
            ) {
                throw new AppError(
                    "KYC has already been verified",
                    409,
                    "KYC_ALREADY_VERIFIED"
                );
            }
        }


        let documentPath: string | null = null;

        let selfiePath: string | null = null;


        try {

            /**
             * 4. Upload document
             */
            documentPath =
                await this.kycStorage
                    .uploadDocument(
                        document,
                        userId
                    );


            /**
             * 5. Upload selfie
             */
            selfiePath =
                await this.kycStorage
                    .uploadSelfie(
                        selfie,
                        userId
                    );


            /**
             * 6. Create KYC record (auto-verified immediately)
             */
            const reviewedAt = new Date();
            const kyc =
                            await this.kycRepository
                                .create({
                                    user: {
                                        connect: {
                                            id: userId,
                                        },
                                    },

                                    documentPath,

                                    selfiePath,

                                    status:
                                        KycStatus.VERIFIED,

                                    reviewNote:
                                        "Auto-verified upon upload",

                                    reviewedAt,
                                });

            await this.kycRepository.markUserVerified?.(
                userId,
                documentPath,
                selfiePath
            );

                        // Send KYC approved notification
                        notificationService.createNotification({
                            userId,
                            type: NotificationType.KYC_APPROVED,
                            channel: NotificationChannel.IN_APP,
                            title: "Verifikasi KYC selesai",
                            message: "Selamat! Verifikasi KYC Anda telah selesai secara otomatis.",
                            resource: "KYC",
                            entityId: kyc.id,
                        }).catch(() => {
                            // Fire and forget
                        });


                        /**
                         * 7. Response
                         */
                        return this.toResponse(
                            kyc
                        );

        } catch (error) {

            /**
             * Cleanup uploaded files
             *
             * If document was uploaded but
             * selfie/database operation failed,
             * remove the already uploaded file.
             */

            if (documentPath) {

                try {

                    await this.kycStorage
                        .delete(
                            documentPath
                        );

                } catch {
                    // Do not hide original error
                }
            }


            if (selfiePath) {

                try {

                    await this.kycStorage
                        .delete(
                            selfiePath
                        );

                } catch {
                    // Do not hide original error
                }
            }


            throw error;
        }
    }


    private toResponse(
        kyc: KycRequest
    ): KycDocumentResponse {

        return {
            id: kyc.id,

            userId: kyc.userId,

            documentPath:
                kyc.documentPath,

            selfiePath:
                kyc.selfiePath,

            status:
                kyc.status,

            reviewNote:
                kyc.reviewNote,

            reviewedAt:
                kyc.reviewedAt,

            createdAt:
                kyc.createdAt,

            updatedAt:
                kyc.updatedAt,
        };
    }
}

export const kycService = 
new KycService(
    new PrismaKycRepository(),
    kycStorage,
    new KycUploadValidator
)