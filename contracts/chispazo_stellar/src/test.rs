use super::*;
use soroban_sdk::{testutils::Address as _, testutils::Ledger as _, Env, String};

fn setup() -> (Env, ChispazoStellarClient<'static>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|ledger| {
        ledger.timestamp = 1_700_000_000;
    });
    let contract_id = env.register(ChispazoStellar, ());
    let client = ChispazoStellarClient::new(&env, &contract_id);
    let relayer = Address::generate(&env);
    client.initialize(&relayer);
    (env, client, relayer)
}

#[test]
fn issue_settle_split_and_allocate() {
    let (env, client, _) = setup();
    let id = String::from_str(&env, "rx_1");
    let issued = client.issue_receivable(
        &id,
        &String::from_str(&env, "local_demo"),
        &10_000,
        &String::from_str(&env, "simulated_fallback"),
    );
    assert_eq!(issued.status, Status::Issued);
    assert_eq!(issued.issued_at, 1_700_000_000);

    let settled = client.settle_and_split(&id, &String::from_str(&env, "pay_1"), &10_000);
    assert_eq!(settled.status, Status::Settled);
    assert_eq!(settled.tax_cents, 1_600);
    assert_eq!(settled.treasury_cents, 8_400);

    let again = client.settle_and_split(&id, &String::from_str(&env, "pay_1"), &10_000);
    assert_eq!(again.treasury_cents, 8_400);
    assert_eq!(again.settled_at, settled.settled_at);

    let allocated = client.allocate_to_etherfuse(&id, &String::from_str(&env, "testnet_sim"));
    assert_eq!(allocated.status, Status::Allocated);
    assert_eq!(allocated.etherfuse_mode, String::from_str(&env, "testnet_sim"));
}

#[test]
fn rejects_amount_mismatch_and_reused_payment_ref() {
    let (env, client, _) = setup();
    let a = String::from_str(&env, "rx_a");
    let b = String::from_str(&env, "rx_b");
    client.issue_receivable(
        &a,
        &String::from_str(&env, "local_a"),
        &2_500,
        &String::from_str(&env, "simulated_fallback"),
    );
    client.issue_receivable(
        &b,
        &String::from_str(&env, "local_b"),
        &2_500,
        &String::from_str(&env, "simulated_fallback"),
    );
    let mismatch = client.try_settle_and_split(&a, &String::from_str(&env, "pay_a"), &2_400);
    assert!(mismatch.is_err());
    client.settle_and_split(&a, &String::from_str(&env, "pay_shared"), &2_500);
    let reused = client.try_settle_and_split(&b, &String::from_str(&env, "pay_shared"), &2_500);
    assert!(reused.is_err());
}

#[test]
fn rejects_zero_amount_and_double_issue() {
    let (env, client, _) = setup();
    let id = String::from_str(&env, "rx_zero");
    let zero = client.try_issue_receivable(
        &id,
        &String::from_str(&env, "local_demo"),
        &0,
        &String::from_str(&env, "simulated_fallback"),
    );
    assert!(zero.is_err());
    client.issue_receivable(
        &id,
        &String::from_str(&env, "local_demo"),
        &100,
        &String::from_str(&env, "simulated_fallback"),
    );
    let again = client.try_issue_receivable(
        &id,
        &String::from_str(&env, "local_demo"),
        &100,
        &String::from_str(&env, "simulated_fallback"),
    );
    assert!(again.is_err());
}
