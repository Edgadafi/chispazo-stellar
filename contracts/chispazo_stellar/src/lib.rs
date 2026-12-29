#![no_std]

//! Cuentas por cobrar en centavos de MXN.
//! El pagador no firma ni paga gas: solo el relayer autorizado escribe.
//! La aritmética usa i128 con operaciones comprobadas. Soroban también
//! expone I256/U256 para productos que no caben en 128 bits; este contrato
//! no los necesita porque los montos están acotados.
//! El TTL de cada cuenta por cobrar se extiende en cada escritura.

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, Address, Env, String,
};

const TAX_BPS: i128 = 1_600;
const BPS_DENOM: i128 = 10_000;
const MAX_AMOUNT_CENTS: i128 = 5_000_000;
const TTL_THRESHOLD: u32 = 1_000;
const TTL_EXTEND_TO: u32 = 10_000;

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
    pub merchant_ref: String,
    pub amount_cents: i128,
    pub status: Status,
    pub payment_ref: String,
    pub treasury_cents: i128,
    pub tax_cents: i128,
    pub quote_source: String,
    pub etherfuse_mode: String,
    pub issued_at: u64,
    pub settled_at: u64,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Relayer,
    Receivable(String),
    Payment(String),
}

fn bump(env: &Env, key: &DataKey) {
    env.storage()
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn require_relayer(env: &Env) -> Result<Address, Error> {
    let relayer: Address = env
        .storage()
        .instance()
        .get(&DataKey::Relayer)
        .ok_or(Error::NotInitialized)?;
    relayer.require_auth();
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    Ok(relayer)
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
        .checked_mul(TAX_BPS)
        .ok_or(Error::Overflow)?
        .checked_div(BPS_DENOM)
        .ok_or(Error::Overflow)?;
    let treasury = amount_cents.checked_sub(tax).ok_or(Error::Overflow)?;
    Ok((treasury, tax))
}

#[contract]
pub struct ChispazoStellar;

#[contractimpl]
impl ChispazoStellar {
    pub fn initialize(env: Env, relayer: Address) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::Relayer) {
            return Err(Error::AlreadyInitialized);
        }
        relayer.require_auth();
        env.storage().instance().set(&DataKey::Relayer, &relayer);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        Ok(())
    }

    pub fn issue_receivable(
        env: Env,
        id: String,
        merchant_ref: String,
        amount_cents: i128,
        quote_source: String,
    ) -> Result<Receivable, Error> {
        require_relayer(&env)?;
        if amount_cents <= 0 || amount_cents > MAX_AMOUNT_CENTS {
            return Err(Error::InvalidAmount);
        }
        let key = DataKey::Receivable(id.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::AlreadyExists);
        }
        let row = Receivable {
            id: id.clone(),
            merchant_ref,
            amount_cents,
            status: Status::Issued,
            payment_ref: String::from_str(&env, ""),
            treasury_cents: 0,
            tax_cents: 0,
            quote_source,
            etherfuse_mode: String::from_str(&env, ""),
            issued_at: env.ledger().timestamp(),
            settled_at: 0,
        };
        save(&env, &row);
        env.events().publish(
            (symbol_short!("issued"), id),
            (row.amount_cents, row.issued_at),
        );
        Ok(row)
    }

    pub fn settle_and_split(
        env: Env,
        id: String,
        payment_ref: String,
        paid_cents: i128,
    ) -> Result<Receivable, Error> {
        require_relayer(&env)?;
        let pay_key = DataKey::Payment(payment_ref.clone());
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
        row.payment_ref = payment_ref.clone();
        row.treasury_cents = treasury;
        row.tax_cents = tax;
        row.settled_at = env.ledger().timestamp();
        save(&env, &row);
        env.storage().persistent().set(&pay_key, &id);
        bump(&env, &pay_key);
        env.events().publish(
            (symbol_short!("settled"), id),
            (payment_ref, treasury, tax, row.settled_at),
        );
        Ok(row)
    }

    pub fn allocate_to_etherfuse(
        env: Env,
        id: String,
        mode: String,
    ) -> Result<Receivable, Error> {
        require_relayer(&env)?;
        let mut row = load(&env, &id)?;
        if row.status == Status::Allocated {
            return Ok(row);
        }
        if row.status != Status::Settled {
            return Err(Error::BadStatus);
        }
        row.status = Status::Allocated;
        row.etherfuse_mode = mode.clone();
        save(&env, &row);
        env.events()
            .publish((symbol_short!("alloc"), id), (mode, row.treasury_cents));
        Ok(row)
    }

    pub fn get_receivable(env: Env, id: String) -> Result<Receivable, Error> {
        load(&env, &id)
    }
}

#[cfg(test)]
mod test;
