-- Do not infer the original account timezone for a historical date.
ALTER TABLE "BrokerResponse" ADD COLUMN "receivedOnTimezone" TEXT;
