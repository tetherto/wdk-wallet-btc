// Copyright 2024 Tether Operations Limited
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.
'use strict'

import { ValueError } from '@tetherto/wdk-wallet'

// eslint-disable-next-line camelcase
import { sodium_memzero } from 'sodium-universal'

/**
 * The type of script an output locks to. Signers use it for address encoding and message signing only, not PSBT signing.
 *
 * @typedef {"p2pkh" | "p2wpkh"} ScriptType
 *   - "p2pkh": [P2PKH (BIP-44)](https://github.com/bitcoin/bips/blob/master/bip-0044.mediawiki)
 *   - "p2wpkh": [P2WPKH / native SegWit (BIP-84)](https://github.com/bitcoin/bips/blob/master/bip-0084.mediawiki)
 * @todo Add support for P2SH-wrapped SegWit (BIP-49) and BIP-86 (Taproot).
 */

/**
 * The location of a transaction output, given by its transaction id and its index within that transaction.
 *
 * @typedef {Object} OutPoint
 * @property {string} txid - The id of the transaction containing the output (64-char hex, RPC byte order).
 * @property {number} vout - The output index within the transaction.
 */

/**
 * An unspent output as the chain reports it, with its outpoint, value and confirmation height.
 *
 * @typedef {Object} ChainUtxo
 * @property {OutPoint} outpoint - The output's location.
 * @property {bigint} value - The output value in satoshis.
 * @property {number} height - The block height (0 if unconfirmed).
 */

/**
 * The script, address and script type of an unspent output.
 *
 * @typedef {Object} UtxoScript
 * @property {Uint8Array} script - The output's scriptPubKey.
 * @property {string} address - The address the output pays to.
 * @property {ScriptType} scriptType - The type of script the output locks to.
 */

/**
 * A chain UTXO together with its script, address and script type.
 *
 * @typedef {ChainUtxo & UtxoScript} Utxo
 */

/**
 * An output created by a spend plan, with its address and value.
 *
 * @typedef {Object} SpendOutput
 * @property {string} address - The output's address.
 * @property {bigint} value - The output value in satoshis.
 * @property {boolean} [isChange] - True if the output pays back to the wallet.
 */

/**
 * A proposed transaction: its selected inputs, the outputs it creates, and its fee, fee rate and virtual size.
 *
 * @typedef {Object} SpendPlan
 * @property {Utxo[]} inputs - The selected unspent outputs.
 * @property {SpendOutput[]} outputs - All the transaction's outputs, in transaction order.
 * @property {bigint} fee - The fee in satoshis.
 * @property {number} feeRate - The fee rate in sat/vB (may be fractional).
 * @property {number} vsize - The estimated virtual size of the transaction.
 */

/**
 * The key origin of a key.
 *
 * @typedef {Object} KeyOrigin
 * @property {string} masterFingerprint - The fingerprint of the master key (8 hex characters).
 * @property {string} path - The absolute derivation path of the key (e.g. "m/84'/0'/0'/0/0").
 * @property {Uint8Array} pubkey - The compressed public key.
 */

/** @type {ScriptType} */
export const DEFAULT_SCRIPT_TYPE = 'p2wpkh'

export const DEFAULT_NETWORK = 'bitcoin'

const SCRIPT_TYPES = { p2pkh: { purpose: 44 }, p2wpkh: { purpose: 84 } }
const NETWORKS = { bitcoin: { coinType: 0 }, testnet: { coinType: 1 }, regtest: { coinType: 1 } }

const PURPOSES = Object.values(SCRIPT_TYPES).map(({ purpose }) => purpose)
const COIN_TYPES = Object.values(NETWORKS).map(({ coinType }) => coinType)

