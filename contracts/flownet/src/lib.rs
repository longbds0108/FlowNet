#![no_std]
//! FlowNet: multilateral, partial invoice netting with a USDC vault.
//! One Soroban contract, four business modules (invoice, vault, plan,
//! settlement) sharing state. The only external call is to the configured SAC.
//! There is no admin and no function that moves funds at an operator's will.

mod errors;
mod events;
mod hashing;
mod invoice;
mod plan;
mod settlement;
mod storage;
mod vault;

#[cfg(test)]
mod test;

use soroban_sdk::{contract, contractimpl, panic_with_error, token, Address, BytesN, Env, Vec};

pub use errors::Error;
pub use storage::{
    Config, Invoice, InvoiceStatus, Limits, Plan, PlanLine, PlanStatus, Receipt, VaultBalance,
};
use storage::{DataKey, DECIMALS, HARD_MAX_LINES, HARD_MAX_MEMBERS, SCHEMA_VERSION};

const MAX_KEEP_ALIVE: u32 = 16;

#[contract]
pub struct FlowNet;

#[contractimpl]
impl FlowNet {
    /// Runs once at deploy. Token and limits can never change afterwards.
    pub fn __constructor(env: Env, token: Address, limits: Limits) {
        let ok = limits.max_members >= 2
            && limits.max_members <= HARD_MAX_MEMBERS
            && limits.max_lines >= 1
            && limits.max_lines <= HARD_MAX_LINES
            && limits.max_receivers >= 1
            && limits.max_receivers <= limits.max_members
            && limits.max_amount > 0
            && limits.min_window > 0
            && limits.min_window <= limits.max_window;
        if !ok {
            panic_with_error!(&env, Error::InvalidConfig);
        }
        if token::TokenClient::new(&env, &token).decimals() != DECIMALS {
            panic_with_error!(&env, Error::WrongToken);
        }
        let cfg = Config {
            schema_version: SCHEMA_VERSION,
            token,
            network_id: env.ledger().network_id(),
            limits,
        };
        env.storage().instance().set(&DataKey::Config, &cfg);
        storage::bump_instance(&env);
    }

    // ---- invoices -------------------------------------------------------

    #[allow(clippy::too_many_arguments)]
    pub fn create_invoice(
        env: Env,
        creditor: Address,
        debtor: Address,
        ref_digest: BytesN<32>,
        commitment: BytesN<32>,
        amount: i128,
        due_at: u64,
        partial_ok: bool,
    ) -> BytesN<32> {
        storage::bump_instance(&env);
        invoice::create(&env, creditor, debtor, ref_digest, commitment, amount, due_at, partial_ok)
    }

    pub fn respond_invoice(env: Env, id: BytesN<32>, accept: bool) {
        storage::bump_instance(&env);
        invoice::respond(&env, id, accept)
    }

    pub fn void_pending(env: Env, id: BytesN<32>) {
        storage::bump_instance(&env);
        invoice::void_pending(&env, id)
    }

    pub fn dispute(env: Env, id: BytesN<32>, actor: Address, reason_hash: BytesN<32>) {
        storage::bump_instance(&env);
        invoice::dispute(&env, id, actor, reason_hash)
    }

    // ---- vault ----------------------------------------------------------

    pub fn deposit(env: Env, owner: Address, amount: i128) -> i128 {
        storage::bump_instance(&env);
        vault::deposit(&env, owner, amount)
    }

    pub fn withdraw(env: Env, owner: Address, amount: i128) -> i128 {
        storage::bump_instance(&env);
        vault::withdraw(&env, owner, amount)
    }

    // ---- plans ----------------------------------------------------------

    pub fn propose(
        env: Env,
        proposer: Address,
        nonce: BytesN<32>,
        lines: Vec<PlanLine>,
        expires_at: u64,
    ) -> BytesN<32> {
        storage::bump_instance(&env);
        plan::propose(&env, proposer, nonce, lines, expires_at)
    }

    pub fn approve(env: Env, plan: BytesN<32>, actor: Address) -> PlanStatus {
        storage::bump_instance(&env);
        plan::approve(&env, plan, actor)
    }

    pub fn cancel(env: Env, plan: BytesN<32>, actor: Address) -> i128 {
        storage::bump_instance(&env);
        plan::cancel(&env, plan, actor)
    }

    pub fn expire(env: Env, plan: BytesN<32>) -> i128 {
        storage::bump_instance(&env);
        plan::expire(&env, plan)
    }

    pub fn settle(env: Env, plan: BytesN<32>) -> Receipt {
        storage::bump_instance(&env);
        settlement::settle(&env, plan)
    }

    // ---- maintenance ----------------------------------------------------

    /// Extend TTL of existing keys (bounded). Anyone may pay for this.
    pub fn keep_alive(
        env: Env,
        invoices: Vec<BytesN<32>>,
        plans: Vec<BytesN<32>>,
        owners: Vec<Address>,
    ) {
        if invoices.len() > MAX_KEEP_ALIVE
            || plans.len() > MAX_KEEP_ALIVE
            || owners.len() > MAX_KEEP_ALIVE
        {
            panic_with_error!(&env, Error::TooLarge);
        }
        storage::bump_instance(&env);
        for id in invoices.iter() {
            storage::keep_alive(&env, DataKey::Invoice(id.clone()));
            storage::keep_alive(&env, DataKey::Receipt(id));
        }
        for h in plans.iter() {
            storage::keep_alive(&env, DataKey::Plan(h.clone()));
            storage::keep_alive(&env, DataKey::Receipt(h));
        }
        for o in owners.iter() {
            storage::keep_alive(&env, DataKey::Vault(o));
        }
        storage::keep_alive(&env, DataKey::TotalLiability);
    }

    // ---- reads (one bounded key each, never a scan) ---------------------

    pub fn get_config(env: Env) -> Config {
        storage::config(&env)
    }

    pub fn get_invoice(env: Env, id: BytesN<32>) -> Option<Invoice> {
        storage::try_invoice(&env, &id)
    }

    pub fn get_vault(env: Env, owner: Address) -> VaultBalance {
        storage::vault(&env, &owner)
    }

    pub fn get_plan(env: Env, plan: BytesN<32>) -> Option<Plan> {
        storage::try_plan(&env, &plan)
    }

    pub fn get_receipt(env: Env, plan: BytesN<32>) -> Option<Receipt> {
        storage::try_receipt(&env, &plan)
    }

    pub fn get_liability(env: Env) -> i128 {
        storage::total_liability(&env)
    }

    /// balance(contract) − TotalLiability. Direct transfers show up here and
    /// are never credited to anyone (T26).
    pub fn get_surplus(env: Env) -> i128 {
        vault::surplus(&env)
    }

    /// Helpers so clients can cross-check their own hash computation.
    pub fn invoice_id(
        env: Env,
        creditor: Address,
        debtor: Address,
        ref_digest: BytesN<32>,
    ) -> BytesN<32> {
        hashing::invoice_id(&env, &storage::config(&env), &creditor, &debtor, &ref_digest)
    }

    pub fn plan_hash(
        env: Env,
        proposer: Address,
        nonce: BytesN<32>,
        lines: Vec<PlanLine>,
        expires_at: u64,
    ) -> BytesN<32> {
        hashing::plan_hash(&env, &storage::config(&env), &proposer, &nonce, expires_at, &lines)
    }
}
