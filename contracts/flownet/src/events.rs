//! Contract events (spec §6.2). Topic = event name + the object ID.
//! Data carries schema_version and only the essential figures; tx hash and
//! ledger come from RPC, never from the contract.
use soroban_sdk::{contractevent, Address, BytesN};

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InvCreated {
    #[topic]
    pub id: BytesN<32>,
    pub schema_version: u32,
    pub creditor: Address,
    pub debtor: Address,
    pub amount: i128,
    pub due_at: u64,
    pub version: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InvAccepted {
    #[topic]
    pub id: BytesN<32>,
    pub schema_version: u32,
    pub version: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InvRejected {
    #[topic]
    pub id: BytesN<32>,
    pub schema_version: u32,
    pub version: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InvVoided {
    #[topic]
    pub id: BytesN<32>,
    pub schema_version: u32,
    pub version: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InvDisputed {
    #[topic]
    pub id: BytesN<32>,
    pub schema_version: u32,
    pub actor: Address,
    pub reason_hash: BytesN<32>,
    pub version: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Deposited {
    #[topic]
    pub owner: Address,
    pub schema_version: u32,
    pub amount: i128,
    pub available: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Withdrawn {
    #[topic]
    pub owner: Address,
    pub schema_version: u32,
    pub amount: i128,
    pub available: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Proposed {
    #[topic]
    pub plan: BytesN<32>,
    pub schema_version: u32,
    pub proposer: Address,
    pub expires_at: u64,
    pub lines: u32,
    pub members: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Approved {
    #[topic]
    pub plan: BytesN<32>,
    pub schema_version: u32,
    pub actor: Address,
    pub locked: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Ready {
    #[topic]
    pub plan: BytesN<32>,
    pub schema_version: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Cancelled {
    #[topic]
    pub plan: BytesN<32>,
    pub schema_version: u32,
    pub actor: Address,
    pub released: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Expired {
    #[topic]
    pub plan: BytesN<32>,
    pub schema_version: u32,
    pub released: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Settled {
    #[topic]
    pub plan: BytesN<32>,
    pub schema_version: u32,
    pub digest: BytesN<32>,
    pub total_applied: i128,
    pub total_paid: i128,
}
