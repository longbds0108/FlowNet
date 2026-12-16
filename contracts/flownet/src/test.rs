#![cfg(test)]
//! Contract tests mapped to the acceptance matrix in spec §12 (T-codes).
//! Amounts use the low-token demo scale: 10 / 8 / 7 USDC, 1 USDC = 10^7 units.
extern crate std;

use soroban_sdk::{
    symbol_short,
    testutils::{
        Address as _, AuthorizedFunction, AuthorizedInvocation, Events as _, IssuerFlags, Ledger,
        MockAuth, MockAuthInvoke,
    },
    token::{StellarAssetClient, TokenClient},
    vec, Address, Bytes, BytesN, Env, IntoVal, Vec,
};

use crate::{
    Error, FlowNet, FlowNetClient, InvoiceStatus, Limits, PlanLine, PlanStatus,
};

const UNIT: i128 = 10_000_000;

/// Contract errors raised with panic_with_error! surface as soroban Error values.
fn e(err: Error) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(err as u32)
}
const NOW: u64 = 1_800_000_000;
const WINDOW: u64 = 1_800; // 30 min default approval window

struct Ctx {
    env: Env,
    id: Address,
    token: Address,
    a: Address,
    b: Address,
    c: Address,
}

impl Ctx {
    fn client(&self) -> FlowNetClient<'_> {
        FlowNetClient::new(&self.env, &self.id)
    }
    fn tok(&self) -> TokenClient<'_> {
        TokenClient::new(&self.env, &self.token)
    }
    fn sac(&self) -> StellarAssetClient<'_> {
        StellarAssetClient::new(&self.env, &self.token)
    }
}

fn limits() -> Limits {
    Limits {
        max_members: 4,
        max_lines: 6,
        max_receivers: 3,
        max_amount: 1_000_000 * UNIT,
        min_window: 300,
        max_window: 86_400,
    }
}

fn setup() -> Ctx {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(NOW);
    let issuer = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(issuer);
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    let token = sac.address();
    let id = env.register(FlowNet, (token.clone(), limits()));
    let a = Address::generate(&env);
    let b = Address::generate(&env);
    let c = Address::generate(&env);
    let ctx = Ctx { env, id, token, a, b, c };
    for who in [&ctx.a, &ctx.b, &ctx.c] {
        ctx.sac().mint(who, &(5 * UNIT));
    }
    ctx
}

/// Client-side normalisation (spec §5.2): trim, uppercase, then SHA-256.
fn ref_digest(env: &Env, reference: &str) -> BytesN<32> {
    let norm = reference.trim().to_ascii_uppercase();
    env.crypto().sha256(&Bytes::from_slice(env, norm.as_bytes())).to_bytes()
}

fn commitment(env: &Env, tag: u8) -> BytesN<32> {
    BytesN::from_array(env, &[tag; 32])
}

fn nonce(env: &Env, n: u8) -> BytesN<32> {
    let mut a = [0u8; 32];
    a[31] = n;
    BytesN::from_array(env, &a)
}

fn open_invoice(ctx: &Ctx, creditor: &Address, debtor: &Address, reference: &str, amount: i128) -> BytesN<32> {
    open_invoice_with(ctx, creditor, debtor, reference, amount, NOW - 86_400, true)
}

fn open_invoice_with(
    ctx: &Ctx,
    creditor: &Address,
    debtor: &Address,
    reference: &str,
    amount: i128,
    due_at: u64,
    partial_ok: bool,
) -> BytesN<32> {
    let c = ctx.client();
    let id = c.create_invoice(
        creditor,
        debtor,
        &ref_digest(&ctx.env, reference),
        &commitment(&ctx.env, 7),
        &amount,
        &due_at,
        &partial_ok,
    );
    c.respond_invoice(&id, &true);
    id
}

/// Build canonical lines (sorted by invoice_id bytes) from (id, applied) pairs.
fn lines(ctx: &Ctx, items: &[(&BytesN<32>, i128)]) -> Vec<PlanLine> {
    let c = ctx.client();
    let mut v: std::vec::Vec<PlanLine> = items
        .iter()
        .map(|(id, applied)| PlanLine {
            invoice_id: (*id).clone(),
            expected_version: c.get_invoice(id).unwrap().version,
            applied: *applied,
        })
        .collect();
    v.sort_by(|x, y| x.invoice_id.to_array().cmp(&y.invoice_id.to_array()));
    let mut out = Vec::new(&ctx.env);
    for l in v {
        out.push_back(l);
    }
    out
}

struct Demo {
    i1: BytesN<32>,
    i2: BytesN<32>,
    i3: BytesN<32>,
}

/// I1: A owes B 10, I2: B owes C 8, I3: C owes A 7 (spec §2).
fn demo(ctx: &Ctx) -> Demo {
    Demo {
        i1: open_invoice(ctx, &ctx.b, &ctx.a, "INV-001", 10 * UNIT),
        i2: open_invoice(ctx, &ctx.c, &ctx.b, "INV-002", 8 * UNIT),
        i3: open_invoice(ctx, &ctx.a, &ctx.c, "INV-003", 7 * UNIT),
    }
}

fn demo_plan(ctx: &Ctx, d: &Demo, x: (i128, i128, i128), n: u8) -> BytesN<32> {
    let l = lines(ctx, &[(&d.i1, x.0), (&d.i2, x.1), (&d.i3, x.2)]);
    ctx.client().propose(&ctx.a, &nonce(&ctx.env, n), &l, &(NOW + WINDOW))
}

fn approve_all(ctx: &Ctx, plan: &BytesN<32>) {
    let c = ctx.client();
    c.approve(plan, &ctx.a);
    c.approve(plan, &ctx.b);
    c.approve(plan, &ctx.c);
}

