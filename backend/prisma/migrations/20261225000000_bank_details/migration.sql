-- The whole account number, encrypted by the website (backend/src/security/encryption.ts). Empty for accounts saved
-- before this: their sellers enter the number again.
ALTER TABLE "payout_accounts" ADD COLUMN "account_number" TEXT;
