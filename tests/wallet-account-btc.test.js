import { afterAll, afterEach, beforeAll, describe, expect, jest, test } from '@jest/globals'

import { mnemonicToSeedSync } from 'bip39'
import { fromHex } from 'uint8array-tools'

import { address as btcAddress, networks, payments, Psbt, Transaction } from 'bitcoinjs-lib'

import { HOST, PORT, ELECTRUM_PORT, ZMQ_PORT, DATA_DIR } from './config.js'

import { BitcoinCli, Waiter } from './helpers/index.js'
import { createPrevTx, sweepFee, waitUntil } from './helpers/utils.js'

import { ECPair } from '../src/crypto-engine.js'
import { WalletAccountBtc, WalletAccountReadOnlyBtc } from '../index.js'
import SeedSignerBtc from '../src/signers/index.js'
import { AssertionError, DisposalError, InvalidSignerError, MaximumFeeExceededError, ProviderError, ProviderErrorReason, TransactionError, TransactionErrorReason, UnsupportedOperationError, ValueError } from '@tetherto/wdk-wallet'

const SEED_PHRASE = 'cook voyage document eight skate token alien guide drink uncle term abuse'

const INVALID_SEED_PHRASE = 'invalid seed phrase'

const SEED = mnemonicToSeedSync(SEED_PHRASE)

const ACCOUNTS = {
  p2pkh: {
    path: "m/44'/1'/0'/0/0",
    address: 'mjsVx6s5oH9VqwmhfjCyVo6t7APRGY6T8o',
    keyPair: {
      privateKey: '15e083525dac99a2a9bba8f14a6eed9704a77c5994b1a9b4d7271ebd353b7966',
      publicKey: '02f8044c82d6b9dfcfc3e6f3424cb11cc747bb34766bcbef72d2f52f6c4e8e07aa'
    }
  },
  p2wpkh: {
    path: "m/84'/1'/0'/0/0",
    address: 'bcrt1q8dqnpagwt9rtl7k38nuaa2ahf690avzkm74nhn',
    keyPair: {
      privateKey: '007335c465cb8183b8a43d3f4eb7dbeb65f51e3a94c4a42369f3d2979ffa35fa',
      publicKey: '02e928d54a04833586b14e9c910884f589aebdc713a055e655c2fa13306c1b4f7f'
    }
  }
}

const MESSAGE = 'Dummy message to sign.'

const SIGNATURES = {
  p2pkh: 'H4RwJWJzRmVkgQDqmTgX0qCbSONLQjvjfXH7ZdKZs5S3BWbpfjqbGdIJQXy/+ppW4Lvaw0wZ/UaDOLhMw5TIDuk=',
  p2wpkh: 'KAVgsxrQT5V4Mhfnk6taeCN1/j8p/sa8S9iNsbsgRb8zbfNOOPXV1w3dQQV0IjboJrlxYuDJnHw5a/E6vRJ+0Ek='
}

export const FEES = {
  p2pkh: 223n,
  p2wpkh: 141n
}

const DUST_LIMITS = {
  p2pkh: 546n,
  p2wpkh: 297n
}

const BECH32_DUST_LIMIT = 297

