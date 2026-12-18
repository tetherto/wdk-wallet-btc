/**
 * Returns the dust limit of an output: the value below which the output costs more to spend than the dust relay fee rate allows.
 *
 * Follows Bitcoin Core's `GetDustThreshold`. The size is the serialized output plus the input that would spend it, which is estimated
 * as a single-signature spend, with the witness discount applied to the unlock bytes of witness programs.
 *
 * Deliberately stricter than Core for witness programs: the discounted unlock bytes are rounded up where Core rounds down, so the limit
 * is never below Core's (P2WPKH is 297 where Core's is 294). This matches `@bitcoinerlab/coinselect`, whose change-dust decisions
 * would otherwise disagree with this limit. Do not change the rounding to match Core.
 *
 * @param {Uint8Array} script - The output's scriptPubKey.
 * @returns {bigint} The dust limit in satoshis.
 */
export function getDustLimit(script: Uint8Array): bigint;
/**
 * Returns the highest dust limit among the outputs that can be paid to an address.
 *
 * Spending a non-witness output costs the most, and P2PKH has the longest non-witness script that has an address.
 * Witness programs are at most 42 bytes long and stay below it.
 *
 * @returns {bigint} The dust limit in satoshis.
 */
export function getMaxDustLimit(): bigint;
export const WITNESS_SCALE_FACTOR: 4;
export const MAX_STANDARD_TX_WEIGHT: 400000;
export const MAX_STANDARD_TX_VSIZE: number;
