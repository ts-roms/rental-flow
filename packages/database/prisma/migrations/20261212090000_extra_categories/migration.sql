-- Extra main categories bought on top of what the plan includes.
ALTER TABLE "subscriptions" ADD COLUMN "extra_business_types" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "subscriptions"
  ADD CONSTRAINT "subscriptions_extra_business_types_check" CHECK ("extra_business_types" >= 0);