describe.each(['p2pkh', 'p2wpkh'])('WalletAccountBtc (%s)', (type) => {
  const SIGNER_CONFIG = { network: 'regtest', type }
  const CLIENT_CONFIG = { client: { type: 'electrum', clientConfig: { host: HOST, port: ELECTRUM_PORT } } }
  const CONFIG = { network: 'regtest', type, ...CLIENT_CONFIG }
  const PURPOSE = type === 'p2pkh' ? 44 : 84
  const DERIVATION_PATH_PREFIX = `m/${PURPOSE}'/1'`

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

  let account, recipient

  beforeAll(async () => {
    const signer = new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/0`, SIGNER_CONFIG)
    account = new WalletAccountBtc(signer, CLIENT_CONFIG)
    recipient = bitcoin.getNewAddress()

    bitcoin.sendToAddress(ACCOUNTS[type].address, 0.01)

    await waiter.mine()
  })

  afterAll(() => {
    account.dispose()
  })

  describe('constructor', () => {
    test('should successfully initialize an account for the given seed phrase and path', () => {
      const signer = new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/0`, SIGNER_CONFIG)
      const account = new WalletAccountBtc(signer, CLIENT_CONFIG)

      expect(account.path).toBe(ACCOUNTS[type].path)

      expect({
        privateKey: Buffer.from(account.keyPair.privateKey).toString('hex'),
        publicKey: Buffer.from(account.keyPair.publicKey).toString('hex')
      }).toEqual(ACCOUNTS[type].keyPair)

      account.dispose()
    })

    test('should successfully initialize an account for the given seed and path', () => {
      const signer = new SeedSignerBtc(SEED, `${DERIVATION_PATH_PREFIX}/0'/0/0`, SIGNER_CONFIG)
      const account = new WalletAccountBtc(signer, CLIENT_CONFIG)

      expect(account.path).toBe(ACCOUNTS[type].path)

      expect(ACCOUNTS[type].keyPair).toEqual({
        privateKey: Buffer.from(account.keyPair.privateKey).toString('hex'),
        publicKey: Buffer.from(account.keyPair.publicKey).toString('hex')
      })

      account.dispose()
    })
  })

  describe('constructor (seed overload)', () => {
    test('should successfully initialize an account for the given seed phrase and path', () => {
      const account = new WalletAccountBtc(SEED_PHRASE, "0'/0/0", CONFIG)

      expect(account.path).toBe(ACCOUNTS[type].path)

      expect(ACCOUNTS[type].keyPair).toEqual({
        privateKey: Buffer.from(account.keyPair.privateKey).toString('hex'),
        publicKey: Buffer.from(account.keyPair.publicKey).toString('hex')
      })

      account.dispose()
    })

    test('should successfully initialize an account for the given seed and path', () => {
      const account = new WalletAccountBtc(SEED, "0'/0/0", CONFIG)

      expect(account.path).toBe(ACCOUNTS[type].path)

      expect({
        privateKey: Buffer.from(account.keyPair.privateKey).toString('hex'),
        publicKey: Buffer.from(account.keyPair.publicKey).toString('hex')
      }).toEqual(ACCOUNTS[type].keyPair)

      account.dispose()
    })

    test('should derive the first account when no path is given', () => {
      const account = new WalletAccountBtc(SEED_PHRASE, CONFIG)

      expect(account.path).toBe(ACCOUNTS[type].path)

      expect({
        privateKey: Buffer.from(account.keyPair.privateKey).toString('hex'),
        publicKey: Buffer.from(account.keyPair.publicKey).toString('hex')
      }).toEqual(ACCOUNTS[type].keyPair)

      account.dispose()
    })

    test('should derive the first account from seed bytes when no path is given', () => {
      const account = new WalletAccountBtc(SEED, CONFIG)

      expect(account.path).toBe(ACCOUNTS[type].path)

      expect({
        privateKey: Buffer.from(account.keyPair.privateKey).toString('hex'),
        publicKey: Buffer.from(account.keyPair.publicKey).toString('hex')
      }).toEqual(ACCOUNTS[type].keyPair)

      account.dispose()
    })

    test('should throw if the seed phrase is invalid', () => {
      expect(() => new WalletAccountBtc(INVALID_SEED_PHRASE, "0'/0/0", CONFIG))
        .toThrow(ValueError)
      expect(() => new WalletAccountBtc(INVALID_SEED_PHRASE, "0'/0/0", CONFIG))
        .toThrow('The seed phrase is invalid.')
    })

    test('should throw if the path is invalid', () => {
      expect(() => new WalletAccountBtc(SEED_PHRASE, "a'/b/c", CONFIG))
        .toThrow(`The derivation path 'm/${PURPOSE}'/1'/a'/b/c' is invalid: 'a'' is not a valid segment.`)
    })

    test('should derive the same account as a manually derived signer', async () => {
      const seededAccount = new WalletAccountBtc(SEED_PHRASE, "0'/0/0", { network: 'regtest', type })
      const signer = await new SeedSignerBtc(SEED_PHRASE, DERIVATION_PATH_PREFIX, SIGNER_CONFIG).derive("0'/0/0")
      const signerAccount = new WalletAccountBtc(signer, {})

      expect(await seededAccount.getAddress()).toBe(await signerAccount.getAddress())

      seededAccount.dispose()
      signerAccount.dispose()
    })

    test('should successfully initialize an account with a signer (signer overload)', async () => {
      const mockSigner = {
        address: ACCOUNTS[type].address,
        path: ACCOUNTS[type].path,
        network: 'regtest',
        keyPair: {
          privateKey: new Uint8Array(Buffer.from(ACCOUNTS[type].keyPair.privateKey, 'hex')),
          publicKey: new Uint8Array(Buffer.from(ACCOUNTS[type].keyPair.publicKey, 'hex'))
        },
        isDerivable: false,
        getAddress: async () => ACCOUNTS[type].address,
        sign: async () => 'mocksignature',
        dispose: () => {}
      }

      const account = new WalletAccountBtc(mockSigner, CLIENT_CONFIG)

      expect(await account.getAddress()).toBe(ACCOUNTS[type].address)
      expect(account.path).toBe(ACCOUNTS[type].path)
      expect(account.keyPair).toEqual(mockSigner.keyPair)
      expect(await account.sign('any message')).toBe('mocksignature')

      account.dispose()
    })
  })

  describe('getAddress', () => {
    test('should return the correct address', async () => {
      const result = await account.getAddress()

      expect(result).toBe(ACCOUNTS[type].address)
    })
  })

  describe('sign', () => {
    test('should return the correct signature', async () => {
      const signature = await account.sign(MESSAGE)

      expect(signature).toBe(SIGNATURES[type])
    })
  })

  describe('signTransaction', () => {
    test('should sign a transaction into a valid signed btc tx with the expected recipient output', async () => {
      const TRANSACTION = { to: recipient, value: 1_000, feeRate: 1 }

      const signedHex = await account.signTransaction(TRANSACTION)

      const tx = Transaction.fromHex(signedHex)

      const recipientOutput = tx.outs.find(out =>
        btcAddress.fromOutputScript(out.script, networks.regtest) === recipient
      )

      expect(recipientOutput.value).toBe(BigInt(TRANSACTION.value))
    })

    test('should throw if transaction fee exceeds the transaction max fee configuration', async () => {
      const TRANSACTION = { to: recipient, value: 1_000, feeRate: 1 }

      const account = new WalletAccountBtc(new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/0`, SIGNER_CONFIG), { ...CLIENT_CONFIG, transactionMaxFee: 0 })

      const promise = account.signTransaction(TRANSACTION)

      await expect(promise).rejects.toThrow(MaximumFeeExceededError)
      await expect(promise).rejects.toThrow('Exceeded maximum fee cost for transaction operation.')

      account.dispose()
    })

    test('should allow a fee exactly equal to transactionMaxFee', async () => {
      const TRANSACTION = { to: recipient, value: 1_000, feeRate: 1 }

      const { fee } = await account.quoteSendTransaction(TRANSACTION)

      const accountAtLimit = new WalletAccountBtc(new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/0`, SIGNER_CONFIG), { ...CLIENT_CONFIG, transactionMaxFee: fee })

      const signedTx = await accountAtLimit.signTransaction(TRANSACTION)

      expect(signedTx).toBeTruthy()

      accountAtLimit.dispose()
    })

    test('should allow a fee below transactionMaxFee', async () => {
      const TRANSACTION = { to: recipient, value: 1_000, feeRate: 1 }

      const { fee } = await account.quoteSendTransaction(TRANSACTION)

      const accountBelowLimit = new WalletAccountBtc(new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/0`, SIGNER_CONFIG), { ...CLIENT_CONFIG, transactionMaxFee: fee + 1n })

      const signedTx = await accountBelowLimit.signTransaction(TRANSACTION)

      expect(signedTx).toBeTruthy()

      accountBelowLimit.dispose()
    })

    test('should sweep the funds to the recipient in a single output with sendMax', async () => {
      const signedHex = await account.signTransaction({ to: recipient, sendMax: true, feeRate: 1 })

      const tx = Transaction.fromHex(signedHex)

      expect(tx.outs).toHaveLength(1)
      expect(btcAddress.fromOutputScript(tx.outs[0].script, networks.regtest)).toBe(recipient)
    })

    test('should throw if both value and sendMax are set', async () => {
      const promise = account.signTransaction({ to: recipient, value: 1_000, sendMax: true, feeRate: 1 })

      await expect(promise).rejects.toThrow(ValueError)
      await expect(promise).rejects.toThrow('Cannot set both value and sendMax.')
    })

    test('should throw if neither value nor sendMax is set', async () => {
      const promise = account.signTransaction({ to: recipient, feeRate: 1 })

      await expect(promise).rejects.toThrow(ValueError)
      await expect(promise).rejects.toThrow('value is required unless sendMax is set.')
    })
  })

  describe('quoteSendTransaction', () => {
    test('should quote an already-signed transaction without broadcasting', async () => {
      const account = new WalletAccountBtc(SEED_PHRASE, "0'/0/0", CONFIG)
      const address = await account.getAddress()
      bitcoin.sendToAddress(address, 0.01)
      await waiter.mine()

      const TRANSACTION = { to: recipient, value: 1_000, feeRate: 1 }

      const { tx: builtTx } = await account._buildSignedTransaction(TRANSACTION)
      const signedHex = builtTx.hex

      const { fee: quotedFee } = await account.quoteSendTransaction(signedHex)

      const feeSats = bitcoin.getRawTransactionFeeSats(signedHex)
      expect(quotedFee).toBe(BigInt(feeSats))

      account.dispose()
    })

    test('should quote the same fee and amount as the maximum spendable amount with sendMax', async () => {
      const { fee: quotedFee, amount: quotedAmount } = await account.quoteSendTransaction({ to: recipient, sendMax: true, feeRate: 1 })

      const { fee: maxSpendableFee, amount: maxSpendableAmount } = await account.getMaxSpendable({ to: recipient, feeRate: 1 })

      expect(quotedFee).toBe(maxSpendableFee)
      expect(quotedAmount).toBe(maxSpendableAmount)
    })

    test('should throw if both value and sendMax are set', async () => {
      const promise = account.quoteSendTransaction({ to: recipient, value: 1_000, sendMax: true, feeRate: 1 })

      await expect(promise).rejects.toThrow(ValueError)
      await expect(promise).rejects.toThrow('Cannot set both value and sendMax.')
    })

    test('should throw if neither value nor sendMax is set', async () => {
      const promise = account.quoteSendTransaction({ to: recipient, feeRate: 1 })

      await expect(promise).rejects.toThrow(ValueError)
      await expect(promise).rejects.toThrow('value is required unless sendMax is set.')
    })
  })

  describe('sendTransaction', () => {
    test('should successfully send a transaction', async () => {
      const TRANSACTION = { to: recipient, value: 1_000, feeRate: 1 }

      const { hash, fee, amount: sentAmount } = await account.sendTransaction(TRANSACTION)

      await waiter.mine()

      expect(sentAmount).toBe(BigInt(TRANSACTION.value))

      const transaction = bitcoin.getTransaction(hash)
      expect(transaction.txid).toBe(hash)
      expect(transaction.details[0].address).toBe(TRANSACTION.to)

      const amount = Math.round(transaction.details[0].amount * 1e+8)
      expect(amount).toBe(TRANSACTION.value)

      const feeSats = bitcoin.getTransactionFeeSats(hash)
      expect(fee).toBe(BigInt(feeSats))
    })

    test('should broadcast an already-signed transaction', async () => {
      const account = new WalletAccountBtc(SEED_PHRASE, "0'/0/0", CONFIG)
      const address = await account.getAddress()
      bitcoin.sendToAddress(address, 0.01)
      await waiter.mine()

      const TRANSACTION = { to: recipient, value: 1_000, feeRate: 1 }

      const { tx: builtTx } = await account._buildSignedTransaction(TRANSACTION)
      const signedHex = builtTx.hex

      const { hash, fee } = await account.sendTransaction(signedHex)

      await waiter.mine()

      const transaction = bitcoin.getTransaction(hash)
      expect(transaction.txid).toBe(hash)
      expect(transaction.details[0].address).toBe(TRANSACTION.to)

      const amount = Math.round(transaction.details[0].amount * 1e+8)
      expect(amount).toBe(TRANSACTION.value)

      const feeSats = bitcoin.getTransactionFeeSats(hash)
      expect(fee).toBe(BigInt(feeSats))

      account.dispose()
    })

    test('should successfully send a transaction (bigint)', async () => {
      const TRANSACTION = { to: recipient, value: 1000n, feeRate: 1 }

      const { hash, fee } = await account.sendTransaction(TRANSACTION)

      await waiter.mine()

      const transaction = bitcoin.getTransaction(hash)
      expect(transaction.txid).toBe(hash)
      expect(transaction.details[0].address).toBe(TRANSACTION.to)

      const amount = BigInt(Math.round(transaction.details[0].amount * 1e+8))
      expect(amount).toBe(TRANSACTION.value)

      const feeSats = bitcoin.getTransactionFeeSats(hash)
      expect(fee).toBe(BigInt(feeSats))
    })

    test('should successfully send a transaction with confirmation target', async () => {
      const TRANSACTION = { to: recipient, value: 1_000, feeRate: 1, confirmationTarget: 5 }

      const { hash, fee } = await account.sendTransaction(TRANSACTION)

      await waiter.mine()

      const transaction = bitcoin.getTransaction(hash)
      expect(transaction.txid).toBe(hash)
      expect(transaction.details[0].address).toBe(TRANSACTION.to)

      const amount = Math.round(transaction.details[0].amount * 1e+8)
      expect(amount).toBe(TRANSACTION.value)

      const feeSats = bitcoin.getTransactionFeeSats(hash)
      expect(fee).toBe(BigInt(feeSats))
    })

    test('should successfully send a transaction with a fixed fee rate', async () => {
      const TRANSACTION = { to: recipient, value: 1_000, feeRate: 10 }

      const { hash, fee } = await account.sendTransaction(TRANSACTION)

      await waiter.mine()

      const transaction = bitcoin.getTransaction(hash)
      expect(transaction.txid).toBe(hash)
      expect(transaction.details[0].address).toBe(TRANSACTION.to)

      const amount = Math.round(transaction.details[0].amount * 1e8)
      expect(amount).toBe(TRANSACTION.value)

      const expectedFee = FEES[type] * BigInt(TRANSACTION.feeRate)
      expect(fee).toBe(expectedFee)
    })

    test('should create a change output when leftover > dust limit', async () => {
      const TRANSACTION = { to: recipient, value: 500_000, feeRate: 1 }
      const signer = new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/1`, SIGNER_CONFIG)
      const account = new WalletAccountBtc(signer, CLIENT_CONFIG)
      const address = await account.getAddress()
      bitcoin.sendToAddress(address, 0.02)
      await waiter.mine()

      const { hash } = await account.sendTransaction(TRANSACTION)
      await waiter.mine()

      const rawTransaction = bitcoin.getRawTransaction(hash)

      const outputs = rawTransaction.vout.map(({ scriptPubKey }) =>
        scriptPubKey.address || (scriptPubKey.addresses && scriptPubKey.addresses[0])
      )

      expect(outputs).toContain(TRANSACTION.to)

      expect(outputs).toContain(address)

      account.dispose()
    })

    test('should collapse dust change into fee when leftover <= dust limit', async () => {
      const signer = new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/5`, SIGNER_CONFIG)
      const account = new WalletAccountBtc(signer, CLIENT_CONFIG)
      const address = await account.getAddress()
      bitcoin.sendToAddress(address, 0.001)
      await waiter.mine()

      const balance = await account.getBalance()
      const nearMaxAmount = Math.max(1, Number(balance) - 2_000)
      const { fee: feeEstimate } = await account.quoteSendTransaction({ to: recipient, value: nearMaxAmount, feeRate: 1 })

      const dustLimit = type === 'p2pkh' ? 546n : 297n
      let spend = balance - feeEstimate - dustLimit + 1n
      if (spend < 1n) spend = 1n

      const { hash, fee } = await account.sendTransaction({ to: recipient, value: spend, feeRate: 1 })
      await waiter.mine()

      const rawTransaction = bitcoin.getRawTransaction(hash)

      const outputs = rawTransaction.vout.map(({ scriptPubKey }) =>
        scriptPubKey.address || (scriptPubKey.addresses && scriptPubKey.addresses[0])
      )

      expect(outputs).toContain(recipient)
      expect(outputs).not.toContain(address)
      expect(fee).toBe(balance - spend)

      account.dispose()
    })

    test('should keep a change output equal to the sender dust limit', async () => {
      const signer = new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/7`, SIGNER_CONFIG)
      const account = new WalletAccountBtc(signer, CLIENT_CONFIG)
      const address = await account.getAddress()
      bitcoin.sendToAddress(address, 0.001)
      await waiter.mine()

      const balance = await account.getBalance()
      const value = balance - FEES[type] - DUST_LIMITS[type]

      const { hash, fee } = await account.sendTransaction({ to: recipient, value, feeRate: 1 })
      await waiter.mine()

      const { vout } = bitcoin.getRawTransaction(hash)
      const change = vout.find(({ scriptPubKey }) => scriptPubKey.address === address)
      expect(Math.round(change.value * 1e8)).toBe(Number(DUST_LIMITS[type]))
      expect(fee).toBe(FEES[type])

      account.dispose()
    })

    test('should throw if transaction fee exceeds the transaction max fee configuration', async () => {
      const TRANSACTION = { to: recipient, value: 1_000, feeRate: 1 }

      const account = new WalletAccountBtc(new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/0`, SIGNER_CONFIG), { ...CLIENT_CONFIG, transactionMaxFee: 0 })

      const promise = account.sendTransaction(TRANSACTION)

      await expect(promise).rejects.toThrow(MaximumFeeExceededError)
      await expect(promise).rejects.toThrow('Exceeded maximum fee cost for transaction operation.')

      account.dispose()
    })

    test('should allow a fee exactly equal to transactionMaxFee', async () => {
      const TRANSACTION = { to: recipient, value: 1_000, feeRate: 1 }

      const { fee } = await account.quoteSendTransaction(TRANSACTION)

      const accountAtLimit = new WalletAccountBtc(new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/0`, SIGNER_CONFIG), { ...CLIENT_CONFIG, transactionMaxFee: fee })

      const { hash } = await accountAtLimit.sendTransaction(TRANSACTION)

      await waiter.mine()

      expect(hash).toBeTruthy()

      accountAtLimit.dispose()
    })

    test('should allow a fee below transactionMaxFee', async () => {
      const TRANSACTION = { to: recipient, value: 1_000, feeRate: 1 }

      const { fee } = await account.quoteSendTransaction(TRANSACTION)

      const accountBelowLimit = new WalletAccountBtc(new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/0`, SIGNER_CONFIG), { ...CLIENT_CONFIG, transactionMaxFee: fee + 1n })

      const { hash } = await accountBelowLimit.sendTransaction(TRANSACTION)

      await waiter.mine()

      expect(hash).toBeTruthy()

      accountBelowLimit.dispose()
    })

    test('should throw if value is less than the dust limit', async () => {
      const value = Math.floor((type === 'p2pkh' ? 546 : 297) / 2)

      const promise = account.sendTransaction({ to: recipient, value, feeRate: 1 })

      await expect(promise).rejects.toThrow(ValueError)
      await expect(promise).rejects.toThrow('The amount must be at least the dust limit')
    })

    test('should send an amount equal to the recipient dust limit', async () => {
      const bech32Recipient = bitcoin.call('getnewaddress "" bech32', { rawResult: true })

      const { hash } = await account.sendTransaction({
        to: bech32Recipient,
        value: BECH32_DUST_LIMIT,
        feeRate: 1
      })
      await waiter.mine()

      const { vout } = bitcoin.getRawTransaction(hash)
      const output = vout.find(({ scriptPubKey }) => scriptPubKey.address === bech32Recipient)
      expect(Math.round(output.value * 1e8)).toBe(BECH32_DUST_LIMIT)
    })

    test('should throw if the amount is one satoshi below the recipient dust limit', async () => {
      const bech32Recipient = bitcoin.call('getnewaddress "" bech32', { rawResult: true })

      const promise = account.sendTransaction({ to: bech32Recipient, value: BECH32_DUST_LIMIT - 1, feeRate: 1 })

      await expect(promise).rejects.toThrow(ValueError)
      await expect(promise).rejects.toThrow(`The amount must be at least the dust limit (= ${BECH32_DUST_LIMIT}).`)
    })

    test('should throw if the account balance does not cover the transaction costs', async () => {
      const promise = account.sendTransaction({ to: recipient, value: 1_000_000_000_000, feeRate: 1 })

      await expect(promise).rejects.toThrow(TransactionError)
      await expect(promise).rejects.toThrow('Insufficient funds to cover the amounts and the fee.')
      await expect(promise).rejects.toMatchObject({ reason: TransactionErrorReason.INSUFFICIENT_BALANCE })
    })

    test('should throw if there an no utxos available', async () => {
      const signer = new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/2`, SIGNER_CONFIG)
      const account = new WalletAccountBtc(signer, CLIENT_CONFIG)

      const promise = account.sendTransaction({ to: recipient, value: 1_000, feeRate: 1 })

      await expect(promise).rejects.toThrow(TransactionError)
      await expect(promise).rejects.toThrow('No unspent outputs available')
      await expect(promise).rejects.toMatchObject({ reason: TransactionErrorReason.INSUFFICIENT_BALANCE })

      account.dispose()
    })

    test('should throw if both value and sendMax are set', async () => {
      const promise = account.sendTransaction({ to: recipient, value: 1_000, sendMax: true, feeRate: 1 })

      await expect(promise).rejects.toThrow(ValueError)
      await expect(promise).rejects.toThrow('Cannot set both value and sendMax.')
    })

    test('should throw if neither value nor sendMax is set', async () => {
      const promise = account.sendTransaction({ to: recipient, feeRate: 1 })

      await expect(promise).rejects.toThrow(ValueError)
      await expect(promise).rejects.toThrow('value is required unless sendMax is set.')
    })
  })

  describe('spendable UTXOs', () => {
    const tmpAccounts = []

    // Accounts are disposed after each test, so a failing test can't leave a client reconnecting
    const createTmpAccount = (index) => {
      const tmpAccount = new WalletAccountBtc(SEED_PHRASE, `0'/0/${index}`, CONFIG)
      tmpAccounts.push(tmpAccount)

      return tmpAccount
    }

    afterEach(() => {
      tmpAccounts.splice(0).forEach(tmpAccount => tmpAccount.dispose())
    })

    const outpointsPaying = (txid, address) => bitcoin.call(`getrawtransaction ${txid} true`).vout
      .filter(output => output.scriptPubKey.address === address)
      .map(output => ({ outpoint: `${txid}:${output.n}`, value: BigInt(Math.round(output.value * 1e8)) }))

    test('should exclude a confirmed UTXO spent in the mempool from the maximum spendable amount', async () => {
      const tmpAccount = createTmpAccount(9_001)
      const address = await tmpAccount.getAddress()

      const funded = [
        ...outpointsPaying(bitcoin.sendToAddress(address, '0.00300000'), address),
        ...outpointsPaying(bitcoin.sendToAddress(address, '0.00200000'), address)
      ]
      await waiter.mine()

      const { hash } = await tmpAccount.sendTransaction({ to: recipient, value: 100_000, feeRate: 1 }, 0)

      const spent = new Set(bitcoin.call(`getrawtransaction ${hash} true`).vin.map(input => `${input.txid}:${input.vout}`))
      const remaining = funded.filter(({ outpoint }) => !spent.has(outpoint))
      await waitUntil(async () => !(await tmpAccount._client.listUnspent(address))
        .some(({ outpoint }) => spent.has(`${outpoint.txid}:${outpoint.vout}`)))

      const fee = sweepFee({ from: address, to: address, network: networks.regtest, inputCount: remaining.length })
      const total = remaining.reduce((sum, { value }) => sum + value, 0n)

      const result = await tmpAccount.getMaxSpendable({ feeRate: 1 })

      expect(remaining).toHaveLength(1)
      expect(result).toEqual({ amount: total - fee, fee, changeValue: 0n })
    })

    test('should not select unconfirmed funds when quoting or sending', async () => {
      const tmpAccount = createTmpAccount(9_002)
      const address = await tmpAccount.getAddress()
      const TRANSACTION = { to: recipient, value: 10_000, feeRate: 1 }

      bitcoin.sendToAddress(address, '0.00300000')
      await waitUntil(async () => await tmpAccount.getBalance() === 300_000n)

      const quote = tmpAccount.quoteSendTransaction(TRANSACTION)
      const send = tmpAccount.sendTransaction(TRANSACTION)

      for (const promise of [quote, send]) {
        await expect(promise).rejects.toThrow(TransactionError)
        await expect(promise).rejects.toMatchObject({ reason: TransactionErrorReason.INSUFFICIENT_BALANCE })
      }

      await waiter.mine()

      const { fee } = await tmpAccount.quoteSendTransaction(TRANSACTION)

      expect(fee).toBeGreaterThan(0n)
    })

    test('should not spend the change of a pending transaction until it confirms', async () => {
      const tmpAccount = createTmpAccount(9_003)
      const address = await tmpAccount.getAddress()
      const TRANSACTION = { to: recipient, value: 100_000, feeRate: 1 }

      bitcoin.sendToAddress(address, '0.00300000')
      await waiter.mine()

      await tmpAccount.sendTransaction(TRANSACTION)

      // The change of the first transaction is unconfirmed, so there is nothing left to spend
      const second = tmpAccount.sendTransaction(TRANSACTION)

      await expect(second).rejects.toThrow(TransactionError)
      await expect(second).rejects.toMatchObject({ reason: TransactionErrorReason.INSUFFICIENT_BALANCE })

      await waiter.mine()

      const { hash } = await tmpAccount.sendTransaction(TRANSACTION)

      expect(hash).toMatch(/^[0-9a-f]{64}$/)
    })
  })

  describe('transfer', () => {
    test('should throw an unsupported operation error', async () => {
      const promise = account.transfer({})

      await expect(promise).rejects.toThrow(UnsupportedOperationError)
      await expect(promise).rejects.toThrow("Method 'transfer(options)' is not supported.")
    })
  })

  describe('key origins', () => {
    const PATH = `${DERIVATION_PATH_PREFIX}/0'/0/0`

    const createAccountWith = (overrides) => {
      const signer = new SeedSignerBtc(SEED_PHRASE, PATH, SIGNER_CONFIG)

      for (const [name, value] of Object.entries(overrides)) {
        Object.defineProperty(signer, name, { get: () => value })
      }

      return new WalletAccountBtc(signer, CLIENT_CONFIG)
    }

    test('should return the signer\'s key origin by the account\'s address', async () => {
      const keyOrigins = await account._getKeyOrigins()

      expect(Object.keys(keyOrigins)).toEqual([ACCOUNTS[type].address])
      expect(keyOrigins[ACCOUNTS[type].address].masterFingerprint).toBe(account._signer.masterFingerprint)
      expect(keyOrigins[ACCOUNTS[type].address].path).toBe(ACCOUNTS[type].path)
      expect(Buffer.from(keyOrigins[ACCOUNTS[type].address].pubkey).toString('hex')).toBe(ACCOUNTS[type].keyPair.publicKey)
    })

    test('should return no key origins if the signer has no master fingerprint', async () => {
      const account = createAccountWith({ masterFingerprint: undefined })

      expect(await account._getKeyOrigins()).toEqual({})

      account.dispose()
    })

    test('should return no key origins if the signer can\'t provide its extended public key', async () => {
      const account = createAccountWith({})

      jest.spyOn(account._signer, 'getExtendedPublicKey').mockRejectedValue(new UnsupportedOperationError('getExtendedPublicKey()'))

      expect(await account._getKeyOrigins()).toEqual({})

      account.dispose()
    })

    test('should return no key origins if the signer\'s path is not absolute', async () => {
      const account = createAccountWith({ path: "0'/0/0" })

      expect(await account._getKeyOrigins()).toEqual({})

      account.dispose()
    })

    test('should attach the key origin to the inputs and the change output of the PSBT given to the signer', async () => {
      // The key origin never reaches the chain, so the broadcast transaction can't show it. Spy on the
      // signer to capture the PSBT the account hands it; the spy calls through, so the send still works.
      const signPsbt = jest.spyOn(account._signer, 'signPsbt')

      await account.sendTransaction({ to: recipient, value: 1_000, feeRate: 1 })
      await waiter.mine()

      // The first argument of the first signPsbt call is the PSBT the signer received.
      const psbt = Psbt.fromBase64(signPsbt.mock.calls[0][0], { network: networks.regtest })
      // Restore the original method so the spy doesn't leak into the other tests sharing this account.
      signPsbt.mockRestore()

      const expected = [{ masterFingerprint: fromHex(account._signer.masterFingerprint), path: ACCOUNTS[type].path, pubkey: fromHex(ACCOUNTS[type].keyPair.publicKey) }]

      expect(psbt.data.inputs.length).toBeGreaterThan(0)
      for (const input of psbt.data.inputs) {
        expect(input.bip32Derivation).toEqual(expected)
      }

      psbt.txOutputs.forEach(({ address }, index) => {
        expect(psbt.data.outputs[index].bip32Derivation).toEqual(address === ACCOUNTS[type].address ? expected : undefined)
      })
    })
  })

  describe('signer trust boundary', () => {
    const buildTransaction = () => ({ to: recipient, value: 1_000, feeRate: 1 })

    const createAccountWith = (signPsbt) => {
      const signer = new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/0`, SIGNER_CONFIG)
      const wrapped = Object.create(signer, { signPsbt: { value: (base64) => signPsbt(signer, base64) } })

      return { signer, account: new WalletAccountBtc(wrapped, CLIENT_CONFIG) }
    }

    test('should hand the signer a base64 copy of the PSBT, never its own object', async () => {
      let received
      const { signer, account } = createAccountWith(async (signer, psbt) => {
        received = psbt
        return signer.signPsbt(psbt)
      })

      await account.signTransaction(buildTransaction())

      expect(typeof received).toBe('string')
      expect(() => Psbt.fromBase64(received)).not.toThrow()

      account.dispose()
      signer.dispose()
    })

    test('should reject a signer that returns a PSBT with a different unsigned transaction', async () => {
      const { signer, account } = createAccountWith(async (signer, base64) => {
        const copy = Psbt.fromBase64(base64, { network: networks.regtest })
        copy.addOutput({ address: bitcoin.getNewAddress(), value: 1_000n })
        return signer.signPsbt(copy)
      })

      const promise = account.sendTransaction(buildTransaction())

      await expect(promise).rejects.toThrow(InvalidSignerError)
      await expect(promise).rejects.toThrow('The signer returned an invalid PSBT.')

      account.dispose()
      signer.dispose()
    })

    test('should reject a signer that returns the PSBT without signing it', async () => {
      const { signer, account } = createAccountWith(async (signer, base64) => base64)

      const promise = account.signTransaction(buildTransaction())

      await expect(promise).rejects.toThrow(InvalidSignerError)
      await expect(promise).rejects.toThrow('The signer returned a missing or invalid signature.')

      account.dispose()
      signer.dispose()
    })

    test('should reject a signer that returns an invalid signature', async () => {
      const { signer, account } = createAccountWith(async (signer, base64) => {
        const signed = Psbt.fromBase64(await signer.signPsbt(base64), { network: networks.regtest })

        for (const { partialSig } of signed.data.inputs) {
          const { signature } = partialSig[0]

          signature[signature.length - 2] ^= 1
        }

        return signed.toBase64()
      })

      const promise = account.signTransaction(buildTransaction())

      await expect(promise).rejects.toThrow(InvalidSignerError)
      await expect(promise).rejects.toThrow('The signer returned a missing or invalid signature.')

      account.dispose()
      signer.dispose()
    })

    test('should reject a signer that signs with a sighash type other than SIGHASH_ALL', async () => {
      const keyPair = ECPair.fromPrivateKey(fromHex(ACCOUNTS[type].keyPair.privateKey), { network: networks.regtest })
      const { signer, account } = createAccountWith(async (signer, base64) => {
        const copy = Psbt.fromBase64(base64, { network: networks.regtest })

        copy.data.inputs.forEach((input, index) => {
          input.sighashType = Transaction.SIGHASH_NONE
          copy.signInput(index, keyPair, [Transaction.SIGHASH_NONE])
        })

        return copy.toBase64()
      })

      const promise = account.signTransaction(buildTransaction())

      await expect(promise).rejects.toThrow(InvalidSignerError)
      await expect(promise).rejects.toThrow('The signer did not sign every input.')

      account.dispose()
      signer.dispose()
    })
  })

  describe('PrivateKeySignerBtc integration', () => {
    const MESSAGE = 'Dummy message to sign.'
    let accountPk, recipientPk

    beforeAll(async () => {
      // Use the known private key for the first address for this type
      const privHex = ACCOUNTS[type].keyPair.privateKey
      accountPk = WalletAccountBtc.fromPrivateKey(privHex, { ...SIGNER_CONFIG, ...CLIENT_CONFIG })
      recipientPk = bitcoin.getNewAddress()

      // Fund the private-key-based address so we can spend
      const addr = await accountPk.getAddress()
      bitcoin.sendToAddress(addr, 0.01)
      await waiter.mine()
    })

    afterAll(() => {
      accountPk.dispose()
    })

    test('getAddress returns the expected address', async () => {
      const result = await accountPk.getAddress()
      expect(result).toBe(ACCOUNTS[type].address)
    })

    test('sign with raw private key returns expected signature', async () => {
      const sig = await accountPk.sign(MESSAGE)
      expect(sig).toBe(SIGNATURES[type])
    })

    test('verify with raw private key', async () => {
      const sig = await accountPk.sign(MESSAGE)
      expect(await accountPk.verify(MESSAGE, sig)).toBe(true)
      expect(await accountPk.verify('Another message.', sig)).toBe(false)
    })

    test('sendTransaction with raw private key signer', async () => {
      const TRANSACTION = { to: recipientPk, value: 1_000, feeRate: 1 }
      const { hash, fee } = await accountPk.sendTransaction(TRANSACTION)
      await waiter.mine()
      const transaction = bitcoin.getTransaction(hash)
      expect(transaction.txid).toBe(hash)
      expect(transaction.details[0].address).toBe(TRANSACTION.to)
      const amount = Math.round(transaction.details[0].amount * 1e+8)
      expect(amount).toBe(TRANSACTION.value)

      const feeSats = bitcoin.getTransactionFeeSats(hash)
      expect(fee).toBe(BigInt(feeSats))
    })

    test('should return no key origins', async () => {
      expect(await accountPk._getKeyOrigins()).toEqual({})
    })

    test('should not attach a key origin to the PSBT given to the signer', async () => {
      // Spy on the signer to capture the PSBT the account hands it; the spy calls through, so the send still works.
      const signPsbt = jest.spyOn(accountPk._signer, 'signPsbt')

      await accountPk.sendTransaction({ to: recipientPk, value: 1_000, feeRate: 1 })
      await waiter.mine()

      const psbt = Psbt.fromBase64(signPsbt.mock.calls[0][0])
      // Restore the original method so the spy doesn't leak into the other tests sharing this account.
      signPsbt.mockRestore()

      for (const entry of [...psbt.data.inputs, ...psbt.data.outputs]) {
        expect(entry.bip32Derivation).toBeUndefined()
      }
    })

    test('should wipe the internally created signer on disposal', () => {
      const account = WalletAccountBtc.fromPrivateKey(ACCOUNTS[type].keyPair.privateKey, SIGNER_CONFIG)

      expect(account.keyPair.privateKey).not.toBeNull()

      account.dispose()

      expect(account.keyPair.privateKey).toBeNull()
    })
  })


  describe('getTransactionReceipt', () => {
    test('should return the correct transaction receipt', async () => {
      const TRANSACTION = { to: recipient, value: 1_000, feeRate: 1 }

      const signer = new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/4`, SIGNER_CONFIG)
      const account = new WalletAccountBtc(signer, CLIENT_CONFIG)
      const address = await account.getAddress()
      bitcoin.sendToAddress(address, 0.01)
      await waiter.mine()

      const { hash } = await account.sendTransaction(TRANSACTION)
      await waiter.mine()

      const receipt = await account.getTransactionReceipt(hash)
      expect(receipt.getId()).toBe(hash)

      const rawTransaction = bitcoin.getRawTransaction(hash)
      expect(receipt.version).toBe(rawTransaction.version)
      expect(receipt.locktime).toBe(rawTransaction.locktime)

      for (let i = 0; i < rawTransaction.vin.length; i++) {
        expect(receipt.ins[i].sequence).toBe(rawTransaction.vin[i].sequence)
      }

      for (let i = 0; i < rawTransaction.vout.length; i++) {
        const vout = rawTransaction.vout[i]
        const out = receipt.outs[i]
        const feeSats = Math.round(vout.value * 1e+8)

        expect(out.value).toBe(BigInt(feeSats))
        expect(Buffer.from(out.script).toString('hex')).toBe(vout.scriptPubKey.hex)
      }

      account.dispose()
    })

    test('should return null if the transaction has not been included in a block yet', async () => {
      const HASH = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'

      const receipt = await account.getTransactionReceipt(HASH)

      expect(receipt).toBeNull()
    })

    test('should throw an error for an invalid txid format', async () => {
      const promise = account.getTransactionReceipt('invalid-tx-id')

      await expect(promise).rejects.toThrow(ValueError)
      await expect(promise).rejects.toThrow("The 'getTransactionReceipt(hash)' method requires a valid transaction hash to fetch the receipt.")
    })
  })

  describe('getTransfers', () => {
    const TRANSFERS = []

    let account

    async function createIncomingTransfer () {
      const address = await account.getAddress()
      const hash = bitcoin.sendToAddress(address, 0.01)
      await waiter.mine()

      const transaction = bitcoin.getTransaction(hash)
      const fee = Math.round(Math.abs(transaction.fee) * 1e+8)

      return {
        txid: hash,
        address,
        vout: transaction.details[0].vout,
        height: transaction.blockheight,
        value: 1_000_000n,
        direction: 'incoming',
        fee: BigInt(fee),
        recipient: address
      }
    }

    async function createOutgoingTransfer () {
      const address = await account.getAddress()

      const recipient = bitcoin.getNewAddress()

      const { hash, fee } = await account.sendTransaction({
        to: recipient,
        value: 100_000,
        feeRate: 1
      })

      await waiter.mine()

      const transaction = bitcoin.getTransaction(hash)

      return {
        txid: hash,
        address,
        vout: 0,
        height: transaction.blockheight,
        value: 100_000n,
        direction: 'outgoing',
        fee: BigInt(fee),
        recipient
      }
    }

    beforeAll(async () => {
      const signer = new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/10`, SIGNER_CONFIG)
      account = new WalletAccountBtc(signer, CLIENT_CONFIG)

      for (let i = 0; i < 5; i++) {
        const transfer = i % 2 === 0
          ? await createIncomingTransfer()
          : await createOutgoingTransfer()

        TRANSFERS.push(transfer)
      }
    })

    afterAll(() => {
      account.dispose()
    })

    test('should return the full transfer history', async () => {
      const transfers = await account.getTransfers()

      expect(transfers).toEqual(TRANSFERS)
    })

    test('should return the incoming transfer history', async () => {
      const transfers = await account.getTransfers({ direction: 'incoming' })

      expect(transfers).toEqual([TRANSFERS[0], TRANSFERS[2], TRANSFERS[4]])
    })

    test('should return the outgoing transfer history', async () => {
      const transfers = await account.getTransfers({ direction: 'outgoing' })

      expect(transfers).toEqual([TRANSFERS[1], TRANSFERS[3]])
    })

    test('should correctly paginate the transfer history', async () => {
      const transfers = await account.getTransfers({ limit: 2, skip: 1 })

      expect(transfers).toEqual([TRANSFERS[1], TRANSFERS[2]])
    })

    test('should correctly filter and paginate the transfer history', async () => {
      const transfers = await account.getTransfers({ limit: 2, skip: 1, direction: 'incoming' })

      expect(transfers).toEqual([TRANSFERS[2], TRANSFERS[4]])
    })
  })

  describe('toReadOnlyAccount', () => {
    test('should return a read-only copy of the account', async () => {
      const readOnlyAccount = await account.toReadOnlyAccount()

      expect(readOnlyAccount).toBeInstanceOf(WalletAccountReadOnlyBtc)

      expect(await readOnlyAccount.getAddress()).toBe(ACCOUNTS[type].address)

      readOnlyAccount.dispose()
    })

    test('should give the read-only copy its own connection when the client is configured by descriptor', async () => {
      const signer = new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/0`, SIGNER_CONFIG)
      const account = new WalletAccountBtc(signer, CLIENT_CONFIG)
      const readOnlyAccount = await account.toReadOnlyAccount()

      expect(readOnlyAccount._client).not.toBe(account._client)

      const accountClose = jest.spyOn(account._client, 'close')
      const readOnlyClose = jest.spyOn(readOnlyAccount._client, 'close')

      account.dispose()

      expect(accountClose).toHaveBeenCalledTimes(1)
      expect(readOnlyClose).not.toHaveBeenCalled()

      readOnlyAccount.dispose()

      expect(readOnlyClose).toHaveBeenCalledTimes(1)
    })

    test('should share an externally supplied client with the read-only copy and never close it', async () => {
      const client = { connect: jest.fn(async () => {}), close: jest.fn() }
      const signer = new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/0`, SIGNER_CONFIG)
      const account = new WalletAccountBtc(signer, { client })
      const readOnlyAccount = await account.toReadOnlyAccount()

      expect(readOnlyAccount._client).toBe(client)

      readOnlyAccount.dispose()
      account.dispose()

      expect(client.close).not.toHaveBeenCalled()
    })
  })

  describe('dispose', () => {
    test('should erase the private key from memory', () => {
      const account = new WalletAccountBtc(SEED_PHRASE, "0'/0/0", CONFIG)

      account.dispose()

      expect(account.keyPair.privateKey).toBeNull()
    })

    test('should expose the disposed state', () => {
      const account = new WalletAccountBtc(SEED_PHRASE, "0'/0/0", CONFIG)

      expect(account.disposed).toBe(false)

      account.dispose()

      expect(account.disposed).toBe(true)
    })

    test('should throw DisposalError from signing methods once disposed', async () => {
      const account = new WalletAccountBtc(SEED_PHRASE, "0'/0/0", CONFIG)

      account.dispose()

      const to = 'bcrt1q8dqnpagwt9rtl7k38nuaa2ahf690avzkm74nhn'

      await expect(account.sign('message')).rejects.toThrow(DisposalError)
      await expect(account.signTransaction({ to, value: 1000 })).rejects.toThrow(DisposalError)
      await expect(account.sendTransaction({ to, value: 1000 })).rejects.toThrow(DisposalError)
    })

    test('should not dispose a caller-supplied signer', () => {
      const signer = new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/0`, SIGNER_CONFIG)
      const account = new WalletAccountBtc(signer, CLIENT_CONFIG)

      account.dispose()

      // The caller still owns the signer, so it must keep its key.
      expect(signer.keyPair.privateKey).not.toBeNull()

      signer.dispose()
    })

    test('should dispose a caller-supplied signer when shouldWipeSignerOnDisposal is set', () => {
      const signer = new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/0`, SIGNER_CONFIG)
      const account = new WalletAccountBtc(signer, { ...CLIENT_CONFIG, shouldWipeSignerOnDisposal: true })

      account.dispose()

      expect(account.keyPair.privateKey).toBeNull()
      expect(signer.keyPair.privateKey).toBeNull()
    })

    test('should be safe to call dispose more than once', () => {
      const account = new WalletAccountBtc(SEED_PHRASE, "0'/0/0", CONFIG)

      account.dispose()

      expect(() => account.dispose()).not.toThrow()
    })

    test('should report disposed state even when a caller-supplied signer is left untouched', () => {
      const signer = new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/0`, SIGNER_CONFIG)
      const account = new WalletAccountBtc(signer, CLIENT_CONFIG)

      account.dispose()

      // The account is disposed even though its unowned signer is still alive.
      expect(account.disposed).toBe(true)
      expect(signer.disposed).toBe(false)

      signer.dispose()
    })

    test('should not report disposed when only the underlying signer is disposed directly', async () => {
      const signer = new SeedSignerBtc(SEED_PHRASE, `${DERIVATION_PATH_PREFIX}/0'/0/0`, SIGNER_CONFIG)
      const account = new WalletAccountBtc(signer, CLIENT_CONFIG)

      signer.dispose()

      // `disposed` reflects the account's own lifecycle, so disposing the signer externally
      // does not flip it, even though signer-dependent methods now throw (propagated).
      expect(account.disposed).toBe(false)
      await expect(account.sign('message')).rejects.toThrow(DisposalError)
    })
  })
})

