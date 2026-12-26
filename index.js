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

/** @typedef {import('bitcoinjs-lib').Transaction} BtcTransactionReceipt */

/** @typedef {import('@tetherto/wdk-wallet').FeeRates} FeeRates */
/** @typedef {import('@tetherto/wdk-wallet').KeyPair} KeyPair */
/** @typedef {import('@tetherto/wdk-wallet').TransactionResult} TransactionResult */
/** @typedef {import('@tetherto/wdk-wallet').TransferOptions} TransferOptions */
/** @typedef {import('@tetherto/wdk-wallet').TransferResult} TransferResult */
/** @typedef {import('@tetherto/wdk-wallet').Finality} Finality */
/** @typedef {import('@tetherto/wdk-wallet').TransactionReceipt} TransactionReceipt */
/** @typedef {import('@tetherto/wdk-wallet').WaitForTransactionTarget} WaitForTransactionTarget */
/** @typedef {import('@tetherto/wdk-wallet').WaitForTransactionOptions} WaitForTransactionOptions */

/** @typedef {import('./src/wallet-account-read-only-btc.js').BtcTransaction} BtcTransaction */
/** @typedef {import('./src/wallet-account-read-only-btc.js').BtcAmountTransaction} BtcAmountTransaction */
/** @typedef {import('./src/wallet-account-read-only-btc.js').BtcSendMaxTransaction} BtcSendMaxTransaction */
/** @typedef {import('./src/wallet-account-read-only-btc.js').BtcTransactionDetails} BtcTransactionDetails */
/** @typedef {import('./src/wallet-account-read-only-btc.js').BtcWalletConfig} BtcWalletConfig */
/** @typedef {import('./src/wallet-account-read-only-btc.js').BtcTransactionResult} BtcTransactionResult */
/** @typedef {import('./src/wallet-account-read-only-btc.js').BtcMaxSpendableResult} BtcMaxSpendableResult */
/** @typedef {import('./src/wallet-account-btc.js').BtcTransfer} BtcTransfer */
/** @typedef {import('./src/wallet-account-btc.js').SignerOptions} SignerOptions */

/** @typedef {import('./src/transports/index.js').BtcClientConfig} BtcClientConfig */
/** @typedef {import('./src/transports/index.js').BtcBalance} BtcBalance */
/** @typedef {import('./src/primitives/index.js').ScriptType} ScriptType */
/** @typedef {import('./src/primitives/index.js').OutPoint} OutPoint */
/** @typedef {import('./src/primitives/index.js').ChainUtxo} ChainUtxo */
/** @typedef {import('./src/primitives/index.js').UtxoScript} UtxoScript */
/** @typedef {import('./src/primitives/index.js').Utxo} Utxo */
/** @typedef {import('./src/primitives/index.js').SpendOutput} SpendOutput */
/** @typedef {import('./src/primitives/index.js').SpendPlan} SpendPlan */
/** @typedef {import('./src/transports/index.js').BtcHistoryItem} BtcHistoryItem */
/** @typedef {import('./src/transports/index.js').MempoolElectrumConfig} MempoolElectrumConfig */

export { default } from './src/wallet-manager-btc.js'

export { default as WalletAccountReadOnlyBtc } from './src/wallet-account-read-only-btc.js'

export { default as WalletAccountBtc } from './src/wallet-account-btc.js'

export { IBtcClient, BlockbookClient, MempoolElectrumClient, ElectrumTcp, ElectrumSsl, ElectrumTls, ElectrumWs } from './src/transports/index.js'

export { ISigner } from '@tetherto/wdk-wallet'
