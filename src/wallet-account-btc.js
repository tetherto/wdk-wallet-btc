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

import { address as btcAddress, Psbt, Transaction } from 'bitcoinjs-lib'
import { LRUCache } from 'lru-cache'
import { AssertionError, DisposalError, InvalidSignerError, MaximumFeeExceededError, ProviderError, ProviderErrorReason, UnsupportedOperationError, ValueError } from '@tetherto/wdk-wallet'

import PrivateKeySignerBtc from './signers/private-key-signer-btc.js'
import { assertNoBipOption, assertNoSignerOptions, getBtcDerivationPathPrefix } from './primitives/index.js'
import SeedSignerBtc from './signers/seed-signer-btc.js'
import WalletAccountReadOnlyBtc from './wallet-account-read-only-btc.js'
import { compare, toHex } from 'uint8array-tools'
import { BIP32, ecc } from './crypto-engine.js'
import { getAddressScript } from './primitives/descriptor.js'
import { buildPsbt, getSentAmount, getSignedTransactionFee, planSpend, planSweep } from './primitives/psbt.js'

/** @typedef {import('@tetherto/wdk-wallet').IWalletAccount} IWalletAccount */

/** @typedef {import('@tetherto/wdk-wallet').KeyPair} KeyPair */
/** @typedef {import('@tetherto/wdk-wallet').TransferOptions} TransferOptions */
/** @typedef {import('@tetherto/wdk-wallet').TransferResult} TransferResult */

/** @typedef {import('./wallet-account-read-only-btc.js').BtcTransaction} BtcTransaction */
/** @typedef {import('./wallet-account-read-only-btc.js').BtcTransactionResult} BtcTransactionResult */
/** @typedef {import('./wallet-account-read-only-btc.js').BtcWalletConfig} BtcWalletConfig */

/** @typedef {import('./primitives/index.js').Utxo} Utxo */
/** @typedef {import('./primitives/index.js').SpendPlan} SpendPlan */
/** @typedef {import('./primitives/index.js').KeyOrigin} KeyOrigin */

/** @typedef {import('./signers/signer-btc.js').ISignerBtc} ISignerBtc */

/**
 * @typedef {Object} SignerOptions
 * @property {boolean} [shouldWipeSignerOnDisposal] - If true, wipes the signer given at construction on calls to the 'dispose' method.
 */

/**
 * @typedef {Object} BtcTransfer
 * @property {string} txid - The transaction's id.
 * @property {string} address - The user's own address.
 * @property {number} vout - The index of the output in the transaction.
 * @property {number} height - The block height (if unconfirmed, 0).
 * @property {bigint} value - The value of the transfer (in satoshis).
 * @property {"incoming" | "outgoing"} direction - The direction of the transfer.
 * @property {bigint} [fee] - The fee paid for the full transaction (in satoshis).
 * @property {string} [recipient] - The receiving address for outgoing transfers.
 */

const MAX_CACHE_ENTRIES = 1000
const REQUEST_BATCH_SIZE = 64
const POLLING_INTERVAL = 300

/** The derivation path of the first account, relative to the BIP root. */
const DEFAULT_ACCOUNT_PATH = "0'/0/0"

/** @implements {IWalletAccount<string>} */
export default class WalletAccountBtc extends WalletAccountReadOnlyBtc {
  /**
   * Creates a new bitcoin wallet account from a BIP-39 seed, deriving the account's key at the
   * given derivation path.
   *
   * @overload
   * @param {string | Uint8Array} seed - A [BIP-39](https://github.com/bitcoin/bips/blob/master/bip-0039.mediawiki) mnemonic seed phrase, or a raw BIP-32 master seed (16-64 bytes).
   * @param {string} path - The derivation path suffix (e.g. "0'/0/0").
   * @param {BtcWalletConfig} [config] - The configuration object.
   * @throws {ValueError} If the given seed phrase is invalid, or the path, network or type is invalid, or the removed `bip` option is given.
   */