describe('WalletAccountBtc legacy UTXO verification', () => {
  const REAL_VALUE = 50_000
  const RECIPIENT = ACCOUNTS.p2wpkh.address
  const TRANSACTION = { to: RECIPIENT, value: 1_000, feeRate: 1 }

  const ownScript = btcAddress.toOutputScript(ACCOUNTS.p2pkh.address, networks.regtest)
  const foreignScript = payments.p2pkh({ hash: Buffer.alloc(20, 1), network: networks.regtest }).output

  const buildPrevTx = (script, value) => {
    const tx = new Transaction()
    tx.addInput(Buffer.alloc(32), 0)
    tx.addOutput(script, BigInt(value))
    return tx
  }

  // A rogue provider can misreport `value` via listSpendable, hand back a fabricated
  // previous transaction via getTransaction, or claim a txid that doesn't match what
  // getTransaction actually returns — these three calls/fields model each independently.
  const createAccount = ({ reportedValue, prevTx, claimedTxHash = prevTx.getId() }) => new WalletAccountBtc(SEED_PHRASE, "0'/0/0", {
    network: 'regtest',
    type: 'p2pkh',
    client: {
      connect: async () => {},
      listSpendable: async () => [{ outpoint: { txid: claimedTxHash, vout: 0 }, value: BigInt(reportedValue), height: 1 }],
      getTransaction: async () => prevTx.toHex()
    }
  })

  test('should throw if a rogue provider returns a transaction that doesn\'t match the claimed txid', async () => {
    const prevTx = buildPrevTx(ownScript, REAL_VALUE)
    const account = createAccount({ reportedValue: REAL_VALUE, prevTx, claimedTxHash: 'a'.repeat(64) })

    const promise = account.signTransaction(TRANSACTION)

    await expect(promise).rejects.toThrow(AssertionError)
    await expect(promise).rejects.toThrow('Transaction id mismatch')

    account.dispose()
  })

  test('should throw if a rogue provider points a UTXO at an output that is not the account\'s own', async () => {
    const prevTx = buildPrevTx(foreignScript, REAL_VALUE)
    const account = createAccount({ reportedValue: REAL_VALUE, prevTx })

    const promise = account.signTransaction(TRANSACTION)

    await expect(promise).rejects.toThrow(AssertionError)
    await expect(promise).rejects.toThrow('Previous output script mismatch')

    account.dispose()
  })

  test('should throw if a rogue provider misreports a UTXO\'s real value', async () => {
    const prevTx = buildPrevTx(ownScript, REAL_VALUE)
    const account = createAccount({ reportedValue: REAL_VALUE - 1, prevTx })

    const promise = account.signTransaction(TRANSACTION)

    await expect(promise).rejects.toThrow(AssertionError)
    await expect(promise).rejects.toThrow('Previous output value mismatch')

    account.dispose()
  })

  test('should sign successfully when the provider reports the real script and value', async () => {
    const prevTx = buildPrevTx(ownScript, REAL_VALUE)
    const account = createAccount({ reportedValue: REAL_VALUE, prevTx })

    const signedHex = await account.signTransaction(TRANSACTION)
    const decoded = Transaction.fromHex(signedHex)
    const recipientScript = btcAddress.toOutputScript(RECIPIENT, networks.regtest)

    const paysRecipient = decoded.outs.some(out =>
      Buffer.from(out.script).equals(Buffer.from(recipientScript)) && out.value === BigInt(TRANSACTION.value)
    )
    expect(paysRecipient).toBe(true)

    account.dispose()
  })
})

