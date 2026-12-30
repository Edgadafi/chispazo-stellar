/**
 * Envoltorio de stellar-cli 30.1.
 * Solo corre comandos permitidos, sin shell, y siempre en Testnet.
 */
import { spawn } from "node:child_process";

export type CliResult = {
  status: number;
  stdout: string;
  stderr: string;
};

export type CliRunner = (args: string[], input?: string) => Promise<CliResult>;

const HASH_RE = /^[0-9a-f]{64}$/i;
const IDENTITY_RE = /^[a-z][a-z0-9-]{0,31}$/;
const ACCOUNT_RE = /^G[A-Z0-9]{55}$/;
const CONTRACT_RE = /^C[A-Z0-9]{55}$/;
const TOKEN_RE = /^(native|C[A-Z0-9]{55}|[A-Z0-9]{1,12}:G[A-Z0-9]{55})$/;
const UNITS_RE = /^[0-9]+$/;
const LEDGER_RE = /^[0-9]+$/;
const SECRET_RE = /^S[A-Z0-9]{55}$/;
const XDR_RE = /^[A-Za-z0-9+/=]+$/;

const READ_TIMEOUT_MS = 25_000;
const WRITE_TIMEOUT_MS = 70_000;

let runner: CliRunner = defaultRunner;
let versionChecked = false;

export function setCliRunner(next: CliRunner | null) {
  runner = next ?? defaultRunner;
  versionChecked = false;
}

export function cliBin(): string {
  return process.env.STELLAR_CLI_BIN?.trim() || "stellar";
}

function defaultRunner(args: string[], input?: string): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(cliBin(), args, {
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
      env: process.env,
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timedOut = false;
    const timeoutMs = isWrite(args) ? WRITE_TIMEOUT_MS : READ_TIMEOUT_MS;
    const finish = (result: CliResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (status) => {
      if (timedOut) {
        finish({ status: 124, stdout, stderr: `${stderr}\ncli_timeout`.trim() });
        return;
      }
      finish({ status: status ?? 1, stdout, stderr });
    });
    if (input) child.stdin.end(input);
    else child.stdin.end();
  });
}

function isWrite(args: string[]): boolean {
  const joined = args.join(" ");
  return (
    joined.startsWith("token approve") ||
    joined.startsWith("token transfer-from") ||
    joined.startsWith("tx send") ||
    joined.startsWith("tx sign")
  );
}

function rejectUnsafe(args: string[], input?: string) {
  if (args.length === 0) throw new Error("cli_empty");
  for (const arg of args) {
    if (!arg || /[\0\n\r]/.test(arg)) throw new Error("cli_arg_invalid");
    if (SECRET_RE.test(arg)) throw new Error("cli_secret_forbidden");
    if (
      arg === "--network" ||
      arg.startsWith("--network=") ||
      arg === "--network-passphrase" ||
      arg.startsWith("--network-passphrase=") ||
      arg === "--rpc-url" ||
      arg.startsWith("--rpc-url=")
    ) {
      throw new Error("cli_network_locked");
    }
    if (arg === "mainnet" || arg === "pubnet" || arg === "public") {
      throw new Error("cli_network_locked");
    }
  }
  if (input !== undefined) {
    const trimmed = input.trim();
    if (!trimmed || trimmed.length > 20_000 || !XDR_RE.test(trimmed)) {
      throw new Error("cli_xdr_invalid");
    }
  }
}

function flagValue(args: string[], flag: string): string | null {
  const index = args.indexOf(flag);
  if (index === -1) return null;
  return args[index + 1] ?? null;
}

function requireFlag(args: string[], flag: string, pattern: RegExp) {
  const value = flagValue(args, flag);
  if (!value || !pattern.test(value)) throw new Error("cli_arg_invalid");
}

function accountOrIdentity(value: string): boolean {
  return IDENTITY_RE.test(value) || ACCOUNT_RE.test(value) || CONTRACT_RE.test(value);
}

