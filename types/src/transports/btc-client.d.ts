/** @interface */
export default interface IBtcClient {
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
     * Establishes the connection to the server.
     *
     * @returns {Promise<void>}
     */
    connect(): Promise<void>;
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
     */
    estimateFee(blocks: number): Promise<number>;
}
/**
 * Converts a bitcoin address to an Electrum-style script hash.
 *
 * @param {string} address - The bitcoin address.
 * @param {import('bitcoinjs-lib').Network} network - The bitcoin network.
 * @returns {string} The reversed SHA-256 hash of the output script, hex-encoded.
 */
export function toScriptHash(address: string, network: import('bitcoinjs-lib').Network): string;
/**
 * Converts the unspent outputs an Electrum server reports into canonical chain UTXOs.
 *
 * @param {ElectrumUnspent[]} unspent - The unspent outputs as reported by the server.
 * @returns {ChainUtxo[]} The canonical chain UTXOs.
 */
export function fromElectrumUnspent(unspent: ElectrumUnspent[]): ChainUtxo[];
/**
 * Converts a fee rate from BTC/kvB, as `estimatefee` reports it, to sat/vB.
 *
 * Rounds to whole sat/kvB before dividing, which removes float noise and keeps a resolution of 0.001 sat/vB.
 * That is finer than the practical floor of 0.1 sat/vB, so no real fee rate loses precision.
 *
 * @param {number} btcPerKvb - The fee rate in BTC/kvB.
 * @returns {number} The fee rate in sat/vB.
 */
export function toSatPerVb(btcPerKvb: number): number;
export type BtcClientConfig = {
    /**
     * - Connection timeout in milliseconds (default: 15_000).
     */
    timeout?: number;
};
export type BtcBalance = {
    /**
     * - Confirmed balance in satoshis.
     */
    confirmed: number;
    /**
     * - Unconfirmed balance in satoshis.
     */
    unconfirmed?: number;
    /**
     * - Amount leaving the address through unconfirmed transactions, in satoshis.
     * Clients that implement this should follow the same trust rule as {@link BlockbookClient}'s `getUnconfirmedOutgoing`,
     * so `getBalance()` behaves consistently regardless of which client backs it.
     */
    unconfirmedOutgoing?: number;
};
export type BtcHistoryItem = {
    /**
     * - The transaction hash.
     */
    tx_hash: string;
    /**
     * - The block height (0 or negative if unconfirmed).
     */
    height: number;
};
export type ProviderError = import("@tetherto/wdk-wallet").ProviderError;
export type ChainUtxo = import("../primitives/index.js").ChainUtxo;
export type ElectrumUnspent = import("./mempool-electrum-client.js").ElectrumUnspent;
