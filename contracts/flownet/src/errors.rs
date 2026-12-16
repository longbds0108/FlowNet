use soroban_sdk::contracterror;

/// Project error codes, grouped as in spec §6.2.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    // 100–109: amounts, token, arithmetic, config
    InvalidAmount = 100,
    WrongToken = 101,
    Overflow = 102,
    InvalidConfig = 103,
    SameParty = 104,
    InvalidDueDate = 105,

    // 110–119: invoice eligibility
    DuplicateInvoice = 110,
    Disputed = 111,
    NotDue = 112,
    PartialDenied = 113,
    InvoiceNotFound = 114,
    InvalidStatus = 115,
    NotParty = 116,
    AppliedExceedsRemaining = 117,

    // 120–129: concurrency
    StaleVersion = 120,
    InvoiceLocked = 121,

    // 130–139: vault
    InsufficientAvailable = 130,
    ReservationMismatch = 131,

    // 140–149: membership and approvals
    NotMember = 140,
    AlreadyApproved = 141,
    MissingApproval = 142,

    // 150–159: plan lifecycle
    Expired = 150,
    AlreadySettled = 151,
    NotReady = 152,
    Cancelled = 153,
    NotExpired = 154,
    InvalidExpiry = 155,
    PlanNotFound = 156,
    PlanExists = 157,
    Closed = 158,

    // 160–169: proposal shape
    TooLarge = 160,
    DuplicateLine = 161,
    InvalidOrder = 162,
    Unbalanced = 163,
    EmptyPlan = 164,
    TooManyMembers = 165,
    TooManyReceivers = 166,
    NothingToSettle = 167,

    // 170: solvency invariant (balance(contract) >= TotalLiability)
    LiabilityMismatch = 170,
}