/// Invariants from spec §12, checked over the known vault owners.
fn check_invariants(ctx: &Ctx, owners: &[&Address], invoices: &[&BytesN<32>]) {
    let c = ctx.client();
    let mut total = 0i128;
    for o in owners {
        let v = c.get_vault(o);
        assert!(v.available >= 0 && v.locked >= 0);
        total += v.available + v.locked;
    }
    let liability = c.get_liability();
    assert_eq!(total, liability, "Σ(available + locked) == TotalLiability");
    assert!(ctx.tok().balance(&ctx.id) >= liability, "liability ≤ SAC balance");
    for id in invoices {
        let inv = c.get_invoice(id).unwrap();
        assert!(inv.remaining >= 0 && inv.remaining <= inv.face);
        if inv.status == InvoiceStatus::Paid {
            assert_eq!(inv.remaining, 0);
        }
    }
}

// ---------------------------------------------------------------- invoices

#[test]
fn t01_same_reference_different_case_is_one_id() {
    let ctx = setup();
    let c = ctx.client();
    let id = c.create_invoice(
        &ctx.b, &ctx.a, &ref_digest(&ctx.env, "INV-001"), &commitment(&ctx.env, 1),
        &(10 * UNIT), &NOW, &true,
    );
    let expected = c.invoice_id(&ctx.b, &ctx.a, &ref_digest(&ctx.env, " inv-001 "));
    assert_eq!(id, expected, "normalised reference maps to the same ID");
    let again = c.try_create_invoice(
        &ctx.b, &ctx.a, &ref_digest(&ctx.env, " inv-001 "), &commitment(&ctx.env, 1),
        &(10 * UNIT), &NOW, &true,
    );
    assert_eq!(again, Err(Ok(e(Error::DuplicateInvoice))));
}

#[test]
fn t02_third_party_cannot_confirm_for_debtor() {
    let ctx = setup();
    let c = ctx.client();
    let id = c.create_invoice(
        &ctx.b, &ctx.a, &ref_digest(&ctx.env, "INV-001"), &commitment(&ctx.env, 1),
        &(10 * UNIT), &NOW, &true,
    );
    // Only X (a third party) signs: the stored debtor's auth is missing.
    let x = Address::generate(&ctx.env);
    ctx.env.set_auths(&[]);
    ctx.env.mock_auths(&[MockAuth {
        address: &x,
        invoke: &MockAuthInvoke {
            contract: &ctx.id,
            fn_name: "respond_invoice",
            args: (id.clone(), true).into_val(&ctx.env),
            sub_invokes: &[],
        },
    }]);
    assert!(c.try_respond_invoice(&id, &true).is_err());
    assert_eq!(c.get_invoice(&id).unwrap().status, InvoiceStatus::Pending);

    // The real debtor can.
    ctx.env.mock_auths(&[MockAuth {
        address: &ctx.a,
        invoke: &MockAuthInvoke {
            contract: &ctx.id,
            fn_name: "respond_invoice",
            args: (id.clone(), true).into_val(&ctx.env),
            sub_invokes: &[],
        },
    }]);
    c.respond_invoice(&id, &true);
    let inv = c.get_invoice(&id).unwrap();
    assert_eq!(inv.status, InvoiceStatus::Open);
    assert_eq!(inv.version, 2);
}

#[test]
fn t04_invalid_invoice_inputs_rejected() {
    let ctx = setup();
    let c = ctx.client();
    let r = ref_digest(&ctx.env, "INV-X");
    let k = commitment(&ctx.env, 1);
    assert_eq!(c.try_create_invoice(&ctx.b, &ctx.a, &r, &k, &0, &NOW, &true), Err(Ok(e(Error::InvalidAmount))));
    assert_eq!(c.try_create_invoice(&ctx.b, &ctx.a, &r, &k, &-1, &NOW, &true), Err(Ok(e(Error::InvalidAmount))));
    assert_eq!(
        c.try_create_invoice(&ctx.b, &ctx.a, &r, &k, &(1_000_000 * UNIT + 1), &NOW, &true),
        Err(Ok(e(Error::InvalidAmount)))
    );
    assert_eq!(c.try_create_invoice(&ctx.a, &ctx.a, &r, &k, &UNIT, &NOW, &true), Err(Ok(e(Error::SameParty))));
    assert_eq!(c.try_create_invoice(&ctx.b, &ctx.a, &r, &k, &UNIT, &0, &true), Err(Ok(e(Error::InvalidDueDate))));
    // Exactly at the cap is fine.
    c.create_invoice(&ctx.b, &ctx.a, &r, &k, &(1_000_000 * UNIT), &NOW, &true);
}

#[test]
fn t05_smallest_unit_round_trips() {
    let ctx = setup();
    let c = ctx.client();
    let id1 = c.create_invoice(&ctx.b, &ctx.a, &ref_digest(&ctx.env, "U-1"), &commitment(&ctx.env, 1), &1, &NOW, &true);
    let id2 = c.create_invoice(&ctx.b, &ctx.a, &ref_digest(&ctx.env, "U-2"), &commitment(&ctx.env, 1), &UNIT, &NOW, &true);
    assert_eq!(c.get_invoice(&id1).unwrap().face, 1);
    assert_eq!(c.get_invoice(&id2).unwrap().face, 10_000_000);
}

