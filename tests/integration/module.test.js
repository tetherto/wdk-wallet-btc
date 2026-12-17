import { beforeAll, describe, expect, test } from '@jest/globals'

import { HOST, PORT, ELECTRUM_PORT, ZMQ_PORT, DATA_DIR } from '../config.js'

import { BitcoinCli, Waiter } from '../helpers/index.js'

import WalletManagerBtc from '../../index.js'
import SeedSignerBtc from '../../src/signers/index.js'
import { DisposalError } from '@tetherto/wdk-wallet'

function parseRawTransaction (rawTransaction, recipientAddress) {
  const getAddress = (vout) => vout.scriptPubKey.address || vout.scriptPubKey.addresses?.[0]

  const output = rawTransaction.vout.find(vout => getAddress(vout) === recipientAddress)

  return {
    txid: rawTransaction.txid,
    details: [{ address: getAddress(output), amount: output.value, vout: 0 }]
  }
}

const fees = {
  p2pkh: 226n,
  p2wpkh: 141n
}

const SEED_PHRASE = 'cook voyage document eight skate token alien guide drink uncle term abuse'

const ACCOUNT_0 = {
  path: "0'/0/2",
  address: {
    p2pkh: 'mkpULF63ogDJnCvHXpiV64VkjLFXSrs7n5',
    p2wpkh: 'bcrt1q8y0z8q7k4w3cjuwswszpsg2s6r3gur7rsv9w30'
  }
}

const ACCOUNT_1 = {
  path: "0'/0/3",
  address: {
    p2pkh: 'mqgYPCauaQ6s13kGRii3Vp9AHh1vn5Lwxt',
    p2wpkh: 'bcrt1qep74g0r6mu2euv92jt788urfdneaqetl08wwqv'
  }
}

const bitcoin = new BitcoinCli({
  host: HOST,
  port: PORT,
  zmqPort: ZMQ_PORT,
  dataDir: DATA_DIR,
  wallet: 'testwallet'
})

const waiter = new Waiter(bitcoin, {
  host: HOST,
  electrumPort: ELECTRUM_PORT,
  zmqPort: ZMQ_PORT
})

