import {
    KycRequest,
    KycStatus,
    Prisma,
} from "@prisma/client";

export interface KycRepository {
    findByUserId(
        userId: string,
        tx?: Prisma.TransactionClient
    ): Promise<KycRequest | null>;

    findById(
        id: string,
        tx?: Prisma.TransactionClient
    ): Promise<KycRequest | null>;

    create(
        data: Prisma.KycRequestCreateInput,
        tx?: Prisma.TransactionClient
    ): Promise<KycRequest>;

    update(
        id: string,
        data: Prisma.KycRequestUpdateInput,
        tx?: Prisma.TransactionClient
    ): Promise<KycRequest>;

    review(
        id: string,
        data: {
            status: KycStatus;
            reviewNote?: string;
            reviewedAt: Date;
        },
        tx?: Prisma.TransactionClient
    ): Promise<KycRequest>;

    resetForReverification(
        kycId: string,
        reviewNote: string,
        reviewedAt: Date,
        tx?: Prisma.TransactionClient
    ): Promise<KycRequest>;

    markUserVerified?(
        userId: string,
        documentPath: string,
        selfiePath: string,
        tx?: Prisma.TransactionClient
    ): Promise<void>;
}