#[test]
fn reject_void_and_dispute_paths() {
    let ctx = setup();
    let c = ctx.client();
    let k = commitment(&ctx.env, 1);
    let r1 = c.create_invoice(&ctx.b, &ctx.a, &ref_digest(&ctx.env, "R-1"), &k, &UNIT, &NOW, &true);
    c.respond_invoice(&r1, &false);
    assert_eq!(c.get_invoice(&r1).unwrap().status, InvoiceStatus::Rejected);
    assert_eq!(c.try_respond_invoice(&r1, &true), Err(Ok(e(Error::InvalidStatus))));

    let r2 = c.create_invoice(&ctx.b, &ctx.a, &ref_digest(&ctx.env, "R-2"), &k, &UNIT, &NOW, &true);
    c.void_pending(&r2);
    assert_eq!(c.get_invoice(&r2).unwrap().status, InvoiceStatus::Voided);
    assert_eq!(c.try_void_pending(&r2), Err(Ok(e(Error::InvalidStatus))));

    let r3 = open_invoice(&ctx, &ctx.b, &ctx.a, "R-3", UNIT);
    let reason = commitment(&ctx.env, 9);
    assert_eq!(c.try_dispute(&r3, &ctx.c, &reason), Err(Ok(e(Error::NotParty))));
    c.dispute(&r3, &ctx.a, &reason);
    let inv = c.get_invoice(&r3).unwrap();
    assert_eq!(inv.status, InvoiceStatus::Disputed);
    assert_eq!(inv.remaining, UNIT, "dispute never erases debt");
}

// ---------------------------------------------------------------- vault

#[test]
fn deposit_withdraw_auth_tree() {
    let ctx = setup();
    let c = ctx.client();
    c.deposit(&ctx.a, &(2 * UNIT));
    // Exactly one root auth by A for deposit, with the SAC transfer nested under it.
    assert_eq!(
        ctx.env.auths(),
        std::vec![(
            ctx.a.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    ctx.id.clone(),
                    symbol_short!("deposit"),
                    (ctx.a.clone(), 2 * UNIT).into_val(&ctx.env),
                )),
                sub_invocations: std::vec![AuthorizedInvocation {
                    function: AuthorizedFunction::Contract((
                        ctx.token.clone(),
                        symbol_short!("transfer"),
                        (ctx.a.clone(), ctx.id.clone(), 2 * UNIT).into_val(&ctx.env),
                    )),
                    sub_invocations: std::vec![],
                }],
            }
        )]
    );
    assert_eq!(c.get_vault(&ctx.a).available, 2 * UNIT);
    c.withdraw(&ctx.a, &UNIT);
    assert_eq!(ctx.tok().balance(&ctx.a), 4 * UNIT);
    assert_eq!(c.try_withdraw(&ctx.a, &(2 * UNIT)), Err(Ok(e(Error::InsufficientAvailable))));
    assert_eq!(c.try_deposit(&ctx.a, &0), Err(Ok(e(Error::InvalidAmount))));
    check_invariants(&ctx, &[&ctx.a, &ctx.b, &ctx.c], &[]);
}

#[test]
fn withdraw_by_someone_else_is_refused() {
    let ctx = setup();
    let c = ctx.client();
    c.deposit(&ctx.a, &UNIT);
    ctx.env.set_auths(&[]);
    ctx.env.mock_auths(&[MockAuth {
        address: &ctx.b,
        invoke: &MockAuthInvoke {
            contract: &ctx.id,
            fn_name: "withdraw",
            args: (ctx.a.clone(), UNIT).into_val(&ctx.env),
            sub_invokes: &[],
        },
    }]);
    assert!(c.try_withdraw(&ctx.a, &UNIT).is_err());
    assert_eq!(c.get_vault(&ctx.a).available, UNIT);
}

#[test]
fn t07_locked_funds_cannot_be_withdrawn_until_cancel() {
    let ctx = setup();
    let c = ctx.client();
    let d = demo(&ctx);
    c.deposit(&ctx.a, &UNIT);
    let p = demo_plan(&ctx, &d, (8 * UNIT, 8 * UNIT, 7 * UNIT), 1);
    c.approve(&p, &ctx.a);
    let v = c.get_vault(&ctx.a);
    assert_eq!((v.available, v.locked), (0, UNIT));
    assert_eq!(c.try_withdraw(&ctx.a, &UNIT), Err(Ok(e(Error::InsufficientAvailable))));
    assert_eq!(c.cancel(&p, &ctx.b), UNIT);
    let v = c.get_vault(&ctx.a);
    assert_eq!((v.available, v.locked), (UNIT, 0));
    c.withdraw(&ctx.a, &UNIT);
    assert_eq!(ctx.tok().balance(&ctx.a), 5 * UNIT);
    check_invariants(&ctx, &[&ctx.a, &ctx.b, &ctx.c], &[&d.i1, &d.i2, &d.i3]);
}

#[test]
fn t26_direct_transfer_is_surplus_not_credit() {
    let ctx = setup();
    let c = ctx.client();
    c.deposit(&ctx.a, &UNIT);
    ctx.tok().transfer(&ctx.b, &ctx.id, &(2 * UNIT));
    assert_eq!(c.get_surplus(), 2 * UNIT);
    assert_eq!(c.get_vault(&ctx.b).available, 0);
    assert_eq!(c.get_liability(), UNIT);
    assert_eq!(c.try_withdraw(&ctx.b, &1), Err(Ok(e(Error::InsufficientAvailable))));
}

// ---------------------------------------------------------------- canonical scenario

