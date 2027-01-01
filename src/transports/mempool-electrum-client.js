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

import { ProviderError, ProviderErrorReason } from '@tetherto/wdk-wallet'

import MempoolClient from '@mempool/electrum-client'
import { networks } from 'bitcoinjs-lib'
import * as tls from 'node:tls'
import { fromElectrumUnspent, toSatPerVb, toScriptHash } from './btc-client.js'

/**
 * @typedef {Object} MempoolElectrumConfig
 * @property {string} host - The Electrum server hostname.
 * @property {number} port - The Electrum server port.
 * @property {'tcp' | 'ssl' | 'tls'} [protocol] - The transport protocol (default: 'tcp').
 * @property {"bitcoin" | "regtest" | "testnet"} [network] - The network name (default: 'bitcoin').
 * @property {number} [maxRetry] - Maximum reconnection attempts (default: 2).
 * @property {number} [retryPeriod] - Delay between reconnection attempts in milliseconds (default: 1000).
 * @property {number} [pingPeriod] - Delay between keep-alive pings in milliseconds (default: 120000).
 * @property {(err: Error | null) => void} [callback] - Called when all retries are exhausted.
 */

/** @typedef {import('./btc-client.js').default} IBtcClient */
/** @typedef {import('./btc-client.js').BtcBalance} BtcBalance */
/** @typedef {import('../primitives/index.js').ChainUtxo} ChainUtxo */

/**
 * An unspent output as an Electrum server reports it, with its transaction hash, output index, value and block height.
 *
 * @typedef {Object} ElectrumUnspent
 * @property {string} tx_hash - The hash of the transaction containing the output.
 * @property {number} tx_pos - The output index within the transaction.
 * @property {number} value - The output value in satoshis.
 * @property {number} height - The block height (0 if unconfirmed).
 */
/** @typedef {import('./btc-client.js').BtcHistoryItem} BtcHistoryItem */

const CERTIFICATE_ERROR_CODES = new Set([
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE'
])

function isCertificateError (error) {
  return CERTIFICATE_ERROR_CODES.has(error?.code) || /certificate/i.test(error?.message || '')
}

/**
 * Converts a failure of the electrum client into a provider error.
 *
 * The client rejects with an `Error` if the connection fails, and with the server's JSON-RPC error, a plain object, if a request fails.
 *
 * @param {unknown} error - The failure.
 * @returns {ProviderError} The provider error.
 */
function toProviderError (error) {
  const reason = error instanceof Error
    ? ProviderErrorReason.NETWORK_ERROR
    : ProviderErrorReason.INTERNAL_SERVER_ERROR

  return new ProviderError(error?.message || JSON.stringify(error), { reason, cause: error })
}

function createSecureTlsModule (host) {
  return {
    connect (options, callback) {
      return tls.connect({
        ...options,
        rejectUnauthorized: true,
        servername: host
      }, callback)
    }
  }
}

/**
 * Electrum client using @mempool/electrum-client.
 *
 * @implements {IBtcClient}
 */
export default class MempoolElectrumClient {
  /**
   * Creates a new Mempool Electrum client.
   *
   * @param {MempoolElectrumConfig} config - Configuration options.
   */
  constructor (config) {
    const {
      host,
      port,
      protocol = 'tcp',
      network = 'bitcoin',
      maxRetry = 2,
      retryPeriod = 1_000,
      pingPeriod = 120_000,
      callback = null
    } = config

    /** @private */
    this._host = host

    /** @private */
    this._protocol = protocol

    /** @private */
    this._network = networks[network]

    /**
     * @private
     * @type {MempoolClient}
     */
    this._client = new MempoolClient(port, host, protocol)

    if (protocol === 'tls' || protocol === 'ssl') {
      const secureTls = createSecureTlsModule(host)
      const initSocket = this._client.initSocket.bind(this._client)

      // @mempool/electrum-client@1.1.9 hardcodes rejectUnauthorized: false
      // in its private TLS wrapper. Keep the replacement scoped to this client.
      const initSecureSocket = (...args) => {
        initSocket(...args)
        this._client.conn._tls = secureTls
      }

      this._client.initSocket = initSecureSocket
      this._client.conn._tls = secureTls
    }

    /**
     * @private
     * @type {{ client: string, version: string }}
     */
    this._electrumConfig = {
      client: '@tetherto/wdk-wallet-btc',
      version: '1.4'
    }

    /**
     * @private
     * @type {{ maxRetry: number, retryPeriod: number, pingPeriod: number, callback: ((err: Error | null) => void) | null }}
     */
    this._persistencePolicy = { maxRetry, retryPeriod, pingPeriod, callback }

    /**
     * @private
     * @type {boolean}
     */
    this._connected = false

    /**
     * @private
     * @type {Promise<void> | null}
     */
    this._connecting = null
  }

  /**
   * Establishes the connection to the Electrum server.
   *
   * @returns {Promise<void>}
   */
  connect () {
    if (this._connected) return Promise.resolve()
    if (this._connecting) return this._connecting

    // A socket that failed can't be used again: on Bare, the next request would wait on it forever.
    if (this._client.status === 0) this._client.initSocket()

    this._connecting = this._client
      .initElectrum(this._electrumConfig, this._persistencePolicy)
      .then(() => {
        this._connected = true
      })
      .catch(error => {
        // After some failures, such as an invalid port, the library still counts itself as connected.
        if (error instanceof Error) this._client.status = 0

        if ((this._protocol !== 'tls' && this._protocol !== 'ssl') || !isCertificateError(error)) throw toProviderError(error)

        const detail = error instanceof Error ? error.message : String(error)
        throw new ProviderError(
          `TLS certificate rejected for ${this._host}: ${detail}`,
          { reason: ProviderErrorReason.NETWORK_ERROR, cause: error }
        )
      })
      .finally(() => {
        this._connecting = null
      })

    return this._connecting
  }

