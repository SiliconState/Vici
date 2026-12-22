//! Server-side WebSocket handshake validation, streaming frame parser, and frame encoder.
//! Exact limits and close codes match `given/ws.mjs`.

use crate::b64::encode_std;
use crate::http::{HttpRequest, Method};
use crate::sha1::sha1_parts;

pub const FIRST_LIMIT: usize = 20_000;
pub const MOST_LIMIT: usize = 8_000_000;
pub const MAX_FRAGMENTS: usize = 4096;

pub const OP_CONT: u8 = 0x0;
pub const OP_TEXT: u8 = 0x1;
pub const OP_CLOSE: u8 = 0x8;
pub const OP_PING: u8 = 0x9;
pub const OP_PONG: u8 = 0xA;

const WS_GUID: &[u8] = b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

/// Validates `/^[A-Za-z0-9+/]{22}==$/` exactly as in `given/ws.mjs`.
pub fn valid_ws_key(key: &str) -> bool {
    let b = key.as_bytes();
    if b.len() != 24 || b[22] != b'=' || b[23] != b'=' {
        return false;
    }
    b[..22]
        .iter()
        .all(|&c| c.is_ascii_alphanumeric() || c == b'+' || c == b'/')
}

/// Validates an HTTP upgrade request and produces the 101 Switching Protocols response bytes.
pub fn accept_upgrade(req: &HttpRequest) -> Option<Vec<u8>> {
    if req.method != Method::Get {
        return None;
    }
    let upgrade = req.upgrade.as_deref()?;
    if !upgrade.eq_ignore_ascii_case("websocket") {
        return None;
    }
    let key = req.sec_websocket_key.as_deref()?;
    if !valid_ws_key(key) {
        return None;
    }
    let digest = sha1_parts(&[key.as_bytes(), WS_GUID]);
    let accept = encode_std(&digest);
    let resp = format!(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {accept}\r\n\r\n"
    );
    Some(resp.into_bytes())
}

/// Appends an unmasked server-to-client WebSocket frame header for `payload_len` bytes.
pub fn write_frame_header(out: &mut Vec<u8>, op: u8, payload_len: usize) {
    out.push(0x80 | (op & 0x0f));
    if payload_len < 126 {
        out.push(payload_len as u8);
    } else if payload_len < 65536 {
        out.push(126);
        out.push((payload_len >> 8) as u8);
        out.push((payload_len & 0xff) as u8);
    } else {
        out.push(127);
        out.extend_from_slice(&(payload_len as u64).to_be_bytes());
    }
}

/// Encodes an unmasked server-to-client WebSocket frame header into `out` and appends `payload`.
pub fn write_frame(out: &mut Vec<u8>, op: u8, payload: &[u8]) {
    out.reserve(10 + payload.len());
    write_frame_header(out, op, payload.len());
    out.extend_from_slice(payload);
}

/// Encodes a server-to-client WebSocket Close frame with a 16-bit status code.
pub fn encode_close_frame(code: u16) -> [u8; 4] {
    [0x80 | OP_CLOSE, 2, (code >> 8) as u8, (code & 0xff) as u8]
}

/// Encodes a server-to-client empty Ping frame.
pub fn encode_ping_frame() -> [u8; 2] {
    [0x80 | OP_PING, 0]
}

#[derive(Debug, PartialEq, Eq)]
pub enum WsEvent {
    Text(String),
    Ping(Vec<u8>),
    Pong,
    Close,
}

#[derive(Debug)]
pub struct WsDecoder {
    buf: Vec<u8>,
    pos: usize,
    msg: Vec<u8>,
    in_frag: bool,
    frag_count: usize,
    limit: usize,
}

impl WsDecoder {
    pub fn new(initial: &[u8]) -> Self {
        let mut buf = Vec::new();
        if !initial.is_empty() {
            buf.extend_from_slice(initial);
        }
        Self {
            buf,
            pos: 0,
            msg: Vec::new(),
            in_frag: false,
            frag_count: 0,
            limit: FIRST_LIMIT,
        }
    }

