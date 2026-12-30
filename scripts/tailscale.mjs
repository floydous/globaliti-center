import os from 'node:os'
import { execFileSync } from 'node:child_process'

export function isTailscaleIpv4(ip) {
  if (typeof ip !== 'string') return false
  const clean = ip.replace(/^::ffff:/i, '').trim()
  const parts = clean.split('.')
  if (parts.length !== 4) return false
  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : -1))
  if (nums.some((n) => n < 0 || n > 255)) return false
  // RFC 6598 CGNAT range used by Tailscale: 100.64.0.0/10
  return nums[0] === 100 && nums[1] >= 64 && nums[1] <= 127
}

export function isLoopbackAddress(addr) {
  if (typeof addr !== 'string') return false
  const clean = addr.toLowerCase().trim()
  return clean === '127.0.0.1' || clean === '::1' || clean === '::ffff:127.0.0.1'
}

export function isLoopbackRequest(req) {
  const remote = req?.socket?.remoteAddress || ''
  return isLoopbackAddress(remote)
}

export function detectTailscaleInfo() {
  const interfaces = os.networkInterfaces()
  const preferredIps = []
  const otherIps = []

  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!Array.isArray(addrs)) continue
    const lowerName = name.toLowerCase()
    for (const addr of addrs) {
      if (!addr || addr.internal) continue
      const isV4 = addr.family === 'IPv4' || addr.family === 4
      if (!isV4 || !isTailscaleIpv4(addr.address)) continue
      if (lowerName.includes('tailscale')) {
        if (!preferredIps.includes(addr.address)) preferredIps.push(addr.address)
      } else {
        if (!otherIps.includes(addr.address)) otherIps.push(addr.address)
      }
    }
  }

  let ips = [...preferredIps, ...otherIps]
  let installed = false
  let running = ips.length > 0
  let magicDns = ''

  try {
    const raw = execFileSync('tailscale', ['status', '--json'], {
      timeout: 1500,
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    installed = true
    const json = JSON.parse(raw)
    running = json?.BackendState === 'Running'
    const selfDns = json?.Self?.DNSName
    if (typeof selfDns === 'string' && selfDns.trim()) {
      magicDns = selfDns.trim().replace(/\.$/, '').toLowerCase()
    }
    const selfIps = Array.isArray(json?.Self?.TailscaleIPs) ? json.Self.TailscaleIPs : []
    const verifiedIps = []
    for (const ip of selfIps) {
      if (isTailscaleIpv4(ip) && !verifiedIps.includes(ip)) {
        verifiedIps.push(ip)
      }
    }
    if (running && verifiedIps.length > 0) {
      ips = verifiedIps
    } else if (!running) {
      ips = []
    }
  } catch {
    if (ips.length > 0) installed = true
  }

  return {
    installed,
    running,
    ip: ips[0] || '',
    ips,
    magicDns,
  }
}

export function isTailscaleHostname(hostname) {
  if (typeof hostname !== 'string') return false
  const clean = hostname.toLowerCase().trim()
  if (isTailscaleIpv4(clean)) return true
  if (clean.endsWith('.ts.net') && /^[a-z0-9.-]+\.ts\.net$/.test(clean)) return true
  return false
}