  /**
   * Creates a new bitcoin wallet account from a BIP-39 seed, deriving the account's key at the
   * first account ("0'/0/0") of the configured network and type.
   *
   * @overload
   * @param {string | Uint8Array} seed - A [BIP-39](https://github.com/bitcoin/bips/blob/master/bip-0039.mediawiki) mnemonic seed phrase, or a raw BIP-32 master seed (16-64 bytes).
   * @param {BtcWalletConfig} [config] - The configuration object.
   * @throws {ValueError} If the given seed phrase is invalid, or the network or type is invalid, or the removed `bip` option is given.
   */

  /**
   * Creates a new bitcoin wallet account using a signer.
   *
   * @overload
   * @param {ISignerBtc} signer - The signer.
   * @param {Omit<BtcWalletConfig, 'network' | 'type'> & SignerOptions} [config] - The configuration object. The network and address type are taken from the signer.
   * @throws {ValueError} If a path, a network or a type is given along with the signer, or the removed `bip` option is given.
   */

  constructor (seedOrSigner, pathOrConfig = {}, config = {}) {
    const isSeed = typeof seedOrSigner === 'string' || seedOrSigner instanceof Uint8Array

    let signer, configuration
    if (isSeed) {
      const hasPath = typeof pathOrConfig === 'string'
      const path = hasPath ? pathOrConfig : DEFAULT_ACCOUNT_PATH
      assertNoBipOption(hasPath ? config : pathOrConfig)
      const { network, type, ...accountConfig } = hasPath ? config : pathOrConfig
      signer = new SeedSignerBtc(seedOrSigner, `m/${getBtcDerivationPathPrefix({ network, type })}/${path}`, { network, type })
      configuration = accountConfig
    } else {
      if (typeof pathOrConfig === 'string') {
        throw new ValueError('A path is not accepted with a signer. Use signer.derive(path) instead.')
      }

      assertNoSignerOptions(pathOrConfig)
      const { network, type, ...accountConfig } = pathOrConfig
      signer = seedOrSigner
      configuration = accountConfig
    }

    super(signer.address, { ...configuration, network: signer.network })

    /**
     * If true, disposes the signer on calls to the 'dispose' method.
     *
     * @protected
     * @type {boolean}
     */
    this._shouldWipeSignerOnDisposal = isSeed || Boolean(configuration.shouldWipeSignerOnDisposal)

    /**
     * @private
     * @type {ISignerBtc}
     */
    this._signer = signer
  }

  /**
   * Returns the account's address.
   *
   * @returns {Promise<string>} The account's address.
   */
  async getAddress () {
    return await this._signer.getAddress()
  }

  /**
   * The derivation path of this account, or null if the account's signer is not bound to a
   * derivation position (e.g. private-key signers).
   *
   * @type {string | null}
   */
  get path () {
    return this._signer.path
  }

  /**
   * The account's key pair.
   *
   * The uint8 arrays are bound to the wallet account, so any external change will reflect to the internal representation. For this reason,
   * it's strongly recommended to treat the key pair as a read-only view of the keys. While it's still technically possible to alter their
   * content, client code should never do so.
   *
   * @type {KeyPair | null}
   */
  get keyPair () {
    return this._signer.keyPair
  }

  /**
   * Creates a new bitcoin wallet account from a raw private key.
   *
   * @param {string | Uint8Array} privateKey - The raw private key (hex string or 32 bytes).
   * @param {BtcWalletConfig} [config] - The wallet configuration options.
   * @returns {WalletAccountBtc} The wallet account.
   * @throws {ValueError} If the private key is not 32 bytes, or the removed `bip` option is given.
   */
  static fromPrivateKey (privateKey, config = {}) {
    assertNoBipOption(config)
    const { network, type, ...accountConfig } = config
    const signer = new PrivateKeySignerBtc(privateKey, { network, type })
    return new WalletAccountBtc(signer, { ...accountConfig, shouldWipeSignerOnDisposal: true })
  }

  /**
   * Signs a message.
   *
   * @param {string} message - The message to sign.
   * @returns {Promise<string>} The message's signature.
   * @throws {DisposalError} If the account, or the externally supplied signer it uses, has been disposed.
   */
  async sign (message) {
    this._guardDisposed()

    return this._signer.sign(message)
  }

