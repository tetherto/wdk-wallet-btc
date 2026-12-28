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

import { networks } from 'bitcoinjs-lib'
import { fromElectrumUnspent, toSatPerVb, toScriptHash } from './btc-client.js'

/**
 * @typedef {Object} ElectrumWsConfig
 * @property {string} url - The WebSocket URL (e.g., 'wss://electrum.example.com:50004').
 * @property {"bitcoin" | "regtest" | "testnet"} [network] - The network name (default: 'bitcoin').
 */

/** @typedef {import('./btc-client.js').default} IBtcClient */
/** @typedef {import('./btc-client.js').BtcBalance} BtcBalance */
/** @typedef {import('./btc-client.js').BtcHistoryItem} BtcHistoryItem */
/** @typedef {import('../primitives/index.js').ChainUtxo} ChainUtxo */
/** @typedef {import('./mempool-electrum-client.js').ElectrumUnspent} ElectrumUnspent */

const isNodeOrBare =
  typeof Bare !== 'undefined' ||
  (typeof process !== 'undefined' && !!process.versions?.node)

// The 'ws' package negotiates permessage-deflate by default. Turn it off, so a malicious server can't send
// compressed messages that inflate to more memory than the app has (on Bare this crashes the app).
// The built-in WebSocket takes no options, so this only applies to 'ws'.
const WS_PACKAGE_OPTIONS = { perMessageDeflate: false }

let WebSocket = null

let usesWsPackage = false

async function getWebSocket () {
  if (WebSocket) return WebSocket
  if (globalThis.WebSocket) {
    WebSocket = globalThis.WebSocket
  } else if (isNodeOrBare) {
    WebSocket = (await import(/* @vite-ignore */ 'ws')).default
    usesWsPackage = true
  }
  if (!WebSocket) {
    throw new ProviderError('No WebSocket implementation available in this environment.', {
      reason: ProviderErrorReason.NETWORK_ERROR
    })
  }
  return WebSocket
}

/**
 * Electrum client using WebSocket transport.
 *
 * Compatible with browser environments where TCP sockets are not available.
 * Requires an Electrum server that supports WebSocket connections.
 *
 * @implements {IBtcClient}
 */
export default class ElectrumWs {
  /**
   * Creates a new WebSocket Electrum client.
   *
   * @param {ElectrumWsConfig} config - Configuration options.
   */
  constructor (config) {
    const { url, network = 'bitcoin' } = config

    /** @private */
    this._network = networks[network]

    /**
     * @private
     * @type {string}
     */
    this._url = url

    /**
     * @private
     * @type {WebSocket | null}
     */
    this._ws = null

    /**
     * @private
     * @type {number}
     */
    this._requestId = 0

    /**
     * @private
     * @type {Map<number, { resolve: (value: any) => void, reject: (reason: Error) => void }>}
     */
    this._pending = new Map()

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
  async connect () {
    if (this._connected) return
    if (this._connecting) return this._connecting

    const WS = await getWebSocket()

    this._connecting = new Promise((resolve, reject) => {
      this._ws = usesWsPackage ? new WS(this._url, WS_PACKAGE_OPTIONS) : new WS(this._url)

      this._ws.onopen = () => {
        this._connected = true
        resolve()
      }

      this._ws.onerror = (event) => {
        const message = event.message || event.error?.message || 'WebSocket connection failed'
        reject(new ProviderError(message, { reason: ProviderErrorReason.NETWORK_ERROR }))
      }

      this._ws.onclose = () => {
        this._connected = false
        // eslint-disable-next-line no-unused-vars
        for (const [_id, { reject }] of this._pending) {
          reject(new ProviderError('WebSocket connection closed', { reason: ProviderErrorReason.NETWORK_ERROR }))
        }
        this._pending.clear()
      }

      this._ws.onmessage = (event) => {
        this._handleMessage(event.data)
      }
    }).finally(() => {
      this._connecting = null
    })

    return this._connecting
  }

  /** @private */
  _handleMessage (data) {
    let message

    try {
      message = JSON.parse(data)
    } catch (err) {
      console.error('Failed to parse Electrum response:', err)
      return
    }

    if (Array.isArray(message)) {
      for (const msg of message) {
        this._handleSingleMessage(msg)
      }
      return
    }

    this._handleSingleMessage(message)
  }

  /** @private */
  _handleSingleMessage (message) {
    const { id, result, error } = message

    if (id === undefined) {
      return
    }

    const pending = this._pending.get(id)

    if (!pending) {
      console.warn('Received response for unknown request:', id)
      return
    }

    this._pending.delete(id)

    if (error) {
      pending.reject(new ProviderError(error.message || JSON.stringify(error), {
        reason: ProviderErrorReason.INTERNAL_SERVER_ERROR
      }))
    } else {
      pending.resolve(result)
    }
  }

  /** @private */
  async _request (method, params) {
    if (!this._ws || this._ws.readyState !== 1) { // 1 = WebSocket.OPEN
      throw new ProviderError('WebSocket is not connected', {
        reason: ProviderErrorReason.NETWORK_ERROR
      })
    }

    const id = ++this._requestId

    const request = {
      jsonrpc: '2.0',
      id,
      method,
      params
    }

    return new Promise((resolve, reject) => {
      this._pending.set(id, { resolve, reject })
      this._ws.send(JSON.stringify(request))
    })
  }

  /**
   * Closes the connection.
   *
   * @returns {Promise<void>}
   */
  async close () {
    if (this._ws) {
      this._ws.close()
      this._ws = null
    }
    this._pending.clear()
    this._connected = false
    this._connecting = null
  }

  /**
   * Recreates the underlying socket and reinitializes the session.
   *
   * @returns {Promise<void>}
   */
  async reconnect () {
    await this.close()
    await this.connect()
  }

  /**
   * Returns the balance for an address.
   *
   * @param {string} address - The bitcoin address.
   * @returns {Promise<BtcBalance>} The balance information.
   */
  async getBalance (address) {
    return this._request('blockchain.scripthash.get_balance', [toScriptHash(address, this._network)])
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
    const unspent = await this._request('blockchain.scripthash.listunspent', [toScriptHash(address, this._network)])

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
    return this._request('blockchain.scripthash.get_history', [toScriptHash(address, this._network)])
  }

  /**
   * Returns the height of the current best block.
   *
   * @returns {Promise<number>} The current block height.
   */
  async getBlockHeight () {
    const header = await this._request('blockchain.headers.subscribe', [])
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
    return this._request('blockchain.transaction.get', [txHash, false])
  }

  /**
   * Broadcasts a raw transaction to the network.
   *
   * @param {string} rawTx - The raw transaction hex.
   * @returns {Promise<string>} Transaction hash if successful.
   * @see https://electrum.readthedocs.io/en/latest/protocol.html#blockchain-transaction-broadcast
   */
  async broadcast (rawTx) {
    return this._request('blockchain.transaction.broadcast', [rawTx])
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
    const rate = await this._request('blockchain.estimatefee', [blocks])
    if (rate === -1) {
      throw new ProviderError('Fee estimation is unavailable', {
        reason: ProviderErrorReason.INTERNAL_SERVER_ERROR
      })
    }
    return toSatPerVb(rate)
  }
}