describe('WalletAccountBtc provider transaction id verification', () => {
  const REQUESTED_TXID = 'a'.repeat(64)

  const rogueTx = new Transaction()
  rogueTx.addInput(Buffer.alloc(32), 0)
  rogueTx.addOutput(btcAddress.toOutputScript(ACCOUNTS.p2pkh.address, networks.regtest), 1_000n)

  const createAccount = () => new WalletAccountBtc(SEED_PHRASE, "0'/0/0", {
    network: 'regtest',
    type: 'p2pkh',
    client: {
      connect: async () => {},
      getHistory: async () => [{ tx_hash: REQUESTED_TXID, height: 1 }],
      getTransaction: async () => rogueTx.toHex()
    }
  })

  test('should throw from getTransactionReceipt if the provider returns a transaction that doesn\'t match the hash', async () => {
    const account = createAccount()

    const promise = account.getTransactionReceipt(REQUESTED_TXID)

    await expect(promise).rejects.toThrow(AssertionError)
    await expect(promise).rejects.toThrow('Transaction id mismatch')

    account.dispose()
  })

  test('should throw from quoteSendTransaction if the provider returns a previous transaction that doesn\'t match the input', async () => {
    const account = createAccount()

    const spend = new Transaction()
    spend.addInput(Buffer.alloc(32, 1), 0)
    spend.addOutput(btcAddress.toOutputScript(ACCOUNTS.p2wpkh.address, networks.regtest), 500n)

    const promise = account.quoteSendTransaction(spend.toHex())

    await expect(promise).rejects.toThrow(AssertionError)
    await expect(promise).rejects.toThrow('Transaction id mismatch')

    account.dispose()
  })
})

