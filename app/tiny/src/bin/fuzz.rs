#![forbid(unsafe_code)]

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::panic::catch_unwind;
use std::process::ExitCode;
use std::time::{Duration, Instant};

use holder::b64::{decode_url, encode_url};
use holder::door::{
    emptied_bytes, follows, next_lock, parse_change_parts, parse_open_part, Lock,
};
use holder::http::{account_in, trusted_page};
use holder::http::{parse_request, parse_safe_rel_path, ParseResult, MAX_HEADER_BYTES, MAX_TARGET_LEN};
use holder::protocol::parse_incoming;
use holder::stun::{handle_binding_request, MAGIC_COOKIE};
use holder::ws::{accept_upgrade, WsDecoder, WsEvent, FIRST_LIMIT, MOST_LIMIT};

struct Rng(u64);

impl Rng {
    fn new(seed: u64) -> Self {
        Self(if seed == 0 { 0x9e37_79b9_7f4a_7c15 } else { seed })
    }
    #[inline]
    fn next_u64(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.0 = x;
        x.wrapping_mul(0x2545_f491_4f6c_dd1d)
    }
    #[inline]
    fn usize(&mut self, max: usize) -> usize {
        if max == 0 {
            0
        } else {
            (self.next_u64() as usize) % max
        }
    }
    #[inline]
    fn u8(&mut self) -> u8 {
        (self.next_u64() >> 56) as u8
    }
    #[inline]
    fn bool(&mut self) -> bool {
        (self.next_u64() & 1) == 1
    }
    fn fill_bytes(&mut self, buf: &mut [u8]) {
        for b in buf.iter_mut() {
            *b = self.u8();
        }
    }
}

fn mutate(rng: &mut Rng, corpus: &[Vec<u8>], max_len: usize, magic_bytes: &[u8]) -> Vec<u8> {
    if rng.usize(5) == 0 || corpus.is_empty() {
        // Pure random input
        let len = match rng.usize(4) {
            0 => rng.usize(32),
            1 => rng.usize(256),
            2 => rng.usize(1024),
            _ => rng.usize(max_len.max(1)),
        };
        let mut out = vec![0u8; len];
        rng.fill_bytes(&mut out);
        return out;
    }

    let mut out = corpus[rng.usize(corpus.len())].clone();
    let ops = 1 + rng.usize(6);
    for _ in 0..ops {
        match rng.usize(10) {
            0 if !out.is_empty() => {
                // Flip 1 bit
                let idx = rng.usize(out.len());
                out[idx] ^= 1u8 << rng.usize(8);
            }
            1 if !out.is_empty() => {
                // Replace 1 byte
                let idx = rng.usize(out.len());
                out[idx] = if rng.bool() && !magic_bytes.is_empty() {
                    magic_bytes[rng.usize(magic_bytes.len())]
                } else {
                    rng.u8()
                };
            }
            2 if out.len() < max_len => {
                // Insert byte or magic byte
                let idx = rng.usize(out.len() + 1);
                let b = if rng.bool() && !magic_bytes.is_empty() {
                    magic_bytes[rng.usize(magic_bytes.len())]
                } else {
                    rng.u8()
                };
                out.insert(idx, b);
            }
            3 if !out.is_empty() => {
                // Delete slice
                let start = rng.usize(out.len());
                let del = (1 + rng.usize(16)).min(out.len() - start);
                out.drain(start..start + del);
            }
            4 if !out.is_empty() => {
                // Truncate
                let new_len = rng.usize(out.len());
                out.truncate(new_len);
            }
            5 if out.len() < max_len => {
                // Duplicate chunk / repeat
                let add = (1 + rng.usize(64)).min(max_len - out.len());
                let b = if !magic_bytes.is_empty() && rng.bool() {
                    magic_bytes[rng.usize(magic_bytes.len())]
                } else {
                    rng.u8()
                };
                out.extend(std::iter::repeat(b).take(add));
            }
            6 if corpus.len() > 1 => {
                // Splice with another seed
                let other = &corpus[rng.usize(corpus.len())];
                if !other.is_empty() {
                    let a = rng.usize(out.len() + 1);
                    let b = rng.usize(other.len());
                    out.truncate(a);
                    let take = other[b..].len().min(max_len.saturating_sub(out.len()));
                    out.extend_from_slice(&other[b..b + take]);
                }
            }
            7 if out.len() >= 2 => {
                // Overwrite u16 with interesting boundary
                const INTERESTING_U16: [u16; 10] =
                    [0, 1, 4, 20, 125, 126, 127, 128, 20_001, 65_535];
                let idx = rng.usize(out.len() - 1);
                let val = INTERESTING_U16[rng.usize(INTERESTING_U16.len())].to_be_bytes();
                out[idx] = val[0];
                out[idx + 1] = val[1];
            }
            8 if out.len() >= 8 => {
                // Overwrite u64 with interesting boundary
                const INTERESTING_U64: [u64; 8] = [
                    0,
                    126,
                    20_000,
                    20_001,
                    8_000_000,
                    8_000_001,
                    i64::MAX as u64,
                    u64::MAX,
                ];
                let idx = rng.usize(out.len() - 7);
                let val = INTERESTING_U64[rng.usize(INTERESTING_U64.len())].to_be_bytes();
                out[idx..idx + 8].copy_from_slice(&val);
            }
            _ => {
                // Random arithmetic delta
                if !out.is_empty() {
                    let idx = rng.usize(out.len());
                    let delta = (rng.usize(35) as u8).wrapping_add(1);
                    out[idx] = if rng.bool() {
                        out[idx].wrapping_add(delta)
                    } else {
                        out[idx].wrapping_sub(delta)
                    };
                }
            }
        }
    }
    out
}

