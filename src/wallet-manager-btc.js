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

import WalletManager, { DisposalError, InvalidSignerError, ValueError } from '@tetherto/wdk-wallet'

import FailoverProvider from '@tetherto/wdk-failover-provider'

import WalletAccountBtc from './wallet-account-btc.js'
import { assertNoBipOption, assertNoSignerOptions, getBtcDerivationPathPrefix } from './primitives/index.js'
import SeedSignerBtc from './signers/seed-signer-btc.js'

/** @typedef {import('@tetherto/wdk-wallet').FeeRates} FeeRates */
/** @typedef {import('@tetherto/wdk-wallet').NoSuchElementError} NoSuchElementError */
/** @typedef {import('@tetherto/wdk-wallet').ValueError} ValueError */
/** @typedef {import('@tetherto/wdk-wallet').DisposalError} DisposalError */

/** @typedef {import('./wallet-account-btc.js').BtcWalletConfig} BtcWalletConfig */

/** @typedef {import('./signers/signer-btc.js').ISignerBtc} ISignerBtc */
/** @typedef {import('./transports/index.js').IBtcClient} IBtcClient */

const MEMPOOL_SPACE_URL = 'https://mempool.space'

/** @extends {WalletManager<ISignerBtc>} */
export default class WalletManagerBtc extends WalletManager {
  /**
   * Creates a new wallet manager for the bitcoin blockchain from a default signer.
   *
   * The default signer must be derivable (it must be able to derive child accounts);
   * non-derivable signers (e.g. private-key signers) are not allowed as the default but
   * may be registered by name via {@link addSigner}.
   * **Warning:** the signer is kept exactly as given, not cloned. Disposing it directly breaks
   * further account derivation, and the manager never disposes a signer you supplied.
   *
   * @overload
   * @param {ISignerBtc} signer - The default signer.
   * @param {Omit<BtcWalletConfig, 'network' | 'type'>} [config] - The configuration object. The network and address type are taken from the signer.
   * @throws {InvalidSignerError} If the default signer does not support account derivation.
   * @throws {ValueError} If a network or a type is given along with the signer, or the removed `bip` option is given.
   */
  /**
   * Creates a new wallet manager for the bitcoin blockchain from a BIP-39 seed.
   *
   * @overload
   * @param {string | Uint8Array} seed - A [BIP-39](https://github.com/bitcoin/bips/blob/master/bip-0039.mediawiki) mnemonic seed phrase, or a raw BIP-32 master seed (16-64 bytes).
   * @param {BtcWalletConfig} [config] - The configuration object.
   * @throws {ValueError} If the seed phrase is invalid, or the removed `bip` option is given.
   */
  constructor (seedOrSigner, config = {}) {
    assertNoBipOption(config)
    const isSeed = typeof seedOrSigner === 'string' || seedOrSigner instanceof Uint8Array
    const { network, type, ...walletConfig } = config
    let signer = seedOrSigner
    if (isSeed) {
      signer = new SeedSignerBtc(seedOrSigner, `m/${getBtcDerivationPathPrefix({ network, type })}`, { network, type })
    } else {
      assertNoSignerOptions(config)
    }
    super(signer, { ...walletConfig, network: signer.network })

    /**
     * If true, disposes the default signer on calls to the 'dispose' method.
     *
     * @protected
     * @type {boolean}
     */
    this._shouldWipeDefaultSignerOnDisposal = isSeed

    const clientOptions = config.client ? [config.client].flat() : [{ type: 'electrum', clientConfig: { host: 'electrum.blockstream.info', port: 50_001 } }]

    /**
     * A list of all the bitcoin client options.
     *
     * @protected
     * @type {Array<IBtcClient>}
     */
    this._clientList = clientOptions.map(client => WalletAccountBtc._createClient(client, this._config.network))

    /**
     * A client to interact with the bitcoin network.
     *
     * @protected
     * @type {IBtcClient}
     */
    this._client = this._clientList[0]

    if (this._clientList.length > 1) {
      const failoverProvider = new FailoverProvider({ retries: this._config.retries })
      for (const entry of this._clientList) {
        failoverProvider.addProvider(entry)
      }
      this._client = failoverProvider.initialize()
    }
  }

  /**
   * Registers a signer with the given name.
   *
   * @param {string} signerName - The signer name.
   * @param {ISignerBtc} signer - The signer.
   * @returns {this} The wallet manager.
   * @throws {ValueError} If the signer name is an empty or blank string, or the signer's network differs from the wallet's network.
   * @throws {DisposalError} If the wallet manager has been disposed.
   */
  addSigner (signerName, signer) {
    if (signer.network !== this._config.network) {
      throw new ValueError(`The network '${signer.network}' of the signer does not match the network '${this._config.network}' of the wallet.`)
    }

    return super.addSigner(signerName, signer)
  }

