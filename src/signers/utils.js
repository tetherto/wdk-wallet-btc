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

import { toBase64, toHex } from 'uint8array-tools'

import { Output, bitcoinMessage } from '../crypto-engine.js'
import { getDescriptor } from '../primitives/descriptor.js'
import { NoInputsSignedError } from './errors.js'

/** @typedef {import('bitcoinjs-lib').Network} Network */
/** @typedef {import('bitcoinjs-lib').Psbt} Psbt */
/** @typedef {import('./signer-btc.js').BtcSignerConfig} BtcSignerConfig */
/** @typedef {import('../primitives/index.js').ScriptType} ScriptType */
/** @typedef {import('ecpair').ECPairInterface | import('bip32').BIP32Interface} SignerLike */

/**
 * Signs every PSBT input the given leaf key controls, in place.
 *
 * Input matching, previous-output validation and sighash computation are delegated entirely to
 * {@link Psbt#signAllInputs}: any input whose script the key controls gets a partial signature,
 * regardless of its script type. The PSBT is not finalized, to support partially signed
 * workflows (e.g. multisig).
 *
 * @internal
 * @param {Psbt} psbtInstance - The PSBT instance to sign (mutated in place).
 * @param {SignerLike} account - A leaf signer exposing `publicKey` and a `sign` method (e.g. an ECPair or a BIP32 node).
 * @returns {string} The (partially) signed PSBT in base64 format.
 * @throws {NoInputsSignedError} If the signer signs none of the PSBT's inputs.
 */
export function signPsbtWithKey (psbtInstance, account) {
  const pubkey = account && account.publicKey
  if (!pubkey) throw new NoInputsSignedError('The signer has no key to sign with.')

  try {
    psbtInstance.signAllInputs(account)
  } catch (error) {
    if (error.message !== 'No inputs were signed') throw error

    throw new NoInputsSignedError('The signer signed none of the PSBT\'s inputs.', { cause: error })
  }

  return psbtInstance.toBase64()
}

/**
 * Derives a Bitcoin address from a public key.
 *
 * @internal
 * @param {Uint8Array} publicKey - The public key.
 * @param {Network} network - The network configuration.
 * @param {ScriptType} type - The address type.
 * @returns {string} The Bitcoin address.
 */
export function getAddressFromPublicKey (publicKey, network, type) {
  const descriptor = getDescriptor({ type, pubkey: toHex(publicKey) })
  return new Output({ descriptor, network }).getAddress()
}

/**
 * Signs a message.
 *
 * @internal
 * @param {string} message - The message to sign.
 * @param {Uint8Array} privateKey - The private key.
 * @param {ScriptType} type - The address type.
 * @returns {string} The message's signature.
 */
export function signMessage (message, privateKey, type) {
  return toBase64(bitcoinMessage.sign(message, privateKey, true, type === 'p2pkh' ? undefined : { segwitType: 'p2wpkh' }))
}