/// Five funding levels from spec §2, scaled 1:1000 (A funds 0 … 3 USDC).
#[test]
fn t10_t11_t12_five_funding_levels() {
    // (A funds, x1, x2, x3, residual I1/I2/I3, B receives, C receives)
    let cases: [(i128, [i128; 3], [i128; 3], i128, i128); 5] = [
        (0, [70, 70, 70], [30, 10, 0], 0, 0),
        (5, [75, 75, 70], [25, 5, 0], 0, 5),
        (10, [80, 80, 70], [20, 0, 0], 0, 10),
        (20, [90, 80, 70], [10, 0, 0], 10, 10),
        (30, [100, 80, 70], [0, 0, 0], 20, 10),
    ];
    let tenth = UNIT / 10;
    for (k, (fund, x, residual, b_gets, c_gets)) in cases.iter().enumerate() {
        let ctx = setup();
        let c = ctx.client();
        let d = demo(&ctx);
        if *fund > 0 {
            c.deposit(&ctx.a, &(fund * tenth));
        }
        let bal_b = ctx.tok().balance(&ctx.b);
        let bal_c = ctx.tok().balance(&ctx.c);
        let p = demo_plan(&ctx, &d, (x[0] * tenth, x[1] * tenth, x[2] * tenth), k as u8);
        approve_all(&ctx, &p);
        assert_eq!(c.get_plan(&p).unwrap().status, PlanStatus::Ready);
        let rcpt = c.settle(&p);

        let g: i128 = x.iter().sum::<i128>() * tenth;
        assert_eq!(rcpt.total_applied, g, "case {k}: G");
        assert_eq!(rcpt.total_paid, fund * tenth, "case {k}: L");
        for (id, res) in [(&d.i1, residual[0]), (&d.i2, residual[1]), (&d.i3, residual[2])] {
            let inv = c.get_invoice(id).unwrap();
            assert_eq!(inv.remaining, res * tenth, "case {k}: residual");
            let want = if res == 0 { InvoiceStatus::Paid } else { InvoiceStatus::Partial };
            assert_eq!(inv.status, want);
            assert_eq!(inv.lock_plan, None);
        }
        assert_eq!(ctx.tok().balance(&ctx.b) - bal_b, b_gets * tenth, "case {k}: B payout");
        assert_eq!(ctx.tok().balance(&ctx.c) - bal_c, c_gets * tenth, "case {k}: C payout");
        assert_eq!(c.get_vault(&ctx.a).locked, 0);
        assert_eq!(c.get_liability(), 0);
        assert_eq!(ctx.tok().balance(&ctx.id), 0);
        check_invariants(&ctx, &[&ctx.a, &ctx.b, &ctx.c], &[&d.i1, &d.i2, &d.i3]);
    }
}

#[test]
fn t11_zero_funding_moves_no_tokens() {
    let ctx = setup();
    let c = ctx.client();
    let d = demo(&ctx);
    let p = demo_plan(&ctx, &d, (7 * UNIT, 7 * UNIT, 7 * UNIT), 1);
    approve_all(&ctx, &p);
    c.settle(&p);
    // No SAC transfer happened in the settle invocation.
    let token_events = ctx.env.events().all().filter_by_contract(&ctx.token);
    assert_eq!(token_events.events().len(), 0);
    let own = ctx.env.events().all().filter_by_contract(&ctx.id);
    assert_eq!(own.events().len(), 1, "only the Settled event");
    assert_eq!(c.get_invoice(&d.i1).unwrap().remaining, 3 * UNIT);
    assert_eq!(c.get_invoice(&d.i2).unwrap().remaining, UNIT);
    assert_eq!(c.get_invoice(&d.i3).unwrap().remaining, 0);
}

#[test]
fn t08_zero_net_member_approves_without_lock() {
    let ctx = setup();
    let c = ctx.client();
    let d = demo(&ctx);
    c.deposit(&ctx.a, &UNIT);
    let p = demo_plan(&ctx, &d, (8 * UNIT, 8 * UNIT, 7 * UNIT), 1);
    let bal_b = ctx.tok().balance(&ctx.b);
    c.approve(&p, &ctx.b);
    let plan = c.get_plan(&p).unwrap();
    let idx = plan.members.first_index_of(&ctx.b).unwrap();
    assert_eq!(plan.nets.get(idx).unwrap(), 0);
    assert_eq!(plan.approvals & (1 << idx), 1 << idx);
    assert_eq!(c.get_vault(&ctx.b).locked, 0);
    assert_eq!(ctx.tok().balance(&ctx.b), bal_b);
}

#[test]
fn t09_settle_without_all_approvals_changes_nothing() {
    let ctx = setup();
    let c = ctx.client();
    let d = demo(&ctx);
    c.deposit(&ctx.a, &UNIT);
    let p = demo_plan(&ctx, &d, (8 * UNIT, 8 * UNIT, 7 * UNIT), 1);
    c.approve(&p, &ctx.a);
    c.approve(&p, &ctx.c);
    assert_eq!(c.try_settle(&p), Err(Ok(e(Error::NotReady))));
    assert_eq!(c.get_invoice(&d.i1).unwrap().remaining, 10 * UNIT);
    assert_eq!(c.get_invoice(&d.i1).unwrap().lock_plan, None);
    assert_eq!(ctx.tok().balance(&ctx.id), UNIT);
}

#[test]
fn t13_ineligible_lines_cannot_be_proposed() {
    let ctx = setup();
    let c = ctx.client();
    let d = demo(&ctx);
    c.dispute(&d.i2, &ctx.b, &commitment(&ctx.env, 3));
    let l = lines(&ctx, &[(&d.i1, 8 * UNIT), (&d.i2, 8 * UNIT), (&d.i3, 7 * UNIT)]);
    assert_eq!(
        c.try_propose(&ctx.a, &nonce(&ctx.env, 1), &l, &(NOW + WINDOW)),
        Err(Ok(e(Error::Disputed)))
    );
    // A pending (unconfirmed) invoice is not eligible either.
    let pending = c.create_invoice(
        &ctx.b, &ctx.c, &ref_digest(&ctx.env, "P-1"), &commitment(&ctx.env, 1),
        &UNIT, &NOW, &true,
    );
    let l = lines(&ctx, &[(&pending, UNIT)]);
    assert_eq!(
        c.try_propose(&ctx.b, &nonce(&ctx.env, 2), &l, &(NOW + WINDOW)),
        Err(Ok(e(Error::InvalidStatus)))
    );
}