  /**
   * Returns the wallet account at a specific index.
   *
   * **Warning:** derivation is relative to the signer's own path. If the signer sits at a leaf
   * (e.g. m/84'/0'/0'/0/0), getAccount(1) derives m/84'/0'/0'/0/0/0'/0/1 — probably not what
   * you want; use a signer at the purpose/coin-type root (e.g. m/84'/0'), which is where
   * `SeedSignerBtc` sits by default.
   *
   * @overload
   * @param {number} [index] - The index of the account to get (default: 0).
   * @param {Object} [options] - Account options.
   * @param {string} [options.signerName] - The signer name. Omit to use the default signer.
   * @returns {Promise<WalletAccountBtc>} The account.
   * @throws {NoSuchElementError} If a signer name is given but no signer exists with that name.
   * @throws {InvalidSignerError} If the signer doesn't support account derivation.
   * @throws {DisposalError} If the wallet manager or the given signer has been disposed.
   * @example
   * // Returns the account with derivation path
   * // For mainnet (bitcoin): m/84'/0'/0'/0/1
   * // For testnet or regtest: m/84'/1'/0'/0/1
   * const account = await wallet.getAccount(1);
   */

  /**
   * Returns the wallet account associated with a registered signer.
   *
   * **Warning:** the returned account wraps the registered signer itself, exactly where it
   * sits - e.g. a second seed registered at the intermediate path "m/84'/0'" yields the
   * account AT "m/84'/0'", not at a derived leaf, which is rarely what you want to transact
   * with. Disposing the returned account leaves the registered signer untouched.
   *
   * @overload
   * @param {string} signerName - The signer name registered via {@link addSigner}.
   * @returns {Promise<WalletAccountBtc>} The account.
   * @throws {NoSuchElementError} If no signer exists with the given name.
   * @throws {DisposalError} If the wallet manager or the given signer has been disposed.
   */

  async getAccount (indexOrSignerName = 0, options = {}) {
    if (this.disposed) {
      throw new DisposalError('The wallet manager has been disposed.')
    }

    if (typeof indexOrSignerName === 'string') {
      const key = indexOrSignerName
      if (this._accounts[key]) {
        return this._accounts[key]
      }
      const signer = this.getSigner(indexOrSignerName)
      if (signer.disposed) {
        throw new DisposalError('The given signer has been disposed.')
      }
      const { network, ...accountConfig } = this._config
      const account = new WalletAccountBtc(signer, { ...accountConfig, client: this._clientList })
      this._accounts[key] = account
      return account
    }

    const { signerName } = options
    return await this.getAccountByPath(`0'/0/${indexOrSignerName}`, { signerName })
  }

  /**
   * Returns the wallet account at a specific derivation path.
   *
   * @example
   * // Returns the account with derivation path:
   * // For mainnet (bitcoin): m/84'/0'/0'/0/1
   * // For testnet or regtest: m/84'/1'/0'/0/1
   * const account = await wallet.getAccountByPath("0'/0/1");
   * @param {string} path - The derivation path (e.g. "0'/0/0").
   * @param {Object} [options] - Account options.
   * @param {string} [options.signerName] - The signer name. Omit to use the default signer.
   * @returns {Promise<WalletAccountBtc>} The account.
   * @throws {NoSuchElementError} If a signer name is given but no signer exists with that name.
   * @throws {InvalidSignerError} If the signer doesn't support account derivation.
   * @throws {DisposalError} If the wallet manager or the given signer has been disposed.
   */
  async getAccountByPath (path, options = {}) {
    if (this.disposed) {
      throw new DisposalError('The wallet manager has been disposed.')
    }

    const { signerName } = options
    const key = signerName ? `${signerName}:${path}` : path
    if (this._accounts[key]) {
      return this._accounts[key]
    }
    const signer = this.getSigner(signerName)
    if (signer.disposed) {
      throw new DisposalError('The given signer has been disposed.')
    }
    if (!signer.isDerivable) {
      throw new InvalidSignerError('The signer does not support account derivation.')
    }
    const childSigner = await signer.derive(path)
    const { network, ...accountConfig } = this._config
    const account = new WalletAccountBtc(childSigner, { ...accountConfig, client: this._clientList, shouldWipeSignerOnDisposal: true })
    this._accounts[key] = account
    return account
  }

  /**
   * Returns the current fee rates.
   *
   * The rates are mempool.space's recommended fees, which are rounded to whole sat/vB.
   *
   * @returns {Promise<FeeRates>} The fee rates (in sat/vB, rounded).
   */
  async getFeeRates () {
    const response = await fetch(`${MEMPOOL_SPACE_URL}/api/v1/fees/recommended`)

    const { fastestFee, hourFee } = await response.json()

    return {
      normal: BigInt(hourFee),
      fast: BigInt(fastestFee)
    }
  }

  /**
   * A list that maps each client to a flag that is true only if the client was externally provided.
   *
   * @protected
   * @type {Array<boolean>}
   */
  get _isExternalClient () {
    if (!this._config.client) return [false]
    return [this._config.client].flat().map(client => typeof client.connect === 'function')
  }

  /**
   * Disposes the wallet accounts, erasing their private keys from memory, and the default signer if the manager created
   * it from a seed, and closes all internal connections. Signers you supplied are never disposed, so an account created
   * directly on one with getAccount(signerName) keeps its key. The seed you passed in is never wiped (a seed phrase
   * string stays in memory until it is garbage collected). Calling it again once disposed has no effect.
   */
  dispose () {
    if (this.disposed) return

    for (const [i, isExternal] of this._isExternalClient.entries()) {
      if (!isExternal) {
        this._clientList[i].close()
      }
    }

    if (this._shouldWipeDefaultSignerOnDisposal) {
      this._defaultSigner.dispose()
    }

    super.dispose()
  }
}