describe('WalletAccountBtc UTXO selection', () => {
  const network = networks.regtest
  const FROM = ACCOUNTS.p2wpkh.address
  const TO = payments.p2wpkh({ hash: Buffer.alloc(20, 7), network }).address

  const prevTxs = {}

  const utxo = (value, height, index) => {
    const { txid, hex } = createPrevTx({ script: btcAddress.toOutputScript(FROM, network), value, index })

    prevTxs[txid] = hex

    return { outpoint: { txid, vout: 0 }, value: BigInt(value), height }
  }

  const CONFIRMED = utxo(100_000, 5, 1)
  const UNCONFIRMED = utxo(900_000, 0, 2)
  const MEMPOOL_SPENT = utxo(800_000, 6, 3)

  const createAccount = ({ spendable, unspent, broadcast = async () => {} }) => new WalletAccountBtc(SEED_PHRASE, "0'/0/0", {
    network: 'regtest',
    type: 'p2wpkh',
    client: {
      connect: async () => {},
      listSpendable: async () => spendable,
      listUnspent: async () => {
        if (!unspent) throw new Error('listUnspent must not be used to select inputs.')

        return unspent
      },
      getTransaction: async (txid) => prevTxs[txid],
      broadcast
    }
  })

  test('should select inputs with listSpendable and never call listUnspent when quoting, signing or sweeping', async () => {
    const account = createAccount({ spendable: [CONFIRMED] })
    const fee = sweepFee({ from: FROM, to: TO, network })

    const quote = await account.quoteSendTransaction({ to: TO, value: 10_000, feeRate: 1 })
    const signedHex = await account.signTransaction({ to: TO, value: 10_000, feeRate: 1 })
    const maxSpendable = await account.getMaxSpendable({ to: TO, feeRate: 1 })

    expect(quote.fee).toBeGreaterThan(0n)
    expect(Transaction.fromHex(signedHex).ins).toHaveLength(1)
    expect(maxSpendable).toEqual({ amount: 100_000n - fee, fee, changeValue: 0n })

    account.dispose()
  })

  test('should ignore unconfirmed and mempool-spent UTXOs that listUnspent reports', async () => {
    const account = createAccount({
      spendable: [CONFIRMED],
      unspent: [CONFIRMED, UNCONFIRMED, MEMPOOL_SPENT]
    })
    const fee = sweepFee({ from: FROM, to: TO, network })

    const maxSpendable = await account.getMaxSpendable({ to: TO, feeRate: 1 })

    expect(maxSpendable).toEqual({ amount: 100_000n - fee, fee, changeValue: 0n })

    // Only the confirmed UTXO is available, so an amount that the decoys would cover must fail
    const quote = account.quoteSendTransaction({ to: TO, value: 500_000, feeRate: 1 })
    const signed = account.signTransaction({ to: TO, value: 500_000, feeRate: 1 })

    for (const promise of [quote, signed]) {
      await expect(promise).rejects.toThrow(TransactionError)
      await expect(promise).rejects.toMatchObject({ reason: TransactionErrorReason.INSUFFICIENT_BALANCE })
    }

    account.dispose()
  })

  test('should broadcast a transaction that spends only the listSpendable UTXOs', async () => {
    const broadcasted = []
    const account = createAccount({
      spendable: [CONFIRMED],
      unspent: [],
      broadcast: async (hex) => {
        broadcasted.push(hex)
      }
    })

    const { hash } = await account.sendTransaction({ to: TO, value: 10_000, feeRate: 1 })

    const transaction = Transaction.fromHex(broadcasted[0])

    expect(broadcasted).toHaveLength(1)
    expect(transaction.ins.map(input => `${Buffer.from(input.hash).reverse().toString('hex')}:${input.index}`))
      .toEqual([`${CONFIRMED.outpoint.txid}:${CONFIRMED.outpoint.vout}`])
    expect(hash).toBe(transaction.getId())

    account.dispose()
  })
})

