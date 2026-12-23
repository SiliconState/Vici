//! Strict HTTP/1.x request parser, access-control IP check, and safe static file resolver.

use std::net::IpAddr;
use std::path::{Path, PathBuf};

pub const MAX_HEADER_BYTES: usize = 16_384;
pub const MAX_HEADERS: usize = 64;
pub const MAX_TARGET_LEN: usize = 4096;

/// How the page that runs a piece is sealed. These are FRAME_HEADERS in ../src/extension/sealed.mjs; test/tiny.mjs checks that they agree.
pub const FRAME_HTML_HEADERS: &str = concat!(
    "content-security-policy: sandbox allow-scripts allow-forms; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: data:; style-src 'unsafe-inline' blob: data:; img-src blob: data:; font-src blob: data:; media-src blob: data:; worker-src blob: data:; connect-src blob: data:; form-action 'none'; base-uri 'none'\r\n",
    "connection-allowlist: ()\r\n",
    "document-isolation-policy: isolate-and-credentialless\r\n"
);

/// How the canvas itself is answered: only its own scripts, and never inside another page. The same as HOST_CSP in ../src/home/home.mjs.
pub const PAGE_HEADERS: &str = "content-security-policy: default-src 'self'; script-src 'self' 'sha256-aaGEZs21QhtCxQkuoqiHEuHZ/ary1yMFX407NJLdPDc=' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src * data: blob:; frame-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'\r\n";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Method {
    Get,
    Head,
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HttpRequest {
    pub method: Method,
    pub target: String,
    pub upgrade: Option<String>,
    pub sec_websocket_key: Option<String>,
    pub forwarded: bool,
}

#[derive(Debug, PartialEq, Eq)]
pub enum ParseResult {
    Incomplete,
    Complete(HttpRequest, usize),
    Invalid(u16),
}

/// Checks if a byte is a valid RFC 9110 header-name token character (`tchar`).
#[inline]
fn is_tchar(b: u8) -> bool {
    matches!(
        b,
        b'!' | b'#'
            | b'$'
            | b'%'
            | b'&'
            | b'\''
            | b'*'
            | b'+'
            | b'-'
            | b'.'
            | b'^'
            | b'_'
            | b'`'
            | b'|'
            | b'~'
            | b'0'..=b'9'
            | b'A'..=b'Z'
            | b'a'..=b'z'
    )
}

/// Checks if a byte is valid inside an HTTP header field value (RFC 9110 field-vchar / SP / HTAB / obs-text).
#[inline]
fn is_field_value_byte(b: u8) -> bool {
    b == b'\t' || (0x20..=0x7e).contains(&b) || b >= 0x80
}

/// Incrementally parses an HTTP/1.x request header block from `buf`.
pub fn parse_request(buf: &[u8]) -> ParseResult {
    // Reject NUL bytes anywhere in incoming HTTP header bytes right away.
    if buf.contains(&0) {
        return ParseResult::Invalid(400);
    }

    // Fail fast on clearly non-HTTP leading bytes (e.g. TLS ClientHello or random garbage).
    if let Some(&first) = buf.first() {
        if !first.is_ascii_uppercase() {
            return ParseResult::Invalid(400);
        }
    }

    // Locate `\r\n\r\n`.
    let mut header_end = None;
    if buf.len() >= 4 {
        for i in 0..=(buf.len() - 4) {
            if &buf[i..i + 4] == b"\r\n\r\n" {
                header_end = Some(i);
                break;
            }
        }
    }

    let Some(end) = header_end else {
        if buf.len() > MAX_HEADER_BYTES {
            return ParseResult::Invalid(431);
        }
        return ParseResult::Incomplete;
    };

    if end + 4 > MAX_HEADER_BYTES {
        return ParseResult::Invalid(431);
    }

    let head = &buf[..end];
    let mut lines = split_crlf(head);
    let Some(req_line_res) = lines.next() else {
        return ParseResult::Invalid(400);
    };
    let Ok(req_line) = req_line_res else {
        return ParseResult::Invalid(400);
    };

    // Request line: METHOD SP TARGET SP VERSION (no extra spaces, printable ASCII only).
    let mut parts = req_line.split(|&b| b == b' ');
    let (Some(method_b), Some(target_b), Some(version_b), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return ParseResult::Invalid(400);
    };

    if method_b.is_empty()
        || method_b.len() > 16
        || !method_b.iter().all(|b| b.is_ascii_uppercase())
    {
        return ParseResult::Invalid(400);
    }

    if target_b.is_empty()
        || target_b.len() > MAX_TARGET_LEN
        || !target_b.iter().all(|&b| (0x21..=0x7e).contains(&b))
    {
        return ParseResult::Invalid(400);
    }

    if version_b != b"HTTP/1.1" && version_b != b"HTTP/1.0" {
        if version_b.starts_with(b"HTTP/") {
            return ParseResult::Invalid(505);
        }
        return ParseResult::Invalid(400);
    }

    let method = match method_b {
        b"GET" => Method::Get,
        b"HEAD" => Method::Head,
        _ => Method::Other,
    };

    let Ok(target_str) = std::str::from_utf8(target_b) else {
        return ParseResult::Invalid(400);
    };

    let mut upgrade: Option<String> = None;
    let mut sec_websocket_key: Option<String> = None;
    let mut forwarded = false;
    let mut count = 0usize;

    for line_res in lines {
        let Ok(line) = line_res else {
            return ParseResult::Invalid(400);
        };
        if line.is_empty() {
            return ParseResult::Invalid(400);
        }
        count += 1;
        if count > MAX_HEADERS {
            return ParseResult::Invalid(431);
        }
        // Reject obs-fold (leading whitespace) and require ':'
        let Some(colon) = line.iter().position(|&b| b == b':') else {
            return ParseResult::Invalid(400);
        };
        let name = &line[..colon];
        if name.is_empty() || !name.iter().all(|&b| is_tchar(b)) {
            return ParseResult::Invalid(400);
        }
        let mut val = &line[colon + 1..];
        while let Some(&b) = val.first() {
            if b == b' ' || b == b'\t' {
                val = &val[1..];
            } else {
                break;
            }
        }
        while let Some(&b) = val.last() {
            if b == b' ' || b == b'\t' {
                val = &val[..val.len() - 1];
            } else {
                break;
            }
        }
        if !val.iter().all(|&b| is_field_value_byte(b)) {
            return ParseResult::Invalid(400);
        }

        if name.eq_ignore_ascii_case(b"upgrade") {
            if let Ok(s) = std::str::from_utf8(val) {
                if upgrade.is_none() {
                    upgrade = Some(s.to_owned());
                } else {
                    return ParseResult::Invalid(400);
                }
            } else {
                return ParseResult::Invalid(400);
            }
        } else if name.eq_ignore_ascii_case(b"sec-websocket-key") {
            if let Ok(s) = std::str::from_utf8(val) {
                if sec_websocket_key.is_none() {
                    sec_websocket_key = Some(s.to_owned());
                } else {
                    return ParseResult::Invalid(400);
                }
            } else {
                return ParseResult::Invalid(400);
            }
        } else if name.eq_ignore_ascii_case(b"x-forwarded-for")
            || name.eq_ignore_ascii_case(b"forwarded")
            || name.eq_ignore_ascii_case(b"cf-connecting-ip")
        {
            forwarded = true;
        }
    }

    ParseResult::Complete(
        HttpRequest {
            method,
            target: target_str.to_owned(),
            upgrade,
            sec_websocket_key,
            forwarded,
        },
        end + 4,
    )
}

/// Splits `data` strictly on `\r\n`, returning `Err(())` if any line contains a bare `\r` or `\n`.
struct CrlfSplit<'a> {
    rest: Option<&'a [u8]>,
}

