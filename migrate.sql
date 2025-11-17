-- Migration script to add token_address and symbol columns to transferUSDT table

-- Add token_address column if it doesn't exist
DO $$ 
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'transferUSDT' AND column_name = 'token_address'
  ) THEN
    ALTER TABLE "transferUSDT" ADD COLUMN token_address TEXT;
    RAISE NOTICE 'Added token_address column';
  ELSE
    RAISE NOTICE 'token_address column already exists';
  END IF;
END $$;

-- Add symbol column if it doesn't exist
DO $$ 
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_name = 'transferUSDT' AND column_name = 'symbol'
  ) THEN
    ALTER TABLE "transferUSDT" ADD COLUMN symbol TEXT;
    RAISE NOTICE 'Added symbol column';
  ELSE
    RAISE NOTICE 'symbol column already exists';
  END IF;
END $$;


