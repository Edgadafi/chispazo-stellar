/**
 * Crea las identidades de tesorería, ChIspA y el proveedor de prueba.
 * Las fondea en Testnet. No imprime secretos.
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AGENT_IDENTITIES,
  ensureFundedIdentity,
  requireCli301,
  upsertEnv,
} from "../setup-testnet.js";
import { agentConfig } from "./policy.js";

async function main() {
  requireCli301();
  const addresses: Record<string, string> = {};
  for (const name of AGENT_IDENTITIES) {
    const address = await ensureFundedIdentity(name);
    addresses[name] = address;
    console.log(`Identidad pública ${name}: ${address}`);
  }
  const cfg = agentConfig();
  const supplier = addresses["supplier-test"]!;
  upsertEnv({
    CHISPAZO_TREASURY_IDENTITY: cfg.treasuryIdentity,
    CHISPAZO_AGENT_IDENTITY: cfg.agentIdentity,
    CHISPAZO_SUPPLIER_IDENTITY: "supplier-test",
    CHISPAZO_SUPPLIER_ALLOWLIST: `supplier-test:${supplier}`,
    CHISPAZO_AGENT_TOKEN: cfg.tokenId,
  });
  console.log("Las identidades de ChIspA quedaron fondeadas en Testnet. Los secretos no se imprimen.");
}

const entry = process.argv[1] ? resolve(process.argv[1]) : "";
if (entry === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