fn split_crlf(data: &[u8]) -> CrlfSplit<'_> {
    CrlfSplit { rest: Some(data) }
}

impl<'a> Iterator for CrlfSplit<'a> {
    type Item = Result<&'a [u8], ()>;

    fn next(&mut self) -> Option<Self::Item> {
        let slice = self.rest?;
        let mut i = 0usize;
        while i < slice.len() {
            match slice[i] {
                b'\r' => {
                    if i + 1 < slice.len() && slice[i + 1] == b'\n' {
                        let line = &slice[..i];
                        self.rest = Some(&slice[i + 2..]);
                        return Some(Ok(line));
                    } else {
                        self.rest = None;
                        return Some(Err(()));
                    }
                }
                b'\n' => {
                    self.rest = None;
                    return Some(Err(()));
                }
                _ => i += 1,
            }
        }
        self.rest = None;
        Some(Ok(slice))
    }
}

/// Checks if an HTTP request looks like a WebSocket upgrade attempt.
pub fn is_ws_upgrade_attempt(req: &HttpRequest) -> bool {
    req.upgrade.is_some() || req.sec_websocket_key.is_some()
}

/// Extracts the path portion (before `?` or `#`) of an HTTP target.
pub fn target_path(target: &str) -> &str {
    let s = target.split('?').next().unwrap_or(target);
    s.split('#').next().unwrap_or(s)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SafeRelPath {
    pub segments: Vec<String>,
    pub is_frame_html: bool,
}

#[inline]
fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

/// Parses and validates an HTTP request target into safe relative path segments.
/// Defends against `../`, encoded slashes (`%2f`), backslashes (`\` / `%5c`),
/// NUL bytes (`%00`), invalid/overlong UTF-8, and control characters.
pub fn parse_safe_rel_path(target: &str) -> Result<SafeRelPath, u16> {
    let raw = target_path(target);
    if !raw.starts_with('/') || raw.len() > 2048 {
        return Err(400);
    }

    let bytes = &raw.as_bytes()[1..]; // after leading '/'
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut i = 0usize;
    while i < bytes.len() {
        let b = bytes[i];
        match b {
            b'%' => {
                if i + 2 >= bytes.len() {
                    return Err(400);
                }
                let hi = hex_val(bytes[i + 1]).ok_or(400u16)?;
                let lo = hex_val(bytes[i + 2]).ok_or(400u16)?;
                let ch = (hi << 4) | lo;
                // Reject percent-encoded NUL, slash, backslash, or ASCII control bytes.
                if ch == 0 || ch == b'/' || ch == b'\\' || ch < 0x20 || ch == 0x7f {
                    return Err(400);
                }
                decoded.push(ch);
                i += 3;
            }
            0 | b'\\' => return Err(400),
            b if b < 0x20 || b == 0x7f => return Err(400),
            _ => {
                decoded.push(b);
                i += 1;
            }
        }
    }

    let s = std::str::from_utf8(&decoded).map_err(|_| 400u16)?;

    if s.is_empty() {
        return Ok(SafeRelPath {
            segments: vec!["index.html".to_owned()],
            is_frame_html: false,
        });
    }

    let trailing_slash = s.ends_with('/');
    let trimmed = if trailing_slash {
        &s[..s.len() - 1]
    } else {
        s
    };

    let mut segments = Vec::new();
    for seg in trimmed.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." || seg.contains('\\') {
            return Err(400);
        }
        if segments.len() >= 32 {
            return Err(400);
        }
        segments.push(seg.to_owned());
    }

    if trailing_slash {
        segments.push("index.html".to_owned());
    }

    let is_frame_html = segments.len() == 1 && segments[0] == "frame.html";
    Ok(SafeRelPath {
        segments,
        is_frame_html,
    })
}

