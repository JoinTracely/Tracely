/* Two questions about an IP address, answered without a dependency:
 *
 * - isPrivateAddress: may the server connect to it? citeMeta.js asks before
 *   it fetches a page somebody else named (the address a name resolves to,
 *   checked again at connect time), so a public name pointing at 127.0.0.1,
 *   a cloud metadata address or a NAT64 wrapper of one is refused.
 * - addressKey: what should a per-address rate limit key on? An IPv6 caller
 *   gets a whole /64 for nothing, so it is keyed by that prefix; an IPv4
 *   address (or one mapped into IPv6) is keyed as itself.
 *
 * Security review, 2026-12-20. Tests: test/ipaddr.test.js. */
import net from "node:net";

/** The eight 16-bit groups of an IPv6 address, or null when it is not one. */
export function expandIPv6(raw) {
  let s = String(raw ?? "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  const zone = s.indexOf("%");
  if (zone >= 0) s = s.slice(0, zone);
  if (!net.isIPv6(s)) return null;
  // A trailing dotted IPv4 part ("::ffff:1.2.3.4") is two more groups.
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (dotted) {
    const [a, b, c, d] = dotted[1].split(".").map(Number);
    s = s.slice(0, -dotted[1].length) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = s.split("::");
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length > 1 && halves[1] ? halves[1].split(":") : [];
  const fill = halves.length > 1 ? 8 - head.length - tail.length : 0;
  const groups = [...head, ...Array(Math.max(0, fill)).fill("0"), ...tail].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null;
}

const v4Of = (hi, lo) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

function privateV4(s) {
  const [a, b, c] = s.split(".").map(Number);
  return a === 0 // "this network"
    || a === 10
    || a === 127
    || (a === 100 && b >= 64 && b <= 127) // carrier-grade NAT
    || (a === 169 && b === 254) // link-local, cloud metadata
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 0 && (c === 0 || c === 2)) // IETF assignments, TEST-NET-1
    || (a === 192 && b === 88 && c === 99) // 6to4 relay
    || (a === 192 && b === 168)
    || (a === 198 && (b === 18 || b === 19)) // benchmarking
    || (a === 198 && b === 51 && c === 100) // TEST-NET-2
    || (a === 203 && b === 0 && c === 113) // TEST-NET-3
    || a >= 224; // multicast, reserved, broadcast
}

/** True for any address the server must not connect to on someone else's word. Not an address at all: true. */
export function isPrivateAddress(raw) {
  const s = String(raw ?? "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (net.isIPv4(s)) return privateV4(s);
  const g = expandIPv6(s);
  if (!g) return true;
  const zeros = (n) => g.slice(0, n).every((x) => x === 0);
  if (zeros(8)) return true; // ::
  if (zeros(7) && g[7] === 1) return true; // ::1
  if (zeros(5) && g[5] === 0xffff) return privateV4(v4Of(g[6], g[7])); // ::ffff:a.b.c.d
  if (zeros(6)) return true; // ::a.b.c.d, IPv4-compatible (deprecated): never a real web server
  if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) return privateV4(v4Of(g[6], g[7])); // NAT64 64:ff9b::/96
  if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 1) return true; // local-use NAT64 64:ff9b:1::/48
  if (g[0] === 0x2002) return privateV4(v4Of(g[1], g[2])); // 6to4 wraps an IPv4 address
  if (g[0] === 0x2001 && g[1] === 0) return true; // Teredo
  if (g[0] === 0x2001 && g[1] === 0xdb8) return true; // documentation
  if (g[0] === 0x100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true; // discard
  if ((g[0] & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
  if ((g[0] & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
  if ((g[0] & 0xffc0) === 0xfec0) return true; // site-local (deprecated)
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  return false;
}

/** The rate-limit key for an address: IPv4 as itself, IPv6 by its /64. "" for nothing. */
export function addressKey(raw) {
  const s = String(raw ?? "").trim().replace(/^\[|\]$/g, "");
  if (!s) return "";
  if (net.isIPv4(s)) return s;
  const g = expandIPv6(s);
  if (!g) return s;
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return v4Of(g[6], g[7]);
  return `${g.slice(0, 4).map((x) => x.toString(16)).join(":")}::/64`;
}