function assertAllowlisted(args: string[]) {
  if (args.length === 1 && args[0] === "--version") return;

  const head = args[0];
  if (head === "token") {
    const cmd = args[1];
    if (cmd === "balance") {
      requireFlag(args, "--id", TOKEN_RE);
      const account = flagValue(args, "--account");
      if (!account || !accountOrIdentity(account)) throw new Error("cli_arg_invalid");
      return;
    }
    if (cmd === "decimals") {
      requireFlag(args, "--id", TOKEN_RE);
      return;
    }
    if (cmd === "allowance") {
      requireFlag(args, "--id", TOKEN_RE);
      const from = flagValue(args, "--from");
      const spender = flagValue(args, "--spender");
      if (!from || !spender || !accountOrIdentity(from) || !accountOrIdentity(spender)) {
        throw new Error("cli_arg_invalid");
      }
      return;
    }
    if (cmd === "approve") {
      requireFlag(args, "--id", TOKEN_RE);
      requireFlag(args, "--amount", UNITS_RE);
      requireFlag(args, "--expiration-ledger", LEDGER_RE);
      const from = flagValue(args, "--from");
      const spender = flagValue(args, "--spender");
      if (!from || !spender || !IDENTITY_RE.test(from) || !accountOrIdentity(spender)) {
        throw new Error("cli_arg_invalid");
      }
      return;
    }
    if (cmd === "transfer-from") {
      requireFlag(args, "--id", TOKEN_RE);
      requireFlag(args, "--amount", UNITS_RE);
      const spender = flagValue(args, "--spender");
      const from = flagValue(args, "--from");
      const to = flagValue(args, "--to");
      if (!spender || !IDENTITY_RE.test(spender)) throw new Error("cli_arg_invalid");
      if (!from || !accountOrIdentity(from) || !to || !accountOrIdentity(to)) {
        throw new Error("cli_arg_invalid");
      }
      return;
    }
    throw new Error("cli_not_allowed");
  }

  if (head === "tx") {
    if (args[1] === "new" && args[2] === "payment") {
      if (!args.includes("--build-only")) throw new Error("cli_payment_build_only");
      requireFlag(args, "--amount", UNITS_RE);
      const source = flagValue(args, "--source") || flagValue(args, "--source-account");
      const destination = flagValue(args, "--destination");
      if (!source || !accountOrIdentity(source) || !destination || !accountOrIdentity(destination)) {
        throw new Error("cli_arg_invalid");
      }
      return;
    }
    if (args[1] === "sign") {
      const key = flagValue(args, "--sign-with-key");
      if (!key || !IDENTITY_RE.test(key)) throw new Error("cli_arg_invalid");
      return;
    }
    if (args[1] === "send" || args[1] === "hash") return;
    if (args[1] === "fetch" && args[2] === "result") {
      requireFlag(args, "--hash", HASH_RE);
      return;
    }
    throw new Error("cli_not_allowed");
  }

  if (head === "ledger" && args[1] === "latest") return;

  if (head === "keys" && (args[1] === "public-key" || args[1] === "address")) {
    const name = args[2];
    if (!name || !IDENTITY_RE.test(name)) throw new Error("cli_arg_invalid");
    return;
  }

  throw new Error("cli_not_allowed");
}

function withTestnet(args: string[]): string[] {
  if (args.length === 1 && args[0] === "--version") return args;
  if (args[0] === "keys") return args;
  return [
    ...args,
    "--network",
    "testnet",
    "--network-passphrase",
    "Test SDF Network ; September 2015",
  ];
}

export function signingHashFromStderr(stderr: string): string {
  const match = stderr.match(/Signing transaction:\s*([0-9a-f]{64})/i);
  return match?.[1]?.toLowerCase() || "";
}

export function hashFromCliOutput(stdout: string, stderr: string): string {
  const fromSign = signingHashFromStderr(stderr);
  if (fromSign) return fromSign;
  const jsonHash = stdout.match(/"tx_hash"\s*:\s*"([0-9a-f]{64})"/i) || stdout.match(/"hash"\s*:\s*"([0-9a-f]{64})"/i);
  if (jsonHash?.[1]) return jsonHash[1].toLowerCase();
  const labeled = `${stdout}\n${stderr}`.match(/\b([0-9a-f]{64})\b/i);
  return labeled?.[1]?.toLowerCase() || "";
}

async function ensureVersion() {
  if (versionChecked) return;
  const result = await runner(["--version"]);
  const text = `${result.stdout}\n${result.stderr}`;
  if (result.status !== 0 || !/\bstellar 30\.1\.\d+\b/.test(text)) {
    throw new Error("cli_version_required");
  }
  versionChecked = true;
}

export async function runStellar(args: string[], input?: string): Promise<CliResult> {
  rejectUnsafe(args, input);
  assertAllowlisted(args);
  if (!(args.length === 1 && args[0] === "--version")) await ensureVersion();
  const finalArgs = withTestnet(args);
  return runner(finalArgs, input);
}

export async function runStellarOk(args: string[], input?: string): Promise<CliResult> {
  const result = await runStellar(args, input);
  if (result.status !== 0) {
    const detail = `${result.stderr}\n${result.stdout}`.trim();
    const err = new Error(detail ? `cli_failed:${detail.slice(0, 500)}` : "cli_failed");
    (err as Error & { cli?: CliResult }).cli = result;
    throw err;
  }
  return result;
}

