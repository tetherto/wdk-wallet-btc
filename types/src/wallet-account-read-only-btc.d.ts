export default class WalletAccountReadOnlyBtc extends WalletAccountReadOnly implements IDisposable {
    /**
     * Creates a bitcoin client from a descriptor, or returns the client as-is if already instantiated.
     *
     * @protected
     * @param {IBtcClient | BtcClientDescriptor} client - The bitcoin client or client descriptor.
     * @param {"bitcoin" | "regtest" | "testnet"} [network] - The network name.
     * @returns {IBtcClient} The bitcoin client.
     */
    protected static _createClient(client: IBtcClient | BtcClientDescriptor, network?: "bitcoin" | "regtest" | "testnet"): IBtcClient;
    /**
     * Creates a new bitcoin read-only wallet account.
     *
     * @param {string} address - The account's address.
     * @param {Omit<BtcWalletConfig, 'type' | 'transactionMaxFee'>} [config] - The configuration object.
     * @throws {ValueError} If the removed `bip` option is given.
     */
    constructor(address: string, config?: Omit<BtcWalletConfig, "type" | "transactionMaxFee">);
    /**
     * The read-only wallet account configuration.
     *
     * @protected
     * @type {Omit<BtcWalletConfig, 'type' | 'transactionMaxFee'>}
     */
    protected _config: Omit<BtcWalletConfig, "type" | "transactionMaxFee">;
    /**
     * The network.
     *
     * @protected
     * @type {Network}
     */
    protected _network: Network;
    /**
     * A list of all the bitcoin client options.
     *
     * @protected
     * @type {Array<IBtcClient>}
     */
    protected _clientList: Array<IBtcClient>;
    /**
     * A client to interact with the bitcoin network.
     *
     * @protected
     * @type {IBtcClient}
     */
    protected _client: IBtcClient;
    /**
     * A list that maps each client to a flag that is true only if the client was externally provided.
     *
     * @protected
     * @type {Array<boolean>}
     */
    get _isExternalClient(): Array<boolean>;
    /** @private */
    private _disposed;
    /**
     * The raw hex of the verified transactions fetched so far, by txid.
     *
     * @protected
     * @type {LRUCache<string, string>}
     */
    protected _txCache: LRUCache<string, string>;
    /**
     * Limits the number of concurrent transaction requests.
     *
     * @protected
     * @type {LimitFunction}
     */
    protected _limitConcurrency: LimitFunction;
    /**
     * True once this account's own {@link dispose} method has been called.
     *
     * @type {boolean}
     */
    get disposed(): boolean;
    /**
     * Returns the account's bitcoin balance.
     *
     * @returns {Promise<bigint>} The bitcoin balance (in satoshis).
     */
    getBalance(): Promise<bigint>;
    /**
     * Returns the account balance for a specific token.
     *
     * Not supported on bitcoin: the blockchain has no token accounts.
     *
     * @param {string} tokenAddress - The smart contract address of the token.
     * @returns {Promise<bigint>} The token balance (in base unit).
     * @throws {UnsupportedOperationError} Always — the bitcoin blockchain doesn't support tokens.
     */
    getTokenBalance(tokenAddress: string): Promise<bigint>;
    /**
     * Quotes the costs of a send transaction operation.
     *
     * @param {BtcTransaction} tx - The transaction.
     * @returns {Promise<Omit<BtcTransactionResult, 'hash'>>} The transaction's quotes.
     * @throws {ValueError} If both or neither of `value` and `sendMax` are set, an address is invalid, or the amount doesn't clear the dust limit.
     * @throws {TransactionError} If the account has no unspent outputs, or its balance doesn't cover the amount and its fees.
     */
    quoteSendTransaction({ to, value, feeRate, confirmationTarget, sendMax }: BtcTransaction): Promise<Omit<BtcTransactionResult, "hash">>;
    /**
     * Quotes the costs of a transfer operation.
     *
     * Not supported on bitcoin: the blockchain has no token transfers to quote.
     *
     * @param {TransferOptions} options - The transfer's options.
     * @returns {Promise<Omit<TransferResult, 'hash'>>} The transfer's quotes.
     * @throws {UnsupportedOperationError} Always — the bitcoin blockchain doesn't support transfers.
     */
    quoteTransfer(options: TransferOptions): Promise<Omit<TransferResult, "hash">>;
    /**
     * Returns a transaction's receipt.
     *
     * @deprecated Use {@link getTransaction} instead, which returns a normalized, finality-based receipt. The raw bitcoinjs transaction remains available on its `transaction` property.
     * @param {string} hash - The transaction's hash.
     * @returns {Promise<BtcTransactionReceipt | null>} – The receipt, or null if the transaction has not been included in a block yet.
     * @throws {ValueError} If the hash is not a valid transaction hash.
     * @throws {AssertionError} If the fetched transaction's id doesn't match the hash.
     */
    getTransactionReceipt(hash: string): Promise<BtcTransactionReceipt | null>;
    /**
     * Returns a normalized, finality-based receipt for a transaction.
     *
     * @param {string} hash - The transaction's hash.
     * @returns {Promise<TransactionReceipt & BtcTransactionDetails>} The normalized receipt.
     * @throws {ValueError} If the hash is not a valid transaction hash.
     * @throws {NoSuchElementError} If no transaction has been found for the given hash.
     * @throws {AssertionError} If the fetched transaction's id doesn't match the hash.
     * @throws {ProviderError} If the provider fails to return the transaction's data.
     */
    getTransaction(hash: string): Promise<TransactionReceipt & BtcTransactionDetails>;
    /**
     * Blocks until a transaction reaches the requested finality target, or times out.
     *
     * Note: there is no `dropped` path on BTC. A mempool eviction (the transaction
     * disappearing from the address history) is indistinguishable from a not-yet-seen
     * transaction, so it is treated as still-pending. A dropped transaction therefore
     * surfaces as a {@link TimeoutError} rather than resolving to a `dropped` receipt.
     *
     * @param {string} hash - The transaction's hash.
     * @param {WaitForTransactionOptions} [options] - The wait options.
     * @returns {Promise<TransactionReceipt & BtcTransactionDetails>} The terminal receipt for the finality target reached (inspect `success` to tell success from revert).
     * @throws {TimeoutError} If the target is not reached before the timeout.
     */
    waitForTransaction(hash: string, options?: WaitForTransactionOptions): Promise<TransactionReceipt & BtcTransactionDetails>;
    /**
     * Returns the confirmation depth for a transaction included at the given block height, or null when the chain tip can't be resolved.
     *
     * @protected
     * @param {number} height - The block height the transaction was included in.
     * @returns {Promise<number | null>} The confirmation depth, or null.
     */
    protected _getConfirmations(height: number): Promise<number | null>;
    /**
     * Fetches the raw transactions with the given ids, concurrently, verifying each one's id.
     *
     * @protected
     * @param {string[]} txids - The transaction ids (duplicates are fetched once).
     * @returns {Promise<{ [txId: string]: string }>} The raw hex of the transactions, by txid.
     * @throws {AssertionError} If a fetched transaction's id doesn't match the requested one.
     */
    protected _getTxs(txids: string[]): Promise<{
        [txId: string]: string;
    }>;
    /**
     * The default poll cadence for {@link waitForTransaction}, in milliseconds. Set to 30 seconds to suit bitcoin's ~10-minute block time.
     *
     * @type {number}
     */
    get defaultWaitInterval(): number;
    /**
     * The default time budget for {@link waitForTransaction}, in milliseconds. Set to 1 hour to allow for bitcoin's slower inclusion and confirmation.
     *
     * @type {number}
     */
    get defaultWaitTimeout(): number;
    /**
     * Returns an estimation of the maximum spendable amount (in satoshis) that can be sent in
     * a single transaction, after subtracting the transaction fee.
     *
     * All the account's unspent outputs are swept to the recipient, so no change is left over.
     * If `opts.to` is omitted, the sweep is assumed to go to the account's own address.
     * If the unspent outputs don't all fit in a standard-size transaction, only the largest ones that fit are counted.
     * If there are no unspent outputs, or the funds cannot cover the fee and the recipient's dust limit, the amount is 0.
     *
     * @param {Object} [opts] - Options.
     * @param {number | bigint} [opts.feeRate] - Fee rate in sat/vB. If omitted, estimated via the client.
     * @param {string} [opts.to] - The recipient's address. If omitted, the sweep is assumed to go to the account's own address.
     * @returns {Promise<BtcMaxSpendableResult>} The estimated maximum spendable result.
     * @throws {ValueError} If `opts.to` is not a valid address of the account's network.
     */
    getMaxSpendable(opts?: {
        feeRate?: number | bigint;
        to?: string;
    }): Promise<BtcMaxSpendableResult>;
    /**
     * Closes any internal connection with the server.
     */
    dispose(): void;
    /**
     * Ensures the client is connected.
     *
     * @protected
     * @returns {Promise<void>}
     */
    protected _ensureConnected(): Promise<void>;
    /**
     * Resolves the fee rate of a transaction: the given one, or an estimate from the client if none is given.
     *
     * @protected
     * @param {number | bigint} [feeRate] - The fee rate in sat/vB.
     * @param {number} [confirmationTarget] - The confirmation target of the estimate, in blocks (default: 1).
     * @returns {Promise<number>} The fee rate in sat/vB.
     */
    protected _resolveFeeRate(feeRate?: number | bigint, confirmationTarget?: number): Promise<number>;
    /**
     * Asserts that exactly one of a transaction's `value` and `sendMax` is set.
     *
     * @protected
     * @param {number | bigint} [value] - The transaction's amount.
     * @param {boolean} [sendMax] - The transaction's `sendMax` option.
     * @throws {ValueError} If both or neither of `value` and `sendMax` are set.
     */
    protected _assertSendMax(value?: number | bigint, sendMax?: boolean): void;
    /**
     * Creates a bitcoin client from a descriptor, or returns the client as-is if already instantiated.
     *
     * @protected
     * @param {IBtcClient | BtcClientDescriptor} client - The bitcoin client or client descriptor.
     * @param {"bitcoin" | "regtest" | "testnet"} [network] - The network name.
     * @returns {IBtcClient} The bitcoin client.
     */
    protected static _createClient(client: IBtcClient | BtcClientDescriptor, network?: "bitcoin" | "regtest" | "testnet"): IBtcClient;
    /**
     * Verifies a message's signature.
     *
     * @param {string} message - The original message.
     * @param {string} signature - The signature to verify.
     * @returns {Promise<boolean>} True if the signature is valid.
     */
    verify(message: string, signature: string): Promise<boolean>;
}
export type MempoolElectrumConfig = import("./transports/index.js").MempoolElectrumConfig;
export type MempoolElectrumClient = import("./transports/index.js").MempoolElectrumClient;
export type IBtcClient = import("./transports/index.js").IBtcClient;
export type BlockbookClientConfig = import("./transports/blockbook-client.js").BlockbookClientConfig;
export type ElectrumWsConfig = import("./transports/ws.js").ElectrumWsConfig;
export type Utxo = import("./primitives/index.js").Utxo;
export type SpendPlan = import("./primitives/index.js").SpendPlan;
export type OutputInstance = import("@bitcoinerlab/descriptors").OutputInstance;
export type ScriptType = import("./primitives/index.js").ScriptType;
export type Network = import("bitcoinjs-lib").Network;
export type BtcTransactionReceipt = import("bitcoinjs-lib").Transaction;
export type LRUCache<K extends {}, V extends {}> = import("lru-cache").LRUCache<K, V>;
export type LimitFunction = import("p-limit").LimitFunction;
export type IDisposable = import("@tetherto/wdk-wallet").IDisposable;
export type TransactionResult = import("@tetherto/wdk-wallet").TransactionResult;
export type TransferOptions = import("@tetherto/wdk-wallet").TransferOptions;
export type TransferResult = import("@tetherto/wdk-wallet").TransferResult;
export type TransactionReceipt = import("@tetherto/wdk-wallet").TransactionReceipt;
export type WaitForTransactionOptions = import("@tetherto/wdk-wallet").WaitForTransactionOptions;
/**
 * The bitcoin-specific fields added to a normalized transaction receipt.
 */
