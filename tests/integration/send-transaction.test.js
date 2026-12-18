import { afterAll, beforeAll, describe, expect, test } from '@jest/globals'

import * as bip39 from 'bip39'
import { TransactionError } from '@tetherto/wdk-wallet'
import { BIP32 } from '@bitcoinerlab/descriptors'

import { startNode } from '../helpers/index.js'

import WalletManagerBtc from '../../index.js'
import SeedSignerBtc from '../../src/signers/index.js'

const SEED_PHRASE = 'cook voyage document eight skate token alien guide drink uncle term abuse'

const CHANGE_DUST_LIMITS = {
  p2pkh: 546,
  p2wpkh: 297
}

const ADDRESS_TYPES = {
  p2pkh: 'legacy',
  p2wpkh: 'bech32'
}

const VALUE = 10_000
const FEE_RATE = 2

const toBtc = (sats) => (sats / 1e+8).toFixed(8)

describe.each(['p2pkh', 'p2wpkh'])('sending a transaction (%s)', (type) => {
  const PURPOSE = type === 'p2pkh' ? 44 : 84
  const LIMIT = CHANGE_DUST_LIMITS[type]

  let node
  let wallet
  let withChangeFee

  const getRecipient = () => node.bitcoin.call(`getnewaddress '' ${ADDRESS_TYPES[type]}`, { rawResult: true })

  beforeAll(async () => {
    // DELIBERATE: dustRelayFee must stay at Bitcoin Core's default (0.00003 BTC/kvB = 3 sat/vB).
    // A lower value lets dust outputs through and these tests would pass without testing anything.
    node = await startNode({ dustRelayFee: 0.00003 })

    const signer = new SeedSignerBtc(SEED_PHRASE, `m/${PURPOSE}'/1'`, { network: 'regtest', type })
    wallet = new WalletManagerBtc(signer, {
      client: { type: 'electrum', clientConfig: { host: node.config.host, port: node.config.electrumPort } },
      network: 'regtest'
    })

    const probeAccount = await wallet.getAccount(0)

    node.bitcoin.sendToAddress(await probeAccount.getAddress(), toBtc(100_000_000))
    await node.waiter.mine()

    const probeHex = await probeAccount.signTransaction({ to: getRecipient(), value: BigInt(VALUE), feeRate: FEE_RATE })

    expect(node.bitcoin.decodeRawTransaction(probeHex).vout).toHaveLength(2)

    withChangeFee = node.bitcoin.getRawTransactionFeeSats(probeHex)
  })

  afterAll(async () => {
    wallet?.dispose()
    await node?.stop()
  })

  test('should keep change that is exactly at the limit', async () => {
    const account = await wallet.getAccount(1)

    node.bitcoin.sendToAddress(await account.getAddress(), toBtc(VALUE + withChangeFee + LIMIT))
    await node.waiter.mine()

    const signedHex = await account.signTransaction({ to: getRecipient(), value: BigInt(VALUE), feeRate: FEE_RATE })
    const decoded = node.bitcoin.decodeRawTransaction(signedHex)

    expect(decoded.vout).toHaveLength(2)
    expect(decoded.vout.map(vout => Math.round(vout.value * 1e+8))).toContain(LIMIT)
    expect(node.bitcoin.getRawTransactionFeeSats(signedHex)).toBe(withChangeFee)
    expect(node.bitcoin.testMempoolAccept(signedHex).allowed).toBe(true)
  })

  test('should fold change that is one below the limit into the fee', async () => {
    const account = await wallet.getAccount(2)
    const utxoValue = VALUE + withChangeFee + LIMIT - 1

    node.bitcoin.sendToAddress(await account.getAddress(), toBtc(utxoValue))
    await node.waiter.mine()

    const signedHex = await account.signTransaction({ to: getRecipient(), value: BigInt(VALUE), feeRate: FEE_RATE })
    const decoded = node.bitcoin.decodeRawTransaction(signedHex)

    expect(decoded.vout).toHaveLength(1)
    expect(Math.round(decoded.vout[0].value * 1e+8)).toBe(VALUE)
    expect(node.bitcoin.getRawTransactionFeeSats(signedHex)).toBe(utxoValue - VALUE)
    expect(node.bitcoin.testMempoolAccept(signedHex).allowed).toBe(true)
  })

  test('should sweep all funds to a recipient with no change at the max spendable amount', async () => {
    const account = await wallet.getAccount(3)
    const recipient = getRecipient()

    node.bitcoin.sendToAddress(await account.getAddress(), toBtc(60_000))
    node.bitcoin.sendToAddress(await account.getAddress(), toBtc(40_000))
    await node.waiter.mine()

    const { amount, fee } = await account.getMaxSpendable({ to: recipient, feeRate: FEE_RATE })

    expect(Number(amount + fee)).toBe(100_000)

    const signedHex = await account.signTransaction({ to: recipient, value: amount, feeRate: FEE_RATE })
    const decoded = node.bitcoin.decodeRawTransaction(signedHex)

    expect(decoded.vin).toHaveLength(2)
    expect(decoded.vout).toHaveLength(1)
    expect(decoded.vout[0].scriptPubKey.address).toBe(recipient)
    expect(Math.round(decoded.vout[0].value * 1e+8)).toBe(Number(amount))
    expect(node.bitcoin.getRawTransactionFeeSats(signedHex)).toBe(Number(fee))
    expect(node.bitcoin.testMempoolAccept(signedHex).allowed).toBe(true)
  })

  test('should sweep all funds to its own address at the max spendable amount', async () => {
    const account = await wallet.getAccount(4)
    const ownAddress = await account.getAddress()

    node.bitcoin.sendToAddress(ownAddress, toBtc(60_000))
    node.bitcoin.sendToAddress(ownAddress, toBtc(40_000))
    await node.waiter.mine()

    const { amount, fee } = await account.getMaxSpendable({ feeRate: FEE_RATE })

    const signedHex = await account.signTransaction({ to: ownAddress, value: amount, feeRate: FEE_RATE })
    const decoded = node.bitcoin.decodeRawTransaction(signedHex)

    expect(decoded.vin).toHaveLength(2)
    expect(decoded.vout).toHaveLength(1)
    expect(decoded.vout[0].scriptPubKey.address).toBe(ownAddress)
    expect(node.bitcoin.getRawTransactionFeeSats(signedHex)).toBe(Number(fee))
    expect(node.bitcoin.testMempoolAccept(signedHex).allowed).toBe(true)
  })

  test('should hand the signer a PSBT that Core can decode, with key origins, and sign next', async () => {
    const account = await wallet.getAccount(5)
    const ownAddress = await account.getAddress()

    node.bitcoin.sendToAddress(ownAddress, toBtc(100_000))
    await node.waiter.mine()

    let handedToSigner
    const signPsbt = account._signer.signPsbt.bind(account._signer)
    account._signer.signPsbt = async (psbtBase64) => {
      handedToSigner = psbtBase64

      return signPsbt(psbtBase64)
    }

    const signedHex = await account.signTransaction({ to: getRecipient(), value: BigInt(VALUE), feeRate: FEE_RATE })

    const masterFingerprint = Buffer.from(BIP32.fromSeed(bip39.mnemonicToSeedSync(SEED_PHRASE)).fingerprint).toString('hex')
    const expectedOrigin = {
      pubkey: Buffer.from(account.keyPair.publicKey).toString('hex'),
      master_fingerprint: masterFingerprint,
      path: `m/${PURPOSE}'/1'/0'/0/5`
    }

    const decoded = node.bitcoin.call(`decodepsbt '${handedToSigner}'`)
    const withApostrophes = (derivs) => derivs.map(deriv => ({ ...deriv, path: deriv.path.replaceAll('h', "'") }))

    expect(decoded.tx.vin).toHaveLength(1)
    expect(decoded.inputs).toHaveLength(1)
    expect(decoded.inputs[0].sighash).toBe('ALL')
    expect(withApostrophes(decoded.inputs[0].bip32_derivs)).toEqual([expectedOrigin])
    expect(decoded.inputs[0].partial_signatures).toBeUndefined()

    if (type === 'p2wpkh') {
      expect(decoded.inputs[0].witness_utxo.amount).toBe(100_000 / 1e+8)
    } else {
      expect(decoded.inputs[0].non_witness_utxo).toBeDefined()
    }

    const changeIndex = decoded.tx.vout.findIndex(vout => vout.scriptPubKey.address === ownAddress)

    expect(changeIndex).toBeGreaterThanOrEqual(0)
    expect(withApostrophes(decoded.outputs[changeIndex].bip32_derivs)).toEqual([expectedOrigin])

    const analysis = node.bitcoin.call(`analyzepsbt '${handedToSigner}'`)

    expect(analysis.error).toBeUndefined()
    expect(analysis.next).toBe('signer')
    expect(analysis.inputs[0].has_utxo).toBe(true)
    expect(analysis.inputs[0].is_final).toBe(false)
    expect(analysis.inputs[0].next).toBe('signer')
    expect(analysis.inputs[0].missing.pubkeys).toBeUndefined()
    expect(Math.round(analysis.fee * 1e+8)).toBe(node.bitcoin.getRawTransactionFeeSats(signedHex))
  })

  test('should refuse a second send while the first is unconfirmed and no other output is spendable', async () => {
    const account = await wallet.getAccount(6)

    node.bitcoin.sendToAddress(await account.getAddress(), toBtc(100_000))
    await node.waiter.mine()

    const { hash } = await account.sendTransaction({ to: getRecipient(), value: BigInt(VALUE), feeRate: FEE_RATE })

    await account.waitForTransaction(hash, { target: 'pending', interval: 100, timeout: 10_000 })

    await expect(account.sendTransaction({ to: getRecipient(), value: BigInt(VALUE), feeRate: FEE_RATE }))
      .rejects.toThrow(TransactionError)

    expect(node.bitcoin.call('getrawmempool')).toEqual([hash])

    await node.waiter.mine()
  })

  test('should spend another output for a second send while the first is unconfirmed', async () => {
    const account = await wallet.getAccount(7)
    const ownAddress = await account.getAddress()

    node.bitcoin.sendToAddress(ownAddress, toBtc(60_000))
    node.bitcoin.sendToAddress(ownAddress, toBtc(40_000))
    await node.waiter.mine()

    const first = await account.sendTransaction({ to: getRecipient(), value: BigInt(VALUE), feeRate: FEE_RATE })

    await account.waitForTransaction(first.hash, { target: 'pending', interval: 100, timeout: 10_000 })

    const second = await account.sendTransaction({ to: getRecipient(), value: BigInt(VALUE), feeRate: FEE_RATE })

    const outpointsOf = (hash) => node.bitcoin.getRawTransaction(hash).vin.map(vin => `${vin.txid}:${vin.vout}`)

    const firstOutpoints = outpointsOf(first.hash)
    const secondOutpoints = outpointsOf(second.hash)

    expect(secondOutpoints.filter(outpoint => firstOutpoints.includes(outpoint))).toEqual([])
    expect(node.bitcoin.call('getrawmempool').sort()).toEqual([first.hash, second.hash].sort())

    await node.waiter.mine()
  })

  test('should send the max spendable amount of a wallet with many dust outputs and have Core accept it', async () => {
    const account = await wallet.getAccount(8)
    const ownAddress = await account.getAddress()

    const DUST_COUNT = 20
    const DUST_VALUE = type === 'p2pkh' ? 600 : 300
    const HIGH_FEE_RATE = 5

    node.bitcoin.sendToAddress(ownAddress, toBtc(100_000))
    for (let i = 0; i < DUST_COUNT; i++) {
      node.bitcoin.sendToAddress(ownAddress, toBtc(DUST_VALUE))
    }
    await node.waiter.mine()

    expect(await account.getBalance()).toBe(BigInt(100_000 + DUST_COUNT * DUST_VALUE))

    const recipient = getRecipient()
    const { amount, fee } = await account.getMaxSpendable({ to: recipient, feeRate: HIGH_FEE_RATE })

    expect(Number(amount + fee)).toBe(100_000)

    const signedHex = await account.signTransaction({ to: recipient, value: amount, feeRate: HIGH_FEE_RATE })
    const decoded = node.bitcoin.decodeRawTransaction(signedHex)

    expect(decoded.vin).toHaveLength(1)
    expect(decoded.vout).toHaveLength(1)
    expect(Math.round(decoded.vout[0].value * 1e+8)).toBe(Number(amount))
    expect(node.bitcoin.getRawTransactionFeeSats(signedHex)).toBe(Number(fee))
    expect(node.bitcoin.testMempoolAccept(signedHex).allowed).toBe(true)
  })
})