  /**
   * Signs a transaction.
   *
   * @param {BtcTransaction} tx - The transaction to sign.
   * @returns {Promise<string>} The signed raw transaction as a hex string.
   * @throws {MaximumFeeExceededError} If the transaction's cost exceeds the maximum transaction fee option.
   * @throws {ValueError} If both or neither of `value` and `sendMax` are set, or the amount doesn't clear the dust limit.
   * @throws {TransactionError} If the account has no unspent outputs, or its balance doesn't cover the amount and its fees.
   * @throws {DisposalError} If the account, or the externally supplied signer it uses, has been disposed.
   */
  async signTransaction ({ to, value, feeRate, confirmationTarget = 1, sendMax }) {
    this._guardDisposed()

    this._assertSendMax(value, sendMax)

    const { tx } = await this._buildSignedTransaction({ to, value, feeRate, confirmationTarget, sendMax })

    return tx.hex
  }

  /**
   * Quotes the costs of a send transaction operation.
   *
   * @param {BtcTransaction | string} tx - The transaction, or a signed raw transaction as a hex string.
   * @returns {Promise<Omit<BtcTransactionResult, 'hash'>>} The transaction's quotes.
   * @throws {ValueError} If both or neither of `value` and `sendMax` are set, or the amount doesn't clear the dust limit.
   * @throws {TransactionError} If the account has no unspent outputs, or its balance doesn't cover the amount and its fees.
   */
  async quoteSendTransaction (tx) {
    if (typeof tx === 'string') {
      await this._ensureConnected()

      const transaction = Transaction.fromHex(tx)
      const fee = await this._getSignedTransactionFee(transaction)
      const amount = getSentAmount(transaction.outs, [getAddressScript(await this.getAddress(), this._network)])

      return { fee, amount }
    }

    return await super.quoteSendTransaction(tx)
  }

  /**
   * Sends a transaction.
   *
   * @param {BtcTransaction | string} tx - The transaction, or a signed raw transaction as a hex string.
   * @param {number} [timeoutMs] - Maximum milliseconds to poll for spent inputs to disappear from unspent outputs after broadcast.
   * @returns {Promise<BtcTransactionResult>} The transaction's result.
   * @throws {MaximumFeeExceededError} If the transaction's cost exceeds the maximum transaction fee option.
   * @throws {ValueError} If both or neither of `value` and `sendMax` are set, or the amount doesn't clear the dust limit.
   * @throws {TransactionError} If the account has no unspent outputs, or its balance doesn't cover the amount and its fees.
   * @throws {DisposalError} If the account, or the externally supplied signer it uses, has been disposed.
   */
  async sendTransaction (tx, timeoutMs = 10000) {
    this._guardDisposed()

    await this._ensureConnected()

    const address = await this.getAddress()
    const ownScripts = [getAddressScript(address, this._network)]

    let hex, txid, fee, amount, spentOutpoints

    if (typeof tx === 'string') {
      const transaction = Transaction.fromHex(tx)

      hex = tx
      txid = transaction.getId()
      fee = await this._getSignedTransactionFee(transaction)
      amount = getSentAmount(transaction.outs, ownScripts)
      spentOutpoints = new Set(
        transaction.ins.map((input) => `${Buffer.from(input.hash).reverse().toString('hex')}:${input.index}`)
      )

      if (this._config.transactionMaxFee !== undefined && fee > this._config.transactionMaxFee) {
        throw new MaximumFeeExceededError('Exceeded maximum fee cost for transaction operation.')
      }
    } else {
      const { to, value, feeRate, confirmationTarget = 1, sendMax } = tx

      this._assertSendMax(value, sendMax)

      const { tx: builtTx, plan } = await this._buildSignedTransaction({ to, value, feeRate, confirmationTarget, sendMax })

      hex = builtTx.hex
      txid = builtTx.txid
      fee = builtTx.fee
      amount = getSentAmount(
        plan.outputs.map((output) => ({ script: getAddressScript(output.address, this._network), value: output.value })),
        ownScripts
      )
      spentOutpoints = new Set(plan.inputs.map(({ outpoint }) => `${outpoint.txid}:${outpoint.vout}`))
    }

    let retries = Math.ceil(timeoutMs / POLLING_INTERVAL)

    await this._client.broadcast(hex)

    while (retries > 0) {
      retries -= 1

      await new Promise((resolve) => setTimeout(resolve, POLLING_INTERVAL))

      let currentUtxos

      try {
        currentUtxos = await this._client.listUnspent(address)
      } catch {
        // broadcast() resolved, so assume the transaction was sent: stop polling and return its hash,
        // so the caller doesn't retry it. broadcast() resolving doesn't prove this yet, see #179.
        break
      }

      const hasSpentOutpoints = currentUtxos
        .some(({ outpoint }) => spentOutpoints.has(`${outpoint.txid}:${outpoint.vout}`))

      if (!hasSpentOutpoints) break
    }

    return { hash: txid, fee, amount }
  }

