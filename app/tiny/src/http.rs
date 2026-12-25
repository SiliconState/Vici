//! Strict HTTP/1.x request parser, access-control IP check, and safe static file resolver.

use std::net::{IpAddr, SocketAddr};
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

/// What a tunnel or a proxy adds, which speaks from here for others. The same list as in ../src/home/home.mjs.
const FORWARDED: [&[u8]; 6] = [
    b"x-forwarded-for",
    b"forwarded",
    b"cf-connecting-ip",
    b"true-client-ip",
    b"x-real-ip",
    b"via",
];

/// Where the web version stands, and stood before. Names and addresses are kept in one place for all parts of the project.
const NAMES: &str = include_str!("../../src/name.mjs");

/// How the canvas itself is answered: only its own scripts, and never inside another page. The same as PAGE_CSP and HEARS in ../src/extension/sealed.mjs.
pub const PAGE_HEADERS: &str = "content-security-policy: default-src 'self'; script-src 'self' 'sha256-aaGEZs21QhtCxQkuoqiHEuHZ/ary1yMFX407NJLdPDc=' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src * data: blob:; frame-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'\r\npermissions-policy: unload=(self), microphone=(self), camera=(self), display-capture=(self)\r\n";

/// How the page is answered that hands over what somebody made at an earlier address. The same as CARRY_CSP and HEARS in ../src/extension/sealed.mjs.
pub const CARRY_HEADERS: &str = "content-security-policy: default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'\r\npermissions-policy: unload=(self), microphone=(self), camera=(self), display-capture=(self)\r\n";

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
    /// The page that asks, as a browser writes it. Programs say nothing.
    pub origin: Option<String>,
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
    let mut origin: Option<String> = None;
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
        } else if name.eq_ignore_ascii_case(b"origin") {
            // Two of them, or one that is no text, is a page nobody knows.
            origin = match (origin, std::str::from_utf8(val)) {
                (None, Ok(s)) => Some(s.to_owned()),
                _ => Some(String::from("null")),
            };
        } else if FORWARDED.iter().any(|h| name.eq_ignore_ascii_case(h)) {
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
            origin,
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
/// `page`: the name of the file.
pub fn file_response_headers(content_type: &str, content_len: u64, is_frame_html: bool, named: bool, page: &str) -> Vec<u8> {
    let extra = if is_frame_html {
        FRAME_HTML_HEADERS.to_owned()
    } else if content_type.starts_with("text/html") {
        match page {
            // The canvases on the front page stand in frames of that page.
            "show.html" => PAGE_HEADERS.replace("frame-ancestors 'none'", "frame-ancestors 'self'"),
            // Hands over what somebody made at an address the web version had before. Its own file says who may ask.
            "carry.html" => CARRY_HEADERS.to_owned(),
            _ => PAGE_HEADERS.to_owned(),
        }
    } else {
        String::new()
    };
    let keep = if is_frame_html && named { "public, max-age=31536000, immutable" } else { "no-cache" };
    format!(
        "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nContent-Length: {content_len}\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nCross-Origin-Opener-Policy: same-origin\r\nCache-Control: {keep}\r\n{extra}Connection: close\r\n\r\n"
    )
    .into_bytes()
}

/// Whether this machine is here is told to anyone who asks, but only to the pages of the canvas: any other could learn from it whom it has before it.
pub fn health_headers(content_len: usize, origin: Option<&str>) -> Vec<u8> {
    let allow = match origin {
        Some(o) if trusted_page(origin) => format!("Access-Control-Allow-Origin: {o}\r\n"),
        _ => String::new(),
    };
    format!(
        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {content_len}\r\n{allow}Vary: Origin\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n"
    )
    .into_bytes()
}

/// The pages that may bring something new: those of a machine at home, by whatever name people there have for it, the web version, and
/// the extension. Any other page that is open in a browser on this network could reach this machine as well. The same as `trusts` in ../src/home/home.mjs.
pub fn trusted_page(origin: Option<&str>) -> bool {
    let Some(page) = origin else { return true };
    if let Some(id) = page
        .strip_prefix("chrome-extension://")
        .or_else(|| page.strip_prefix("moz-extension://"))
    {
        return !id.is_empty() && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    }
    if NAMES
        .lines()
        .filter(|l| l.starts_with("export const SITE = ") || l.starts_with("export const FORMER = "))
        .flat_map(|l| l.split('\'').skip(1).step_by(2))
        .any(|site| site == page)
    {
        return true;
    }
    let Some(rest) = page.strip_prefix("http://").or_else(|| page.strip_prefix("https://")) else {
        return false;
    };
    let (host, port) = match rest.find(']') {
        Some(end) if rest.starts_with('[') => rest.split_at(end + 1),
        _ => rest.split_at(rest.find(':').unwrap_or(rest.len())),
    };
    let port_ok = port.is_empty()
        || port
            .strip_prefix(':')
            .is_some_and(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()));
    port_ok && !host.is_empty() && is_near_host(host)
}

