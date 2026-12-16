use soroban_sdk::{panic_with_error, Address, BytesN, Env, Vec};

use crate::errors::Error;
use crate::events;
use crate::hashing;
use crate::invoice;
use crate::storage::{self, add, sub, Invoice, Plan, PlanLine, PlanStatus, SCHEMA_VERSION};
use crate::vault;

/// Participants sorted by address, and their net position from the lines:
/// net = Σ applied as debtor − Σ applied as creditor (spec §7.1 d[i]).
pub fn participants(
    env: &Env,
    lines: &Vec<PlanLine>,
    invoices: &Vec<Invoice>,
) -> (Vec<Address>, Vec<i128>) {
    let mut members: Vec<Address> = Vec::new(env);
    let mut nets: Vec<i128> = Vec::new(env);
    for i in 0..lines.len() {
        let line = lines.get_unchecked(i);
        let inv = invoices.get_unchecked(i);
        let d = slot(env, &mut members, &mut nets, &inv.debtor);
        nets.set(d, add(env, nets.get_unchecked(d), line.applied));
        let c = slot(env, &mut members, &mut nets, &inv.creditor);
        nets.set(c, sub(env, nets.get_unchecked(c), line.applied));
    }
    (members, nets)
}

/// Index of `who` in the sorted member list, inserting it if missing.
fn slot(env: &Env, members: &mut Vec<Address>, nets: &mut Vec<i128>, who: &Address) -> u32 {
    let _ = env;
    match members.binary_search(who) {
        Ok(i) => i,
        Err(i) => {
            members.insert(i, who.clone());
            nets.insert(i, 0);
            i
        }
    }
}

pub fn member_index(env: &Env, p: &Plan, who: &Address) -> u32 {
    match p.members.binary_search(who) {
        Ok(i) => i,
        Err(_) => panic_with_error!(env, Error::NotMember),
    }
}

pub fn full_mask(n: u32) -> u32 {
    if n >= 32 {
        u32::MAX
    } else {
        (1u32 << n) - 1
    }
}

/// Load the invoices for the lines and check every line is eligible now.
pub fn load_lines(env: &Env, lines: &Vec<PlanLine>) -> Vec<Invoice> {
    let mut out: Vec<Invoice> = Vec::new(env);
    for line in lines.iter() {
        let inv = storage::invoice(env, &line.invoice_id);
        invoice::check_line(env, &inv, &line);
        out.push_back(inv);
    }
    out
}

fn ensure_open(env: &Env, p: &Plan) {
    match p.status {
        PlanStatus::Proposed | PlanStatus::Approving | PlanStatus::Ready => {}
        PlanStatus::Settled => panic_with_error!(env, Error::AlreadySettled),
        PlanStatus::Cancelled => panic_with_error!(env, Error::Cancelled),
        PlanStatus::Expired => panic_with_error!(env, Error::Expired),
    }
}

pub fn propose(
    env: &Env,
    proposer: Address,
    nonce: BytesN<32>,
    lines: Vec<PlanLine>,
    expires_at: u64,
) -> BytesN<32> {
    proposer.require_auth();
    let cfg = storage::config(env);
    let limits = &cfg.limits;

    if lines.is_empty() {
        panic_with_error!(env, Error::EmptyPlan);
    }
    if lines.len() > limits.max_lines {
        panic_with_error!(env, Error::TooLarge);
    }
    // Strictly ascending by invoice_id bytes: no duplicates, canonical order.
    for i in 1..lines.len() {
        let prev = lines.get_unchecked(i - 1).invoice_id;
        let cur = lines.get_unchecked(i).invoice_id;
        if cur == prev {
            panic_with_error!(env, Error::DuplicateLine);
        }
        if cur < prev {
            panic_with_error!(env, Error::InvalidOrder);
        }
    }

    let now = env.ledger().timestamp();
    let earliest = now.checked_add(limits.min_window).unwrap_or(u64::MAX);
    let latest = now.checked_add(limits.max_window).unwrap_or(u64::MAX);
    if expires_at < earliest || expires_at > latest {
        panic_with_error!(env, Error::InvalidExpiry);
    }

    let invoices = load_lines(env, &lines);
    let (members, nets) = participants(env, &lines, &invoices);
    if members.len() > limits.max_members {
        panic_with_error!(env, Error::TooManyMembers);
    }
    let mut receivers = 0u32;
    let mut total = 0i128;
    for n in nets.iter() {
        if n < 0 {
            receivers += 1;
        }
        total = add(env, total, n);
    }
    if receivers > limits.max_receivers {
        panic_with_error!(env, Error::TooManyReceivers);
    }
    if total != 0 {
        panic_with_error!(env, Error::Unbalanced);
    }
    if members.binary_search(&proposer).is_err() {
        panic_with_error!(env, Error::NotMember);
    }

    let hash = hashing::plan_hash(env, &cfg, &proposer, &nonce, expires_at, &lines);
    if storage::has_plan(env, &hash) {
        panic_with_error!(env, Error::PlanExists);
    }

    let mut reserved: Vec<i128> = Vec::new(env);
    for _ in 0..members.len() {
        reserved.push_back(0);
    }
    let n_lines = lines.len();
    let n_members = members.len();
    let p = Plan {
        proposer: proposer.clone(),
        nonce,
        expires_at,
        lines,
        members,
        nets,
        reserved,
        approvals: 0,
        status: PlanStatus::Proposed,
        created_at: now,
    };
    storage::set_plan(env, &hash, &p);

    events::Proposed {
        plan: hash.clone(),
        schema_version: SCHEMA_VERSION,
        proposer,
        expires_at,
        lines: n_lines,
        members: n_members,
    }
    .publish(env);
    hash
}