  /**
   * Closes the connection.
   *
   * @returns {Promise<void>}
   */
  async close () {
    this._client.close()
    this._client.reconnect = () => Promise.resolve()
    this._connected = false
    this._connecting = null
  }

  /**
   * Recreates the underlying socket and reinitializes the session.
   *
   * @returns {Promise<void>}
   */
  async reconnect () {
    this._connected = false
    this._connecting = null
    this._client.initSocket()
    await this.connect()
  }

  /**
   * Returns the balance for an address.
   *
   * @param {string} address - The bitcoin address.
   * @returns {Promise<BtcBalance>} The balance information.
   */
  async getBalance (address) {
    return this._request(this._client.blockchainScripthash_getBalance(toScriptHash(address, this._network)))
  }

  /**
   * Returns the unspent transaction outputs (UTXOs) of an address.
   * To select outputs to spend, use {@link IBtcClient#listSpendable}.
   *
   * The Electrum protocol has no confirmation filter, so `confirmed` keeps the UTXOs with a block height.
   *
   * @param {string} address - The bitcoin address.
   * @param {Object} [opts] - The options.
   * @param {boolean} [opts.confirmed] - If true, only UTXOs included in a block are returned. Otherwise, confirmed and unconfirmed UTXOs are returned (default: false).
   * @returns {Promise<ChainUtxo[]>} List of UTXOs.
   */
  async listUnspent (address, { confirmed = false } = {}) {
    /** @type {ElectrumUnspent[]} */
    const unspent = await this._request(this._client.blockchainScripthash_listunspent(toScriptHash(address, this._network)))

    const utxos = confirmed ? unspent.filter(({ height }) => height > 0) : unspent

    return fromElectrumUnspent(utxos)
  }

  /**
   * Returns the UTXOs of an address that can be spent: confirmed and not spent by a transaction in the mempool.
   * Use this to select the outputs of a new transaction.
   *
   * Electrum servers omit outputs spent in the mempool, so the confirmed UTXOs are the spendable ones.
   *
   * @param {string} address - The bitcoin address.
   * @returns {Promise<ChainUtxo[]>} List of spendable UTXOs.
   */
  async listSpendable (address) {
    // The server already omits mempool-spent outputs, so only the unconfirmed ones are left to filter out
    // Checked against the ElectrumX docs (https://electrumx.readthedocs.io/en/latest/protocol-methods.html#blockchain-scripthash-listunspent) and electrs v0.10
    return this.listUnspent(address, { confirmed: true })
  }

  /**
   * Returns transaction history for an address.
   *
   * @param {string} address - The bitcoin address.
   * @returns {Promise<BtcHistoryItem[]>} List of transactions.
   */
  async getHistory (address) {
    return this._request(this._client.blockchainScripthash_getHistory(toScriptHash(address, this._network)))
  }

  /**
   * Returns the height of the current best block.
   *
   * @returns {Promise<number>} The current block height.
   */
  async getBlockHeight () {
    const header = await this._request(this._client.blockchainHeaders_subscribe())
    return header.height
  }

  /**
   * Returns a raw transaction.
   *
   * @param {string} txHash - The transaction hash.
   * @returns {Promise<string>} Hex-encoded raw transaction.
   * @see https://electrum.readthedocs.io/en/latest/protocol.html#blockchain-transaction-get
   */
  async getTransaction (txHash) {
    return this._request(this._client.blockchainTransaction_get(txHash))
  }

  /**
   * Broadcasts a raw transaction to the network.
   *
   * @param {string} rawTx - The raw transaction hex.
   * @returns {Promise<string>} Transaction hash if successful.
   * @see https://electrum.readthedocs.io/en/latest/protocol.html#blockchain-transaction-broadcast
   */
  async broadcast (rawTx) {
    // Not converted to a provider error: the failover retries those, so it would send a rejected transaction again.
    return this._client.blockchainTransaction_broadcast(rawTx)
  }

  /**
   * Returns the estimated fee rate.
   *
   * @param {number} blocks - The confirmation target in blocks.
   * @returns {Promise<number>} Fee rate in sat/vB (may be fractional).
   * @throws {ProviderError} If fee estimation is unavailable.
   * @see https://electrum.readthedocs.io/en/latest/protocol.html#blockchain-estimatefee
   */
  async estimateFee (blocks) {
    const rate = await this._request(this._client.blockchainEstimatefee(blocks))
    if (rate === -1) {
      throw new ProviderError('Fee estimation is unavailable', {
        reason: ProviderErrorReason.INTERNAL_SERVER_ERROR
      })
    }
    return toSatPerVb(rate)
  }

  /**
   * Waits for a request to the server, converting its failure into a provider error.
   *
   * @private
   * @template T
   * @param {Promise<T>} request - The pending request.
   * @returns {Promise<T>} The request's result.
   * @throws {ProviderError} If the request fails.
   */
  async _request (request) {
    try {
      return await request
    } catch (error) {
      throw toProviderError(error)
    }
  }
}
