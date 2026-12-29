#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Events as _, Ledger as _},
    Address, BytesN, Env, Event as _, IntoVal, String, Symbol,
};

fn hash(env: &Env, byte: u8) -> BytesN<32> {
    BytesN::from_array(env, &[byte; 32])
}

fn setup() -> (Env, Address, ChispazoStellarClient<'static>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|ledger| {
        ledger.timestamp = 1_700_000_000;
    });
    let relayer = Address::generate(&env);
    let contract_id = env.register(ChispazoStellar, (relayer.clone(),));
    let client = ChispazoStellarClient::new(&env, &contract_id);
    (env, contract_id, client, relayer)
}

#[test]
fn issue_settle_split_and_allocate() {
    let (env, contract_id, client, _) = setup();
    let id = String::from_str(&env, "rx_1");
    let merchant = hash(&env, 1);
    let issued = client.issue_receivable(
        &id,
        &merchant,
        &10_000,
        &Symbol::new(&env, "simulated_fallback"),
    );
    assert_eq!(issued.status, Status::Issued);
    assert_eq!(issued.issued_at, 1_700_000_000);
    assert_eq!(issued.merchant_hash, merchant);
    assert!(issued.tax_is_estimate);
    assert_eq!(
        env.events().all(),
        std::vec![Issued {
            id: id.clone(),
            merchant_hash: merchant,
            amount_cents: 10_000,
            issued_at: 1_700_000_000,
        }
        .to_xdr(&env, &contract_id)],
    );
    assert!(!env.auths().is_empty());

    let payment = hash(&env, 2);
    let settled = client.settle_and_split(&id, &payment, &10_000);
    assert_eq!(settled.status, Status::Settled);
    assert_eq!(settled.tax_cents, 1_379);
    assert_eq!(settled.treasury_cents, 8_621);
    assert!(settled.tax_is_estimate);
    assert_eq!(settled.payment_hash, Some(payment.clone()));

    let again = client.settle_and_split(&id, &payment, &10_000);
    assert_eq!(again.treasury_cents, 8_621);
    assert_eq!(again.settled_at, settled.settled_at);

    let allocated = client.allocate_to_etherfuse(&id, &Symbol::new(&env, "testnet_sim"));
    assert_eq!(allocated.status, Status::Allocated);
    assert_eq!(
        allocated.etherfuse_mode,
        Some(Symbol::new(&env, "testnet_sim"))
    );
}

#[test]
fn vat_inclusive_reserve_is_exact_for_116() {
    let (env, _, client, _) = setup();
    let id = String::from_str(&env, "rx_vat");
    client.issue_receivable(
        &id,
        &hash(&env, 3),
        &116,
        &Symbol::new(&env, "oracle"),
    );
    let settled = client.settle_and_split(&id, &hash(&env, 4), &116);
    assert_eq!(settled.tax_cents, 16);
    assert_eq!(settled.treasury_cents, 100);
}

#[test]
fn rejects_amount_mismatch_and_reused_payment_ref() {
    let (env, _, client, _) = setup();
    let a = String::from_str(&env, "rx_a");
    let b = String::from_str(&env, "rx_b");
    client.issue_receivable(
        &a,
        &hash(&env, 5),
        &2_500,
        &Symbol::new(&env, "simulated_fallback"),
    );
    client.issue_receivable(
        &b,
        &hash(&env, 6),
        &2_500,
        &Symbol::new(&env, "simulated_fallback"),
    );
    let mismatch = client.try_settle_and_split(&a, &hash(&env, 7), &2_400);
    assert_eq!(mismatch, Err(Ok(Error::InvalidAmount)));
    client.settle_and_split(&a, &hash(&env, 8), &2_500);
    let reused = client.try_settle_and_split(&b, &hash(&env, 8), &2_500);
    assert_eq!(reused, Err(Ok(Error::PaymentRefUsed)));
}

#[test]
fn rejects_zero_amount_double_issue_and_zero_hash() {
    let (env, _, client, _) = setup();
    let id = String::from_str(&env, "rx_zero");
    let zero = client.try_issue_receivable(
        &id,
        &hash(&env, 9),
        &0,
        &Symbol::new(&env, "simulated_fallback"),
    );
    assert_eq!(zero, Err(Ok(Error::InvalidAmount)));
    let empty = client.try_issue_receivable(
        &id,
        &hash(&env, 0),
        &100,
        &Symbol::new(&env, "simulated_fallback"),
    );
    assert_eq!(empty, Err(Ok(Error::InvalidHash)));
    client.issue_receivable(
        &id,
        &hash(&env, 9),
        &100,
        &Symbol::new(&env, "simulated_fallback"),
    );
    let again = client.try_issue_receivable(
        &id,
        &hash(&env, 9),
        &100,
        &Symbol::new(&env, "simulated_fallback"),
    );
    assert_eq!(again, Err(Ok(Error::AlreadyExists)));
}

#[test]
fn attaches_receipt_hash_and_records_agent_spend() {
    let (env, contract_id, client, relayer) = setup();
    let id = String::from_str(&env, "rx_rcpt");
    client.issue_receivable(
        &id,
        &hash(&env, 10),
        &1_160,
        &Symbol::new(&env, "simulated_fallback"),
    );
    let too_soon = client.try_attach_receipt(&id, &hash(&env, 11));
    assert_eq!(too_soon, Err(Ok(Error::BadStatus)));
    client.settle_and_split(&id, &hash(&env, 12), &1_160);
    let receipt = hash(&env, 13);
    let attached = client.attach_receipt(&id, &receipt);
    assert_eq!(attached.receipt_hash, Some(receipt.clone()));
    assert_eq!(
        env.events().all(),
        std::vec![ReceiptAttached {
            id: id.clone(),
            receipt_hash: receipt.clone(),
        }
        .to_xdr(&env, &contract_id)],
    );
    let again = client.attach_receipt(&id, &receipt);
    assert_eq!(again.receipt_hash, Some(receipt));
    let other = client.try_attach_receipt(&id, &hash(&env, 14));
    assert_eq!(other, Err(Ok(Error::ReceiptAlreadySet)));

    let spend = hash(&env, 15);
    let payee = hash(&env, 16);
    let recorded = client.record_agent_spend(&spend, &payee, &500);
    assert_eq!(recorded.amount_cents, 500);
    assert_eq!(client.get_agent_spend(&spend).payee_hash, payee);
    let dup = client.try_record_agent_spend(&spend, &payee, &500);
    assert_eq!(dup, Err(Ok(Error::SpendExists)));
    let _ = relayer;
}

#[test]
fn write_requires_relayer_auth() {
    let env = Env::default();
    let relayer = Address::generate(&env);
    let contract_id = env.register(ChispazoStellar, (relayer.clone(),));
    let client = ChispazoStellarClient::new(&env, &contract_id);
    let id = String::from_str(&env, "rx_auth");
    let merchant = hash(&env, 17);
    let source = Symbol::new(&env, "simulated_fallback");

    env.mock_auths(&[soroban_sdk::testutils::MockAuth {
        address: &relayer,
        invoke: &soroban_sdk::testutils::MockAuthInvoke {
            contract: &contract_id,
            fn_name: "issue_receivable",
            args: (&id, &merchant, 100i128, &source).into_val(&env),
            sub_invokes: &[],
        },
    }]);
    client.issue_receivable(&id, &merchant, &100, &source);
    assert!(!env.auths().is_empty());
}