/// Resolves a validated relative path inside canonical `web_root`.
/// Returns `Ok((canonical_file_path, is_frame_html))` or HTTP status error (`400`/`404`).
pub fn resolve_web_file(web_root: &Path, target: &str) -> Result<(PathBuf, bool), u16> {
    let safe = parse_safe_rel_path(target)?;
    let mut candidate = web_root.to_path_buf();
    for seg in &safe.segments {
        candidate.push(seg);
    }
    let canonical = std::fs::canonicalize(&candidate).map_err(|_| 404u16)?;
    if !canonical.starts_with(web_root) {
        return Err(403);
    }
    let meta = std::fs::metadata(&canonical).map_err(|_| 404u16)?;
    if !meta.is_file() {
        return Err(404);
    }
    let frame_target = web_root.join("frame.html");
    let is_frame = safe.is_frame_html || canonical == frame_target;
    Ok((canonical, is_frame))
}

/// Maps file extension (case-insensitive) to MIME Content-Type.
pub fn content_type_for(path: &Path) -> &'static str {
    let ext = match path.extension().and_then(|e| e.to_str()) {
        Some(e) => e,
        None => return "application/octet-stream",
    };
    if ext.eq_ignore_ascii_case("html") || ext.eq_ignore_ascii_case("htm") {
        "text/html; charset=utf-8"
    } else if ext.eq_ignore_ascii_case("js")
        || ext.eq_ignore_ascii_case("mjs")
        || ext.eq_ignore_ascii_case("cjs")
    {
        "text/javascript; charset=utf-8"
    } else if ext.eq_ignore_ascii_case("css") {
        "text/css; charset=utf-8"
    } else if ext.eq_ignore_ascii_case("json") || ext.eq_ignore_ascii_case("map") {
        "application/json; charset=utf-8"
    } else if ext.eq_ignore_ascii_case("svg") {
        "image/svg+xml"
    } else if ext.eq_ignore_ascii_case("png") {
        "image/png"
    } else if ext.eq_ignore_ascii_case("jpg") || ext.eq_ignore_ascii_case("jpeg") {
        "image/jpeg"
    } else if ext.eq_ignore_ascii_case("gif") {
        "image/gif"
    } else if ext.eq_ignore_ascii_case("webp") {
        "image/webp"
    } else if ext.eq_ignore_ascii_case("ico") {
        "image/x-icon"
    } else if ext.eq_ignore_ascii_case("wasm") {
        "application/wasm"
    } else if ext.eq_ignore_ascii_case("txt") || ext.eq_ignore_ascii_case("md") {
        "text/plain; charset=utf-8"
    } else if ext.eq_ignore_ascii_case("woff") {
        "font/woff"
    } else if ext.eq_ignore_ascii_case("woff2") {
        "font/woff2"
    } else if ext.eq_ignore_ascii_case("ttf") {
        "font/ttf"
    } else if ext.eq_ignore_ascii_case("otf") {
        "font/otf"
    } else if ext.eq_ignore_ascii_case("mp3") {
        "audio/mpeg"
    } else if ext.eq_ignore_ascii_case("mp4") {
        "video/mp4"
    } else if ext.eq_ignore_ascii_case("webm") {
        "video/webm"
    } else if ext.eq_ignore_ascii_case("ogg") {
        "audio/ogg"
    } else if ext.eq_ignore_ascii_case("pdf") {
        "application/pdf"
    } else if ext.eq_ignore_ascii_case("xml") {
        "application/xml; charset=utf-8"
    } else if ext.eq_ignore_ascii_case("webmanifest") {
        "application/manifest+json"
    } else {
        "application/octet-stream"
    }
}

