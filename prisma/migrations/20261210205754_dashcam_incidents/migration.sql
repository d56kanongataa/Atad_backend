-- CreateEnum
CREATE TYPE "IncidentKind" AS ENUM ('PASSENGER_DISPUTE', 'ACCIDENT', 'DAMAGE', 'OTHER');

-- AlterTable
ALTER TABLE "Vehicle" ADD COLUMN     "dashcamClockOffsetSec" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "dashcamFront" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "dashcamLoopDays" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "dashcamRear" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "Incident" (
    "id" TEXT NOT NULL,
    "tripId" TEXT,
    "vehicleId" TEXT NOT NULL,
    "kind" "IncidentKind" NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "reportedBy" TEXT NOT NULL,
    "reportedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clipFrom" TIMESTAMP(3),
    "clipTo" TIMESTAMP(3),
    "cameraFrom" TIMESTAMP(3),
    "cameraTo" TIMESTAMP(3),
    "cameras" TEXT[],
    "pullBefore" TIMESTAMP(3),

    CONSTRAINT "Incident_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Incident_vehicleId_idx" ON "Incident"("vehicleId");

-- AddForeignKey
ALTER TABLE "Incident" ADD CONSTRAINT "Incident_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