fn mask_ws(fin: bool, op: u8, payload: &[u8], mask: [u8; 4]) -> Vec<u8> {
    let mut out = Vec::new();
    out.push((if fin { 0x80 } else { 0 }) | (op & 0x0f));
    let n = payload.len();
    if n < 126 {
        out.push(0x80 | n as u8);
    } else if n < 65536 {
        out.push(0x80 | 126);
        out.extend_from_slice(&(n as u16).to_be_bytes());
    } else {
        out.push(0x80 | 127);
        out.extend_from_slice(&(n as u64).to_be_bytes());
    }
    out.extend_from_slice(&mask);
    for (i, &b) in payload.iter().enumerate() {
        out.push(b ^ mask[i & 3]);
    }
    out
}

fn fuzz_ws(duration: Duration) -> Result<u64, String> {
    let mut rng = Rng::new(0x1111_2222_3333_4444);
    let mut corpus: Vec<Vec<u8>> = vec![
        mask_ws(true, 1, b"{\"put\":[\"abc\"]}", [1, 2, 3, 4]),
        mask_ws(true, 1, b"[]", [0, 0, 0, 0]),
        mask_ws(true, 1, &vec![b'a'; 200], [9, 8, 7, 6]),
        mask_ws(true, 9, b"ping", [5, 5, 5, 5]),
        mask_ws(true, 10, b"", [1, 1, 1, 1]),
        mask_ws(true, 8, &[0x03, 0xe8], [2, 2, 2, 2]),
        [
            mask_ws(false, 1, b"{\"say\":", [1, 2, 3, 4]),
            mask_ws(true, 9, b"hi", [3, 3, 3, 3]),
            mask_ws(true, 0, b"\"ok\",\"sid\":\"s\",\"n\":1}", [4, 3, 2, 1]),
        ]
        .concat(),
        vec![0x81, 0x05, 1, 2, 3, 4, 5],
        vec![0x81, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff],
        vec![0xf1, 0x80, 0, 0, 0, 0],
        vec![0x80, 0x80, 0, 0, 0, 0],
        vec![0x82, 0x81, 0, 0, 0, 0, 1],
        vec![0x09, 0x80, 0, 0, 0, 0], // fragmented ping
        vec![0x89, 0xfe, 0x00, 0x80, 0, 0, 0, 0], // 128-byte ping
        mask_ws(true, 1, &[0xff, 0xfe, 0x80], [0; 4]), // invalid UTF-8
    ];
    // Add many-fragment seed
    let mut many_frags = mask_ws(false, 1, b"{", [1, 2, 3, 4]);
    for _ in 0..30 {
        many_frags.extend_from_slice(&mask_ws(false, 0, b" ", [1, 2, 3, 4]));
    }
    many_frags.extend_from_slice(&mask_ws(true, 0, b"}", [1, 2, 3, 4]));
    corpus.push(many_frags);

    let magic = [0x00, 0x01, 0x02, 0x08, 0x09, 0x0a, 0x7e, 0x7f, 0x80, 0x81, 0xfe, 0xff];
    let start = Instant::now();
    let mut iters: u64 = 0;

    while start.elapsed() < duration {
        let input = mutate(&mut rng, &corpus, 4096, &magic);
        let trusted = rng.bool();
        let chunk_mode = rng.usize(3);
        let seed_step = rng.usize(17).max(1);

        let res = catch_unwind(|| {
            let mut dec = WsDecoder::new(&[]);
            if trusted {
                dec.trust();
            }
            let expected_limit = if trusted { MOST_LIMIT } else { FIRST_LIMIT };

            let mut offset = 0usize;
            while offset < input.len() {
                let end = match chunk_mode {
                    0 => input.len(),
                    1 => (offset + 1).min(input.len()),
                    _ => (offset + seed_step).min(input.len()),
                };
                dec.feed(&input[offset..end]);
                offset = end;

                let mut steps = 0usize;
                loop {
                    steps += 1;
                    assert!(steps <= input.len() + 64, "decoder infinite loop");
                    match dec.next_event() {
                        Ok(None) => break,
                        Ok(Some(WsEvent::Text(s))) => {
                            assert!(s.len() <= expected_limit);
                            // Also fuzz the JSON protocol parser on any decoded WS text!
                            let _ = parse_incoming(&s);
                        }
                        Ok(Some(WsEvent::Ping(d))) => {
                            assert!(d.len() <= 125);
                        }
                        Ok(Some(WsEvent::Pong)) => {}
                        Ok(Some(WsEvent::Close)) => return,
                        Err(code) => {
                            assert!(matches!(code, 1002 | 1003 | 1007 | 1009));
                            return;
                        }
                    }
                }
            }
        });

        if res.is_err() {
            return Err(format!("WS fuzzer panicked on input ({} bytes): {:02x?}", input.len(), &input[..input.len().min(128)]));
        }
        iters += 1;
    }

    Ok(iters)
}

