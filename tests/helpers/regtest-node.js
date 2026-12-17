import { execSync, spawn } from 'child_process'
import { platform } from 'os'

import BitcoinCli from './bitcoin-cli.js'
import Waiter from './waiter.js'

const isWindows = platform() === 'win32'

const HOST = '127.0.0.1'

let nextOffset = 1

export default async function startNode (options = {}) {
  const offset = nextOffset++

  const {
    host = HOST,
    port = 18_443 + 100 * offset,
    p2pPort = port + 1,
    electrumPort = port + 3,
    zmqPort = port + 4,
    monitoringPort = port + 5,
    dataDir = `./.bitcoin-${port}`,
    wallet = 'testwallet',
    withElectrs = true,
    dustRelayFee,
    extraArgs = []
  } = options

  const bitcoin = new BitcoinCli({
    host,
    port,
    zmqPort,
    dataDir,
    dustRelayFee,
    extraArgs: [`-port=${p2pPort}`, ...extraArgs]
  })

  const waiter = new Waiter(bitcoin, { host, electrumPort, zmqPort })

  const actualDataDir = bitcoin._config.dataDir
  const prefix = isWindows ? 'wsl ' : ''

  execSync(`${prefix}rm -rf ${actualDataDir}`, { stdio: 'ignore' })
  execSync(`${prefix}mkdir -p ${actualDataDir}`, { stdio: 'ignore' })

  let electrs = null

  const stop = async () => {
    electrs?.kill('SIGTERM')

    if (electrs && isWindows) {
      execSync(`wsl pkill -f "electrum-rpc-addr ${host}:${electrumPort}"`, { stdio: 'ignore' })
    }

    try {
      bitcoin.stop()
      await waiter.waitUntilBitcoinCoreIsStopped()
    } catch {}

    waiter.close()

    execSync(`${prefix}rm -rf ${actualDataDir}`, { stdio: 'ignore' })
  }

  try {
    bitcoin.start()
    await waiter.waitUntilBitcoinCoreIsStarted()

    if (withElectrs) {
      const args = [
        '--network', 'regtest',
        '--daemon-dir', actualDataDir,
        '--db-dir', `${actualDataDir}/db`,
        '--daemon-rpc-addr', `${host}:${port}`,
        '--daemon-p2p-addr', `${host}:${p2pPort}`,
        '--electrum-rpc-addr', `${host}:${electrumPort}`,
        '--monitoring-addr', `${host}:${monitoringPort}`
      ]

      electrs = isWindows
        ? spawn('wsl', ['electrs', ...args], { stdio: 'ignore' })
        : spawn('electrs', args, { stdio: 'ignore' })

      await waiter.waitUntilPortIsOpen(host, electrumPort)
    }

    bitcoin.createWallet(wallet)
    bitcoin.setWallet(wallet)

    if (withElectrs) {
      await waiter.mine(101)
    } else {
      bitcoin.generateToAddress(101, bitcoin.getNewAddress())
    }
  } catch (error) {
    await stop()

    throw error
  }

  return { bitcoin, waiter, stop, config: { host, port, electrumPort, zmqPort } }
}
