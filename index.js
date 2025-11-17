import { ethers } from "ethers";
import pg from "pg";

const ETHEREUM_WEBSOCKET =
  process.env.ETHEREUM_WEBSOCKET ?? "wss://ethereum-rpc.publicnode.com";
const USDT_TOKEN_ADDRESS = [
  { address: "0xdAC17F958D2ee523a2206206994597C13D831ec7", name: "USDT" },
  { address: "0xB8c77482e45F1F44dE1745F52C74426C631bDD52", name: "BNB" },
  { address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", name: "USDC" },
  { address: "0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84", name: "stETH" },
  { address: "0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0", name: "wstETH" },
  { address: "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599", name: "WBTC" },
  { address: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", name: "WETH" },
  { address: "0x514910771AF9Ca656af840dff83E8264EcF986CA", name: "LINK" },
  { address: "0xdC035D45d973E3EC169d2276DDab16f1e407384F", name: "USDS" }
];

const {
  DB_HOST = "db",
  DB_PORT = "5432",
  DB_USER = "postgres",
  DB_PASSWORD = "postgres",
  DB_DATABASE = "postgres",
} = process.env;

const pool = new pg.Pool({
  host: DB_HOST,
  port: Number(DB_PORT),
  user: DB_USER,
  password: DB_PASSWORD,
  database: DB_DATABASE,
  max: 10,
  ssl: false,
});

const provider = new ethers.WebSocketProvider(ETHEREUM_WEBSOCKET);

const abi = [
  "event Transfer(address indexed from, address indexed to, uint256 value)",
  "function decimals() view returns (uint8)",
];

// Token decimals mapping (default 18, except USDT/USDC which use 6, WBTC uses 8)
const TOKEN_DECIMALS = {
  "0xdAC17F958D2ee523a2206206994597C13D831ec7": 6, // USDT
  "0xB8c77482e45F1F44dE1745F52C74426C631bDD52": 18, // BNB
  "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48": 6, // USDC
  "0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84": 18, // stETH
  "0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0": 18, // wstETH
  "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599": 8, // WBTC
  "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2": 18, // WETH
  "0x514910771AF9Ca656af840dff83E8264EcF986CA": 18, // LINK
  "0xdC035D45d973E3EC169d2276DDab16f1e407384F": 18, // USDS
};

async function ensureTransferTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS "transferUSDT" (
      id BIGSERIAL PRIMARY KEY,
      token_address TEXT NOT NULL,
      symbol TEXT NOT NULL,
      tx_hash TEXT,
      log_index INTEGER,
      block_number BIGINT,
      from_address TEXT NOT NULL,
      to_address TEXT NOT NULL,
      amount_raw NUMERIC(78,0) NOT NULL,
      amount_formatted NUMERIC(36,18) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  
  // Add symbol column if it doesn't exist (for existing tables)
  // Note: For existing records, symbol will be NULL until new transfers come in
  try {
    await pool.query(`
      DO $$ 
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns 
          WHERE table_name = 'transferUSDT' AND column_name = 'symbol'
        ) THEN
          ALTER TABLE "transferUSDT" ADD COLUMN symbol TEXT;
        END IF;
      END $$;
    `);
  } catch (error) {
    // Ignore migration errors
    console.warn("Migration note:", error.message);
  }
  
  // Add token_address column if it doesn't exist (for existing tables)
  try {
    await pool.query(`
      DO $$ 
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns 
          WHERE table_name = 'transferUSDT' AND column_name = 'token_address'
        ) THEN
          ALTER TABLE "transferUSDT" ADD COLUMN token_address TEXT;
        END IF;
      END $$;
    `);
  } catch (error) {
    console.warn("Migration note for token_address:", error.message);
  }
}

async function setupTokenListener(token) {
  const { address, name } = token;
  const contract = new ethers.Contract(address, abi, provider);
  const decimals = TOKEN_DECIMALS[address] ?? 18;

  contract.on("Transfer", async (from, to, amount, event) => {
    const amountFormatted = Number(ethers.formatUnits(amount, decimals));
    console.log("----- Transfer detected -----");
    console.log("token:", name, `(${address})`);
    console.log("from:", from);
    console.log("to:", to);
    console.log("amount:", amountFormatted, name);

    try {
      await pool.query(
        `
          INSERT INTO "transferUSDT"
            (token_address, symbol, tx_hash, log_index, block_number, from_address, to_address, amount_raw, amount_formatted)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        `,
        [
          address,
          name,
          event?.log?.transactionHash ?? null,
          event?.log?.index ?? null,
          event?.log?.blockNumber ?? null,
          from,
          to,
          amount.toString(),
          amountFormatted,
        ]
      );
    } catch (error) {
      console.error("Failed to persist transfer record", error);
    }
  });

  console.log(`Listening for Transfer events from token: ${name} (${address})`);
}
 
async function bootstrap() {
  await ensureTransferTable();
  console.log("Database ready. Setting up token listeners...");

  for (const token of USDT_TOKEN_ADDRESS) {
    await setupTokenListener(token);
  }

  console.log(`Listening for Transfer events from ${USDT_TOKEN_ADDRESS.length} tokens...`);
}

bootstrap().catch((error) => {
  console.error("Failed to initialize application", error);
  process.exit(1);
});