fn fuzz_http(duration: Duration) -> Result<u64, String> {
    let mut rng = Rng::new(0x5555_6666_7777_8888);
    let corpus: Vec<Vec<u8>> = vec![
        b"GET /health HTTP/1.1\r\nHost: localhost\r\n\r\n".to_vec(),
        b"HEAD /frame.html?x=1 HTTP/1.1\r\nHost: a\r\n\r\n".to_vec(),
        b"GET / HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\nEXTRA".to_vec(),
        b"GET / HTTP/1.1\r\nX-Forwarded-For: 1.2.3.4\r\nForwarded: for=1.2.3.4\r\nCF-Connecting-IP: 5.6.7.8\r\n\r\n".to_vec(),
        b"GET /health HTTP/1.1\r\nOrigin: http://evil.example:4747\r\n\r\n".to_vec(),
        b"GET /health HTTP/1.1\r\nOrigin: http://192.168.1.7:4747\r\nTrue-Client-IP: 1.2.3.4\r\n\r\n".to_vec(),
        b"GET /../etc/passwd HTTP/1.1\r\nHost: x\r\n\r\n".to_vec(),
        b"GET /%2e%2e/%2f%5c%00 HTTP/1.1\r\nHost: x\r\n\r\n".to_vec(),
        b"GET /%c0%af/frame.html HTTP/1.0\r\n\r\n".to_vec(),
        b"POST / HTTP/1.1\r\nHost: x\r\n\r\n".to_vec(),
        b"GET /a/b/c.js?q=1#f HTTP/1.1\r\nA: b\r\nC: d\r\n\r\n".to_vec(),
        b"\0\0\0\0".to_vec(),
        b"GET / HTTP/1.1\nHost: x\n\n".to_vec(),
        b"GET / HTTP/1.1\r\n bad: header\r\n\r\n".to_vec(),
    ];
    let magic = b"\r\n\0 :/%\\.?#&A0129efEF-";

    let start = Instant::now();
    let mut iters: u64 = 0;

    while start.elapsed() < duration {
        let input = mutate(&mut rng, &corpus, MAX_HEADER_BYTES + 256, magic);

        let res = catch_unwind(|| {
            // Test full buffer and one random prefix split.
            if !input.is_empty() {
                let mid = input.len() / 2;
                let _ = parse_request(&input[..mid]);
            }
            match parse_request(&input) {
                ParseResult::Incomplete => {
                    assert!(input.len() <= MAX_HEADER_BYTES);
                }
                ParseResult::Invalid(code) => {
                    assert!(matches!(code, 400 | 431 | 505));
                }
                ParseResult::Complete(req, consumed) => {
                    assert!(consumed >= 4 && consumed <= input.len());
                    assert!(consumed <= MAX_HEADER_BYTES);
                    assert_eq!(&input[consumed - 4..consumed], b"\r\n\r\n");
                    assert!(!req.target.is_empty() && req.target.len() <= MAX_TARGET_LEN);

                    let _ = accept_upgrade(&req);
                    if let (true, Some(page)) = (trusted_page(req.origin.as_deref()), &req.origin) {
                        // Nothing hides behind a name that is trusted, and none of it could break a header.
                        let (_, host) = page.split_once("://").expect("an address");
                        assert!(!host.is_empty() && !host.contains(['/', '@', '?', '#', ' ', '\r', '\n']));
                    }
                    if let Ok(safe) = parse_safe_rel_path(&req.target) {
                        assert!(!safe.segments.is_empty() && safe.segments.len() <= 33);
                        for seg in &safe.segments {
                            assert!(!seg.is_empty() && seg != "." && seg != "..");
                            assert!(!seg.contains('/') && !seg.contains('\\') && !seg.contains('\0'));
                            assert!(seg.bytes().all(|b| b >= 0x20 && b != 0x7f));
                        }
                        assert_eq!(
                            safe.is_frame_html,
                            safe.segments.len() == 1 && safe.segments[0] == "frame.html"
                        );
                    }
                }
            }

            // Also directly fuzz `parse_safe_rel_path` on UTF-8 view of the raw fuzzed input!
            let path_lossy = String::from_utf8_lossy(&input[..input.len().min(512)]);
            if let Ok(safe) = parse_safe_rel_path(&path_lossy) {
                assert!(!safe.segments.is_empty() && safe.segments.len() <= 33);
                for seg in &safe.segments {
                    assert!(!seg.is_empty() && seg != "." && seg != "..");
                    assert!(!seg.contains('/') && !seg.contains('\\') && !seg.contains('\0'));
                    assert!(seg.bytes().all(|b| b >= 0x20 && b != 0x7f));
                }
            }
        });

        if res.is_err() {
            return Err(format!("HTTP fuzzer panicked on input ({} bytes): {:02x?}", input.len(), &input[..input.len().min(128)]));
        }
        iters += 1;
    }

    Ok(iters)
}

