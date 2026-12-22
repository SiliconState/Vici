//! Pure-Rust standard Base64 and Base64url (no padding) codecs.

const STD_TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const URL_TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/// Standard Base64 encoding with `=` padding (used for `Sec-WebSocket-Accept`).
pub fn encode_std(input: &[u8]) -> String {
    let out_len = input.len().div_ceil(3).saturating_mul(4);
    let mut out = Vec::with_capacity(out_len);
    let mut chunks = input.chunks_exact(3);
    for chunk in &mut chunks {
        let a = chunk[0];
        let b = chunk[1];
        let c = chunk[2];
        out.push(STD_TABLE[(a >> 2) as usize]);
        out.push(STD_TABLE[(((a & 0x03) << 4) | (b >> 4)) as usize]);
        out.push(STD_TABLE[(((b & 0x0f) << 2) | (c >> 6)) as usize]);
        out.push(STD_TABLE[(c & 0x3f) as usize]);
    }
    match chunks.remainder() {
        [a] => {
            out.push(STD_TABLE[(a >> 2) as usize]);
            out.push(STD_TABLE[((a & 0x03) << 4) as usize]);
            out.push(b'=');
            out.push(b'=');
        }
        [a, b] => {
            out.push(STD_TABLE[(a >> 2) as usize]);
            out.push(STD_TABLE[(((a & 0x03) << 4) | (b >> 4)) as usize]);
            out.push(STD_TABLE[((b & 0x0f) << 2) as usize]);
            out.push(b'=');
        }
        _ => {}
    }
    // Safety: all bytes come from ASCII STD_TABLE or '='.
    String::from_utf8(out).unwrap_or_default()
}

/// Base64url encoding without padding (matches JS `Buffer.toString('base64url')`).
pub fn encode_url(input: &[u8]) -> String {
    let mut out = Vec::with_capacity((input.len().saturating_mul(4)).div_ceil(3));
    let mut chunks = input.chunks_exact(3);
    for chunk in &mut chunks {
        let a = chunk[0];
        let b = chunk[1];
        let c = chunk[2];
        out.push(URL_TABLE[(a >> 2) as usize]);
        out.push(URL_TABLE[(((a & 0x03) << 4) | (b >> 4)) as usize]);
        out.push(URL_TABLE[(((b & 0x0f) << 2) | (c >> 6)) as usize]);
        out.push(URL_TABLE[(c & 0x3f) as usize]);
    }
    match chunks.remainder() {
        [a] => {
            out.push(URL_TABLE[(a >> 2) as usize]);
            out.push(URL_TABLE[((a & 0x03) << 4) as usize]);
        }
        [a, b] => {
            out.push(URL_TABLE[(a >> 2) as usize]);
            out.push(URL_TABLE[(((a & 0x03) << 4) | (b >> 4)) as usize]);
            out.push(URL_TABLE[((b & 0x0f) << 2) as usize]);
        }
        _ => {}
    }
    String::from_utf8(out).unwrap_or_default()
}

/// Encode a 9-byte mark directly into 12 ASCII base64url bytes with zero heap allocation.
#[inline]
pub fn encode_url_9(mark: &[u8; 9]) -> [u8; 12] {
    let mut out = [0u8; 12];
    for i in 0..3 {
        let a = mark[i * 3];
        let b = mark[i * 3 + 1];
        let c = mark[i * 3 + 2];
        out[i * 4] = URL_TABLE[(a >> 2) as usize];
        out[i * 4 + 1] = URL_TABLE[(((a & 0x03) << 4) | (b >> 4)) as usize];
        out[i * 4 + 2] = URL_TABLE[(((b & 0x0f) << 2) | (c >> 6)) as usize];
        out[i * 4 + 3] = URL_TABLE[(c & 0x3f) as usize];
    }
    out
}

#[inline]
fn url_val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'-' => Some(62),
        b'_' => Some(63),
        _ => None,
    }
}

/// Decode base64url (no padding) into an exact fixed-size array `[u8; N]`.
/// Returns `None` if input contains non-base64url characters or does not decode to `N` bytes.
pub fn decode_url_exact<const N: usize>(input: &str) -> Option<[u8; N]> {
    let bytes = input.as_bytes();
    let rem = bytes.len() % 4;
    if rem == 1 {
        return None;
    }
    let decoded_len = (bytes.len() / 4) * 3 + match rem {
        0 => 0,
        2 => 1,
        3 => 2,
        _ => return None,
    };
    if decoded_len != N {
        return None;
    }
    let mut out = [0u8; N];
    let mut o = 0usize;
    let mut chunks = bytes.chunks_exact(4);
    for chunk in &mut chunks {
        let v0 = url_val(chunk[0])?;
        let v1 = url_val(chunk[1])?;
        let v2 = url_val(chunk[2])?;
        let v3 = url_val(chunk[3])?;
        out[o] = (v0 << 2) | (v1 >> 4);
        out[o + 1] = (v1 << 4) | (v2 >> 2);
        out[o + 2] = (v2 << 6) | v3;
        o += 3;
    }
    match chunks.remainder() {
        [] => {}
        [c0, c1] => {
            let v0 = url_val(*c0)?;
            let v1 = url_val(*c1)?;
            out[o] = (v0 << 2) | (v1 >> 4);
        }
        [c0, c1, c2] => {
            let v0 = url_val(*c0)?;
            let v1 = url_val(*c1)?;
            let v2 = url_val(*c2)?;
            out[o] = (v0 << 2) | (v1 >> 4);
            out[o + 1] = (v1 << 4) | (v2 >> 2);
        }
        _ => return None,
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_std_encode() {
        assert_eq!(encode_std(b""), "");
        assert_eq!(encode_std(b"f"), "Zg==");
        assert_eq!(encode_std(b"fo"), "Zm8=");
        assert_eq!(encode_std(b"foo"), "Zm9v");
        assert_eq!(encode_std(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn test_url_roundtrip() {
        let key = [0xab_u8; 32];
        let enc = encode_url(&key);
        assert_eq!(enc.len(), 43);
        let dec = decode_url_exact::<32>(&enc).unwrap();
        assert_eq!(dec, key);

        let sig = [0x5c_u8; 64];
        let enc_s = encode_url(&sig);
        assert_eq!(enc_s.len(), 86);
        let dec_s = decode_url_exact::<64>(&enc_s).unwrap();
        assert_eq!(dec_s, sig);

        let mark = [0, 1, 2, 250, 251, 252, 253, 254, 255];
        let m12 = encode_url_9(&mark);
        assert_eq!(std::str::from_utf8(&m12).unwrap(), encode_url(&mark));
    }
}
