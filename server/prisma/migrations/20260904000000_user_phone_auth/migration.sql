-- AlterTable
ALTER TABLE "User" ALTER COLUMN "email" DROP NOT NULL;

-- AlterTable
ALTER TABLE "User" ADD COLUMN "phone" TEXT;
ALTER TABLE "User" ADD COLUMN "phoneVerifiedAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");

-- At least one identifier
ALTER TABLE "User" ADD CONSTRAINT "User_email_or_phone_required" CHECK ("email" IS NOT NULL OR "phone" IS NOT NULL);