fn fuzz_stun(duration: Duration) -> Result<u64, String> {
    let mut rng = Rng::new(0x9999_aaaa_bbbb_cccc);
    let mut valid_empty = vec![0u8; 20];
    valid_empty[1] = 0x01;
    valid_empty[4..8].copy_from_slice(&MAGIC_COOKIE);
    valid_empty[8..20].copy_from_slice(&[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);

    let mut valid_with_attr = valid_empty.clone();
    valid_with_attr[3] = 8;
    valid_with_attr.extend_from_slice(&[0x80, 0x22, 0x00, 0x04, b't', b'e', b's', b't']);

    let mut valid_unaligned_attr = valid_empty.clone();
    valid_unaligned_attr[3] = 8;
    valid_unaligned_attr.extend_from_slice(&[0x80, 0x22, 0x00, 0x03, b'a', b'b', b'c', 0x00]);

    let mut bad_attr_len = valid_empty.clone();
    bad_attr_len[3] = 4;
    bad_attr_len.extend_from_slice(&[0x80, 0x22, 0xff, 0xff]);

    let corpus: Vec<Vec<u8>> = vec![
        valid_empty,
        valid_with_attr,
        valid_unaligned_attr,
        bad_attr_len,
        vec![],
        vec![0x00, 0x01, 0xff, 0xfc, 0x21, 0x12, 0xa4, 0x42],
    ];
    let magic = [0x00, 0x01, 0x04, 0x08, 0x12, 0x20, 0x21, 0x42, 0x80, 0xa4, 0xfc, 0xff];

    let start = Instant::now();
    let mut iters: u64 = 0;

    while start.elapsed() < duration {
        let input = mutate(&mut rng, &corpus, 2048, &magic);
        let port = rng.next_u64() as u16;
        let peer = match rng.usize(3) {
            0 => SocketAddr::new(
                IpAddr::V4(Ipv4Addr::from(rng.next_u64() as u32)),
                port,
            ),
            1 => {
                let hi = rng.next_u64();
                let lo = rng.next_u64();
                let ip = Ipv6Addr::from(((hi as u128) << 64) | (lo as u128));
                SocketAddr::new(IpAddr::V6(ip), port)
            }
            _ => {
                let v4 = Ipv4Addr::from(rng.next_u64() as u32);
                SocketAddr::new(IpAddr::V6(v4.to_ipv6_mapped()), port)
            }
        };

        let res = catch_unwind(|| {
            if let Some((resp, len)) = handle_binding_request(&input, peer) {
                // Verify input really was a valid Binding Request.
                assert!(input.len() >= 20);
                assert_eq!(&input[0..2], &[0x00, 0x01]);
                assert_eq!(&input[4..8], &MAGIC_COOKIE);
                let req_len = u16::from_be_bytes([input[2], input[3]]) as usize;
                assert_eq!(req_len % 4, 0);
                assert_eq!(input.len(), 20 + req_len);

                // Verify response structure & XOR-MAPPED-ADDRESS round-trip.
                assert_eq!(&resp[0..2], &[0x01, 0x01]);
                assert_eq!(&resp[4..8], &MAGIC_COOKIE);
                assert_eq!(&resp[8..20], &input[8..20]);
                assert_eq!(&resp[20..22], &[0x00, 0x20]);
                assert_eq!(resp[24], 0x00);
                let dec_port = u16::from_be_bytes([resp[26], resp[27]]) ^ 0x2112;
                assert_eq!(dec_port, peer.port());

                let expected_ip = match peer.ip() {
                    IpAddr::V4(v4) => IpAddr::V4(v4),
                    IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
                        Some(v4) => IpAddr::V4(v4),
                        None => IpAddr::V6(v6),
                    },
                };
                match expected_ip {
                    IpAddr::V4(v4) => {
                        assert_eq!(len, 32);
                        assert_eq!(resp[25], 0x01);
                        let dec_ip = [
                            resp[28] ^ MAGIC_COOKIE[0],
                            resp[29] ^ MAGIC_COOKIE[1],
                            resp[30] ^ MAGIC_COOKIE[2],
                            resp[31] ^ MAGIC_COOKIE[3],
                        ];
                        assert_eq!(dec_ip, v4.octets());
                    }
                    IpAddr::V6(v6) => {
                        assert_eq!(len, 44);
                        assert_eq!(resp[25], 0x02);
                        let mut dec_ip = [0u8; 16];
                        for i in 0..4 {
                            dec_ip[i] = resp[28 + i] ^ MAGIC_COOKIE[i];
                        }
                        for i in 0..12 {
                            dec_ip[4 + i] = resp[32 + i] ^ input[8 + i];
                        }
                        assert_eq!(dec_ip, v6.octets());
                    }
                }
            }
        });

        if res.is_err() {
            return Err(format!("STUN fuzzer panicked on input ({} bytes): {:02x?}", input.len(), &input[..input.len().min(128)]));
        }
        iters += 1;
    }

    Ok(iters)
}