  /**
   * Transfers a token to another address.
   *
   * Not supported on bitcoin: the blockchain has no tokens to transfer.
   *
   * @param {TransferOptions} options - The transfer's options.
   * @returns {Promise<TransferResult>} The transfer's result.
   * @throws {UnsupportedOperationError} Always — the bitcoin blockchain doesn't support transfers.
   */
  async transfer (options) {
    throw new UnsupportedOperationError('transfer(options)')
  }

  /**
   * Returns the bitcoin transfers history of the account.
   *
   * @param {Object} [options] - The options.
   * @param {"incoming" | "outgoing" | "all"} [options.direction] - If set, only returns transfers with the given direction (default: "all").
   * @param {number} [options.limit] - The number of transfers to return (default: 10).
   * @param {number} [options.skip] - The number of transfers to skip (default: 0).
   * @returns {Promise<BtcTransfer[]>} The bitcoin transfers.
   * @throws {ProviderError} If the provider fails to return the history or one of its transactions.
   * @throws {AssertionError} If the provider returns a transaction whose id doesn't match the one requested.
   */
  async getTransfers (options = {}) {
    await this._ensureConnected()

    const {
      direction = 'all',
      limit = 10,
      skip = 0
    } = options

    const network = this._network
    const address = await this.getAddress()

    const toProviderError = (message) => (err) => {
      if (err instanceof ProviderError || err instanceof AssertionError) throw err
      throw new ProviderError(message, { reason: ProviderErrorReason.NETWORK_ERROR, cause: err })
    }

    const history = await this._client.getHistory(address)
      .catch(toProviderError('Failed to fetch the transaction history.'))

    const myScript = btcAddress.toOutputScript(address, network)

    const prevUtxoCache = new LRUCache({ max: MAX_CACHE_ENTRIES })

    const getPrevUtxo = async (input) => {
      const prevTxId = toHex(Uint8Array.from(input.hash).reverse())
      const prevKey = `${prevTxId}:${input.index}`
      const cached = prevUtxoCache.get(prevKey)
      if (cached !== undefined) return cached
      const isCoinbasePrevUtxo = prevTxId === '0'.repeat(64)
      if (isCoinbasePrevUtxo) { prevUtxoCache.set(prevKey, null); return null }
      const prevHexes = await this._getTxs([prevTxId])
        .catch(toProviderError(`Failed to fetch transaction ${prevTxId}.`))
      const prevTx = Transaction.fromHex(prevHexes[prevTxId])
      const prevTxUtxo = prevTx.outs[input.index] || null
      const prevUtxo = prevTxUtxo ? { script: prevTxUtxo.script, value: BigInt(prevTxUtxo.value) } : null
      prevUtxoCache.set(prevKey, prevUtxo)
      return prevUtxo
    }

    const processHistoryItem = async (item) => {
      const hexes = await this._getTxs([item.tx_hash])
        .catch(toProviderError(`Failed to fetch transaction ${item.tx_hash}.`))
      const tx = Transaction.fromHex(hexes[item.tx_hash])
      const prevUtxos = await Promise.all(tx.ins.map(getPrevUtxo))

      let totalInputValue = 0n
      let isOutgoingTx = false
      for (const prevUtxo of prevUtxos) {
        if (!prevUtxo || typeof prevUtxo.value !== 'bigint') continue
        totalInputValue += prevUtxo.value
        const isOurPrevUtxo = prevUtxo.script && compare(prevUtxo.script, myScript) === 0
        isOutgoingTx = isOutgoingTx || isOurPrevUtxo
      }

      const utxos = tx.outs
      let totalUtxoValue = 0n
      for (const utxo of utxos) totalUtxoValue += BigInt(utxo.value)

      const fee = totalInputValue > 0n ? totalInputValue - totalUtxoValue : null

      const rows = []
      for (let vout = 0; vout < utxos.length; vout++) {
        const utxo = utxos[vout]
        const utxoValue = BigInt(utxo.value)
        const isSelfUtxo = compare(utxo.script, myScript) === 0
        let directionType = null
        if (isSelfUtxo && !isOutgoingTx) directionType = 'incoming'
        else if (!isSelfUtxo && isOutgoingTx) directionType = 'outgoing'
        else if (isSelfUtxo && isOutgoingTx) directionType = 'change'
        else continue
        if (directionType === 'change') continue
        if (direction !== 'all' && direction !== directionType) continue

        let recipient = null
        try {
          recipient = btcAddress.fromOutputScript(utxo.script, network)
        } catch (err) {
          console.warn('Failed to decode recipient address', utxo, err)
        }

        rows.push({
          txid: item.tx_hash,
          height: item.height,
          value: utxoValue,
          vout,
          direction: directionType,
          recipient,
          fee,
          address
        })
      }
      return rows
    }

    const transfers = []
    const filteredHistory = history.slice(skip)
    for (let i = 0; i < filteredHistory.length && transfers.length < limit; i += REQUEST_BATCH_SIZE) {
      const window = filteredHistory.slice(i, i + REQUEST_BATCH_SIZE)
      const results = await Promise.allSettled(window.map(processHistoryItem))
      for (const result of results) {
        if (transfers.length >= limit) break
        // Only fail for a transaction we need: later ones in the batch don't count once the limit is reached.
        if (result.status === 'rejected') throw result.reason
        for (const row of result.value) {
          transfers.push(row)
          if (transfers.length >= limit) break
        }
      }
    }

    return transfers
  }

