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

import { NotImplementedError } from '@tetherto/wdk-wallet'
import { address as btcAddress } from 'bitcoinjs-lib'
import { sha256 } from '@noble/hashes/sha2.js'
import { toHex } from 'uint8array-tools'

/** @typedef {import('@tetherto/wdk-wallet').ProviderError} ProviderError */
/** @typedef {import('../primitives/index.js').ChainUtxo} ChainUtxo */
/** @typedef {import('./mempool-electrum-client.js').ElectrumUnspent} ElectrumUnspent */

/**
 * @typedef {Object} BtcClientConfig
 * @property {number} [timeout] - Connection timeout in milliseconds (default: 15_000).
 */

/**
 * @typedef {Object} BtcBalance
 * @property {number} confirmed - Confirmed balance in satoshis.
 * @property {number} [unconfirmed] - Unconfirmed balance in satoshis.
 * @property {number} [unconfirmedOutgoing] - Amount leaving the address through unconfirmed transactions, in satoshis.
 *   Clients that implement this should follow the same trust rule as {@link BlockbookClient}'s `getUnconfirmedOutgoing`,
 *   so `getBalance()` behaves consistently regardless of which client backs it.
 */

/**
 * @typedef {Object} BtcHistoryItem
 * @property {string} tx_hash - The transaction hash.
 * @property {number} height - The block height (0 or negative if unconfirmed).
 */

/** @interface */
export default class IBtcClient {
  /**
   * Closes the connection.
   *
   * @returns {Promise<void>}
   */
  async close () {
    throw new NotImplementedError('close()')
  }

  /**
   * Recreates the underlying socket and reinitializes the session.
   *
   * @returns {Promise<void>}
   */
  async reconnect () {
    throw new NotImplementedError('reconnect()')
  }

  /**
   * Establishes the connection to the server.
   *
   * @returns {Promise<void>}
   */
  async connect () {
    throw new NotImplementedError('connect()')
  }

  /**
   * Returns the balance for an address.
   *
   * @param {string} address - The bitcoin address.
   * @returns {Promise<BtcBalance>} The balance information.
   */
  async getBalance (address) {
    throw new NotImplementedError('getBalance(address)')
  }

  /**
   * Returns the unspent transaction outputs (UTXOs) of an address.
   * To select outputs to spend, use {@link IBtcClient#listSpendable}.
   *
   * @param {string} address - The bitcoin address.
   * @param {Object} [opts] - The options.
   * @param {boolean} [opts.confirmed] - If true, only UTXOs included in a block are returned. Otherwise, confirmed and unconfirmed UTXOs are returned (default: false).
   * @returns {Promise<ChainUtxo[]>} List of UTXOs.
   */
  async listUnspent (address, { confirmed = false } = {}) {
    throw new NotImplementedError('listUnspent(address, opts)')
  }

  /**
   * Returns the UTXOs of an address that can be spent: confirmed and not spent by a transaction in the mempool.
   * Use this to select the outputs of a new transaction.
   *
   * @param {string} address - The bitcoin address.
   * @returns {Promise<ChainUtxo[]>} List of spendable UTXOs.
   */
  async listSpendable (address) {
    throw new NotImplementedError('listSpendable(address)')
  }

  /**
   * Returns transaction history for an address.
   *
   * @param {string} address - The bitcoin address.
   * @returns {Promise<BtcHistoryItem[]>} List of transactions.
   */
  async getHistory (address) {
    throw new NotImplementedError('getHistory(address)')
  }

  /**
   * Returns the height of the current best block.
   *
   * @returns {Promise<number>} The current block height.
   */
  async getBlockHeight () {
    throw new NotImplementedError('getBlockHeight()')
  }

  /**
   * Returns a raw transaction.
   *
   * @param {string} txHash - The transaction hash.
   * @returns {Promise<string>} Hex-encoded raw transaction.
   * @see https://electrum.readthedocs.io/en/latest/protocol.html#blockchain-transaction-get
   */
  async getTransaction (txHash) {
    throw new NotImplementedError('getTransaction(txHash)')
  }

  /**
   * Broadcasts a raw transaction to the network.
   *
   * @param {string} rawTx - The raw transaction hex.
   * @returns {Promise<string>} Transaction hash if successful.
   * @see https://electrum.readthedocs.io/en/latest/protocol.html#blockchain-transaction-broadcast
   */
  async broadcast (rawTx) {
    throw new NotImplementedError('broadcast(rawTx)')
  }

  /**
   * Returns the estimated fee rate.
   *
   * @param {number} blocks - The confirmation target in blocks.
   * @returns {Promise<number>} Fee rate in sat/vB (may be fractional).
   * @throws {ProviderError} If fee estimation is unavailable.
   */
  async estimateFee (blocks) {
    throw new NotImplementedError('estimateFee(blocks)')
  }
}

/**
 * Converts a bitcoin address to an Electrum-style script hash.
 *
 * @param {string} address - The bitcoin address.
 * @param {import('bitcoinjs-lib').Network} network - The bitcoin network.
 * @returns {string} The reversed SHA-256 hash of the output script, hex-encoded.
 */
export function toScriptHash (address, network) {
  const script = btcAddress.toOutputScript(address, network)
  const hash = sha256(script)
  return toHex(Uint8Array.from(hash).reverse())
}

/**
 * Converts the unspent outputs an Electrum server reports into canonical chain UTXOs.
 *
 * @param {ElectrumUnspent[]} unspent - The unspent outputs as reported by the server.
 * @returns {ChainUtxo[]} The canonical chain UTXOs.
 */
export function fromElectrumUnspent (unspent) {
  return unspent.map(({ tx_hash: txid, tx_pos: vout, value, height }) => ({
    outpoint: { txid, vout },
    value: BigInt(value),
    height
  }))
}

/**
 * Converts a fee rate from BTC/kvB, as `estimatefee` reports it, to sat/vB.
 *
 * Rounds to whole sat/kvB before dividing, which removes float noise and keeps a resolution of 0.001 sat/vB.
 * That is finer than the practical floor of 0.1 sat/vB, so no real fee rate loses precision.
 *
 * @param {number} btcPerKvb - The fee rate in BTC/kvB.
 * @returns {number} The fee rate in sat/vB.
 */
export function toSatPerVb (btcPerKvb) {
  return Math.round(btcPerKvb * 1e8) / 1000
}
