-- AlterTable
ALTER TABLE "User" ADD COLUMN     "defaultRestSeconds" INTEGER NOT NULL DEFAULT 90;

-- CreateTable
CREATE TABLE "ExerciseSetting" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "exerciseId" INTEGER NOT NULL,
    "restSeconds" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExerciseSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExerciseSetting_userId_exerciseId_key" ON "ExerciseSetting"("userId", "exerciseId");

-- AddForeignKey
ALTER TABLE "ExerciseSetting" ADD CONSTRAINT "ExerciseSetting_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExerciseSetting" ADD CONSTRAINT "ExerciseSetting_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "Exercise"("id") ON DELETE CASCADE ON UPDATE CASCADE;
