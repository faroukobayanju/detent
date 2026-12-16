use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum VaultError {
    InvalidPqKeyLength = 1,
    InvalidPqSignatureLength = 2,
    VaultFrozen = 3,
    DelegateNotFound = 4,
    DelegateRevoked = 5,
    DelegateExpired = 6,
    UnauthorizedContext = 7,
    TokenNotAllowed = 8,
    RecipientNotAllowed = 9,
    InvalidAmount = 10,
    PerTxLimitExceeded = 11,
    DailyLimitExceeded = 12,
    InvalidDelegateKey = 13,
    SelfCallRequiresMaster = 14,
    PocketNotFound = 15,
}
