/**
 * Electrum client using @mempool/electrum-client.
 *
 * @implements {IBtcClient}
 */
export default class MempoolElectrumClient implements IBtcClient {
    /**
     * Creates a new Mempool Electrum client.
     *
     * @param {MempoolElectrumConfig} config - Configuration options.
     */
    constructor(config: MempoolElectrumConfig);
    /** @private */
    private _host;
    /** @private */
    private _protocol;
    /** @private */
    private _network;
    /**
     * @private
     * @type {MempoolClient}
     */
    private _client;
    /**
     * @private
     * @type {{ client: string, version: string }}
     */
    private _electrumConfig;
    /**
     * @private
     * @type {{ maxRetry: number, retryPeriod: number, pingPeriod: number, callback: ((err: Error | null) => void) | null }}
     */
    private _persistencePolicy;
    /**
     * @private
     * @type {boolean}
     */
    private _connected;
    /**
     * @private
     * @type {Promise<void> | null}
     */
    private _connecting;
    /**
     * Establishes the connection to the Electrum server.
     *
     * @returns {Promise<void>}
     */
    connect(): Promise<void>;
    /**
     * Closes the connection.
     *
     * @returns {Promise<void>}
     */
    close(): Promise<void>;
    /**
     * Recreates the underlying socket and reinitializes the session.
     *
     * @returns {Promise<void>}
     */
    reconnect(): Promise<void>;
    /**
     * Returns the balance for an address.
     *
     * @param {string} address - The bitcoin address.
     * @returns {Promise<BtcBalance>} The balance information.
     */
    getBalance(address: string): Promise<BtcBalance>;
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
    listUnspent(address: string, { confirmed }?: {
        confirmed?: boolean;
    }): Promise<ChainUtxo[]>;
    /**
     * Returns the UTXOs of an address that can be spent: confirmed and not spent by a transaction in the mempool.
     * Use this to select the outputs of a new transaction.
     *
     * Electrum servers omit outputs spent in the mempool, so the confirmed UTXOs are the spendable ones.
     *
     * @param {string} address - The bitcoin address.
     * @returns {Promise<ChainUtxo[]>} List of spendable UTXOs.
     */
    listSpendable(address: string): Promise<ChainUtxo[]>;
    /**
     * Returns transaction history for an address.
     *
     * @param {string} address - The bitcoin address.
     * @returns {Promise<BtcHistoryItem[]>} List of transactions.
     */
    getHistory(address: string): Promise<BtcHistoryItem[]>;
    /**
     * Returns the height of the current best block.
     *
     * @returns {Promise<number>} The current block height.
     */
    getBlockHeight(): Promise<number>;
    /**
     * Returns a raw transaction.
     *
     * @param {string} txHash - The transaction hash.
     * @returns {Promise<string>} Hex-encoded raw transaction.
     * @see https://electrum.readthedocs.io/en/latest/protocol.html#blockchain-transaction-get
     */
    getTransaction(txHash: string): Promise<string>;
    /**
     * Broadcasts a raw transaction to the network.
     *
     * @param {string} rawTx - The raw transaction hex.
     * @returns {Promise<string>} Transaction hash if successful.
     * @see https://electrum.readthedocs.io/en/latest/protocol.html#blockchain-transaction-broadcast
     */
    broadcast(rawTx: string): Promise<string>;
    /**
     * Returns the estimated fee rate.
     *
     * @param {number} blocks - The confirmation target in blocks.
     * @returns {Promise<number>} Fee rate in sat/vB (may be fractional).
     * @throws {ProviderError} If fee estimation is unavailable.
     * @see https://electrum.readthedocs.io/en/latest/protocol.html#blockchain-estimatefee
     */
    estimateFee(blocks: number): Promise<number>;
    /**
     * Waits for a request to the server, converting its failure into a provider error.
     *
     * @private
     * @template T
     * @param {Promise<T>} request - The pending request.
     * @returns {Promise<T>} The request's result.
     * @throws {ProviderError} If the request fails.
     */
    private _request;
}
export type MempoolElectrumConfig = {
    /**
     * - The Electrum server hostname.
     */
    host: string;
    /**
     * - The Electrum server port.
     */
    port: number;
    /**
     * - The transport protocol (default: 'tcp').
     */
    protocol?: "tcp" | "ssl" | "tls";
    /**
     * - The network name (default: 'bitcoin').
     */
    network?: "bitcoin" | "regtest" | "testnet";
    /**
     * - Maximum reconnection attempts (default: 2).
     */
    maxRetry?: number;
    /**
     * - Delay between reconnection attempts in milliseconds (default: 1000).
     */
    retryPeriod?: number;
    /**
     * - Delay between keep-alive pings in milliseconds (default: 120000).
     */
    pingPeriod?: number;
    /**
     * - Called when all retries are exhausted.
     */
    callback?: (err: Error | null) => void;
};
export type IBtcClient = import("./btc-client.js").default;
export type BtcBalance = import("./btc-client.js").BtcBalance;
export type ChainUtxo = import("../primitives/index.js").ChainUtxo;
/**
 * An unspent output as an Electrum server reports it, with its transaction hash, output index, value and block height.
 */
export type ElectrumUnspent = {
    /**
     * - The hash of the transaction containing the output.
     */
    tx_hash: string;
    /**
     * - The output index within the transaction.
     */
    tx_pos: number;
    /**
     * - The output value in satoshis.
     */
    value: number;
    /**
     * - The block height (0 if unconfirmed).
     */
    height: number;
};
export type BtcHistoryItem = import("./btc-client.js").BtcHistoryItem;