    pub fn trust(&mut self) {
        self.limit = MOST_LIMIT;
    }

    pub fn limit(&self) -> usize {
        self.limit
    }

    /// Appends incoming socket bytes to the decoder buffer.
    pub fn feed(&mut self, data: &[u8]) {
        if self.pos == self.buf.len() {
            self.buf.clear();
            self.pos = 0;
        } else if self.pos > 0 && self.buf.len().saturating_add(data.len()) > self.limit + 64 {
            self.buf.drain(..self.pos);
            self.pos = 0;
        }
        self.buf.extend_from_slice(data);
    }

    /// Shrinks internal buffers when idle so steady-state memory stays minimal.
    pub fn maybe_shrink(&mut self) {
        if self.pos == self.buf.len() {
            self.buf.clear();
            self.pos = 0;
            if self.buf.capacity() > 16_384 {
                self.buf = Vec::new();
            }
        } else if self.pos >= 8192 {
            self.buf.drain(..self.pos);
            self.pos = 0;
        }
        if !self.in_frag && self.msg.is_empty() && self.msg.capacity() > 16_384 {
            self.msg = Vec::new();
        }
    }

    /// Pulls the next complete WebSocket event, or `Ok(None)` if more bytes are needed,
    /// or `Err(close_code)` on protocol error / limit violation.
    pub fn next_event(&mut self) -> Result<Option<WsEvent>, u16> {
        loop {
            let avail = self.buf.len().saturating_sub(self.pos);
            if avail < 2 {
                self.maybe_shrink();
                return Ok(None);
            }
            let b0 = self.buf[self.pos];
            let b1 = self.buf[self.pos + 1];

            let fin = (b0 & 0x80) != 0;
            let rsv = b0 & 0x70;
            let op = b0 & 0x0f;
            let masked = (b1 & 0x80) != 0;
            let len7 = (b1 & 0x7f) as usize;

            if !masked || rsv != 0 {
                return Err(1002);
            }

            let (n, at) = if len7 < 126 {
                (len7, 2usize)
            } else if len7 == 126 {
                if avail < 4 {
                    return Ok(None);
                }
                let ext = u16::from_be_bytes([self.buf[self.pos + 2], self.buf[self.pos + 3]]);
                (ext as usize, 4usize)
            } else {
                if avail < 10 {
                    return Ok(None);
                }
                let big = u64::from_be_bytes([
                    self.buf[self.pos + 2],
                    self.buf[self.pos + 3],
                    self.buf[self.pos + 4],
                    self.buf[self.pos + 5],
                    self.buf[self.pos + 6],
                    self.buf[self.pos + 7],
                    self.buf[self.pos + 8],
                    self.buf[self.pos + 9],
                ]);
                if big > MOST_LIMIT as u64 {
                    return Err(1009);
                }
                (big as usize, 10usize)
            };

            // Control frames (op >= 8): RFC 6455 forbids fragmentation and payloads > 125 bytes.
            if op >= 8 {
                if op != OP_CLOSE && op != OP_PING && op != OP_PONG {
                    return Err(1003);
                }
                if !fin || n > 125 {
                    return Err(1002);
                }
            } else if self.msg.len().saturating_add(n) > self.limit {
                return Err(1009);
            }

            let Some(frame_len) = at.checked_add(4).and_then(|v| v.checked_add(n)) else {
                return Err(1009);
            };
            if avail < frame_len {
                return Ok(None);
            }

            let mask = [
                self.buf[self.pos + at],
                self.buf[self.pos + at + 1],
                self.buf[self.pos + at + 2],
                self.buf[self.pos + at + 3],
            ];
            let payload_start = self.pos + at + 4;
            let payload_end = payload_start + n;

            // Advance cursor before handling so state stays consistent.
            self.pos += frame_len;

            match op {
                OP_CLOSE => {
                    self.maybe_shrink();
                    return Ok(Some(WsEvent::Close));
                }
                OP_PING => {
                    let mut data = Vec::with_capacity(n);
                    for (i, &b) in self.buf[payload_start..payload_end].iter().enumerate() {
                        data.push(b ^ mask[i & 3]);
                    }
                    self.maybe_shrink();
                    return Ok(Some(WsEvent::Ping(data)));
                }
                OP_PONG => {
                    self.maybe_shrink();
                    return Ok(Some(WsEvent::Pong));
                }
                OP_CONT | OP_TEXT => {
                    if (op == OP_CONT) != self.in_frag {
                        return Err(1002);
                    }
                    self.msg.reserve(n);
                    for (i, &b) in self.buf[payload_start..payload_end].iter().enumerate() {
                        self.msg.push(b ^ mask[i & 3]);
                    }
                    self.frag_count += 1;
                    if fin {
                        let bytes = std::mem::take(&mut self.msg);
                        self.in_frag = false;
                        self.frag_count = 0;
                        self.maybe_shrink();
                        let text = String::from_utf8(bytes).map_err(|_| 1007u16)?;
                        return Ok(Some(WsEvent::Text(text)));
                    } else {
                        self.in_frag = true;
                        if self.frag_count > MAX_FRAGMENTS {
                            return Err(1009);
                        }
                    }
                }
                _ => return Err(1003),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mask_frame(fin: bool, op: u8, payload: &[u8], mask: [u8; 4]) -> Vec<u8> {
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

    #[test]
    fn test_text_and_fragmented_with_ping() {
        let mut dec = WsDecoder::new(&[]);
        let mut wire = Vec::new();
        wire.extend(mask_frame(false, OP_TEXT, b"hel", [1, 2, 3, 4]));
        wire.extend(mask_frame(true, OP_PING, b"yo", [5, 6, 7, 8]));
        wire.extend(mask_frame(true, OP_CONT, b"lo!", [9, 10, 11, 12]));
        // Feed 1 byte at a time
        let mut events = Vec::new();
        for &b in &wire {
            dec.feed(&[b]);
            while let Some(ev) = dec.next_event().unwrap() {
                events.push(ev);
            }
        }
        assert_eq!(
            events,
            vec![
                WsEvent::Ping(b"yo".to_vec()),
                WsEvent::Text("hello!".to_owned())
            ]
        );
    }

    #[test]
    fn test_broken_frames_match_net_test() {
        // Unmasked
        let mut d = WsDecoder::new(&[0x81, 5, 1, 2]);
        assert_eq!(d.next_event(), Err(1002));
        // Huge 64-bit length
        let mut d = WsDecoder::new(&[0x81, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
        assert_eq!(d.next_event(), Err(1009));
        // RSV bits
        let mut d = WsDecoder::new(&[0xf1, 0x80, 0, 0, 0, 0]);
        assert_eq!(d.next_event(), Err(1002));
        // Continuation without start
        let mut d = WsDecoder::new(&[0x80, 0x80, 0, 0, 0, 0]);
        assert_eq!(d.next_event(), Err(1002));
        // Binary opcode
        let mut d = WsDecoder::new(&[0x82, 0x81, 0, 0, 0, 0, 1]);
        assert_eq!(d.next_event(), Err(1003));
        // Over 4096 fragments
        let mut d = WsDecoder::new(&[]);
        d.feed(&mask_frame(false, OP_TEXT, b"", [0; 4]));
        assert_eq!(d.next_event(), Ok(None));
        for _ in 0..4095 {
            d.feed(&mask_frame(false, OP_CONT, b"", [0; 4]));
            assert_eq!(d.next_event(), Ok(None));
        }
        d.feed(&mask_frame(false, OP_CONT, b"", [0; 4]));
        assert_eq!(d.next_event(), Err(1009));
        // Over FIRST_LIMIT before trust
        let mut d = WsDecoder::new(&[]);
        d.feed(&mask_frame(true, OP_TEXT, &vec![b'a'; 20_001], [1; 4]));
        assert_eq!(d.next_event(), Err(1009));
    }
}