#[test]
fn t14_two_plans_one_lock_and_stale_version() {
    let ctx = setup();
    let c = ctx.client();
    let d = demo(&ctx);
    let p1 = demo_plan(&ctx, &d, (7 * UNIT, 7 * UNIT, 7 * UNIT), 1);
    let p2 = demo_plan(&ctx, &d, (7 * UNIT, 7 * UNIT, 7 * UNIT), 2);
    assert_ne!(p1, p2, "new nonce, new hash");
    c.approve(&p2, &ctx.a);
    c.approve(&p2, &ctx.b);
    approve_all(&ctx, &p1);
    assert_eq!(c.get_invoice(&d.i1).unwrap().lock_plan, Some(p1.clone()));
    // p2's last approval would need the same invoices: refused while p1 holds them.
    assert_eq!(c.try_approve(&p2, &ctx.c), Err(Ok(e(Error::InvoiceLocked))));
    c.settle(&p1);
    // After p1 settles the versions moved on: p2 can never become Ready.
    assert_eq!(c.try_approve(&p2, &ctx.c), Err(Ok(e(Error::StaleVersion))));
    assert_eq!(c.try_settle(&p2), Err(Ok(e(Error::NotReady))));
}

#[test]
fn t15_no_double_approve_or_settle() {
    let ctx = setup();
    let c = ctx.client();
    let d = demo(&ctx);
    c.deposit(&ctx.a, &(2 * UNIT));
    let p = demo_plan(&ctx, &d, (8 * UNIT, 8 * UNIT, 7 * UNIT), 1);
    c.approve(&p, &ctx.a);
    assert_eq!(c.try_approve(&p, &ctx.a), Err(Ok(e(Error::AlreadyApproved))));
    assert_eq!(c.get_vault(&ctx.a).locked, UNIT, "locked once");
    c.approve(&p, &ctx.b);
    c.approve(&p, &ctx.c);
    c.settle(&p);
    assert_eq!(c.try_settle(&p), Err(Ok(e(Error::AlreadySettled))));
    assert_eq!(c.try_approve(&p, &ctx.a), Err(Ok(e(Error::AlreadySettled))));
    assert_eq!(c.try_cancel(&p, &ctx.a), Err(Ok(e(Error::AlreadySettled))));
    let v = c.get_vault(&ctx.a);
    assert_eq!((v.available, v.locked), (UNIT, 0));
    assert_eq!(c.get_invoice(&d.i1).unwrap().remaining, 2 * UNIT, "reduced once");
}

#[test]
fn t16_expiry_boundaries() {
    // just before expiry: settle succeeds
    let ctx = setup();
    let d = demo(&ctx);
    let p = demo_plan(&ctx, &d, (7 * UNIT, 7 * UNIT, 7 * UNIT), 1);
    approve_all(&ctx, &p);
    ctx.env.ledger().set_timestamp(NOW + WINDOW - 1);
    assert_eq!(ctx.client().try_expire(&p), Err(Ok(e(Error::NotExpired))));
    ctx.client().settle(&p);

    // exactly at expiry: settle refused, expire allowed and releases funds
    let ctx = setup();
    let c = ctx.client();
    let d = demo(&ctx);
    c.deposit(&ctx.a, &UNIT);
    let p = demo_plan(&ctx, &d, (8 * UNIT, 8 * UNIT, 7 * UNIT), 1);
    approve_all(&ctx, &p);
    ctx.env.ledger().set_timestamp(NOW + WINDOW);
    assert_eq!(c.try_settle(&p), Err(Ok(e(Error::Expired))));
    assert_eq!(c.expire(&p), UNIT);
    assert_eq!(c.get_vault(&ctx.a).available, UNIT);
    assert_eq!(c.get_invoice(&d.i1).unwrap().lock_plan, None);
    assert_eq!(c.try_expire(&p), Err(Ok(e(Error::Expired))));

    // after expiry: approve refused, expire allowed
    let ctx = setup();
    let c = ctx.client();
    let d = demo(&ctx);
    let p = demo_plan(&ctx, &d, (7 * UNIT, 7 * UNIT, 7 * UNIT), 1);
    ctx.env.ledger().set_timestamp(NOW + WINDOW + 60);
    assert_eq!(c.try_approve(&p, &ctx.a), Err(Ok(e(Error::Expired))));
    c.expire(&p);
    assert_eq!(c.get_plan(&p).unwrap().status, PlanStatus::Expired);
}

#[test]
fn t17_failed_payout_reverts_everything() {
    let ctx = setup();
    let c = ctx.client();
    let d = demo(&ctx);
    c.deposit(&ctx.a, &UNIT);
    let p = demo_plan(&ctx, &d, (8 * UNIT, 8 * UNIT, 7 * UNIT), 1);
    approve_all(&ctx, &p);
    // C cannot receive the token (deauthorised trustline/balance).
    ctx.sac().set_authorized(&ctx.c, &false);
    assert!(c.try_settle(&p).is_err());
    let plan = c.get_plan(&p).unwrap();
    assert_eq!(plan.status, PlanStatus::Ready, "still Ready");
    assert_eq!(c.get_vault(&ctx.a).locked, UNIT, "reservation kept");
    assert_eq!(c.get_invoice(&d.i1).unwrap().remaining, 10 * UNIT, "no invoice change");
    assert!(c.get_receipt(&p).is_none());
    // Fix the receiver and retry before expiry.
    ctx.sac().set_authorized(&ctx.c, &true);
    c.settle(&p);
    assert_eq!(c.get_invoice(&d.i1).unwrap().remaining, 2 * UNIT);
}