describe('WalletAccountBtc sendTransaction polling', () => {
  const network = networks.regtest
  const TRANSACTION = { to: ACCOUNTS.p2wpkh.address, value: 1_000, feeRate: 1 }

  test('should return the hash once broadcast even if polling for spent outputs fails', async () => {
    const { txid, hex } = createPrevTx({ script: btcAddress.toOutputScript(ACCOUNTS.p2wpkh.address, network), value: 50_000 })
    const utxo = { outpoint: { txid, vout: 0 }, value: 50_000n, height: 1 }

    const client = {
      connect: async () => {},
      listSpendable: async () => [utxo],
      getTransaction: async () => hex,
      broadcast: jest.fn(async () => {}),
      listUnspent: jest.fn(async () => { throw new Error('Connection dropped') })
    }

    const account = new WalletAccountBtc(SEED_PHRASE, "0'/0/0", { network: 'regtest', type: 'p2wpkh', client })

    const { hash, fee } = await account.sendTransaction(TRANSACTION)

    expect(client.broadcast).toHaveBeenCalledTimes(1)
    expect(client.listUnspent).toHaveBeenCalled()
    expect(Transaction.fromHex(client.broadcast.mock.calls[0][0]).getId()).toBe(hash)
    expect(fee).toBeGreaterThan(0n)

    account.dispose()
  })
})

