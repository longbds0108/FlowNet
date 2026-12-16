/** Contract error codes (contracts/flownet/src/errors.rs) with user guidance (spec §6.2). */
export interface ErrorInfo {
  name: string
  hint: string
}

export const CONTRACT_ERRORS: Record<number, ErrorInfo> = {
  100: { name: 'InvalidAmount', hint: 'Amount must be a positive integer number of units within the invoice cap. Nothing is rounded.' },
  101: { name: 'WrongToken', hint: 'The token is not a 7-decimal asset. Deployment stopped.' },
  102: { name: 'Overflow', hint: 'Arithmetic would overflow i128. Check the amounts.' },
  103: { name: 'InvalidConfig', hint: 'Contract limits are invalid.' },
  104: { name: 'SameParty', hint: 'Creditor and debtor must be different wallets.' },
  105: { name: 'InvalidDueDate', hint: 'Due date must be a UTC timestamp.' },
  110: { name: 'DuplicateInvoice', hint: 'This wallet pair already has an invoice with that reference.' },
  111: { name: 'Disputed', hint: 'The invoice is disputed. Remove it from the plan.' },
  112: { name: 'NotDue', hint: 'The invoice is not due yet at the ledger time.' },
  113: { name: 'PartialDenied', hint: 'This invoice only allows full settlement of its remaining amount.' },
  114: { name: 'InvoiceNotFound', hint: 'No invoice with this ID on this contract.' },
  115: { name: 'InvalidStatus', hint: 'The invoice is not in a state that allows this action.' },
  116: { name: 'NotParty', hint: 'Only the creditor or the debtor may do this.' },
  117: { name: 'AppliedExceedsRemaining', hint: 'A line applies more than the invoice still owes.' },
  120: { name: 'StaleVersion', hint: 'The invoice changed since the snapshot. Reload and recompute; cancel the old plan if funds are locked.' },
  121: { name: 'InvoiceLocked', hint: 'Another Ready plan holds this invoice. Wait, cancel or expire it.' },
  130: { name: 'InsufficientAvailable', hint: 'Not enough available vault balance. Deposit more or recompute with a lower budget.' },
  131: { name: 'ReservationMismatch', hint: 'Locked funds do not match the plan. Cancel and recompute.' },
  140: { name: 'NotMember', hint: 'This wallet is not a participant of the plan.' },
  141: { name: 'AlreadyApproved', hint: 'This wallet already approved. No new signature is needed.' },
  142: { name: 'MissingApproval', hint: 'Some participants have not approved yet.' },
  150: { name: 'Expired', hint: 'The plan expired. Release funds with expire, then propose again.' },
  151: { name: 'AlreadySettled', hint: 'The plan is settled. Open its receipt.' },
  152: { name: 'NotReady', hint: 'The plan is not Ready: approvals are missing.' },
  153: { name: 'Cancelled', hint: 'The plan was cancelled.' },
  154: { name: 'NotExpired', hint: 'The plan has not reached its expiry yet.' },
  155: { name: 'InvalidExpiry', hint: 'Expiry must be between 5 minutes and 24 hours after proposing.' },
  156: { name: 'PlanNotFound', hint: 'No plan with this hash on this contract.' },
  157: { name: 'PlanExists', hint: 'A plan with this exact content and nonce exists. Use a new nonce.' },
  158: { name: 'Closed', hint: 'The plan is closed.' },
  160: { name: 'TooLarge', hint: 'Too many lines for one plan.' },
  161: { name: 'DuplicateLine', hint: 'An invoice appears twice in the plan.' },
  162: { name: 'InvalidOrder', hint: 'Lines must be sorted by invoice ID bytes.' },
  163: { name: 'Unbalanced', hint: 'Net positions do not sum to zero.' },
  164: { name: 'EmptyPlan', hint: 'A plan needs at least one line.' },
  165: { name: 'TooManyMembers', hint: 'Too many wallets in one plan.' },
  166: { name: 'TooManyReceivers', hint: 'Too many net receivers in one plan.' },
  167: { name: 'NothingToSettle', hint: 'Nothing to settle.' },
  170: { name: 'LiabilityMismatch', hint: 'Contract balance would fall below total liabilities. Aborted.' },
}

/** Extract "Error(Contract, #130)" style codes from RPC/simulation messages. */
export function contractErrorFrom(message: string): (ErrorInfo & { code: number }) | null {
  const m = /Error\(Contract, #(\d+)\)/.exec(message)
  if (!m) return null
  const code = Number(m[1])
  const info = CONTRACT_ERRORS[code]
  return info ? { code, ...info } : { code, name: `Contract#${code}`, hint: 'Unknown contract error.' }
}