#[test]
fn t18_independent_groups() {
    let ctx = setup();
    let c = ctx.client();
    let d = demo(&ctx);
    let dd = Address::generate(&ctx.env);
    let ee = Address::generate(&ctx.env);
    let j1 = open_invoice(&ctx, &ee, &dd, "G2-001", 5 * UNIT);
    let j2 = open_invoice(&ctx, &dd, &ee, "G2-002", 4 * UNIT);
    let p1 = demo_plan(&ctx, &d, (7 * UNIT, 7 * UNIT, 7 * UNIT), 1);
    let l2 = lines(&ctx, &[(&j1, 4 * UNIT), (&j2, 4 * UNIT)]);
    let p2 = c.propose(&dd, &nonce(&ctx.env, 2), &l2, &(NOW + WINDOW));
    c.approve(&p2, &dd); // E never approves
    approve_all(&ctx, &p1);
    c.settle(&p1);
    assert_eq!(c.get_plan(&p1).unwrap().status, PlanStatus::Settled);
    assert_eq!(c.get_plan(&p2).unwrap().status, PlanStatus::Approving);
    assert_eq!(c.get_invoice(&j1).unwrap().remaining, 5 * UNIT);
    assert_eq!(c.get_invoice(&j2).unwrap().remaining, 4 * UNIT);
    assert_eq!(c.try_settle(&p2), Err(Ok(e(Error::NotReady))));
}

#[test]
fn t23_full_only_not_due_and_duplicate_lines() {
    let ctx = setup();
    let c = ctx.client();
    let full = open_invoice_with(&ctx, &ctx.b, &ctx.a, "F-1", 5 * UNIT, NOW - 10, false);
    let future = open_invoice_with(&ctx, &ctx.a, &ctx.b, "F-2", 5 * UNIT, NOW + 86_400, true);
    let partial = open_invoice(&ctx, &ctx.a, &ctx.b, "F-3", 5 * UNIT);
    let n = nonce(&ctx.env, 1);
    let exp = NOW + WINDOW;

    let l = lines(&ctx, &[(&full, 2 * UNIT), (&partial, 2 * UNIT)]);
    assert_eq!(c.try_propose(&ctx.a, &n, &l, &exp), Err(Ok(e(Error::PartialDenied))));
    let l = lines(&ctx, &[(&full, 5 * UNIT), (&partial, 5 * UNIT)]);
    c.propose(&ctx.a, &n, &l, &exp); // full amount is fine

    let l = lines(&ctx, &[(&future, UNIT), (&full, UNIT)]);
    assert_eq!(c.try_propose(&ctx.a, &nonce(&ctx.env, 2), &l, &exp), Err(Ok(e(Error::NotDue))));

    let mut dup = Vec::new(&ctx.env);
    let line = lines(&ctx, &[(&partial, UNIT)]).get(0).unwrap();
    dup.push_back(line.clone());
    dup.push_back(line);
    assert_eq!(c.try_propose(&ctx.a, &nonce(&ctx.env, 3), &dup, &exp), Err(Ok(e(Error::DuplicateLine))));

    let sorted = lines(&ctx, &[(&full, 5 * UNIT), (&partial, 5 * UNIT)]);
    let mut rev = Vec::new(&ctx.env);
    rev.push_back(sorted.get(1).unwrap());
    rev.push_back(sorted.get(0).unwrap());
    assert_eq!(c.try_propose(&ctx.a, &nonce(&ctx.env, 4), &rev, &exp), Err(Ok(e(Error::InvalidOrder))));

    let l = lines(&ctx, &[(&partial, 6 * UNIT)]);
    assert_eq!(
        c.try_propose(&ctx.a, &nonce(&ctx.env, 5), &l, &exp),
        Err(Ok(e(Error::AppliedExceedsRemaining)))
    );
    assert_eq!(
        c.try_propose(&ctx.a, &nonce(&ctx.env, 6), &Vec::new(&ctx.env), &exp),
        Err(Ok(e(Error::EmptyPlan)))
    );
}

#[test]
fn t25_line_limit_boundary() {
    let ctx = setup();
    let c = ctx.client();
    let d4 = Address::generate(&ctx.env);
    let parties = [&ctx.a, &ctx.b, &ctx.c, &d4];
    let mut ids = std::vec::Vec::new();
    for i in 0..7usize {
        let cr = parties[i % 4];
        let de = parties[(i + 1) % 4];
        ids.push(open_invoice(&ctx, cr, de, &std::format!("LIM-{i}"), UNIT));
    }
    let six: std::vec::Vec<(&BytesN<32>, i128)> = ids[..6].iter().map(|i| (i, UNIT)).collect();
    let seven: std::vec::Vec<(&BytesN<32>, i128)> = ids.iter().map(|i| (i, UNIT)).collect();
    let exp = NOW + WINDOW;
    c.propose(&ctx.a, &nonce(&ctx.env, 1), &lines(&ctx, &six), &exp);
    assert_eq!(
        c.try_propose(&ctx.a, &nonce(&ctx.env, 2), &lines(&ctx, &seven), &exp),
        Err(Ok(e(Error::TooLarge)))
    );
}