describe('WalletAccountBtc getTransfers provider failures', () => {
  const ownScript = btcAddress.toOutputScript(ACCOUNTS.p2wpkh.address, networks.regtest)

  const fundingTx = new Transaction()
  fundingTx.addInput(Buffer.alloc(32, 1), 0)
  fundingTx.addOutput(ownScript, 50_000n)

  const createAccount = (client) => new WalletAccountBtc(SEED_PHRASE, "0'/0/0", {
    network: 'regtest',
    type: 'p2wpkh',
    client: {
      connect: async () => {},
      getHistory: async () => [{ tx_hash: fundingTx.getId(), height: 1 }],
      ...client
    }
  })

  test('should throw a provider error if the history cannot be fetched', async () => {
    const cause = new Error('Connection dropped')
    const account = createAccount({ getHistory: async () => { throw cause } })

    const promise = account.getTransfers()

    await expect(promise).rejects.toThrow(ProviderError)
    await expect(promise).rejects.toMatchObject({ cause })

    account.dispose()
  })

  test('should throw a provider error if a transaction cannot be fetched', async () => {
    const cause = new Error('Connection dropped')
    const account = createAccount({ getTransaction: async () => { throw cause } })

    const promise = account.getTransfers()

    await expect(promise).rejects.toThrow(ProviderError)
    await expect(promise).rejects.toMatchObject({ cause })

    account.dispose()
  })

  test('should throw a provider error if a previous transaction cannot be fetched', async () => {
    const account = createAccount({
      getTransaction: async (txid) => {
        if (txid === fundingTx.getId()) return fundingTx.toHex()
        throw new Error('Connection dropped')
      }
    })

    await expect(account.getTransfers()).rejects.toThrow(ProviderError)

    account.dispose()
  })

  test('should rethrow provider errors from the client as they are', async () => {
    const error = new ProviderError('Timed out', { reason: ProviderErrorReason.REQUEST_TIMEOUT })
    const account = createAccount({ getTransaction: async () => { throw error } })

    await expect(account.getTransfers()).rejects.toBe(error)

    account.dispose()
  })

  test('should throw an assertion error, not a provider error, if the provider returns a different transaction', async () => {
    const otherTx = new Transaction()
    otherTx.addInput(Buffer.alloc(32, 2), 0)
    otherTx.addOutput(ownScript, 1_000n)

    const account = createAccount({ getTransaction: async () => otherTx.toHex() })

    const promise = account.getTransfers()

    await expect(promise).rejects.toThrow(AssertionError)
    await expect(promise).rejects.toThrow('Transaction id mismatch')

    account.dispose()
  })

  describe('with more history than the limit', () => {
    // Inputs spend the null outpoint, so getTransfers doesn't fetch any previous transactions
    const incomingTxs = Array.from({ length: 40 }, (_, index) => {
      const tx = new Transaction()
      tx.addInput(Buffer.alloc(32), index)
      tx.addOutput(ownScript, BigInt(1_000 + index))
      return tx
    })

    const createAccountFailingAt = (failingIndex) => createAccount({
      getHistory: async () => incomingTxs.map((tx, index) => ({ tx_hash: tx.getId(), height: index + 1 })),
      getTransaction: async (txid) => {
        const index = incomingTxs.findIndex((tx) => tx.getId() === txid)
        if (index === failingIndex) throw new Error('Connection dropped')
        return incomingTxs[index].toHex()
      }
    })

    test('should return the transfers if a transaction past the limit cannot be fetched', async () => {
      const account = createAccountFailingAt(39)

      const transfers = await account.getTransfers({ limit: 10 })

      expect(transfers.map(({ txid }) => txid)).toEqual(incomingTxs.slice(0, 10).map((tx) => tx.getId()))

      account.dispose()
    })

    test('should throw a provider error if a transaction within the limit cannot be fetched', async () => {
      const account = createAccountFailingAt(4)

      await expect(account.getTransfers({ limit: 10 })).rejects.toThrow(ProviderError)

      account.dispose()
    })
  })
})