export function parseJsonObject(stdout: string): Record<string, unknown> {
  const line = stdout
    .split(/\r?\n/)
    .map((part) => part.trim())
    .find((part) => part.startsWith("{") || part.startsWith("[") || /^-?\d+$/.test(part) || /^".*"$/.test(part));
  if (!line) throw new Error("cli_json_missing");
  const parsed = JSON.parse(line) as unknown;
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    return parsed as Record<string, unknown>;
  }
  return { value: parsed };
}

export async function readDecimals(tokenId: string): Promise<number> {
  const result = await runStellarOk(["token", "decimals", "--id", tokenId, "--output", "json"]);
  const body = parseJsonObject(result.stdout);
  const decimals = Number(body.decimals ?? body.value);
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) throw new Error("decimals_invalid");
  return decimals;
}

export async function readBalance(tokenId: string, account: string): Promise<string> {
  const result = await runStellarOk([
    "token",
    "balance",
    "--id",
    tokenId,
    "--account",
    account,
    "--output",
    "json",
  ]);
  const body = parseJsonObject(result.stdout);
  const balance = String(body.balance ?? body.value ?? "").trim();
  if (!UNITS_RE.test(balance)) throw new Error("balance_invalid");
  return balance;
}

export async function readAllowance(tokenId: string, from: string, spender: string): Promise<string> {
  const result = await runStellarOk([
    "token",
    "allowance",
    "--id",
    tokenId,
    "--from",
    from,
    "--spender",
    spender,
    "--output",
    "json",
  ]);
  const body = parseJsonObject(result.stdout);
  const allowance = String(body.allowance ?? body.value ?? "").trim();
  if (!UNITS_RE.test(allowance)) throw new Error("allowance_invalid");
  return allowance;
}

export async function latestLedger(): Promise<number> {
  const result = await runStellarOk(["ledger", "latest", "--output", "json"]);
  const body = parseJsonObject(result.stdout);
  const sequence = Number(body.sequence);
  if (!Number.isInteger(sequence) || sequence <= 0) throw new Error("ledger_invalid");
  return sequence;
}

export async function identityAddress(name: string): Promise<string> {
  const result = await runStellarOk(["keys", "public-key", name]);
  const address = result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => ACCOUNT_RE.test(line));
  if (!address) throw new Error("identity_missing");
  return address;
}

export async function fetchTxResult(hash: string): Promise<"SUCCESS" | "FAILED" | "NOT_FOUND" | "PENDING"> {
  const result = await runStellar(["tx", "fetch", "result", "--hash", hash, "--output", "json"]);
  const text = `${result.stdout}\n${result.stderr}`;
  if (/not found/i.test(text)) return "NOT_FOUND";
  if (result.status !== 0) {
    if (/timeout|pending/i.test(text)) return "PENDING";
    throw new Error(`cli_failed:${text.trim().slice(0, 500)}`);
  }
  try {
    const body = parseJsonObject(result.stdout);
    const status = String(body.status ?? body.result ?? "").toUpperCase();
    if (status.includes("SUCCESS") || body.successful === true) return "SUCCESS";
    if (status.includes("FAIL") || body.successful === false) return "FAILED";
  } catch {
    /* el texto todavía puede nombrar el resultado */
  }
  if (/success/i.test(text) && !/fail/i.test(text)) return "SUCCESS";
  if (/fail/i.test(text)) return "FAILED";
  return "PENDING";
}

function confirmAttempts(): number {
  const raw = Number(process.env.CHISPAZO_AGENT_CONFIRM_ATTEMPTS || "");
  if (Number.isInteger(raw) && raw > 0) return raw;
  return 8;
}

function confirmWaitMs(): number {
  const raw = Number(process.env.CHISPAZO_AGENT_CONFIRM_WAIT_MS || "");
  if (Number.isInteger(raw) && raw >= 0) return raw;
  return 1000;
}

export async function confirmBeforeRetry(hash: string): Promise<"SUCCESS" | "FAILED" | "NOT_FOUND"> {
  const attempts = confirmAttempts();
  const waitMs = confirmWaitMs();
  let last: "SUCCESS" | "FAILED" | "NOT_FOUND" | "PENDING" = "PENDING";
  for (let i = 0; i < attempts; i++) {
    last = await fetchTxResult(hash);
    if (last === "SUCCESS" || last === "FAILED") return last;
    if (i < attempts - 1 && waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
  if (last === "NOT_FOUND") return "NOT_FOUND";
  throw new Error(`payment_pending:${hash}`);
}