/// Approve exactly this plan. Locks only the actor's own debit. The last
/// approval re-checks every invoice and puts the plan lock on all of them.
pub fn approve(env: &Env, hash: BytesN<32>, actor: Address) -> PlanStatus {
    actor.require_auth();
    let mut p = storage::plan(env, &hash);
    match p.status {
        PlanStatus::Proposed | PlanStatus::Approving => {}
        PlanStatus::Ready => panic_with_error!(env, Error::AlreadyApproved),
        _ => ensure_open(env, &p),
    }
    if env.ledger().timestamp() >= p.expires_at {
        panic_with_error!(env, Error::Expired);
    }
    let idx = member_index(env, &p, &actor);
    let bit = 1u32 << idx;
    if p.approvals & bit != 0 {
        panic_with_error!(env, Error::AlreadyApproved);
    }

    // Re-read versions, status and due dates; a lock by another plan blocks.
    let invoices = load_lines(env, &p.lines);
    for inv in invoices.iter() {
        if let Some(other) = inv.lock_plan {
            if other != hash {
                panic_with_error!(env, Error::InvoiceLocked);
            }
        }
    }

    let net = p.nets.get_unchecked(idx);
    let debit = if net > 0 { net } else { 0 };
    if debit > 0 {
        vault::lock(env, &actor, debit);
    }
    p.reserved.set(idx, debit);
    p.approvals |= bit;
    p.status = PlanStatus::Approving;

    let ready = p.approvals == full_mask(p.members.len());
    if ready {
        for i in 0..p.lines.len() {
            let line = p.lines.get_unchecked(i);
            let mut inv = invoices.get_unchecked(i);
            inv.lock_plan = Some(hash.clone());
            storage::set_invoice(env, &line.invoice_id, &inv);
        }
        p.status = PlanStatus::Ready;
    }
    storage::set_plan(env, &hash, &p);

    events::Approved { plan: hash.clone(), schema_version: SCHEMA_VERSION, actor, locked: debit }
        .publish(env);
    if ready {
        events::Ready { plan: hash, schema_version: SCHEMA_VERSION }.publish(env);
    }
    p.status
}

/// Return every reservation and drop this plan's invoice locks.
fn release_all(env: &Env, hash: &BytesN<32>, p: &mut Plan) -> i128 {
    let mut released = 0i128;
    for i in 0..p.members.len() {
        let r = p.reserved.get_unchecked(i);
        if r > 0 {
            vault::release(env, &p.members.get_unchecked(i), r);
            released = add(env, released, r);
            p.reserved.set(i, 0);
        }
    }
    for line in p.lines.iter() {
        if let Some(mut inv) = storage::try_invoice(env, &line.invoice_id) {
            if inv.lock_plan.as_ref() == Some(hash) {
                inv.lock_plan = None;
                storage::set_invoice(env, &line.invoice_id, &inv);
            }
        }
    }
    released
}

/// Any member may cancel before settle; all reservations come back.
pub fn cancel(env: &Env, hash: BytesN<32>, actor: Address) -> i128 {
    actor.require_auth();
    let mut p = storage::plan(env, &hash);
    member_index(env, &p, &actor);
    ensure_open(env, &p);
    let released = release_all(env, &hash, &mut p);
    p.status = PlanStatus::Cancelled;
    storage::set_plan(env, &hash, &p);
    events::Cancelled { plan: hash, schema_version: SCHEMA_VERSION, actor, released }.publish(env);
    released
}

/// Anyone may expire a plan at or after its deadline. No server needed.
pub fn expire(env: &Env, hash: BytesN<32>) -> i128 {
    let mut p = storage::plan(env, &hash);
    ensure_open(env, &p);
    if env.ledger().timestamp() < p.expires_at {
        panic_with_error!(env, Error::NotExpired);
    }
    let released = release_all(env, &hash, &mut p);
    p.status = PlanStatus::Expired;
    storage::set_plan(env, &hash, &p);
    events::Expired { plan: hash, schema_version: SCHEMA_VERSION, released }.publish(env);
    released
}