/// Formats a simple HTTP/1.1 response with `Connection: close`.
pub fn simple_response(status: u16, body: &[u8], content_type: &str) -> Vec<u8> {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        431 => "Request Header Fields Too Large",
        500 => "Internal Server Error",
        505 => "HTTP Version Not Supported",
        _ => "Error",
    };
    let head = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let mut out = Vec::with_capacity(head.len() + body.len());
    out.extend_from_slice(head.as_bytes());
    out.extend_from_slice(body);
    out
}

/// Formats HTTP response headers for serving a static file. `named`: the page of a piece was asked for by the name of what is in it
/// (`frame.html?<hash>`), so a browser may keep it for good, and pieces still start when this machine is off.
pub fn file_response_headers(content_type: &str, content_len: u64, is_frame_html: bool, named: bool) -> Vec<u8> {
    let extra = if is_frame_html {
        FRAME_HTML_HEADERS
    } else if content_type.starts_with("text/html") {
        PAGE_HEADERS
    } else {
        ""
    };
    let keep = if is_frame_html && named { "public, max-age=31536000, immutable" } else { "no-cache" };
    format!(
        "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nContent-Length: {content_len}\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nCross-Origin-Opener-Policy: same-origin\r\nCache-Control: {keep}\r\n{extra}Connection: close\r\n\r\n"
    )
    .into_bytes()
}

/// Anyone may ask whether this machine is here, from any page.
pub fn health_headers(content_len: usize) -> Vec<u8> {
    format!(
        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {content_len}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n"
    )
    .into_bytes()
}