/// This computer, or something on the same network, by the name in an address. The same as `isNear` in ../src/core/near.mjs.
fn is_near_host(host: &str) -> bool {
    let h = host.trim_end_matches('.').to_ascii_lowercase();
    if let Some(inner) = h.strip_prefix('[') {
        return inner
            .strip_suffix(']')
            .and_then(|a| a.parse::<IpAddr>().ok())
            .is_some_and(is_local_ip);
    }
    if h.split('.').count() == 4 && h.bytes().all(|b| b.is_ascii_digit() || b == b'.') {
        return match h.parse::<IpAddr>() {
            Ok(IpAddr::V4(v4)) => {
                let [a, b, ..] = v4.octets();
                is_local_ip(IpAddr::V4(v4)) || (a == 100 && (64..128).contains(&b))
            }
            _ => false,
        };
    }
    // Its letters first: an ending that is known says nothing about what stands before it.
    if h.is_empty() || !h.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b)) {
        return false;
    }
    !h.contains('.')
        || [
            ".localhost", ".local", ".lan", ".home", ".internal", ".intranet", ".private", ".corp", ".home.arpa",
        ]
        .iter()
        .any(|end| h.ends_with(end))
}

/// The number of the account that somebody on this computer asks from, as Linux knows it, out of the text of `/proc/net/tcp` or `/proc/net/tcp6`.
pub fn account_in(table: &str, peer: SocketAddr, own_port: u16) -> Option<u32> {
    let at = match peer.ip() {
        IpAddr::V4(v4) => format!("{:08X}", u32::from_le_bytes(v4.octets())),
        IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
            Some(v4) => format!("{:08X}", u32::from_le_bytes(v4.octets())),
            None => v6
                .octets()
                .chunks_exact(4)
                .map(|c| format!("{:08X}", u32::from_le_bytes([c[0], c[1], c[2], c[3]])))
                .collect(),
        },
    };
    let from = format!("{at}:{:04X}", peer.port());
    let to = format!(":{own_port:04X}");
    table.lines().skip(1).find_map(|line| {
        let mut words = line.split_whitespace().skip(1);
        let (local, remote) = (words.next()?, words.next()?);
        if !local.ends_with(&from) || !remote.ends_with(&to) {
            return None;
        }
        words.nth(4)?.parse().ok()
    })
}

