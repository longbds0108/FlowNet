use soroban_sdk::{panic_with_error, token, Address, Env};

use crate::errors::Error;
use crate::events;
use crate::storage::{self, add, sub, SCHEMA_VERSION};

/// Pull `amount` from the owner into the contract and credit `available`.
/// Tokens sent to the contract any other way never create withdrawal rights (T26).
pub fn deposit(env: &Env, owner: Address, amount: i128) -> i128 {
    owner.require_auth();
    if amount <= 0 {
        panic_with_error!(env, Error::InvalidAmount);
    }
    let cfg = storage::config(env);
    token::TokenClient::new(env, &cfg.token).transfer(
        &owner,
        &env.current_contract_address(),
        &amount,
    );

    let mut v = storage::vault(env, &owner);
    v.available = add(env, v.available, amount);
    storage::set_vault(env, &owner, &v);
    storage::set_total_liability(env, add(env, storage::total_liability(env), amount));

    events::Deposited { owner, schema_version: SCHEMA_VERSION, amount, available: v.available }
        .publish(env);
    v.available
}

/// Only the owner can withdraw, only from `available`, always to themselves.
/// Needs no coordinator or backend (spec F03, §6.3).
pub fn withdraw(env: &Env, owner: Address, amount: i128) -> i128 {
    owner.require_auth();
    if amount <= 0 {
        panic_with_error!(env, Error::InvalidAmount);
    }
    let mut v = storage::vault(env, &owner);
    if amount > v.available {
        panic_with_error!(env, Error::InsufficientAvailable);
    }
    v.available = sub(env, v.available, amount);
    storage::set_vault(env, &owner, &v);
    storage::set_total_liability(env, sub(env, storage::total_liability(env), amount));

    let cfg = storage::config(env);
    token::TokenClient::new(env, &cfg.token).transfer(
        &env.current_contract_address(),
        &owner,
        &amount,
    );

    events::Withdrawn { owner, schema_version: SCHEMA_VERSION, amount, available: v.available }
        .publish(env);
    v.available
}

/// Available -> Locked for one plan approval.
pub fn lock(env: &Env, owner: &Address, amount: i128) {
    let mut v = storage::vault(env, owner);
    if amount > v.available {
        panic_with_error!(env, Error::InsufficientAvailable);
    }
    v.available = sub(env, v.available, amount);
    v.locked = add(env, v.locked, amount);
    storage::set_vault(env, owner, &v);
}

/// Locked -> Available on cancel / expire.
pub fn release(env: &Env, owner: &Address, amount: i128) {
    let mut v = storage::vault(env, owner);
    if amount > v.locked {
        panic_with_error!(env, Error::ReservationMismatch);
    }
    v.locked = sub(env, v.locked, amount);
    v.available = add(env, v.available, amount);
    storage::set_vault(env, owner, &v);
}

/// Locked -> Spent inside settle. Liability is reduced by the caller once.
pub fn spend(env: &Env, owner: &Address, amount: i128) {
    let mut v = storage::vault(env, owner);
    if amount > v.locked {
        panic_with_error!(env, Error::ReservationMismatch);
    }
    v.locked = sub(env, v.locked, amount);
    storage::set_vault(env, owner, &v);
}

/// Contract token balance minus what it owes depositors. Positive surplus comes
/// from direct transfers and is shown separately, never allocated.
pub fn surplus(env: &Env) -> i128 {
    let cfg = storage::config(env);
    let bal = token::TokenClient::new(env, &cfg.token).balance(&env.current_contract_address());
    sub(env, bal, storage::total_liability(env))
}
