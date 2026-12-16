//! Canonical identifiers (spec §5.2): SHA-256 over the XDR of one ScVal Vec
//! with a fixed order. Never hashes JSON. The TypeScript twin lives in
//! packages/schema and both sides share golden vectors.
use soroban_sdk::{vec, xdr::ToXdr, Address, Bytes, BytesN, Env, IntoVal, Val, Vec};

use crate::storage::{Config, PlanLine};

pub const INV_DOMAIN: &[u8] = b"FN/INV/1";
pub const PLAN_DOMAIN: &[u8] = b"FN/PLAN/1";
pub const RECEIPT_DOMAIN: &[u8] = b"FN/RCPT/1";

fn sha256_vec(env: &Env, v: Vec<Val>) -> BytesN<32> {
    env.crypto().sha256(&v.to_xdr(env)).to_bytes()
}

/// H([bytes("FN/INV/1"), network_id, contract, creditor, debtor, ref_digest])
pub fn invoice_id(
    env: &Env,
    cfg: &Config,
    creditor: &Address,
    debtor: &Address,
    ref_digest: &BytesN<32>,
) -> BytesN<32> {
    let v: Vec<Val> = vec![
        env,
        Bytes::from_slice(env, INV_DOMAIN).into_val(env),
        cfg.network_id.into_val(env),
        env.current_contract_address().into_val(env),
        creditor.into_val(env),
        debtor.into_val(env),
        ref_digest.into_val(env),
    ];
    sha256_vec(env, v)
}

/// H([bytes("FN/PLAN/1"), network_id, contract, token, proposer, nonce32,
///    expires_at_u64, lines]) with line = [invoice_id, expected_version_u64, applied_i128]
pub fn plan_hash(
    env: &Env,
    cfg: &Config,
    proposer: &Address,
    nonce: &BytesN<32>,
    expires_at: u64,
    lines: &Vec<PlanLine>,
) -> BytesN<32> {
    let mut lv: Vec<Val> = Vec::new(env);
    for l in lines.iter() {
        let item: Vec<Val> = vec![
            env,
            l.invoice_id.into_val(env),
            l.expected_version.into_val(env),
            l.applied.into_val(env),
        ];
        lv.push_back(item.into_val(env));
    }
    let v: Vec<Val> = vec![
        env,
        Bytes::from_slice(env, PLAN_DOMAIN).into_val(env),
        cfg.network_id.into_val(env),
        env.current_contract_address().into_val(env),
        cfg.token.into_val(env),
        proposer.into_val(env),
        nonce.into_val(env),
        expires_at.into_val(env),
        lv.into_val(env),
    ];
    sha256_vec(env, v)
}

/// H([bytes("FN/RCPT/1"), plan_hash, settled_at_u64, G_i128, L_i128,
///    [[invoice_id, applied_i128, remaining_after_i128, version_after_u64]...]])
pub fn receipt_digest(
    env: &Env,
    plan: &BytesN<32>,
    settled_at: u64,
    total_applied: i128,
    total_paid: i128,
    outcome: Vec<Val>,
) -> BytesN<32> {
    let v: Vec<Val> = vec![
        env,
        Bytes::from_slice(env, RECEIPT_DOMAIN).into_val(env),
        plan.into_val(env),
        settled_at.into_val(env),
        total_applied.into_val(env),
        total_paid.into_val(env),
        outcome.into_val(env),
    ];
    sha256_vec(env, v)
}
