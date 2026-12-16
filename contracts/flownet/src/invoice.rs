use soroban_sdk::{panic_with_error, Address, BytesN, Env};

use crate::errors::Error;
use crate::events;
use crate::hashing;
use crate::storage::{self, Invoice, InvoiceStatus, PlanLine, SCHEMA_VERSION};

#[allow(clippy::too_many_arguments)]
pub fn create(
    env: &Env,
    creditor: Address,
    debtor: Address,
    ref_digest: BytesN<32>,
    commitment: BytesN<32>,
    amount: i128,
    due_at: u64,
    partial_ok: bool,
) -> BytesN<32> {
    creditor.require_auth();
    let cfg = storage::config(env);

    if creditor == debtor {
        panic_with_error!(env, Error::SameParty);
    }
    if amount <= 0 || amount > cfg.limits.max_amount {
        panic_with_error!(env, Error::InvalidAmount);
    }
    if due_at == 0 {
        panic_with_error!(env, Error::InvalidDueDate);
    }

    let id = hashing::invoice_id(env, &cfg, &creditor, &debtor, &ref_digest);
    if storage::has_invoice(env, &id) {
        panic_with_error!(env, Error::DuplicateInvoice);
    }

    let inv = Invoice {
        creditor: creditor.clone(),
        debtor: debtor.clone(),
        ref_digest,
        doc_commitment: commitment,
        face: amount,
        remaining: amount,
        due_at,
        partial_ok,
        version: 1,
        status: InvoiceStatus::Pending,
        lock_plan: None,
    };
    storage::set_invoice(env, &id, &inv);

    events::InvCreated {
        id: id.clone(),
        schema_version: SCHEMA_VERSION,
        creditor,
        debtor,
        amount,
        due_at,
        version: inv.version,
    }
    .publish(env);
    id
}

/// The debtor accepts or rejects all terms. Auth comes from the stored debtor,
/// so nobody else can confirm on their behalf (T02).
pub fn respond(env: &Env, id: BytesN<32>, accept: bool) {
    let mut inv = storage::invoice(env, &id);
    inv.debtor.require_auth();
    if inv.status != InvoiceStatus::Pending {
        panic_with_error!(env, Error::InvalidStatus);
    }
    inv.version += 1;
    inv.status = if accept {
        InvoiceStatus::Open
    } else {
        InvoiceStatus::Rejected
    };
    storage::set_invoice(env, &id, &inv);

    if accept {
        events::InvAccepted { id, schema_version: SCHEMA_VERSION, version: inv.version }.publish(env);
    } else {
        events::InvRejected { id, schema_version: SCHEMA_VERSION, version: inv.version }.publish(env);
    }
}

/// Creditor withdraws an invoice that was never confirmed. History stays.
pub fn void_pending(env: &Env, id: BytesN<32>) {
    let mut inv = storage::invoice(env, &id);
    inv.creditor.require_auth();
    if inv.status != InvoiceStatus::Pending {
        panic_with_error!(env, Error::InvalidStatus);
    }
    inv.version += 1;
    inv.status = InvoiceStatus::Voided;
    storage::set_invoice(env, &id, &inv);
    events::InvVoided { id, schema_version: SCHEMA_VERSION, version: inv.version }.publish(env);
}

/// Either party marks an open, unlocked invoice as disputed. MVP only flags it;
/// resolution happens off-chain and no debt is erased (spec §5.3).
pub fn dispute(env: &Env, id: BytesN<32>, actor: Address, reason_hash: BytesN<32>) {
    actor.require_auth();
    let mut inv = storage::invoice(env, &id);
    if actor != inv.creditor && actor != inv.debtor {
        panic_with_error!(env, Error::NotParty);
    }
    if inv.lock_plan.is_some() {
        panic_with_error!(env, Error::InvoiceLocked);
    }
    if inv.status != InvoiceStatus::Open && inv.status != InvoiceStatus::Partial {
        panic_with_error!(env, Error::InvalidStatus);
    }
    inv.version += 1;
    inv.status = InvoiceStatus::Disputed;
    storage::set_invoice(env, &id, &inv);
    events::InvDisputed {
        id,
        schema_version: SCHEMA_VERSION,
        actor,
        reason_hash,
        version: inv.version,
    }
    .publish(env);
}

/// P0 eligibility for one plan line against the invoice as stored now.
pub fn check_line(env: &Env, inv: &Invoice, line: &PlanLine) {
    // Version first: any business change since the snapshot means "reload".
    if inv.version != line.expected_version {
        panic_with_error!(env, Error::StaleVersion);
    }
    match inv.status {
        InvoiceStatus::Open | InvoiceStatus::Partial => {}
        InvoiceStatus::Disputed => panic_with_error!(env, Error::Disputed),
        _ => panic_with_error!(env, Error::InvalidStatus),
    }
    if inv.due_at > env.ledger().timestamp() {
        panic_with_error!(env, Error::NotDue);
    }
    if line.applied <= 0 {
        panic_with_error!(env, Error::InvalidAmount);
    }
    if line.applied > inv.remaining {
        panic_with_error!(env, Error::AppliedExceedsRemaining);
    }
    if !inv.partial_ok && line.applied != inv.remaining {
        panic_with_error!(env, Error::PartialDenied);
    }
}