const HARDENED_OFFSET = 2 ** 31
const PATH_SEGMENT = /^(0|[1-9]\d*)('?)$/
const UNSUPPORTED_PURPOSES = [49, 86]

/**
 * Resolves the network name of a configuration.
 *
 * @param {string} [network] - The configured network (default: "bitcoin").
 * @returns {"bitcoin" | "testnet" | "regtest"} The network name.
 * @throws {ValueError} If the network is given but is not supported.
 */
export function resolveNetwork (network = DEFAULT_NETWORK) {
  if (!Object.hasOwn(NETWORKS, network)) {
    throw new ValueError(`The network '${network}' is not supported.`)
  }

  return network
}

/**
 * Resolves the script type of a configuration.
 *
 * @param {ScriptType} [type] - The configured script type (default: "p2wpkh").
 * @returns {ScriptType} The script type.
 * @throws {ValueError} If the type is given but is not supported.
 */
export function resolveType (type = DEFAULT_SCRIPT_TYPE) {
  if (!Object.hasOwn(SCRIPT_TYPES, type)) {
    throw new ValueError(`The script type '${type}' is not supported.`)
  }

  return type
}

/**
 * Checks that a configuration does not use the removed `bip` option.
 *
 * @param {{ bip?: unknown }} config - The configuration.
 * @throws {ValueError} If the configuration has a `bip` option.
 */
export function assertNoBipOption (config) {
  if (config.bip !== undefined) {
    throw new ValueError("The 'bip' option was removed. Use type: 'p2pkh' (BIP-44) or 'p2wpkh' (BIP-84).")
  }
}

/**
 * Checks that a configuration given along with a signer has no `network` or `type` option, since
 * both are taken from the signer.
 *
 * @internal
 * @param {{ network?: unknown, type?: unknown }} config - The configuration.
 * @throws {ValueError} If the configuration has a `network` or `type` option.
 */
export function assertNoSignerOptions (config) {
  for (const option of ['network', 'type']) {
    if (config[option] !== undefined) {
      throw new ValueError(`The '${option}' option is not accepted with a signer. It is taken from the signer.`)
    }
  }
}

/**
 * A segment of a BIP-32 derivation path.
 *
 * @typedef {Object} PathSegment
 * @property {number} index - The child index, without the hardened offset.
 * @property {boolean} hardened - True if the segment is hardened.
 */

/**
 * Parses a BIP-32 derivation path, either absolute ("m/84'/0'/0'") or relative ("0'/0/1").
 *
 * @param {string} path - The derivation path.
 * @returns {{ absolute: boolean, segments: PathSegment[] }} The parsed path.
 * @throws {ValueError} If a segment is not a canonical decimal index below 2^31, with an optional hardened marker.
 */
export function parsePath (path) {
  if (typeof path !== 'string') {
    throw new ValueError('The derivation path must be a string.')
  }

  const parts = path.split('/')
  const absolute = parts[0] === 'm'

  const segments = (absolute ? parts.slice(1) : parts).map(part => {
    const match = PATH_SEGMENT.exec(part)

    // BIP-32 (https://github.com/bitcoin/bips/blob/master/bip-0032.mediawiki#extended-keys): normal indices are 0 to 2^31-1, and a hardened index i_H is i + 2^31
    // An index must be smaller than 2^31
    const isIndexValid = match !== null && Number(match[1]) < HARDENED_OFFSET
    if (!isIndexValid) {
      throw new ValueError(`The derivation path '${path}' is invalid: '${part}' is not a valid segment.`)
    }

    return { index: Number(match[1]), hardened: match[2] === "'" }
  })

  return { absolute, segments }
}

/**
 * Checks that an absolute derivation path agrees with the resolved network and script type.
 *
 * The purpose names a script type (44' p2pkh, 84' p2wpkh) and the coin type names a network (0' bitcoin, 1' testnet and regtest).
 * Purposes 49' and 86' name script types that are not supported. Other purposes and unhardened segments are not checked.
 *
 * @param {string} path - The absolute derivation path.
 * @param {{ network: "bitcoin" | "testnet" | "regtest", type: ScriptType }} config - The resolved configuration.
 * @throws {ValueError} If the path is invalid or not absolute, or its purpose or coin type disagrees with the configuration.
 */
export function assertPathMatchesConfig (path, { network, type }) {
  const { absolute, segments } = parsePath(path)
  const [purpose, coinType] = segments

  if (!absolute) {
    throw new ValueError(`The path '${path}' must be absolute (start with 'm').`)
  }

  if (purpose?.hardened) {
    if (UNSUPPORTED_PURPOSES.includes(purpose.index)) {
      throw new ValueError(`The path purpose ${purpose.index}' is not supported.`)
    }

    if (PURPOSES.includes(purpose.index) && purpose.index !== SCRIPT_TYPES[type].purpose) {
      throw new ValueError(`The path purpose ${purpose.index}' does not match the type '${type}'.`)
    }
  }

  if (coinType?.hardened && COIN_TYPES.includes(coinType.index) && coinType.index !== NETWORKS[network].coinType) {
    throw new ValueError(`The path coin type ${coinType.index}' does not match the network '${network}'.`)
  }
}

/**
 * Returns the relative BIP derivation path prefix (purpose'/coin_type') for the given configuration.
 *
 * @internal
 * @param {{ network?: string, type?: ScriptType }} [config] - The configuration.
 * @returns {string} The derivation path prefix (e.g. "84'/0'").
 * @throws {ValueError} If the network or type is given but is not supported.
 */
export function getBtcDerivationPathPrefix (config = {}) {
  const { purpose } = SCRIPT_TYPES[resolveType(config.type)]
  const { coinType } = NETWORKS[resolveNetwork(config.network)]
  return `${purpose}'/${coinType}'`
}

/**
 * Derives a child node along a BIP-32 path, zeroing every intermediate node's private key and chain code once its child exists.
 *
 * The given node is never zeroed, and the returned node is the caller's to dispose.
 *
 * The path is validated with {@link parsePath}, similar to `bip32`'s `derivePath` validation.
 *
 * Only the nodes' own buffers are wiped: transient copies made inside `bip32`'s `derive` (e.g. the HMAC output and tweak) are out of reach.
 *
 * @internal
 * @param {import('bip32').BIP32Interface} node - The node to derive from.
 * @param {string} path - The derivation path, absolute ("m/84'/0'/0'") or relative ("0'/0/1").
 * @returns {import('bip32').BIP32Interface} The derived node.
 * @throws {ValueError} If the path is invalid.
 */
export function deriveAndScrub (node, path) {
  let current = node
  try {
    for (const { index, hardened } of parsePath(path).segments) {
      const next = hardened ? current.deriveHardened(index) : current.derive(index)
      if (current !== node) {
        sodium_memzero(current.privateKey)
        sodium_memzero(current.chainCode)
      }
      current = next
    }
  } catch (error) {
    if (current !== node) {
      sodium_memzero(current.privateKey)
      sodium_memzero(current.chainCode)
    }
    throw error
  }

  return current
}