/// What members and strangers send to be kept, and the cards that say which lock counts.
fn fuzz_door(duration: Duration) -> Result<u64, String> {
    let mut rng = Rng::new(0x9999_aaaa_bbbb_cccc);
    let (key, other) = ("A".repeat(43), "B".repeat(43));
    let sig = "C".repeat(86);
    let open = |json: String| encode_url(json.as_bytes());
    let card = format!(r#"{{"card":{{"r":1,"n":2,"door":"{other}","admins":["{key}"],"by":"{key}","sig":"{sig}"}}}}"#);
    let erase = format!(r#"{{"erase":{{"heads":["aaaaaaaaaaaaaaaa"],"by":"{key}","sig":"{sig}"}},"drop":{{"parts":["{other}"],"by":"{key}","sig":"{sig}"}}}}"#);
    let head = "h".repeat(44);
    let corpus: Vec<Vec<u8>> = vec![
        format!("kkkkkkkkkkkk.{head}.body").into_bytes(),
        format!("kkkkkkkkkkkk.{head}.").into_bytes(),
        format!("kkkkkkkkkkkk.{head}.body.{}", open(card.clone())).into_bytes(),
        format!("kkkkkkkkkkkk.{head}..{}", open(erase.clone())).into_bytes(),
        open(card).into_bytes(),
        open(erase).into_bytes(),
        b"e30".to_vec(),
        b"bnVsbA".to_vec(),
    ];
    let table = "  sl\n 0: 0100007F:C1A4 0100007F:128B 01 0:0 0:0 0 33 0 2 1\n 1: 00000000000000000000000001000000:C1A4 00000000000000000000000001000000:128B 01 0:0 0:0 0 0 0 2 1\n".as_bytes().to_vec();
    let start = Instant::now();
    let mut iters: u64 = 0;
    while start.elapsed() < duration {
        let input = mutate(&mut rng, &corpus, 4096, b"._-Aa0{}[]\":,\\");
        let lines = mutate(&mut rng, std::slice::from_ref(&table), 1024, b" :0F\n");
        let res = catch_unwind(|| {
            if let Some(p) = parse_change_parts(&input) {
                assert_eq!(p.kid.len(), 12);
                assert!(p.head.len() >= 40);
                let e = emptied_bytes(&input).expect("what is whole can be emptied");
                let q = parse_change_parts(&e).expect("and is whole after that");
                assert!(q.body.is_empty() && q.kid == p.kid && q.head == p.head && q.open == p.open);
                assert_eq!(emptied_bytes(&e).as_deref(), Some(&e[..]));
                let _ = parse_open_part(p.open);
            }
            if let Some(part) = parse_open_part(&input) {
                if let Some(c) = part.card {
                    let mut lock = Lock::first("A".repeat(43), "A".repeat(43));
                    if !follows(&lock, &c) {
                        assert!(next_lock("x", &lock, &c).is_none());
                    }
                    lock.n = u64::MAX;
                    let _ = follows(&lock, &c);
                }
            }
            if let Ok(s) = std::str::from_utf8(&input) {
                if let Some(bytes) = decode_url(s) {
                    assert_eq!(decode_url(&encode_url(&bytes)).as_deref(), Some(&bytes[..]));
                }
            }
            let text = String::from_utf8_lossy(&lines);
            for peer in ["127.0.0.1:49572", "[::1]:49572"] {
                let _ = account_in(&text, peer.parse().expect("an address"), 4747);
            }
        });
        if res.is_err() {
            return Err(format!("panic on {:?} / {:?}", String::from_utf8_lossy(&input), String::from_utf8_lossy(&lines)));
        }
        iters += 1;
    }
    Ok(iters)
}

fn main() -> ExitCode {
    let secs: u64 = std::env::args()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .unwrap_or(62);
    let dur = Duration::from_secs(secs);

    eprintln!("Fuzzing WS, HTTP, STUN, and change parsers in parallel for {secs}s each (overflow checks & debug assertions ON)...");

    let t_ws = std::thread::spawn(move || ("ws", fuzz_ws(dur)));
    let t_http = std::thread::spawn(move || ("http", fuzz_http(dur)));
    let t_stun = std::thread::spawn(move || ("stun", fuzz_stun(dur)));
    let t_door = std::thread::spawn(move || ("changes", fuzz_door(dur)));

    let mut failed = false;
    for handle in [t_ws, t_http, t_stun, t_door] {
        match handle.join() {
            Ok((name, Ok(iters))) => {
                println!("{name}: OK ({iters} iterations in {secs}s)");
            }
            Ok((name, Err(msg))) => {
                eprintln!("{name}: FAILED: {msg}");
                failed = true;
            }
            Err(_) => {
                eprintln!("fuzzer thread panicked");
                failed = true;
            }
        }
    }

    if failed {
        ExitCode::from(1)
    } else {
        ExitCode::SUCCESS
    }
}
