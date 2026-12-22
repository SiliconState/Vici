//! Minimal RFC 5389 / RFC 8489 STUN Binding Request handler returning XOR-MAPPED-ADDRESS.

use std::net::{IpAddr, SocketAddr};

pub const MAGIC_COOKIE: [u8; 4] = [0x21, 0x12, 0xA4, 0x42];
const MAGIC_COOKIE_U16_HI: u16 = 0x2112;
const BINDING_REQUEST: [u8; 2] = [0x00, 0x01];
const BINDING_RESPONSE: [u8; 2] = [0x01, 0x01];
const ATTR_XOR_MAPPED_ADDRESS: [u8; 2] = [0x00, 0x20];

/// Parses an incoming UDP datagram as a STUN Binding Request.
/// Returns `Some((response_buf, response_len))` if it is a valid Binding Request,
/// or `None` to silently ignore anything else.
pub fn handle_binding_request(packet: &[u8], peer: SocketAddr) -> Option<([u8; 44], usize)> {
    if packet.len() < 20 {
        return None;
    }
    if packet[0] != BINDING_REQUEST[0] || packet[1] != BINDING_REQUEST[1] {
        return None;
    }
    if packet[4..8] != MAGIC_COOKIE {
        return None;
    }
    let msg_len = u16::from_be_bytes([packet[2], packet[3]]) as usize;
    if (msg_len & 3) != 0 {
        return None;
    }
    if packet.len() != 20usize.checked_add(msg_len)? {
        return None;
    }

    // Validate TLV attribute framing so malformed packets are ignored.
    let mut pos = 20usize;
    while pos < packet.len() {
        let attr_hdr = packet.get(pos..pos.checked_add(4)?)?;
        let attr_len = u16::from_be_bytes([attr_hdr[2], attr_hdr[3]]) as usize;
        let padded = (attr_len.checked_add(3)?) & !3;
        pos = pos.checked_add(4)?.checked_add(padded)?;
        if pos > packet.len() {
            return None;
        }
    }

    let mut out = [0u8; 44];
    out[0..2].copy_from_slice(&BINDING_RESPONSE);
    out[4..8].copy_from_slice(&MAGIC_COOKIE);
    out[8..20].copy_from_slice(&packet[8..20]);
    out[20..22].copy_from_slice(&ATTR_XOR_MAPPED_ADDRESS);

    let xport = (peer.port() ^ MAGIC_COOKIE_U16_HI).to_be_bytes();

    // Unwrap IPv4-mapped IPv6 addresses (from dual-stack sockets) to native IPv4.
    let normalized_ip = match peer.ip() {
        IpAddr::V4(v4) => IpAddr::V4(v4),
        IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
            Some(v4) => IpAddr::V4(v4),
            None => IpAddr::V6(v6),
        },
    };

    match normalized_ip {
        IpAddr::V4(v4) => {
            // Message length = 4 (attr header) + 8 (attr value) = 12
            out[2..4].copy_from_slice(&12u16.to_be_bytes());
            out[22..24].copy_from_slice(&8u16.to_be_bytes());
            out[24] = 0x00;
            out[25] = 0x01; // IPv4 family
            out[26..28].copy_from_slice(&xport);
            let octets = v4.octets();
            for i in 0..4 {
                out[28 + i] = octets[i] ^ MAGIC_COOKIE[i];
            }
            Some((out, 32))
        }
        IpAddr::V6(v6) => {
            // Message length = 4 (attr header) + 20 (attr value) = 24
            out[2..4].copy_from_slice(&24u16.to_be_bytes());
            out[22..24].copy_from_slice(&20u16.to_be_bytes());
            out[24] = 0x00;
            out[25] = 0x02; // IPv6 family
            out[26..28].copy_from_slice(&xport);
            let octets = v6.octets();
            for i in 0..4 {
                out[28 + i] = octets[i] ^ MAGIC_COOKIE[i];
            }
            for i in 0..12 {
                out[32 + i] = octets[4 + i] ^ packet[8 + i];
            }
            Some((out, 44))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::{Ipv4Addr, Ipv6Addr, SocketAddrV4, SocketAddrV6};

    #[test]
    fn test_ipv4_stun() {
        let mut req = [0u8; 20];
        req[0..2].copy_from_slice(&[0x00, 0x01]);
        req[4..8].copy_from_slice(&MAGIC_COOKIE);
        req[8..20].copy_from_slice(&[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
        let peer = SocketAddr::V4(SocketAddrV4::new(Ipv4Addr::new(192, 0, 2, 1), 32853));
        let (resp, len) = handle_binding_request(&req, peer).unwrap();
        assert_eq!(len, 32);
        assert_eq!(&resp[0..2], &[0x01, 0x01]);
        assert_eq!(&resp[2..4], &[0x00, 0x0c]);
        assert_eq!(&resp[4..8], &MAGIC_COOKIE);
        assert_eq!(&resp[8..20], &req[8..20]);
        assert_eq!(&resp[20..26], &[0x00, 0x20, 0x00, 0x08, 0x00, 0x01]);
        let port = u16::from_be_bytes([resp[26], resp[27]]) ^ 0x2112;
        assert_eq!(port, 32853);
        let ip = [
            resp[28] ^ 0x21,
            resp[29] ^ 0x12,
            resp[30] ^ 0xA4,
            resp[31] ^ 0x42,
        ];
        assert_eq!(ip, [192, 0, 2, 1]);
    }

    #[test]
    fn test_ipv4_mapped_ipv6_returns_ipv4() {
        let mut req = [0u8; 20];
        req[0..2].copy_from_slice(&[0x00, 0x01]);
        req[4..8].copy_from_slice(&MAGIC_COOKIE);
        let mapped = Ipv4Addr::new(127, 0, 0, 1).to_ipv6_mapped();
        let peer = SocketAddr::V6(SocketAddrV6::new(mapped, 12345, 0, 0));
        let (resp, len) = handle_binding_request(&req, peer).unwrap();
        assert_eq!(len, 32);
        assert_eq!(resp[25], 0x01);
    }

    #[test]
    fn test_ipv6_stun() {
        let mut req = [0u8; 20];
        req[0..2].copy_from_slice(&[0x00, 0x01]);
        req[4..8].copy_from_slice(&MAGIC_COOKIE);
        req[8..20].copy_from_slice(&[0xaa; 12]);
        let ip6: Ipv6Addr = "2001:db8::1".parse().unwrap();
        let peer = SocketAddr::V6(SocketAddrV6::new(ip6, 54321, 0, 0));
        let (resp, len) = handle_binding_request(&req, peer).unwrap();
        assert_eq!(len, 44);
        assert_eq!(resp[25], 0x02);
        let port = u16::from_be_bytes([resp[26], resp[27]]) ^ 0x2112;
        assert_eq!(port, 54321);
        let mut decoded = [0u8; 16];
        for i in 0..4 {
            decoded[i] = resp[28 + i] ^ MAGIC_COOKIE[i];
        }
        for i in 0..12 {
            decoded[4 + i] = resp[32 + i] ^ req[8 + i];
        }
        assert_eq!(Ipv6Addr::from(decoded), ip6);
    }

    #[test]
    fn test_ignores_garbage() {
        let peer = SocketAddr::V4(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 1000));
        assert!(handle_binding_request(&[], peer).is_none());
        assert!(handle_binding_request(&[0u8; 20], peer).is_none());
        let mut bad_attr = vec![0x00, 0x01, 0x00, 0x04, 0x21, 0x12, 0xA4, 0x42];
        bad_attr.extend_from_slice(&[0u8; 12]);
        bad_attr.extend_from_slice(&[0x80, 0x22, 0x00, 0x10]); // claims 16 bytes, has 0
        assert!(handle_binding_request(&bad_attr, peer).is_none());
    }
}
