import { afterAll, beforeAll, describe, expect, test } from '@jest/globals'

import { ValueError } from '@tetherto/wdk-wallet'

import { startNode } from '../helpers/index.js'

import WalletManagerBtc from '../../index.js'
import SeedSignerBtc from '../../src/signers/index.js'

const SEED_PHRASE = 'cook voyage document eight skate token alien guide drink uncle term abuse'

const CORE_DUST_LIMITS = {
  p2pkh: 546,
  p2wpkh: 294
}

const ACCOUNT_DUST_LIMITS = {
  p2pkh: 546,
  p2wpkh: 297
}

const ADDRESS_TYPES = {
  p2pkh: 'legacy',
  p2wpkh: 'bech32'
}

describe.each(['p2pkh', 'p2wpkh'])('recipient dust limit (%s)', (type) => {
  const PURPOSE = type === 'p2pkh' ? 44 : 84
  const CORE_LIMIT = CORE_DUST_LIMITS[type]
  const ACCOUNT_LIMIT = ACCOUNT_DUST_LIMITS[type]

  let node
  let wallet
  let account

  beforeAll(async () => {
    // DELIBERATE: dustRelayFee must stay at Bitcoin Core's default (0.00003 BTC/kvB = 3 sat/vB).
    // A lower value lets dust outputs through and these tests would pass without testing anything.
    node = await startNode({ dustRelayFee: 0.00003 })

    const signer = new SeedSignerBtc(SEED_PHRASE, `m/${PURPOSE}'/1'`, { network: 'regtest', type })
    wallet = new WalletManagerBtc(signer, {
      client: { type: 'electrum', clientConfig: { host: node.config.host, port: node.config.electrumPort } },
      network: 'regtest'
    })
    account = await wallet.getAccount(0)

    node.bitcoin.sendToAddress(await account.getAddress(), 1)
    await node.waiter.mine()
  })

  afterAll(async () => {
    wallet?.dispose()
    await node?.stop()
  })

  const getRecipient = () => node.bitcoin.call(`getnewaddress '' ${ADDRESS_TYPES[type]}`, { rawResult: true })

  const buildRawTransaction = (recipient, sats) => {
    const { bitcoin } = node
    const utxo = bitcoin.call('listunspent 100')[0]
    const inputs = JSON.stringify([{ txid: utxo.txid, vout: utxo.vout }])
    const outputs = JSON.stringify([
      { [recipient]: sats / 1e+8 },
      { [bitcoin.getNewAddress()]: Number((utxo.amount - 0.001).toFixed(8)) }
    ])
    const raw = bitcoin.call(`createrawtransaction '${inputs}' '${outputs}'`, { rawResult: true })
    return bitcoin.call(`signrawtransactionwithwallet ${raw}`).hex
  }

  // Guards the environment, not the account: proves the node enforces Core's real dust limits,
  // so the account tests below can't pass against a node that lets dust through.
  test('Core accepts an output at the limit and rejects one below it', () => {
    const recipient = getRecipient()

    const atLimit = node.bitcoin.testMempoolAccept(buildRawTransaction(recipient, CORE_LIMIT))
    expect(atLimit.allowed).toBe(true)

    const belowLimit = node.bitcoin.testMempoolAccept(buildRawTransaction(recipient, CORE_LIMIT - 1))
    expect(belowLimit.allowed).toBe(false)
    expect(belowLimit['reject-reason']).toBe('dust')
  })

  test('should sign a transaction at the account limit that Core accepts', async () => {
    const signedHex = await account.signTransaction({ to: getRecipient(), value: BigInt(ACCOUNT_LIMIT), feeRate: 2 })

    expect(node.bitcoin.testMempoolAccept(signedHex).allowed).toBe(true)
  })

  test('should refuse to sign a transaction one below the account limit', async () => {
    await expect(account.signTransaction({ to: getRecipient(), value: BigInt(ACCOUNT_LIMIT - 1), feeRate: 2 }))
      .rejects.toThrow(ValueError)
  })
})
