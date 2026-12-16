//! Atomic settlement (spec §6.1). Any error aborts the whole invocation,
//! including every token transfer.
use soroban_sdk::{panic_with_error, token, vec, BytesN, Env, IntoVal, Val, Vec};

use crate::errors::Error;
use crate::events;
use crate::hashing;
use crate::plan;
use crate::storage::{self, add, sub, InvoiceStatus, PlanStatus, Receipt, SCHEMA_VERSION};
use crate::vault;

pub fn settle(env: &Env, hash: BytesN<32>) -> Receipt {
    let cfg = storage::config(env);
    let mut p = storage::plan(env, &hash);

    // require plan.status == Ready and now < expiry and receipt absent
    if storage::try_receipt(env, &hash).is_some() || p.status == PlanStatus::Settled {
        panic_with_error!(env, Error::AlreadySettled);
    }
    match p.status {
        PlanStatus::Ready => {}
        PlanStatus::Cancelled => panic_with_error!(env, Error::Cancelled),
        PlanStatus::Expired => panic_with_error!(env, Error::Expired),
        _ => panic_with_error!(env, Error::NotReady),
    }
    let now = env.ledger().timestamp();
    if now >= p.expires_at {
        panic_with_error!(env, Error::Expired);
    }
    // require approval set exactly covers participants
    if p.approvals != plan::full_mask(p.members.len()) {
        panic_with_error!(env, Error::MissingApproval);
    }

    // reload each invoice; validate lock, version, due date, status, applied
    let invoices = plan::load_lines(env, &p.lines);
    for inv in invoices.iter() {
        if inv.lock_plan.as_ref() != Some(&hash) {
            panic_with_error!(env, Error::InvoiceLocked);
        }
    }

    // rebuild participants and net debits from invoice lines
    let (members, nets) = plan::participants(env, &p.lines, &invoices);
    if members != p.members || nets != p.nets {
        panic_with_error!(env, Error::ReservationMismatch);
    }

    // require sum(net) == 0 and sum(positive net) == sum(credits)
    let mut sum = 0i128;
    let mut debits = 0i128;
    let mut credits = 0i128;
    for n in nets.iter() {
        sum = add(env, sum, n);
        if n > 0 {
            debits = add(env, debits, n);
        } else {
            credits = sub(env, credits, n);
        }
    }
    if sum != 0 || debits != credits {
        panic_with_error!(env, Error::Unbalanced);
    }

    // each participant: reservation == max(net, 0) and covered by locked
    for i in 0..members.len() {
        let n = nets.get_unchecked(i);
        let want = if n > 0 { n } else { 0 };
        let r = p.reserved.get_unchecked(i);
        if r != want {
            panic_with_error!(env, Error::ReservationMismatch);
        }
        if r > 0 && storage::vault(env, &members.get_unchecked(i)).locked < r {
            panic_with_error!(env, Error::ReservationMismatch);
        }
    }

    // apply each line: subtract, bump version, Partial or Paid, unlock
    let mut total_applied = 0i128;
    let mut outcome: Vec<Val> = Vec::new(env);
    for i in 0..p.lines.len() {
        let line = p.lines.get_unchecked(i);
        let mut inv = invoices.get_unchecked(i);
        inv.remaining = sub(env, inv.remaining, line.applied);
        inv.version += 1;
        inv.status = if inv.remaining == 0 {
            InvoiceStatus::Paid
        } else {
            InvoiceStatus::Partial
        };
        inv.lock_plan = None;
        storage::set_invoice(env, &line.invoice_id, &inv);
        total_applied = add(env, total_applied, line.applied);
        let row: Vec<Val> = vec![
            env,
            line.invoice_id.into_val(env),
            line.applied.into_val(env),
            inv.remaining.into_val(env),
            inv.version.into_val(env),
        ];
        outcome.push_back(row.into_val(env));
    }

    // consume reservations; reduce TotalLiability by total positive net
    for i in 0..members.len() {
        let r = p.reserved.get_unchecked(i);
        if r > 0 {
            vault::spend(env, &members.get_unchecked(i), r);
        }
    }
    storage::set_total_liability(env, sub(env, storage::total_liability(env), debits));

    // mark Settled and write the bounded receipt
    p.status = PlanStatus::Settled;
    storage::set_plan(env, &hash, &p);
    let digest = hashing::receipt_digest(env, &hash, now, total_applied, debits, outcome);
    let receipt = Receipt {
        plan: hash.clone(),
        settled_at: now,
        ledger: env.ledger().sequence(),
        total_applied,
        total_paid: debits,
        digest: digest.clone(),
    };
    storage::set_receipt(env, &hash, &receipt);

    // pay each net creditor its exact credit; netting-only plans transfer nothing
    let tok = token::TokenClient::new(env, &cfg.token);
    let me = env.current_contract_address();
    for i in 0..members.len() {
        let n = nets.get_unchecked(i);
        if n < 0 {
            tok.transfer(&me, &members.get_unchecked(i), &(-n));
        }
    }

    // assert token.balance(contract) >= TotalLiability
    if tok.balance(&me) < storage::total_liability(env) {
        panic_with_error!(env, Error::LiabilityMismatch);
    }

    events::Settled {
        plan: hash,
        schema_version: SCHEMA_VERSION,
        digest,
        total_applied,
        total_paid: debits,
    }
    .publish(env);
    receipt
}