/// A web server that stands in front without saying for whom it asks still has an account of the system's. Whoever sits here has another.
pub fn speaks_for_others(uid: Option<u32>, own: Option<u32>, windows_host: bool) -> bool {
    match uid {
        None => false,
        Some(u) => u < 1000 && Some(u) != own && !(u == 0 && windows_host),
    }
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
    fn test_which_pages_may_bring_something_new() {
        for page in [
            "https://vici.stackhaus.xyz",
            "https://vicus.stackhaus.xyz",
            "https://canvas.stackhaus.xyz",
            "http://localhost:4747",
            "http://127.0.0.1:4747",
            "http://[::1]:4747",
            "http://192.168.1.7:4747",
            "https://pi.local",
            "http://den:4747",
            "http://100.101.102.103:4747",
            "http://[fd00::1]:4747",
            "chrome-extension://abcdefghijklmnopabcdefghijklmnop",
        ] {
            assert!(trusted_page(Some(page)), "{page}");
        }
        assert!(trusted_page(None), "a program, and no page");
        for page in [
            "null",
            "",
            "file://",
            "https://evil.example",
            "http://evil.example:4747",
            "https://vici.stackhaus.xyz.evil.example",
            "http://vici.stackhaus.xyz",
            "http://evil.example.",
            "http://192.168.1.7.evil.example",
            "http://localhost@evil.example",
            "http://evil.example/localhost",
            "http://evil.example/x.localhost",
            "http://a b.local",
            "http://8.8.8.8:80",
            "http://[2606:4700::1]:4747",
            "http://[2002:c0a8:0101::1]",
            "http://",
            "http://:80",
            "http://localhost:80x",
            "chrome-extension://",
            "chrome-extension://a/b",
        ] {
            assert!(!trusted_page(Some(page)), "{page}");
        }
        let told = |o| String::from_utf8(health_headers(2, o)).unwrap();
        assert!(told(Some("https://vici.stackhaus.xyz")).contains("Access-Control-Allow-Origin: https://vici.stackhaus.xyz\r\n"));
        for o in [None, Some("https://evil.example"), Some("null")] {
            assert!(!told(o).contains("Access-Control"));
        }
        assert!(told(None).contains("Vary: Origin\r\n"));
    }

    #[test]
    fn test_who_asks_from_this_computer() {
        let v4 = "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n   0: 0100007F:128B 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 1 1\n   1: 0100007F:C1A4 0100007F:128B 01 00000000:00000000 00:00000000 00000000    33        0 2 1\n   2: 0100007F:128B 0100007F:C1A4 01 00000000:00000000 00:00000000 00000000  1000        0 3 1\n";
        let v6 = "  sl  local_address rem_address st\n   0: 00000000000000000000000001000000:C1A5 00000000000000000000000001000000:128B 01 00000000:00000000 00:00000000 00000000     0        0 4 1\n   1: 0000000000000000FFFF00000100007F:C1A6 0000000000000000FFFF00000100007F:128B 01 00000000:00000000 00:00000000 00000000  1001        0 5 1\n";
        let at = |s: &str| s.parse::<SocketAddr>().unwrap();
        assert_eq!(account_in(v4, at("127.0.0.1:49572"), 4747), Some(33));
        assert_eq!(account_in(v4, at("[::ffff:127.0.0.1]:49572"), 4747), Some(33));
        assert_eq!(account_in(v4, at("127.0.0.2:49572"), 4747), None);
        assert_eq!(account_in(v4, at("127.0.0.1:49572"), 4748), None);
        assert_eq!(account_in(v6, at("[::1]:49573"), 4747), Some(0));
        assert_eq!(account_in(v6, at("127.0.0.1:49574"), 4747), Some(1001));
        for junk in ["", "\n\n", "a\nb c d", "x\n0: 0100007F:C1A4 0100007F:128B"] {
            assert_eq!(account_in(junk, at("127.0.0.1:49572"), 4747), None);
        }
        assert!(speaks_for_others(Some(33), Some(1000), false), "a web server");
        assert!(speaks_for_others(Some(0), Some(1000), false));
        assert!(!speaks_for_others(Some(0), Some(1000), true), "Windows, by way of its Linux");
        assert!(!speaks_for_others(Some(33), Some(33), false), "this very account");
        assert!(!speaks_for_others(Some(1001), Some(1000), false), "somebody else who sits here");
        assert!(!speaks_for_others(None, Some(1000), false));
    }

    #[test]
    fn test_headers_of_the_special_pages() {
        let of = |page: &str| String::from_utf8(file_response_headers("text/html; charset=utf-8", 1, false, false, page)).unwrap();
        assert!(of("index.html").contains("frame-ancestors 'none'"));
        assert!(of("show.html").contains("frame-ancestors 'self'"));
        assert!(of("carry.html").contains("default-src 'none'") && !of("carry.html").contains("frame-ancestors"));
    }

    #[test]
    fn test_what_speaks_for_others_is_known_by_its_headers() {
        for name in ["X-Forwarded-For", "forwarded", "CF-Connecting-IP", "True-Client-IP", "x-real-ip", "Via"] {
            let req = format!("GET / HTTP/1.1\r\nHost: x\r\nOrigin: http://a.b\r\n{name}: 1.2.3.4\r\n\r\n");
            match parse_request(req.as_bytes()) {
                ParseResult::Complete(r, _) => {
                    assert!(r.forwarded, "{name}");
                    assert_eq!(r.origin.as_deref(), Some("http://a.b"));
                }
                other => panic!("unexpected {other:?}"),
            }
        }
        match parse_request(b"GET / HTTP/1.1\r\nOrigin: http://localhost\r\nOrigin: http://evil.example\r\n\r\n") {
            ParseResult::Complete(r, _) => assert_eq!(r.origin.as_deref(), Some("null")),
            other => panic!("unexpected {other:?}"),
        }
    }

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