describe.each(['p2pkh', 'p2wpkh'])('@wdk/wallet-btc (%s)', (type) => {
  const PURPOSE = type === 'p2pkh' ? 44 : 84
  const CONFIGURATION = {
    client: { type: 'electrum', clientConfig: { host: HOST, port: ELECTRUM_PORT } },
    network: 'regtest'
  }

  let wallet

  beforeAll(async () => {
    const signer = new SeedSignerBtc(SEED_PHRASE, `m/${PURPOSE}'/1'`, { network: CONFIGURATION.network, type })
    wallet = new WalletManagerBtc(signer, CONFIGURATION)

    bitcoin.sendToAddress(ACCOUNT_0.address[type], 1)
    bitcoin.sendToAddress(ACCOUNT_1.address[type], 1)

    await waiter.mine()
  })

  test('should derive an account, quote the cost of a tx and send the tx', async () => {
    const account0 = await wallet.getAccount(2)
    const account1 = await wallet.getAccount(3)

    const TRANSACTION = {
      to: await account1.getAddress(),
      value: 1_000n,
      feeRate: 1
    }

    await account0.quoteSendTransaction(TRANSACTION)

    const { hash, fee: sendFee } = await account0.sendTransaction(TRANSACTION)

    const actualFee = await bitcoin.getTransactionFeeSats(hash)

    expect(Number(sendFee)).toBe(actualFee)

    const transaction = parseRawTransaction(bitcoin.getRawTransaction(hash), TRANSACTION.to)
    expect(transaction.txid).toBe(hash)
    expect(transaction.details[0].address).toBe(TRANSACTION.to)

    const amount = Math.round(transaction.details[0].amount * 1e+8)
    expect(amount).toBe(Number(TRANSACTION.value))
    await waiter.mine()
  })

  test('should derive two accounts, send a tx from account 2 to 3 and get the correct balances', async () => {
    const account0 = await wallet.getAccount(2)
    const account1 = await wallet.getAccount(3)

    const initialBalance0 = await account0.getBalance()
    const initialBalance1 = await account1.getBalance()

    const TRANSACTION = {
      to: await account1.getAddress(),
      value: 5_000n,
      feeRate: 1
    }

    await account0.sendTransaction(TRANSACTION)

    await waiter.mine()

    const finalBalance0 = await account0.getBalance()
    const finalBalance1 = await account1.getBalance()

    const actualFee = fees[type]

    expect(finalBalance0).toBe(initialBalance0 - TRANSACTION.value - actualFee)
    expect(finalBalance1).toBe(initialBalance1 + TRANSACTION.value)
  })

  test('should derive an account, sign a message and verify its signature', async () => {
    const account0 = await wallet.getAccount(2)

    const message = 'Hello, world!'

    const signature = await account0.sign(message)
    const verified = await account0.verify(message, signature)
    expect(verified).toBe(true)
  })

  test('should derive an account, send some transactions and retrieve the proper transfer history', async () => {
    const account0 = await wallet.getAccount(2)
    const account1 = await wallet.getAccount(3)

    const address0 = await account0.getAddress()
    const address1 = await account1.getAddress()

    await account0.sendTransaction({ to: address1, value: 1_000n, feeRate: 1 })
    await waiter.mine()

    await account1.sendTransaction({ to: address0, value: 800n, feeRate: 1 })
    await waiter.mine()

    await account0.sendTransaction({ to: address1, value: 2_000n, feeRate: 1 })
    await waiter.mine()

    const transfers0All = await account0.getTransfers()

    const recent = transfers0All.slice(-3)
    expect(recent).toHaveLength(3)

    const [tx1, tx2, tx3] = recent

    expect(tx1.direction).toBe('outgoing')
    expect(tx1.recipient).toBe(address1)
    expect(tx1.value).toBe(1000n)

    expect(tx2.direction).toBe('incoming')
    expect(tx2.address).toBe(address0)
    expect(tx2.value).toBe(800n)

    expect(tx3.direction).toBe('outgoing')
    expect(tx3.recipient).toBe(address1)
    expect(tx3.value).toBe(2000n)
  })

  test('should sign a transaction without broadcasting, then broadcast manually', async () => {
    const account0 = await wallet.getAccount(2)
    const account1 = await wallet.getAccount(3)
    const TRANSACTION = {
      to: await account1.getAddress(),
      value: 1_000n,
      feeRate: 1
    }
    const signedHex = await account0.signTransaction(TRANSACTION)
    const txid = bitcoin.sendRawTransaction(signedHex)
    await waiter.mine()
    
    const transaction = parseRawTransaction(bitcoin.getRawTransaction(txid), TRANSACTION.to)
    expect(transaction.txid).toBe(txid)
    expect(transaction.details[0].address).toBe(TRANSACTION.to)
    expect(Math.round(transaction.details[0].amount * 1e+8)).toBe(Number(TRANSACTION.value))
  })

  test('should sign a transaction and broadcast the resulting signed raw transaction hex', async () => {
    const account0 = await wallet.getAccount(2)
    const account1 = await wallet.getAccount(3)
    const TRANSACTION = {
      to: await account1.getAddress(),
      value: 1_000n,
      feeRate: 1
    }

    const signedHex = await account0.signTransaction(TRANSACTION)

    const { hash, fee } = await account0.sendTransaction(signedHex)

    await waiter.mine()

    const actualFee = await bitcoin.getTransactionFeeSats(hash)
    expect(Number(fee)).toBe(actualFee)

    const transaction = parseRawTransaction(bitcoin.getRawTransaction(hash), TRANSACTION.to)
    expect(transaction.txid).toBe(hash)
    expect(transaction.details[0].address).toBe(TRANSACTION.to)
    expect(Math.round(transaction.details[0].amount * 1e+8)).toBe(Number(TRANSACTION.value))
  })

  test('should sign a transaction with change that Core accepts to its mempool at the quoted fee', async () => {
    const account0 = await wallet.getAccount(2)
    const account1 = await wallet.getAccount(3)
    const TRANSACTION = {
      to: await account1.getAddress(),
      value: 1_000n,
      feeRate: 1
    }

    const signedHex = await account0.signTransaction(TRANSACTION)
    const { fee } = await account0.quoteSendTransaction(signedHex)

    const verdict = bitcoin.testMempoolAccept(signedHex)

    expect(verdict.allowed).toBe(true)
    expect(Math.round(verdict.fees.base * 1e+8)).toBe(Number(fee))
    expect(bitcoin.decodeRawTransaction(signedHex).vout).toHaveLength(2)
  })

  test('should sign a transaction and quote the resulting signed raw transaction hex without broadcasting', async () => {
    const account0 = await wallet.getAccount(2)
    const account1 = await wallet.getAccount(3)
    const TRANSACTION = {
      to: await account1.getAddress(),
      value: 1_000n,
      feeRate: 1
    }

    const signedHex = await account0.signTransaction(TRANSACTION)

    const { fee } = await account0.quoteSendTransaction(signedHex)

    const actualFee = bitcoin.getRawTransactionFeeSats(signedHex)
    expect(Number(fee)).toBe(actualFee)
  })

  test('should get a max spendable amount that is actually spendable', async () => {
    const account0 = await wallet.getAccount(2)
    const account1 = await wallet.getAccount(3)

    const balance = await account0.getBalance()
    const { amount } = await account0.getMaxSpendable({ feeRate: 1 })

    expect(amount).toBeGreaterThan(0n)
    expect(amount).toBeLessThan(balance)

    const TRANSACTION = {
      to: await account1.getAddress(),
      value: amount
    }

    const { hash } = await account0.sendTransaction({ ...TRANSACTION, feeRate: 1 })

    await waiter.mine()

    const transaction = parseRawTransaction(bitcoin.getRawTransaction(hash), TRANSACTION.to)
    expect(transaction.txid).toBe(hash)
    expect(transaction.details[0].address).toBe(TRANSACTION.to)
  })

  test('should dispose the wallet and erase the private keys of the accounts', async () => {
    const account0 = await wallet.getAccount(2)
    const account1 = await wallet.getAccount(3)

    // The max spendable test sweeps account 0's whole balance, leaving it with no UTXOs. Fund it again so
    // sending fails because of the disposed wallet, not because the account is empty.
    bitcoin.sendToAddress(await account0.getAddress(), 0.01)
    await waiter.mine()

    wallet.dispose()

    const MESSAGE = 'Hello, world!'

    for (const account of [account0, account1]) {
      expect(account.keyPair.privateKey).toEqual(null)
      // Once the wallet is disposed, every account rejects signing operations fast with a
      // DisposalError before touching the (now closed) client or the wiped signer.
      await expect(account.sendTransaction({ to: await account.getAddress(), value: 1_000n, feeRate: 1 }))
        .rejects.toThrow(DisposalError)
      await expect(account.sign(MESSAGE)).rejects.toThrow(DisposalError)
    }
  })
})