#[test]
fn t27_only_approved_amount_is_spent() {
    let ctx = setup();
    let c = ctx.client();
    let d = demo(&ctx);
    c.deposit(&ctx.a, &(3 * UNIT));
    let p = demo_plan(&ctx, &d, (8 * UNIT, 8 * UNIT, 7 * UNIT), 1);
    approve_all(&ctx, &p);
    c.settle(&p);
    let v = c.get_vault(&ctx.a);
    assert_eq!((v.available, v.locked), (2 * UNIT, 0));
    assert_eq!(c.get_liability(), 2 * UNIT);
    check_invariants(&ctx, &[&ctx.a, &ctx.b, &ctx.c], &[&d.i1, &d.i2, &d.i3]);
}

#[test]
fn t28_cancel_and_approve_ordering() {
    let ctx = setup();
    let c = ctx.client();
    let d = demo(&ctx);
    c.deposit(&ctx.a, &UNIT);
    let p = demo_plan(&ctx, &d, (8 * UNIT, 8 * UNIT, 7 * UNIT), 1);
    c.approve(&p, &ctx.a);
    c.cancel(&p, &ctx.c);
    assert_eq!(c.try_approve(&p, &ctx.b), Err(Ok(e(Error::Cancelled))));
    assert_eq!(c.try_settle(&p), Err(Ok(e(Error::Cancelled))));
    assert_eq!(c.try_cancel(&p, &ctx.a), Err(Ok(e(Error::Cancelled))));
    let v = c.get_vault(&ctx.a);
    assert_eq!((v.available, v.locked), (UNIT, 0), "no lock left behind");
    check_invariants(&ctx, &[&ctx.a, &ctx.b, &ctx.c], &[&d.i1, &d.i2, &d.i3]);
}

// ---------------------------------------------------------------- proposal guards

#[test]
fn proposal_guards() {
    let ctx = setup();
    let c = ctx.client();
    let d = demo(&ctx);
    let l = lines(&ctx, &[(&d.i1, 8 * UNIT), (&d.i2, 8 * UNIT), (&d.i3, 7 * UNIT)]);
    let n = nonce(&ctx.env, 1);
    assert_eq!(c.try_propose(&ctx.a, &n, &l, &(NOW + 299)), Err(Ok(e(Error::InvalidExpiry))));
    assert_eq!(c.try_propose(&ctx.a, &n, &l, &(NOW + 86_401)), Err(Ok(e(Error::InvalidExpiry))));
    let outsider = Address::generate(&ctx.env);
    assert_eq!(c.try_propose(&outsider, &n, &l, &(NOW + WINDOW)), Err(Ok(e(Error::NotMember))));
    let p = c.propose(&ctx.a, &n, &l, &(NOW + WINDOW));
    assert_eq!(c.try_propose(&ctx.a, &n, &l, &(NOW + WINDOW)), Err(Ok(e(Error::PlanExists))));
    assert_eq!(c.try_approve(&p, &outsider), Err(Ok(e(Error::NotMember))));
    assert_eq!(c.try_cancel(&p, &outsider), Err(Ok(e(Error::NotMember))));
    // A has no funds: its approval (debit 1) is refused, not silently reduced.
    assert_eq!(c.try_approve(&p, &ctx.a), Err(Ok(e(Error::InsufficientAvailable))));
    // Hash helper matches what propose stored.
    assert_eq!(c.plan_hash(&ctx.a, &n, &l, &(NOW + WINDOW)), p);
    let plan = c.get_plan(&p).unwrap();
    assert_eq!(plan.members.len(), 3);
    let mut sum = 0;
    for x in plan.nets.iter() {
        sum += x;
    }
    assert_eq!(sum, 0);
}

#[test]
fn dispute_blocked_while_locked() {
    let ctx = setup();
    let c = ctx.client();
    let d = demo(&ctx);
    let p = demo_plan(&ctx, &d, (7 * UNIT, 7 * UNIT, 7 * UNIT), 1);
    approve_all(&ctx, &p);
    assert_eq!(c.try_dispute(&d.i1, &ctx.a, &commitment(&ctx.env, 1)), Err(Ok(e(Error::InvoiceLocked))));
    c.cancel(&p, &ctx.a);
    c.dispute(&d.i1, &ctx.a, &commitment(&ctx.env, 1));
}

#[test]
fn settle_needs_no_member_auth() {
    // Anyone who pays the fee can execute once all approvals are stored.
    let ctx = setup();
    let c = ctx.client();
    let d = demo(&ctx);
    let p = demo_plan(&ctx, &d, (7 * UNIT, 7 * UNIT, 7 * UNIT), 1);
    approve_all(&ctx, &p);
    ctx.env.set_auths(&[]);
    c.settle(&p);
    assert!(ctx.env.auths().is_empty(), "settle requires no signature");
}

#[test]
fn constructor_rejects_bad_config() {
    let env = Env::default();
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let mut bad = limits();
    bad.min_window = 0;
    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        env.register(FlowNet, (sac.address(), bad));
    }));
    assert!(r.is_err());
    let _ = vec![&env, 1u32];
}

// ---------------------------------------------------------------- golden vectors

mod golden {
    use super::*;
    use crate::hashing;
    use crate::storage::Config;
    use soroban_sdk::{contract, contractimpl, IntoVal, Val};

    #[contract]
    pub struct Stub;

    #[contractimpl]
    impl Stub {
        pub fn noop() {}
    }

