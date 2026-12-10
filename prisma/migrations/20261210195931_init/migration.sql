-- CreateEnum
CREATE TYPE "Mode" AS ENUM ('MODE_PUV', 'MODE_RIDE_HAILING', 'MODE_DELIVERY');

-- CreateEnum
CREATE TYPE "KycStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "TripStatus" AS ENUM ('REQUESTED', 'ASSIGNED', 'STARTED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MenuStatus" AS ENUM ('draft', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "RestaurantMenuStatus" AS ENUM ('none', 'preparing', 'approved');

-- CreateEnum
CREATE TYPE "FulfillmentChannel" AS ENUM ('internal', 'grab', 'lalamove', 'atad');

-- CreateTable
CREATE TABLE "Cooperative" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "enabledModes" "Mode"[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Cooperative_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Driver" (
    "id" TEXT NOT NULL,
    "cooperativeId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "mobile" TEXT NOT NULL,
    "licenseNumber" TEXT NOT NULL,
    "kycStatus" "KycStatus" NOT NULL DEFAULT 'PENDING',
    "franchiseNumber" TEXT NOT NULL,
    "provisionalAuthorityNumber" TEXT NOT NULL,
    "provisionalAuthorityExpiry" DATE NOT NULL,
    "ltfrbReferenceId" TEXT,
    "kycCheckedAt" TIMESTAMP(3),
    "kycRejectionReason" TEXT,
    "isLive" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Driver_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vehicle" (
    "id" TEXT NOT NULL,
    "cooperativeId" TEXT NOT NULL,
    "plateNumber" TEXT NOT NULL,
    "driverId" TEXT,
    "mode" "Mode" NOT NULL DEFAULT 'MODE_PUV',
    "occupancy" INTEGER NOT NULL DEFAULT 0,
    "capacity" INTEGER NOT NULL,
    "onPuvRoute" BOOLEAN NOT NULL DEFAULT false,
    "puvRouteId" TEXT,
    "activeTripId" TEXT,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,

    CONSTRAINT "Vehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Trip" (
    "id" TEXT NOT NULL,
    "mode" "Mode" NOT NULL,
    "status" "TripStatus" NOT NULL DEFAULT 'REQUESTED',
    "vehicleId" TEXT,
    "sourcePlatform" TEXT NOT NULL,
    "pickupLat" DOUBLE PRECISION NOT NULL,
    "pickupLng" DOUBLE PRECISION NOT NULL,
    "dropoffLat" DOUBLE PRECISION NOT NULL,
    "dropoffLng" DOUBLE PRECISION NOT NULL,
    "distanceKm" DOUBLE PRECISION NOT NULL,
    "durationMin" DOUBLE PRECISION NOT NULL,
    "fareCentavos" INTEGER NOT NULL,
    "cargoWeightKg" DOUBLE PRECISION,
    "cargoDesc" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "Trip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Restaurant" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "aliases" TEXT[],
    "menuStatus" "RestaurantMenuStatus" NOT NULL DEFAULT 'none',
    "fulfillmentChannel" "FulfillmentChannel" NOT NULL DEFAULT 'internal',

    CONSTRAINT "Restaurant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MenuItem" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "aliases" TEXT[],
    "available" BOOLEAN NOT NULL DEFAULT true,
    "approvedFrom" TEXT,

    CONSTRAINT "MenuItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Price" (
    "menuItemId" TEXT NOT NULL,
    "centavos" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'PHP',
    "verifiedBy" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Price_pkey" PRIMARY KEY ("menuItemId")
);

-- CreateTable
CREATE TABLE "CalorieInfo" (
    "menuItemId" TEXT NOT NULL,
    "kcal" INTEGER NOT NULL,
    "source" TEXT NOT NULL,

    CONSTRAINT "CalorieInfo_pkey" PRIMARY KEY ("menuItemId")
);

-- CreateTable
CREATE TABLE "Allergen" (
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,

    CONSTRAINT "Allergen_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "MenuItemAllergen" (
    "menuItemId" TEXT NOT NULL,
    "allergenCode" TEXT NOT NULL,

    CONSTRAINT "MenuItemAllergen_pkey" PRIMARY KEY ("menuItemId","allergenCode")
);

-- CreateTable
CREATE TABLE "Modifier" (
    "id" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "aliases" TEXT[],
    "priceDelta" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Modifier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MenuDraft" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "status" "MenuStatus" NOT NULL DEFAULT 'draft',
    "sourceKind" TEXT NOT NULL,
    "sourceRef" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "overallConfidence" DOUBLE PRECISION NOT NULL,
    "requiresHumanReview" BOOLEAN NOT NULL,
    "reviewReasons" TEXT[],
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MenuDraft_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MenuPreparationTask" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT,
    "restaurantName" TEXT,
    "reason" TEXT NOT NULL,
    "requestedItems" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MenuPreparationTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderDraft" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "lines" JSONB NOT NULL,
    "subtotalCentavos" INTEGER NOT NULL,
    "address" TEXT NOT NULL,
    "allergyNote" TEXT,
    "createdBy" TEXT NOT NULL,
    "fulfillmentChannel" "FulfillmentChannel",
    "fulfillmentRef" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderDraft_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Driver_ltfrbReferenceId_key" ON "Driver"("ltfrbReferenceId");

-- CreateIndex
CREATE INDEX "Driver_cooperativeId_idx" ON "Driver"("cooperativeId");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_plateNumber_key" ON "Vehicle"("plateNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_activeTripId_key" ON "Vehicle"("activeTripId");

-- CreateIndex
CREATE INDEX "Vehicle_cooperativeId_mode_idx" ON "Vehicle"("cooperativeId", "mode");

-- CreateIndex
CREATE INDEX "Trip_status_completedAt_idx" ON "Trip"("status", "completedAt");

-- CreateIndex
CREATE INDEX "Trip_vehicleId_idx" ON "Trip"("vehicleId");

-- CreateIndex
CREATE INDEX "MenuItem_restaurantId_idx" ON "MenuItem"("restaurantId");

-- CreateIndex
CREATE INDEX "MenuDraft_status_idx" ON "MenuDraft"("status");

-- CreateIndex
CREATE INDEX "OrderDraft_createdBy_idx" ON "OrderDraft"("createdBy");

-- AddForeignKey
ALTER TABLE "Driver" ADD CONSTRAINT "Driver_cooperativeId_fkey" FOREIGN KEY ("cooperativeId") REFERENCES "Cooperative"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_cooperativeId_fkey" FOREIGN KEY ("cooperativeId") REFERENCES "Cooperative"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Price" ADD CONSTRAINT "Price_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalorieInfo" ADD CONSTRAINT "CalorieInfo_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuItemAllergen" ADD CONSTRAINT "MenuItemAllergen_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuItemAllergen" ADD CONSTRAINT "MenuItemAllergen_allergenCode_fkey" FOREIGN KEY ("allergenCode") REFERENCES "Allergen"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Modifier" ADD CONSTRAINT "Modifier_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuDraft" ADD CONSTRAINT "MenuDraft_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuPreparationTask" ADD CONSTRAINT "MenuPreparationTask_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
