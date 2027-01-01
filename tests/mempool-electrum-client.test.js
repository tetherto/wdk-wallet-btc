import { beforeEach, describe, expect, jest, test } from '@jest/globals'

const tlsConnect = jest.fn()

jest.unstable_mockModule('node:tls', () => ({ connect: tlsConnect }))

const { ElectrumSsl, ElectrumTcp, ElectrumTls, WalletAccountReadOnlyBtc } = await import('../index.js')
const { ProviderError, ProviderErrorReason } = await import('@tetherto/wdk-wallet')

const HOST = 'electrum.example.com'
const PORT = 50_002

function createSocket (onError) {
  return {
    on: jest.fn((event, handler) => {
      if (event === 'error' && onError) process.nextTick(() => handler(onError))
    }),
    setEncoding: jest.fn(),
    setKeepAlive: jest.fn(),
    setNoDelay: jest.fn(),
    setTimeout: jest.fn()
  }
}

describe.each([
  ['TLS', ElectrumTls],
  ['SSL', ElectrumSsl]
])('%s Electrum transport', (protocol, Transport) => {
  beforeEach(() => {
    tlsConnect.mockReset()
    tlsConnect.mockReturnValue(createSocket())
  })

  test('requires certificate verification and sets the server name', () => {
    const client = new Transport({ host: HOST, port: PORT })

    client._client.conn.connect(PORT, HOST, jest.fn())

    expect(tlsConnect).toHaveBeenCalledWith({
      port: PORT,
      host: HOST,
      rejectUnauthorized: true,
      servername: HOST
    }, expect.any(Function))
  })

  test('keeps certificate verification after the socket is recreated', () => {
    const client = new Transport({ host: HOST, port: PORT })

    client._client.initSocket()
    client._client.conn.connect(PORT, HOST, jest.fn())

    expect(tlsConnect).toHaveBeenCalledWith(expect.objectContaining({
      rejectUnauthorized: true,
      servername: HOST
    }), expect.any(Function))
  })

  test('reports certificate rejection with the host name', async () => {
    const client = new Transport({ host: HOST, port: PORT, maxRetry: 0 })
    const error = Object.assign(new Error('self-signed certificate'), {
      code: 'DEPTH_ZERO_SELF_SIGNED_CERT'
    })
    tlsConnect.mockReturnValue(createSocket(error))

    await expect(client.connect()).rejects.toThrow(
      `TLS certificate rejected for ${HOST}: self-signed certificate`
    )
  })
})

test('does not replace the plaintext TCP transport', () => {
  const client = new ElectrumTcp({ host: HOST, port: PORT })

  expect(client._client.conn._tls).toBeUndefined()
})

describe('ElectrumTcp listUnspent and listSpendable', () => {
  let client

  const stubUnspent = (items) => {
    client._client.blockchainScripthash_listunspent = jest.fn().mockResolvedValue(items)
  }

  beforeEach(() => {
    client = new ElectrumTcp({ host: HOST, port: PORT, network: 'regtest' })
    stubUnspent(unspent)
  })

  const ADDRESS = 'bcrt1q8dqnpagwt9rtl7k38nuaa2ahf690avzkm74nhn'

  const unspent = [
    { tx_hash: 'a'.repeat(64), tx_pos: 0, value: 100_000, height: 105 },
    { tx_hash: 'b'.repeat(64), tx_pos: 1, value: 50_000, height: 0 },
    { tx_hash: 'c'.repeat(64), tx_pos: 2, value: 70_000, height: -1 }
  ]

  const CONFIRMED = { outpoint: { txid: 'a'.repeat(64), vout: 0 }, value: 100_000n, height: 105 }

  test('should return every UTXO from listUnspent and map its fields', async () => {
    const utxos = await client.listUnspent(ADDRESS)

    expect(utxos).toEqual([
      CONFIRMED,
      { outpoint: { txid: 'b'.repeat(64), vout: 1 }, value: 50_000n, height: 0 },
      { outpoint: { txid: 'c'.repeat(64), vout: 2 }, value: 70_000n, height: -1 }
    ])
  })

  test('should drop UTXOs without a block height from listUnspent when confirmed is set', async () => {
    const utxos = await client.listUnspent(ADDRESS, { confirmed: true })

    expect(utxos).toEqual([CONFIRMED])
  })

  test('should return only the confirmed UTXOs from listSpendable', async () => {
    const utxos = await client.listSpendable(ADDRESS)

    expect(utxos).toEqual([CONFIRMED])
  })

  test('should return an empty list from listSpendable when every UTXO is unconfirmed', async () => {
    stubUnspent(unspent.slice(1))

    expect(await client.listSpendable(ADDRESS)).toEqual([])
  })
})