    /// SHA-256("Test SDF Network ; September 2015")
    const TESTNET_ID: [u8; 32] = [
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ];
    const CONTRACT: &str = "CDY7D4PR6HY7D4PR6HY7D4PR6HY7D4PR6HY7D4PR6HY7D4PR6HY7CBWC";
    const TOKEN: &str = "CDS6LZPF4XS6LZPF4XS6LZPF4XS6LZPF4XS6LZPF4XS6LZPF4XS6KCXD";
    const A: &str = "GCQ2DINBUGQ2DINBUGQ2DINBUGQ2DINBUGQ2DINBUGQ2DINBUGQ2DJX7";
    const B: &str = "GCZLFMVSWKZLFMVSWKZLFMVSWKZLFMVSWKZLFMVSWKZLFMVSWKZLFF6T";
    const C: &str = "GDB4HQ6DYPB4HQ6DYPB4HQ6DYPB4HQ6DYPB4HQ6DYPB4HQ6DYPB4H6AC";

    fn hex(b: &BytesN<32>) -> std::string::String {
        b.to_array().iter().map(|x| std::format!("{x:02x}")).collect()
    }

    #[test]
    fn golden_vectors() {
        let env = Env::default();
        env.ledger().set_network_id(TESTNET_ID);
        let contract = Address::from_str(&env, CONTRACT);
        env.register_at(&contract, Stub, ());
        let token = Address::from_str(&env, TOKEN);
        let (a, b, c) = (Address::from_str(&env, A), Address::from_str(&env, B), Address::from_str(&env, C));
        let cfg = Config {
            schema_version: 1,
            token,
            network_id: BytesN::from_array(&env, &TESTNET_ID),
            limits: limits(),
        };

        let refs = [("INV-001", &b, &a, 10 * UNIT, 8 * UNIT), ("INV-002", &c, &b, 8 * UNIT, 8 * UNIT), ("INV-003", &a, &c, 7 * UNIT, 7 * UNIT)];
        let mut inv_json = std::vec::Vec::new();
        let mut rows: std::vec::Vec<(BytesN<32>, i128, i128)> = std::vec::Vec::new();
        for (r, cred, debt, face, applied) in refs.iter() {
            let digest = ref_digest(&env, r);
            let id = env.as_contract(&contract, || hashing::invoice_id(&env, &cfg, cred, debt, &digest));
            inv_json.push(std::format!(
                "    {{ \"reference\": \"{r}\", \"creditor\": \"{}\", \"debtor\": \"{}\", \"ref_digest\": \"{}\", \"invoice_id\": \"{}\" }}",
                if *cred == &a { A } else if *cred == &b { B } else { C },
                if *debt == &a { A } else if *debt == &b { B } else { C },
                hex(&digest),
                hex(&id)
            ));
            rows.push((id, *applied, face - applied));
        }
        rows.sort_by(|x, y| x.0.to_array().cmp(&y.0.to_array()));

        let nonce = BytesN::from_array(&env, &[0x11; 32]);
        let expires_at: u64 = NOW + WINDOW;
        let mut lines = Vec::new(&env);
        for (id, applied, _) in rows.iter() {
            lines.push_back(PlanLine { invoice_id: id.clone(), expected_version: 2, applied: *applied });
        }
        let plan = env.as_contract(&contract, || hashing::plan_hash(&env, &cfg, &a, &nonce, expires_at, &lines));

        let settled_at: u64 = NOW + 60;
        let mut outcome: Vec<Val> = Vec::new(&env);
        for (id, applied, rem) in rows.iter() {
            let row: Vec<Val> = vec![&env, id.into_val(&env), applied.into_val(&env), rem.into_val(&env), 3u64.into_val(&env)];
            outcome.push_back(row.into_val(&env));
        }
        let receipt = env.as_contract(&contract, || hashing::receipt_digest(&env, &plan, settled_at, 23 * UNIT, UNIT, outcome));

        let line_json: std::vec::Vec<std::string::String> = rows
            .iter()
            .map(|(id, applied, rem)| std::format!(
                "      {{ \"invoice_id\": \"{}\", \"expected_version\": \"2\", \"applied\": \"{applied}\", \"remaining_after\": \"{rem}\", \"version_after\": \"3\" }}",
                hex(id)
            ))
            .collect();
        let json = std::format!(
            "{{\n  \"schema_version\": 1,\n  \"note\": \"Generated by cargo test golden_vectors (FLOWNET_WRITE_VECTORS=1). Rust and TypeScript must both reproduce every hash.\",\n  \"network_id\": \"{}\",\n  \"contract\": \"{CONTRACT}\",\n  \"token\": \"{TOKEN}\",\n  \"invoices\": [\n{}\n  ],\n  \"plan\": {{\n    \"proposer\": \"{A}\",\n    \"nonce\": \"{}\",\n    \"expires_at\": \"{expires_at}\",\n    \"lines\": [\n{}\n    ],\n    \"plan_hash\": \"{}\"\n  }},\n  \"receipt\": {{\n    \"settled_at\": \"{settled_at}\",\n    \"total_applied\": \"{}\",\n    \"total_paid\": \"{}\",\n    \"digest\": \"{}\"\n  }}\n}}\n",
            hex(&BytesN::from_array(&env, &TESTNET_ID)),
            inv_json.join(",\n"),
            hex(&nonce),
            line_json.join(",\n"),
            hex(&plan),
            23 * UNIT,
            UNIT,
            hex(&receipt),
        );

        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packages/schema/vectors/golden.json");
        if std::env::var("FLOWNET_WRITE_VECTORS").is_ok() {
            std::fs::write(&path, &json).unwrap();
        } else {
            let on_disk = std::fs::read_to_string(&path).expect("golden.json missing: run with FLOWNET_WRITE_VECTORS=1");
            assert_eq!(on_disk, json, "golden vectors drifted from the contract hashing");
        }
    }
}