  /**
   * Returns a read-only copy of the account.
   *
   * The copy is built from the account's configuration, so it follows the same client ownership rules:
   * clients given as descriptors (including the default Electrum server) are created by the copy, which
   * opens its own connection and closes it on {@link WalletAccountReadOnlyBtc#dispose}; externally supplied
   * client instances are shared with the account and never closed by either of them. Disposing the account
   * does not affect a read-only copy that is still in use.
   *
   * @returns {Promise<WalletAccountReadOnlyBtc>} The read-only account.
   */
  async toReadOnlyAccount () {
    if (!this._btcReadOnlyAccount) {
      this._btcReadOnlyAccount = new WalletAccountReadOnlyBtc(await this.getAddress(), this._config)
    }

    return this._btcReadOnlyAccount
  }

  /**
   * Disposes the wallet account and closes the connection with the server. The signer's private key is erased only if
   * the account owns the signer (created from a seed or private key, or with `shouldWipeSignerOnDisposal`); otherwise a
   * signer you supplied is left untouched.
   */
  dispose () {
    if (this._disposed) return

    if (this._shouldWipeSignerOnDisposal) {
      this._signer.dispose()
    }
    super.dispose()
  }

  /** @private */
  _guardDisposed () {
    if (this.disposed) {
      throw new DisposalError('The account has been disposed.')
    }
  }

  /**
   * Computes the fee of a signed raw transaction by resolving the value of each
   * spent input from the blockchain and subtracting the total output value.
   *
   * @private
   * @param {Transaction} transaction - The decoded signed transaction.
   * @returns {Promise<bigint>} The fee (in satoshis).
   */
  async _getSignedTransactionFee (transaction) {
    const getPrevTxId = ({ hash }) => toHex(Uint8Array.from(hash).reverse())

    const prevTxs = await this._getTxs(transaction.ins.map(getPrevTxId))

    return getSignedTransactionFee(transaction, prevTxs)
  }