describe('Electrum failures', () => {
  const ADDRESS = 'bcrt1q8dqnpagwt9rtl7k38nuaa2ahf690avzkm74nhn'

  const REQUESTS = [
    ['getBalance', 'blockchainScripthash_getBalance', ADDRESS],
    ['listUnspent', 'blockchainScripthash_listunspent', ADDRESS],
    ['getHistory', 'blockchainScripthash_getHistory', ADDRESS],
    ['getBlockHeight', 'blockchainHeaders_subscribe'],
    ['getTransaction', 'blockchainTransaction_get', 'a'.repeat(64)],
    ['estimateFee', 'blockchainEstimatefee', 1]
  ]

  let client

  beforeEach(() => {
    client = new ElectrumTcp({ host: HOST, port: PORT, network: 'regtest' })
  })

  test.each([
    ['TCP', ElectrumTcp],
    ['TLS', ElectrumTls],
    ['SSL', ElectrumSsl]
  ])('should throw a provider error from connect when the %s connection fails', async (protocol, Transport) => {
    const client = new Transport({ host: HOST, port: PORT, network: 'regtest' })
    const error = new Error('connect ECONNREFUSED')
    client._client.initElectrum = jest.fn().mockRejectedValue(error)

    const promise = client.connect()

    await expect(promise).rejects.toThrow(ProviderError)
    await expect(promise).rejects.toMatchObject({ message: error.message, reason: ProviderErrorReason.NETWORK_ERROR, cause: error })
  })

  test.each([
    ['TCP', ElectrumTcp],
    ['TLS', ElectrumTls],
    ['SSL', ElectrumSsl]
  ])('should open a new %s connection after a failed one', async (protocol, Transport) => {
    const client = new Transport({ host: HOST, port: PORT, network: 'regtest' })
    client._client.connectSocket = jest.fn().mockRejectedValue(new Error('connect ECONNREFUSED'))

    await expect(client.connect()).rejects.toThrow(ProviderError)
    await expect(client.connect()).rejects.toThrow(ProviderError)

    const [[first], [second]] = client._client.connectSocket.mock.calls
    expect(second).not.toBe(first)
  })

  test('should keep the connection when the server answers with an error', async () => {
    client._client.connectSocket = jest.fn().mockResolvedValue()
    client._client.server_version = jest.fn().mockRejectedValue({ code: 1, message: 'unsupported protocol version' })

    await expect(client.connect()).rejects.toThrow(ProviderError)
    await expect(client.connect()).rejects.toThrow(ProviderError)

    expect(client._client.connectSocket).toHaveBeenCalledTimes(1)
  })

  test.each(REQUESTS)('should throw a provider error from %s when the connection is lost', async (method, request, ...args) => {
    const error = new Error('close connect')
    client._client[request] = jest.fn().mockRejectedValue(error)

    const promise = client[method](...args)

    await expect(promise).rejects.toThrow(ProviderError)
    await expect(promise).rejects.toMatchObject({ message: error.message, reason: ProviderErrorReason.NETWORK_ERROR, cause: error })
  })

  test('should throw a provider error when the server rejects a request', async () => {
    const error = { code: 1, message: 'history too large' }
    client._client.blockchainScripthash_getHistory = jest.fn().mockRejectedValue(error)

    const promise = client.getHistory(ADDRESS)

    await expect(promise).rejects.toThrow(ProviderError)
    await expect(promise).rejects.toMatchObject({ message: error.message, reason: ProviderErrorReason.INTERNAL_SERVER_ERROR, cause: error })
  })

  test('should send a rejected transaction to one server only and keep its error', async () => {
    const error = { code: 1, message: 'min relay fee not met' }
    const standby = new ElectrumTcp({ host: HOST, port: PORT, network: 'regtest' })
    client._client.blockchainTransaction_broadcast = jest.fn().mockRejectedValue(error)
    standby._client.blockchainTransaction_broadcast = jest.fn().mockRejectedValue(error)
    const account = new WalletAccountReadOnlyBtc(ADDRESS, { network: 'regtest', client: [client, standby] })

    await expect(account._client.broadcast('deadbeef')).rejects.toBe(error)
    expect(client._client.blockchainTransaction_broadcast).toHaveBeenCalledTimes(1)
    expect(standby._client.blockchainTransaction_broadcast).not.toHaveBeenCalled()
  })

  test('should not wrap an error raised before the request is sent', async () => {
    const error = await client.getHistory('not an address').catch(err => err)

    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(ProviderError)
  })
})
