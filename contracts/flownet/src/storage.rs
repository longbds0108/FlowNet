use soroban_sdk::{contracttype, panic_with_error, Address, BytesN, Env, Vec};

use crate::errors::Error;

pub const SCHEMA_VERSION: u32 = 1;
/// Asset units: 1 USDC = 10^7 integer units (spec §3).
pub const DECIMALS: u32 = 7;
/// Bitmaps are u32, so a plan can never have more than 32 members.
pub const HARD_MAX_MEMBERS: u32 = 32;
pub const HARD_MAX_LINES: u32 = 32;

// TTL is ledger-sequence based and is NOT a business deadline (spec §6.3).
// ~5 s per ledger: 17_280 ledgers ≈ 1 day.
const DAY_IN_LEDGERS: u32 = 17_280;
pub const TTL_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;
pub const TTL_EXTEND_TO: u32 = 60 * DAY_IN_LEDGERS;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Limits {
    pub max_members: u32,
    pub max_lines: u32,
    pub max_receivers: u32,
    /// Max face value of one invoice, in integer units.
    pub max_amount: i128,
    /// Approval window bounds in seconds, measured from propose.
    pub min_window: u64,
    pub max_window: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub schema_version: u32,
    pub token: Address,
    pub network_id: BytesN<32>,
    pub limits: Limits,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum InvoiceStatus {
    Pending = 0,
    Open = 1,
    Partial = 2,
    Paid = 3,
    Rejected = 4,
    Voided = 5,
    Disputed = 6,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Invoice {
    pub creditor: Address,
    pub debtor: Address,
    pub ref_digest: BytesN<32>,
    pub doc_commitment: BytesN<32>,
    pub face: i128,
    pub remaining: i128,
    pub due_at: u64,
    pub partial_ok: bool,
    pub version: u64,
    pub status: InvoiceStatus,
    pub lock_plan: Option<BytesN<32>>,
}

#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct VaultBalance {
    pub available: i128,
    pub locked: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PlanLine {
    pub invoice_id: BytesN<32>,
    pub expected_version: u64,
    pub applied: i128,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum PlanStatus {
    Proposed = 0,
    Approving = 1,
    Ready = 2,
    Settled = 3,
    Cancelled = 4,
    Expired = 5,
}

/// Plan content (proposer..lines) is immutable and hashed. Everything from
/// `members` on is derived by the contract or mutable state outside the hash.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Plan {
    pub proposer: Address,
    pub nonce: BytesN<32>,
    pub expires_at: u64,
    pub lines: Vec<PlanLine>,
    /// Sorted participant addresses; bit i of `approvals` belongs to members[i].
    pub members: Vec<Address>,
    /// Net position per member: > 0 pays, < 0 receives (spec §7.1 d[i]).
    pub nets: Vec<i128>,
    /// Amount each member has locked for this plan (Reservation, merged into Plan).
    pub reserved: Vec<i128>,
    pub approvals: u32,
    pub status: PlanStatus,
    pub created_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Receipt {
    pub plan: BytesN<32>,
    pub settled_at: u64,
    pub ledger: u32,
    /// G: total invoice value reduced.
    pub total_applied: i128,
    /// L: total paid out of the vault (sum of positive nets).
    pub total_paid: i128,
    pub digest: BytesN<32>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Config,
    Invoice(BytesN<32>),
    Vault(Address),
    TotalLiability,
    Plan(BytesN<32>),
    Receipt(BytesN<32>),
}

pub fn bump_instance(env: &Env) {
    env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn bump(env: &Env, key: &DataKey) {
    env.storage().persistent().extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

pub fn config(env: &Env) -> Config {
    env.storage()
        .instance()
        .get(&DataKey::Config)
        .unwrap_or_else(|| panic_with_error!(env, Error::InvalidConfig))
}

pub fn has_invoice(env: &Env, id: &BytesN<32>) -> bool {
    env.storage().persistent().has(&DataKey::Invoice(id.clone()))
}

pub fn invoice(env: &Env, id: &BytesN<32>) -> Invoice {
    let key = DataKey::Invoice(id.clone());
    let inv: Invoice = env
        .storage()
        .persistent()
        .get(&key)
        .unwrap_or_else(|| panic_with_error!(env, Error::InvoiceNotFound));
    bump(env, &key);
    inv
}

pub fn try_invoice(env: &Env, id: &BytesN<32>) -> Option<Invoice> {
    env.storage().persistent().get(&DataKey::Invoice(id.clone()))
}

pub fn set_invoice(env: &Env, id: &BytesN<32>, inv: &Invoice) {
    let key = DataKey::Invoice(id.clone());
    env.storage().persistent().set(&key, inv);
    bump(env, &key);
}

pub fn vault(env: &Env, owner: &Address) -> VaultBalance {
    let key = DataKey::Vault(owner.clone());
    match env.storage().persistent().get(&key) {
        Some(v) => {
            bump(env, &key);
            v
        }
        None => VaultBalance::default(),
    }
}

pub fn set_vault(env: &Env, owner: &Address, v: &VaultBalance) {
    if v.available < 0 || v.locked < 0 {
        panic_with_error!(env, Error::Overflow);
    }
    let key = DataKey::Vault(owner.clone());
    env.storage().persistent().set(&key, v);
    bump(env, &key);
}

pub fn total_liability(env: &Env) -> i128 {
    let key = DataKey::TotalLiability;
    match env.storage().persistent().get(&key) {
        Some(v) => {
            bump(env, &key);
            v
        }
        None => 0,
    }
}

pub fn set_total_liability(env: &Env, v: i128) {
    if v < 0 {
        panic_with_error!(env, Error::Overflow);
    }
    let key = DataKey::TotalLiability;
    env.storage().persistent().set(&key, &v);
    bump(env, &key);
}

pub fn has_plan(env: &Env, hash: &BytesN<32>) -> bool {
    env.storage().persistent().has(&DataKey::Plan(hash.clone()))
}

pub fn plan(env: &Env, hash: &BytesN<32>) -> Plan {
    let key = DataKey::Plan(hash.clone());
    let p: Plan = env
        .storage()
        .persistent()
        .get(&key)
        .unwrap_or_else(|| panic_with_error!(env, Error::PlanNotFound));
    bump(env, &key);
    p
}

pub fn try_plan(env: &Env, hash: &BytesN<32>) -> Option<Plan> {
    env.storage().persistent().get(&DataKey::Plan(hash.clone()))
}

pub fn set_plan(env: &Env, hash: &BytesN<32>, p: &Plan) {
    let key = DataKey::Plan(hash.clone());
    env.storage().persistent().set(&key, p);
    bump(env, &key);
}

pub fn try_receipt(env: &Env, hash: &BytesN<32>) -> Option<Receipt> {
    env.storage().persistent().get(&DataKey::Receipt(hash.clone()))
}

pub fn set_receipt(env: &Env, hash: &BytesN<32>, r: &Receipt) {
    let key = DataKey::Receipt(hash.clone());
    env.storage().persistent().set(&key, r);
    bump(env, &key);
}

/// Extend TTL of existing keys only; missing keys are skipped (never created).
pub fn keep_alive(env: &Env, key: DataKey) {
    if env.storage().persistent().has(&key) {
        bump(env, &key);
    }
}

pub fn add(env: &Env, a: i128, b: i128) -> i128 {
    a.checked_add(b)
        .unwrap_or_else(|| panic_with_error!(env, Error::Overflow))
}

pub fn sub(env: &Env, a: i128, b: i128) -> i128 {
    a.checked_sub(b)
        .unwrap_or_else(|| panic_with_error!(env, Error::Overflow))
}
