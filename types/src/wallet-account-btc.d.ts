/** @implements {IWalletAccount<string>} */
export default class WalletAccountBtc extends WalletAccountReadOnlyBtc implements IWalletAccount<string> {
    /**
     * Creates a new bitcoin wallet account from a raw private key.
     *
     * @param {string | Uint8Array} privateKey - The raw private key (hex string or 32 bytes).
     * @param {BtcWalletConfig} [config] - The wallet configuration options.
     * @returns {WalletAccountBtc} The wallet account.
     * @throws {ValueError} If the private key is not 32 bytes, or the removed `bip` option is given.
     */
    static fromPrivateKey(privateKey: string | Uint8Array, config?: BtcWalletConfig): WalletAccountBtc;
    /**
     * Creates a new bitcoin wallet account from a BIP-39 seed, deriving the account's key at the
     * given derivation path.
     *
     * @param {string | Uint8Array} seed - A [BIP-39](https://github.com/bitcoin/bips/blob/master/bip-0039.mediawiki) mnemonic seed phrase, or a raw BIP-32 master seed (16-64 bytes).
     * @param {string} path - The derivation path suffix (e.g. "0'/0/0").
     * @param {BtcWalletConfig} [config] - The configuration object.
     * @throws {ValueError} If the given seed phrase is invalid, or the path, network or type is invalid, or the removed `bip` option is given.
     */
    constructor(seed: string | Uint8Array, path: string, config?: BtcWalletConfig);
    /**
     * Creates a new bitcoin wallet account from a BIP-39 seed, deriving the account's key at the
     * first account ("0'/0/0") of the configured network and type.
     *
     * @param {string | Uint8Array} seed - A [BIP-39](https://github.com/bitcoin/bips/blob/master/bip-0039.mediawiki) mnemonic seed phrase, or a raw BIP-32 master seed (16-64 bytes).
     * @param {BtcWalletConfig} [config] - The configuration object.
     * @throws {ValueError} If the given seed phrase is invalid, or the network or type is invalid, or the removed `bip` option is given.
     */
    constructor(seed: string | Uint8Array, config?: BtcWalletConfig);
    /**
     * Creates a new bitcoin wallet account using a signer.
     *
     * @param {ISignerBtc} signer - The signer.
     * @param {Omit<BtcWalletConfig, 'network' | 'type'> & SignerOptions} [config] - The configuration object. The network and address type are taken from the signer.
     * @throws {ValueError} If a path, a network or a type is given along with the signer, or the removed `bip` option is given.
     */
    constructor(signer: ISignerBtc, config?: Omit<BtcWalletConfig, "network" | "type"> & SignerOptions);
    /**
     * If true, disposes the signer on calls to the 'dispose' method.
     *
     * @protected
     * @type {boolean}
     */
    protected _shouldWipeSignerOnDisposal: boolean;
    /** @private */
    private _signer;
    /**
     * Returns the account's address.
     *
     * @returns {Promise<string>} The account's address.
     */
    getAddress(): Promise<string>;
    /**
     * The derivation path of this account, or null if the account's signer is not bound to a
     * derivation position (e.g. private-key signers).
     *
     * @type {string | null}
     */
    get path(): string | null;
    /**
     * The account's key pair.
     *
     * The uint8 arrays are bound to the wallet account, so any external change will reflect to the internal representation. For this reason,
     * it's strongly recommended to treat the key pair as a read-only view of the keys. While it's still technically possible to alter their
     * content, client code should never do so.
     *
     * @type {KeyPair | null}
     */
    get keyPair(): KeyPair | null;
    /**
     * Signs a message.
     *
     * @param {string} message - The message to sign.
     * @returns {Promise<string>} The message's signature.
     * @throws {DisposalError} If the account, or the externally supplied signer it uses, has been disposed.
     */
    sign(message: string): Promise<string>;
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
    signTransaction({ to, value, feeRate, confirmationTarget, sendMax }: BtcTransaction): Promise<string>;
    /**
     * Quotes the costs of a send transaction operation.
     *
     * @param {BtcTransaction | string} tx - The transaction, or a signed raw transaction as a hex string.
     * @returns {Promise<Omit<BtcTransactionResult, 'hash'>>} The transaction's quotes.
     * @throws {ValueError} If both or neither of `value` and `sendMax` are set, or the amount doesn't clear the dust limit.
     * @throws {TransactionError} If the account has no unspent outputs, or its balance doesn't cover the amount and its fees.
     */
    quoteSendTransaction(tx: BtcTransaction | string): Promise<Omit<BtcTransactionResult, "hash">>;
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
    sendTransaction(tx: BtcTransaction | string, timeoutMs?: number): Promise<BtcTransactionResult>;
    /**
     * Transfers a token to another address.
     *
     * Not supported on bitcoin: the blockchain has no tokens to transfer.
     *
     * @param {TransferOptions} options - The transfer's options.
     * @returns {Promise<TransferResult>} The transfer's result.
     * @throws {UnsupportedOperationError} Always — the bitcoin blockchain doesn't support transfers.
     */
    transfer(options: TransferOptions): Promise<TransferResult>;
    /**
     * Returns the bitcoin transfers history of the account.
     *
     * @param {Object} [options] - The options.
     * @param {"incoming" | "outgoing" | "all"} [options.direction] - If set, only returns transfers with the given direction (default: "all").
     * @param {number} [options.limit] - The number of transfers to return (default: 10).
     * @param {number} [options.skip] - The number of transfers to skip (default: 0).
     * @returns {Promise<BtcTransfer[]>} The bitcoin transfers.
     */
    getTransfers(options?: {
        direction?: "incoming" | "outgoing" | "all";
        limit?: number;
        skip?: number;
    }): Promise<BtcTransfer[]>;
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
    toReadOnlyAccount(): Promise<WalletAccountReadOnlyBtc>;
    _btcReadOnlyAccount: WalletAccountReadOnlyBtc;
    /**
     * Disposes the wallet account and closes the connection with the server. The signer's private key is erased only if
     * the account owns the signer (created from a seed or private key, or with `shouldWipeSignerOnDisposal`); otherwise
     * a signer you supplied is left untouched.
     */
    dispose(): void;
    /** @private */
    private _guardDisposed;
    /**
     * Computes the fee of a signed raw transaction by resolving the value of each
     * spent input from the blockchain and subtracting the total output value.
     *
     * @private
     * @param {Transaction} transaction - The decoded signed transaction.
     * @returns {Promise<bigint>} The fee (in satoshis).
     */
    private _getSignedTransactionFee;
    /**
     * Returns the key origins of the account's addresses, if the signer can provide them.
     *
     * @private
     * @returns {Promise<{ [address: string]: KeyOrigin }>} The key origins by address, empty if the signer has no master fingerprint or derivation path, or can't provide its extended public key.
     */
    private _getKeyOrigins;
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
    private _buildSignedTransaction;
}
export type IWalletAccount<TSignedTransaction> = import("@tetherto/wdk-wallet").IWalletAccount<TSignedTransaction>;
export type KeyPair = import("@tetherto/wdk-wallet").KeyPair;
export type TransferOptions = import("@tetherto/wdk-wallet").TransferOptions;
export type TransferResult = import("@tetherto/wdk-wallet").TransferResult;
export type BtcTransaction = import("./wallet-account-read-only-btc.js").BtcTransaction;
export type BtcTransactionResult = import("./wallet-account-read-only-btc.js").BtcTransactionResult;
export type BtcWalletConfig = import("./wallet-account-read-only-btc.js").BtcWalletConfig;
export type Utxo = import("./primitives/index.js").Utxo;
export type SpendPlan = import("./primitives/index.js").SpendPlan;
export type KeyOrigin = import("./primitives/index.js").KeyOrigin;
export type ISignerBtc = import("./signers/signer-btc.js").ISignerBtc;
export type BtcSignerConfig = import("./signers/signer-btc.js").BtcSignerConfig;
export type SignerOptions = {
    /**
     * - If true, wipes the signer given at construction on calls to the 'dispose' method.
     */
    shouldWipeSignerOnDisposal?: boolean;
};
export type BtcTransfer = {
    /**
     * - The transaction's id.
     */
    txid: string;
    /**
     * - The user's own address.
     */
    address: string;
    /**
     * - The index of the output in the transaction.
     */
    vout: number;
    /**
     * - The block height (if unconfirmed, 0).
     */
    height: number;
    /**
     * - The value of the transfer (in satoshis).
     */
    value: bigint;
    /**
     * - The direction of the transfer.
     */
    direction: "incoming" | "outgoing";
    /**
     * - The fee paid for the full transaction (in satoshis).
     */
    fee?: bigint;
    /**
     * - The receiving address for outgoing transfers.
     */
    recipient?: string;
};
import WalletAccountReadOnlyBtc from './wallet-account-read-only-btc.js';
