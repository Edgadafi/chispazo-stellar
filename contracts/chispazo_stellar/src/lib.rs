#![no_std]

//! Cuentas por cobrar en centavos de MXN.
//! El pagador no firma ni paga gas: solo el relayer autorizado escribe.
//! En cadena solo viven hashes con sal, montos y estados. Nombres y teléfonos
//! no entran al contrato.
//! La reserva fiscal es una estimación sobre el total con IVA incluido:
//! `total * 16 / 116`.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, Address, BytesN, Env,
    String, Symbol,
};

const VAT_NUM: i128 = 16;
const VAT_DEN: i128 = 116;
const MAX_AMOUNT_CENTS: i128 = 5_000_000;
const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;
const TTL_EXTEND_TO: u32 = 120 * DAY_IN_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    NotInitialized = 1,
    AlreadyInitialized = 2,
    InvalidAmount = 3,
    AlreadyExists = 4,
    NotFound = 5,
    BadStatus = 6,
    PaymentRefUsed = 7,
    Overflow = 8,
    InvalidHash = 9,
    ReceiptAlreadySet = 10,
    SpendExists = 11,
    InvalidLabel = 12,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Status {
    Issued,
    Settled,
    Allocated,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Receivable {
    pub id: String,
    pub merchant_hash: BytesN<32>,
    pub amount_cents: i128,
    pub status: Status,
    pub payment_hash: Option<BytesN<32>>,
    pub treasury_cents: i128,
    pub tax_cents: i128,
    pub tax_is_estimate: bool,
    pub quote_source: Symbol,
    pub etherfuse_mode: Option<Symbol>,
    pub issued_at: u64,
    pub settled_at: u64,
    pub receipt_hash: Option<BytesN<32>>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AgentSpend {
    pub spend_hash: BytesN<32>,
    pub payee_hash: BytesN<32>,
    pub amount_cents: i128,
    pub recorded_at: u64,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Relayer,
    Receivable(String),
    Payment(BytesN<32>),
    AgentSpend(BytesN<32>),
}

#[contractevent]
pub struct Issued {
    #[topic]
    pub id: String,
    pub merchant_hash: BytesN<32>,
    pub amount_cents: i128,
    pub issued_at: u64,
}

#[contractevent]
pub struct Settled {
    #[topic]
    pub id: String,
    pub payment_hash: BytesN<32>,
    pub treasury_cents: i128,
    pub tax_cents: i128,
    pub tax_is_estimate: bool,
    pub settled_at: u64,
}

#[contractevent]
pub struct Allocated {
    #[topic]
    pub id: String,
    pub mode: Symbol,
    pub treasury_cents: i128,
}

#[contractevent]
pub struct ReceiptAttached {
    #[topic]
    pub id: String,
    pub receipt_hash: BytesN<32>,
}

#[contractevent]
pub struct AgentSpendRecorded {
    #[topic]
    pub spend_hash: BytesN<32>,
    pub payee_hash: BytesN<32>,
    pub amount_cents: i128,
    pub recorded_at: u64,
}

fn bump(env: &Env, key: &DataKey) {
    env.storage()
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn require_relayer(env: &Env) -> Result<Address, Error> {
    let relayer: Address = env
        .storage()
        .instance()
        .get(&DataKey::Relayer)
        .ok_or(Error::NotInitialized)?;
    relayer.require_auth();
    bump_instance(env);
    Ok(relayer)
}

fn is_zero_hash(hash: &BytesN<32>) -> bool {
    hash.to_array() == [0u8; 32]
}

fn require_hash(hash: &BytesN<32>) -> Result<(), Error> {
    if is_zero_hash(hash) {
        Err(Error::InvalidHash)
    } else {
        Ok(())
    }
}

fn allowed_quote(env: &Env, source: &Symbol) -> bool {
    source == &Symbol::new(env, "oracle") || source == &Symbol::new(env, "simulated_fallback")
}

fn allowed_mode(env: &Env, mode: &Symbol) -> bool {
    mode == &Symbol::new(env, "testnet_sim") || mode == &Symbol::new(env, "live")
}

fn load(env: &Env, id: &String) -> Result<Receivable, Error> {
    let key = DataKey::Receivable(id.clone());
    let row = env
        .storage()
        .persistent()
        .get(&key)
        .ok_or(Error::NotFound)?;
    bump(env, &key);
    Ok(row)
}

fn save(env: &Env, row: &Receivable) {
    let key = DataKey::Receivable(row.id.clone());
    env.storage().persistent().set(&key, row);
    bump(env, &key);
}

fn split(amount_cents: i128) -> Result<(i128, i128), Error> {
    let tax = amount_cents
        .checked_mul(VAT_NUM)
        .ok_or(Error::Overflow)?
        .checked_div(VAT_DEN)
        .ok_or(Error::Overflow)?;
    let treasury = amount_cents.checked_sub(tax).ok_or(Error::Overflow)?;
    Ok((treasury, tax))
}

#[contract]
pub struct ChispazoStellar;

#[contractimpl]
impl ChispazoStellar {
    pub fn __constructor(env: Env, relayer: Address) {
        env.storage().instance().set(&DataKey::Relayer, &relayer);
        bump_instance(&env);
    }

    pub fn issue_receivable(
        env: Env,
        id: String,
        merchant_hash: BytesN<32>,
        amount_cents: i128,
        quote_source: Symbol,
    ) -> Result<Receivable, Error> {
        require_relayer(&env)?;
        require_hash(&merchant_hash)?;
        if !allowed_quote(&env, &quote_source) {
            return Err(Error::InvalidLabel);
        }
        if amount_cents <= 0 || amount_cents > MAX_AMOUNT_CENTS {
            return Err(Error::InvalidAmount);
        }
        let key = DataKey::Receivable(id.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::AlreadyExists);
        }
        let row = Receivable {
            id: id.clone(),
            merchant_hash: merchant_hash.clone(),
            amount_cents,
            status: Status::Issued,
            payment_hash: None,
            treasury_cents: 0,
            tax_cents: 0,
            tax_is_estimate: true,
            quote_source,
            etherfuse_mode: None,
            issued_at: env.ledger().timestamp(),
            settled_at: 0,
            receipt_hash: None,
        };
        save(&env, &row);
        Issued {
            id,
            merchant_hash,
            amount_cents: row.amount_cents,
            issued_at: row.issued_at,
        }
        .publish(&env);
        Ok(row)
    }

    pub fn settle_and_split(
        env: Env,
        id: String,
        payment_hash: BytesN<32>,
        paid_cents: i128,
    ) -> Result<Receivable, Error> {
        require_relayer(&env)?;
        require_hash(&payment_hash)?;
        let pay_key = DataKey::Payment(payment_hash.clone());
        if let Some(existing_id) = env.storage().persistent().get::<_, String>(&pay_key) {
            if existing_id == id {
                return load(&env, &id);
            }
            return Err(Error::PaymentRefUsed);
        }

        let mut row = load(&env, &id)?;
        if row.status != Status::Issued {
            return Err(Error::BadStatus);
        }
        if paid_cents != row.amount_cents {
            return Err(Error::InvalidAmount);
        }
        let (treasury, tax) = split(paid_cents)?;
        row.status = Status::Settled;
        row.payment_hash = Some(payment_hash.clone());
        row.treasury_cents = treasury;
        row.tax_cents = tax;
        row.tax_is_estimate = true;
        row.settled_at = env.ledger().timestamp();
        save(&env, &row);
        env.storage().persistent().set(&pay_key, &id);
        bump(&env, &pay_key);
        Settled {
            id,
            payment_hash,
            treasury_cents: treasury,
            tax_cents: tax,
            tax_is_estimate: true,
            settled_at: row.settled_at,
        }
        .publish(&env);
        Ok(row)
    }

    pub fn allocate_to_etherfuse(
        env: Env,
        id: String,
        mode: Symbol,
    ) -> Result<Receivable, Error> {
        require_relayer(&env)?;
        if !allowed_mode(&env, &mode) {
            return Err(Error::InvalidLabel);
        }
        let mut row = load(&env, &id)?;
        if row.status == Status::Allocated {
            return Ok(row);
        }
        if row.status != Status::Settled {
            return Err(Error::BadStatus);
        }
        row.status = Status::Allocated;
        row.etherfuse_mode = Some(mode.clone());
        save(&env, &row);
        Allocated {
            id,
            mode,
            treasury_cents: row.treasury_cents,
        }
        .publish(&env);
        Ok(row)
    }

    pub fn attach_receipt(
        env: Env,
        id: String,
        receipt_hash: BytesN<32>,
    ) -> Result<Receivable, Error> {
        require_relayer(&env)?;
        require_hash(&receipt_hash)?;
        let mut row = load(&env, &id)?;
        if row.status == Status::Issued {
            return Err(Error::BadStatus);
        }
        if let Some(existing) = row.receipt_hash.clone() {
            if existing == receipt_hash {
                return Ok(row);
            }
            return Err(Error::ReceiptAlreadySet);
        }
        row.receipt_hash = Some(receipt_hash.clone());
        save(&env, &row);
        ReceiptAttached { id, receipt_hash }.publish(&env);
        Ok(row)
    }

    pub fn record_agent_spend(
        env: Env,
        spend_hash: BytesN<32>,
        payee_hash: BytesN<32>,
        amount_cents: i128,
    ) -> Result<AgentSpend, Error> {
        require_relayer(&env)?;
        require_hash(&spend_hash)?;
        require_hash(&payee_hash)?;
        if amount_cents <= 0 || amount_cents > MAX_AMOUNT_CENTS {
            return Err(Error::InvalidAmount);
        }
        let key = DataKey::AgentSpend(spend_hash.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::SpendExists);
        }
        let row = AgentSpend {
            spend_hash: spend_hash.clone(),
            payee_hash: payee_hash.clone(),
            amount_cents,
            recorded_at: env.ledger().timestamp(),
        };
        env.storage().persistent().set(&key, &row);
        bump(&env, &key);
        AgentSpendRecorded {
            spend_hash,
            payee_hash,
            amount_cents,
            recorded_at: row.recorded_at,
        }
        .publish(&env);
        Ok(row)
    }

    pub fn get_receivable(env: Env, id: String) -> Result<Receivable, Error> {
        load(&env, &id)
    }

    pub fn get_agent_spend(env: Env, spend_hash: BytesN<32>) -> Result<AgentSpend, Error> {
        require_hash(&spend_hash)?;
        let key = DataKey::AgentSpend(spend_hash);
        let row = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NotFound)?;
        bump(&env, &key);
        Ok(row)
    }
}

#[cfg(test)]
mod test;