  /**
   * Returns the key origins of the account's addresses, if the signer can provide them.
   *
   * @private
   * @returns {Promise<{ [address: string]: KeyOrigin }>} The key origins by address, empty if the signer has no master fingerprint or derivation path, or can't provide its extended public key.
   */
  async _getKeyOrigins () {
    const { masterFingerprint, path } = this._signer

    if (!masterFingerprint || !path?.startsWith('m/')) {
      return {}
    }

    let xpub
    try {
      xpub = await this._signer.getExtendedPublicKey()
    } catch (error) {
      return {}
    }

    const { publicKey } = BIP32.fromBase58(xpub, this._network)

    return { [await this.getAddress()]: { masterFingerprint, path, pubkey: publicKey } }
  }

  /**
   * Plans, builds, signs and finalizes a send transaction.
   *
   * With `sendMax`, the account's funds are swept to the recipient (as `planSweep` selects them) and `value` is ignored.
   *
   * @private
   * @param {BtcTransaction} tx - The transaction to build.
   * @returns {Promise<{ tx: { txid: string, hex: string, fee: bigint, vsize: number }, plan: SpendPlan }>} The signed transaction and the spend plan it was built from.
   * @throws {MaximumFeeExceededError} If the planned fee exceeds the maximum transaction fee option.
   * @throws {ValueError} If the amount doesn't clear the dust limit.
   * @throws {AssertionError} If an input's previous transaction doesn't match what was reported, or the signed size exceeds the planned fee.
   * @throws {InvalidSignerError} If the signer returns an invalid PSBT or a missing or invalid signature, or the signed PSBT can't be finalized or extracted.
   * @throws {TransactionError} If the account has no unspent outputs, or its balance doesn't cover the amount and its fees.
   */
  async _buildSignedTransaction ({ to, value, feeRate, confirmationTarget = 1, sendMax = false }) {
    await this._ensureConnected()
    const address = await this.getAddress()
    feeRate = await this._resolveFeeRate(feeRate, confirmationTarget)

    const chainUtxos = await this._client.listSpendable(address)
    const plan = sendMax === true
      ? planSweep({
        fromAddress: address,
        toAddress: to,
        feeRate,
        network: this._network,
        chainUtxos
      })
      : planSpend({
        fromAddress: address,
        targets: [{ address: to, value: BigInt(value) }],
        feeRate,
        network: this._network,
        chainUtxos
      })

    if (this._config.transactionMaxFee !== undefined && plan.fee > this._config.transactionMaxFee) {
      throw new MaximumFeeExceededError('Exceeded maximum fee cost for transaction operation.')
    }

    const prevTxs = await this._getTxs(plan.inputs.map(({ outpoint: { txid } }) => txid))

    const keyOrigins = await this._getKeyOrigins()
    const psbt = buildPsbt({ plan, network: this._network, prevTxs, keyOrigins, sighashType: Transaction.SIGHASH_ALL })

    // The signer gets a copy, never this PSBT, and only its signatures are merged back (BIP-174 Combiner):
    // combine rejects a PSBT with a different unsigned transaction
    const signedBase64 = await this._signer.signPsbt(psbt.toBase64())

    try {
      psbt.combine(Psbt.fromBase64(signedBase64))
    } catch (error) {
      throw new InvalidSignerError('The signer returned an invalid PSBT.', { cause: error })
    }

    let signaturesValid

    try {
      signaturesValid = psbt.validateSignaturesOfAllInputs((pubkey, hash, signature) => ecc.verify(hash, pubkey, signature))
    } catch (error) {
      throw new InvalidSignerError('The signer returned a missing or invalid signature.', { cause: error })
    }

    if (!signaturesValid) {
      throw new InvalidSignerError('The signer returned a missing or invalid signature.')
    }

    try {
      psbt.finalizeAllInputs()
    } catch (error) {
      throw new InvalidSignerError('The signer did not sign every input.', { cause: error })
    }

    let signedRawTx

    try {
      signedRawTx = psbt.extractTransaction()
    } catch (error) {
      throw new InvalidSignerError('The signed PSBT could not be extracted.', { cause: error })
    }

    if (BigInt(Math.ceil(signedRawTx.virtualSize() * plan.feeRate)) > plan.fee) {
      throw new AssertionError('Fee shortfall after signing.')
    }

    const tx = { txid: signedRawTx.getId(), hex: signedRawTx.toHex(), fee: plan.fee, vsize: signedRawTx.virtualSize() }

    return { tx, plan }
  }
}