export type BtcTransactionDetails = {
    /**
     * - The confirmation depth (0 while pending, null when the chain tip can't be resolved).
     */
    confirmations: number | null;
    /**
     * - The native bitcoinjs transaction.
     */
    transaction: BtcTransactionReceipt;
};
/**
 * A transaction that sends a given amount.
 */
export type BtcAmountTransaction = {
    /**
     * - The transaction's recipient.
     */
    to: string;
    /**
     * - The amount of bitcoins to send to the recipient (in satoshis).
     */
    value: number | bigint;
    /**
     * - Must be omitted or false.
     */
    sendMax?: false;
    /**
     * - Optional confirmation target in blocks (default: 1).
     */
    confirmationTarget?: number;
    /**
     * - Optional fee rate in satoshis per virtual byte. If provided, this value overrides the fee rate estimated from the blockchain (default: undefined).
     */
    feeRate?: number | bigint;
};
/**
 * A transaction that sends the maximum spendable amount, worked out when the transaction is built.
 */
export type BtcSendMaxTransaction = {
    /**
     * - The transaction's recipient.
     */
    to: string;
    /**
     * - Send the maximum spendable amount.
     */
    sendMax: true;
    /**
     * - Can't be combined with `sendMax`.
     */
    value?: never;
    /**
     * - Optional confirmation target in blocks (default: 1).
     */
    confirmationTarget?: number;
    /**
     * - Optional fee rate in satoshis per virtual byte. If provided, this value overrides the fee rate estimated from the blockchain (default: undefined).
     */
    feeRate?: number | bigint;
};
export type BtcTransaction = BtcAmountTransaction | BtcSendMaxTransaction;
export type BtcClientDescriptor = BtcBlockbookHttpClientDescriptor | BtcElectrumClientDescriptor | BtcElectrumWsClientDescriptor;
export type BtcBlockbookHttpClientDescriptor = {
    /**
     * - The client's type.
     */
    type: "blockbook-http";
    /**
     * - The client's configuration.
     */
    clientConfig: BlockbookClientConfig;
};
export type BtcElectrumWsClientDescriptor = {
    /**
     * - Use a WebSocket Electrum client.
     */
    type: "electrum-ws";
    /**
     * - The WebSocket client configuration.
     */
    clientConfig: Omit<ElectrumWsConfig, "network">;
};
export type BtcElectrumClientDescriptor = {
    /**
     * - Use a TCP/TLS/SSL Electrum client.
     */
    type: "electrum";
    /**
     * - The Electrum client configuration.
     */
    clientConfig: Omit<MempoolElectrumConfig, "network">;
};
export type BtcWalletConfig = {
    /**
     * - The bitcoin client, or a list of bitcoin client options for connection fallback.
     */
    client?: IBtcClient | BtcClientDescriptor | Array<IBtcClient | BtcClientDescriptor>;
    /**
     * - The name of the network to use (default: "bitcoin").
     */
    network?: "bitcoin" | "regtest" | "testnet";
    /**
     * - The script type of the account's address: "p2pkh" (BIP-44) or "p2wpkh" (native SegWit, BIP-84) (default: "p2wpkh"). Wallet classes pass it to the signers they construct.
     */
    type?: ScriptType;
    /**
     * - The number of retries in the failover mechanism.
     */
    retries?: number;
    /**
     * - The maximum fee amount for sendTransaction and signTransaction operations.
     */
    transactionMaxFee?: number | bigint;
};
/**
 * The amount a send transaction pays to others.
 */
export type BtcSentAmount = {
    /**
     * - The total paid to addresses other than the account's own, excluding change and fee, in satoshis.
     */
    amount: bigint;
};
/**
 * A send transaction's result, together with the amount it sent.
 */
export type BtcTransactionResult = TransactionResult & BtcSentAmount;
export type BtcMaxSpendableResult = {
    /**
     * - The maximum spendable amount in satoshis.
     */
    amount: bigint;
    /**
     * - The estimated network fee in satoshis.
     */
    fee: bigint;
    /**
     * - The estimated change value in satoshis.
     */
    changeValue: bigint;
};
import { WalletAccountReadOnly } from '@tetherto/wdk-wallet';