/// Returns true iff `ip` is loopback or private/link-local (unwrapping IPv4-mapped IPv6).
pub fn is_local_ip(ip: IpAddr) -> bool {
    let norm = match ip {
        IpAddr::V4(v4) => IpAddr::V4(v4),
        IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
            Some(v4) => IpAddr::V4(v4),
            None => IpAddr::V6(v6),
        },
    };
    match norm {
        IpAddr::V4(v4) => v4.is_loopback() || v4.is_private() || v4.is_link_local(),
        IpAddr::V6(v6) => {
            if v6.is_loopback() {
                return true;
            }
            let seg0 = v6.segments()[0];
            // Unique Local fc00::/7 or Link-Local fe80::/10
            (seg0 & 0xfe00) == 0xfc00 || (seg0 & 0xffc0) == 0xfe80
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::{Ipv4Addr, Ipv6Addr};

    #[test]
    fn test_parse_valid_requests() {
        let req = b"GET /health HTTP/1.1\r\nHost: localhost\r\n\r\n";
        match parse_request(req) {
            ParseResult::Complete(r, n) => {
                assert_eq!(n, req.len());
                assert_eq!(r.method, Method::Get);
                assert_eq!(r.target, "/health");
                assert!(!r.forwarded);
            }
            other => panic!("unexpected {other:?}"),
        }

        let ws_req = b"GET / HTTP/1.1\r\nHost: x\r\nUpgrade: WebSocket\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nX-Forwarded-For: 1.2.3.4\r\n\r\nTAIL";
        match parse_request(ws_req) {
            ParseResult::Complete(r, n) => {
                assert_eq!(&ws_req[n..], b"TAIL");
                assert_eq!(r.upgrade.as_deref(), Some("WebSocket"));
                assert_eq!(
                    r.sec_websocket_key.as_deref(),
                    Some("dGhlIHNhbXBsZSBub25jZQ==")
                );
                assert!(r.forwarded);
            }
            other => panic!("unexpected {other:?}"),
        }
    }

    #[test]
    fn test_path_traversal_blocked() {
        for bad in [
            "/../etc/passwd",
            "/a/../../etc/passwd",
            "/%2e%2e/etc/passwd",
            "/%2e./etc/passwd",
            "/.%2e/etc/passwd",
            "/%2E%2E/etc/passwd",
            "/a/%2f../etc/passwd",
            "/a%5c..%5cetc",
            "/a\\b",
            "/a%00.html",
            "/%c0%afetc/passwd",
            "/%2",
            "/%ZZ",
            "//frame.html",
            "relative",
        ] {
            assert!(parse_safe_rel_path(bad).is_err(), "should reject {bad}");
        }
        let ok = parse_safe_rel_path("/frame.html?v=1").unwrap();
        assert!(ok.is_frame_html);
        assert_eq!(ok.segments, vec!["frame.html"]);

        let root = parse_safe_rel_path("/").unwrap();
        assert_eq!(root.segments, vec!["index.html"]);
        assert!(!root.is_frame_html);
    }

    #[test]
    fn test_local_ip() {
        assert!(is_local_ip(IpAddr::V4(Ipv4Addr::new(127, 0, 0, 1))));
        assert!(is_local_ip(IpAddr::V4(Ipv4Addr::new(10, 0, 0, 5))));
        assert!(is_local_ip(IpAddr::V4(Ipv4Addr::new(172, 16, 1, 1))));
        assert!(is_local_ip(IpAddr::V4(Ipv4Addr::new(192, 168, 1, 2))));
        assert!(is_local_ip(IpAddr::V4(Ipv4Addr::new(169, 254, 1, 2))));
        assert!(!is_local_ip(IpAddr::V4(Ipv4Addr::new(8, 8, 8, 8))));
        assert!(!is_local_ip(IpAddr::V4(Ipv4Addr::new(100, 64, 0, 1))));
        assert!(is_local_ip(IpAddr::V6(Ipv6Addr::LOCALHOST)));
        assert!(is_local_ip(IpAddr::V6("fd00::1".parse().unwrap())));
        assert!(is_local_ip(IpAddr::V6("fe80::1".parse().unwrap())));
        assert!(!is_local_ip(IpAddr::V6("2001:4860:4860::8888".parse().unwrap())));
        assert!(is_local_ip(IpAddr::V6(
            Ipv4Addr::new(192, 168, 0, 1).to_ipv6_mapped()
        )));
        assert!(!is_local_ip(IpAddr::V6(
            Ipv4Addr::new(1, 1, 1, 1).to_ipv6_mapped()
        )));
    }
}
