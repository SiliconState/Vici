//! Single-threaded `mio` event loop serving WebSocket, HTTP GET (`--web`, `/health`, `/frame.html`),
//! and UDP STUN Binding Requests on the same port, with clean SIGTERM shutdown.

use std::collections::{HashMap, HashSet};
use std::fs::{DirBuilder, File};
use std::io::{self, Read, Write};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, Shutdown, SocketAddr};
use std::os::unix::fs::DirBuilderExt;
use std::path::PathBuf;
use std::time::{Duration, Instant};

use mio::net::{TcpListener, TcpStream, UdpSocket};
use mio::{Events, Interest, Poll, Token};
use signal_hook::consts::{SIGINT, SIGTERM};
use signal_hook_mio::v1_0::Signals;

use crate::door::{address_of, Card};
use crate::http::{
    self, content_type_for, file_response_headers, is_local_ip, is_ws_upgrade_attempt,
    parse_request, resolve_web_file, simple_response, target_path, Method, ParseResult,
};
use crate::protocol::{
    encode_end, encode_health, encode_hello, encode_log, encode_ok, encode_out, encode_say,
    is_valid_key, js_len, parse_incoming, verify_open_signatures, IncomingMsg, OpenField,
    OpenFields, BEHIND_MSG, MAX_SID_LEN, NO_KEEP_MSG, NO_ROOM_MSG,
};
use crate::store::{
    encode_flushed_changes, machine_id, random_b64url, room_file_path, HallChunk, Room,
};
use crate::ws::{
    accept_upgrade, encode_close_frame, encode_ping_frame, write_frame, WsDecoder, WsEvent,
    OP_PONG, OP_TEXT,
};

const TOKEN_SIGNAL: Token = Token(0);
const TOKEN_TCP_PRIMARY: Token = Token(1);
const TOKEN_TCP_V4: Token = Token(2);
const TOKEN_UDP_PRIMARY: Token = Token(3);
const TOKEN_UDP_V4: Token = Token(4);
const CONN_TOKEN_BASE: usize = 16;

/// Drop slow WebSocket readers once 16 MB waits to be written to them.
pub const MAX_WRITE_BUF: usize = 16 * 1024 * 1024;
const CATCHUP_HIGH_WATER: usize = 262_144;
const MAX_TOTAL_CONNS: usize = 1024;
const MAX_UNAUTH_CONNS: usize = 512;
const MAX_TABS_PER_CONN: usize = 500;
const MAX_OPEN_TRIES: u16 = 8;
const MAX_CARD_BATCHES: u16 = 199;
const BATCH_FLUSH_DELAY: Duration = Duration::from_millis(5);
const BATCH_IMMEDIATE_BYTES: usize = 1_000_000;
const AUTH_TIMEOUT: Duration = Duration::from_secs(15);
const ROOM_IDLE_EVICT: Duration = Duration::from_secs(20);
const HTTP_HEADER_TIMEOUT: Duration = Duration::from_secs(10);
const HTTP_RESPOND_TIMEOUT: Duration = Duration::from_secs(30);
const WS_PING_INTERVAL: Duration = Duration::from_secs(25);
const CLOSE_GRACE_TIMEOUT: Duration = Duration::from_secs(1);

#[derive(Debug, Clone)]
pub enum Policy {
    /// `--only ADDRESS,ADDRESS`: keep only these workspace addresses.
    Only(HashSet<String>),
    /// `--open`: anyone may start a workspace.
    Open,
    /// Default: only local/private-network visitors without forwarding headers may start a workspace.
    LocalOnly,
}

#[derive(Debug, Clone)]
pub struct Config {
    pub port: u16,
    pub dir: PathBuf,
    pub web: Option<PathBuf>,
    pub policy: Policy,
    pub most: u64,
    pub name: String,
}

struct HallState {
    room: String,
    next_idx: usize,
}

struct WsConn {
    decoder: WsDecoder,
    nonce: String,
    is_local: bool,
    auth_deadline: Option<Instant>,
    next_ping: Instant,
    alive: bool,
    open_tries: u16,
    card_tries: u16,
    room: Option<String>,
    me: Option<String>,
    sid: Option<String>,
    tabs: usize,
    /// Canvas for which this visitor was told `{behind:true}` and may send `{cards:[...]}`.
    behind: Option<String>,
    /// While `Some`, `hall` chunks are being streamed incrementally from disk.
    hall: Option<HallState>,
    /// While `Some(idx)`, catch-up history is being streamed incrementally from disk.
    /// `None` means `{end}` has been queued and the visitor receives live broadcasts.
    catchup_from: Option<usize>,
}

enum ConnState {
    Http {
        buf: Vec<u8>,
        deadline: Instant,
    },
    HttpRespond {
        file: Option<File>,
        remaining: u64,
        deadline: Instant,
    },
    Ws(WsConn),
    Closing {
        deadline: Instant,
        fin_sent: bool,
    },
}

struct Conn {
    stream: TcpStream,
    peer_ip: IpAddr,
    state: ConnState,
    write_buf: Vec<u8>,
    write_pos: usize,
    registered_writable: bool,
}

impl Conn {
    fn pending_write_len(&self) -> usize {
        self.write_buf.len().saturating_sub(self.write_pos)
    }

    fn is_unauth(&self) -> bool {
        match &self.state {
            ConnState::Http { .. } | ConnState::HttpRespond { .. } | ConnState::Closing { .. } => {
                true
            }
            ConnState::Ws(ws) => ws.room.is_none(),
        }
    }

    fn is_ws_ready(&self) -> bool {
        matches!(&self.state, ConnState::Ws(ws) if ws.room.is_some() && ws.catchup_from.is_none())
    }
}

pub struct Server {
    config: Config,
    web_root: Option<PathBuf>,
    poll: Poll,
    tcp_primary: TcpListener,
    tcp_v4: Option<TcpListener>,
    udp_primary: Option<UdpSocket>,
    udp_v4: Option<UdpSocket>,
    signals: Signals,
    conns: HashMap<usize, Conn>,
    next_conn_id: usize,
    rooms: HashMap<String, Room>,
    read_scratch: Vec<u8>,
    port: u16,
    id: String,
}

impl Server {
    pub fn bind(config: Config) -> io::Result<Self> {
        DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(&config.dir)?;
        let id = machine_id(&config.dir)?;

        let web_root = match &config.web {
            Some(dir) => Some(std::fs::canonicalize(dir)?),
            None => None,
        };

        let (tcp_primary, tcp_v4, udp_primary, udp_v4, actual_port) =
            bind_tcp_and_udp(config.port)?;

        let poll = Poll::new()?;
        let mut signals = Signals::new([SIGTERM, SIGINT])?;

        poll.registry()
            .register(&mut signals, TOKEN_SIGNAL, Interest::READABLE)?;

        let mut tcp_primary = tcp_primary;
        poll.registry()
            .register(&mut tcp_primary, TOKEN_TCP_PRIMARY, Interest::READABLE)?;
        let mut tcp_v4 = tcp_v4;
        if let Some(ref mut s) = tcp_v4 {
            poll.registry()
                .register(s, TOKEN_TCP_V4, Interest::READABLE)?;
        }

        let mut udp_primary = udp_primary;
        if let Some(ref mut s) = udp_primary {
            poll.registry()
                .register(s, TOKEN_UDP_PRIMARY, Interest::READABLE)?;
        }
        let mut udp_v4 = udp_v4;
        if let Some(ref mut s) = udp_v4 {
            poll.registry()
                .register(s, TOKEN_UDP_V4, Interest::READABLE)?;
        }

        Ok(Self {
            config,
            web_root,
            poll,
            tcp_primary,
            tcp_v4,
            udp_primary,
            udp_v4,
            signals,
            conns: HashMap::new(),
            next_conn_id: 0,
            rooms: HashMap::new(),
            read_scratch: vec![0u8; 16_384],
            port: actual_port,
            id,
        })
    }

    pub fn local_port(&self) -> u16 {
        self.port
    }

    pub fn run(&mut self) -> io::Result<()> {
        let mut events = Events::with_capacity(256);

        loop {
            let timeout = self.next_timeout();
            match self.poll.poll(&mut events, timeout) {
                Ok(()) => {}
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Err(e) => return Err(e),
            }

            let mut shutdown = false;
            // Collect tokens first so we can mutably borrow `self` cleanly.
            let mut ready: Vec<(Token, bool, bool)> = Vec::with_capacity(events.iter().count());
            for ev in events.iter() {
                ready.push((ev.token(), ev.is_readable(), ev.is_writable()));
            }

            for (token, is_read, is_write) in ready {
                match token {
                    TOKEN_SIGNAL => {
                        for sig in self.signals.pending() {
                            if sig == SIGTERM || sig == SIGINT {
                                shutdown = true;
                            }
                        }
                    }
                    TOKEN_TCP_PRIMARY => self.accept_from(true),
                    TOKEN_TCP_V4 => self.accept_from(false),
                    TOKEN_UDP_PRIMARY => self.handle_udp(true),
                    TOKEN_UDP_V4 => self.handle_udp(false),
                    Token(t) if t >= CONN_TOKEN_BASE => {
                        let conn_id = t - CONN_TOKEN_BASE;
                        if is_write && self.conns.contains_key(&conn_id) {
                            self.handle_writable(conn_id);
                        }
                        if is_read && self.conns.contains_key(&conn_id) {
                            self.handle_readable(conn_id);
                        }
                    }
                    _ => {}
                }
            }

            self.run_timers();
            self.evict_idle_rooms();

            if shutdown {
                self.clean_shutdown();
                return Ok(());
            }
        }
    }

    fn next_timeout(&self) -> Option<Duration> {
        let now = Instant::now();
        let mut earliest: Option<Instant> = None;

        for r in self.rooms.values() {
            if let Some(t) = r.flush_at {
                earliest = Some(earliest.map_or(t, |e| e.min(t)));
            }
            if let Some(since) = r.idle_since {
                let t = since + ROOM_IDLE_EVICT;
                earliest = Some(earliest.map_or(t, |e| e.min(t)));
            }
        }
        for c in self.conns.values() {
            let t = match &c.state {
                ConnState::Http { deadline, .. }
                | ConnState::HttpRespond { deadline, .. }
                | ConnState::Closing { deadline, .. } => *deadline,
                ConnState::Ws(ws) => match ws.auth_deadline {
                    Some(ad) => ad.min(ws.next_ping),
                    None => ws.next_ping,
                },
            };
            earliest = Some(earliest.map_or(t, |e| e.min(t)));
        }

        earliest.map(|t| t.saturating_duration_since(now))
    }

    fn run_timers(&mut self) {
        let now = Instant::now();

        // 1. Flush any rooms whose 5ms batch timer elapsed.
        let due_rooms: Vec<String> = self
            .rooms
            .iter()
            .filter_map(|(addr, r)| {
                if r.flush_at.is_some_and(|t| t <= now) {
                    Some(addr.clone())
                } else {
                    None
                }
            })
            .collect();
        for addr in due_rooms {
            self.flush_room(&addr);
        }

        // 2. Check connection timeouts and WebSocket heartbeats.
        enum Action {
            Drop(usize),
            CloseWs(usize, u16),
            SendPing(usize),
        }
        let mut actions = Vec::new();
        for (&id, conn) in &mut self.conns {
            match &mut conn.state {
                ConnState::Http { deadline, .. }
                | ConnState::HttpRespond { deadline, .. }
                | ConnState::Closing { deadline, .. } => {
                    if *deadline <= now {
                        actions.push(Action::Drop(id));
                    }
                }
                ConnState::Ws(ws) => {
                    if ws.auth_deadline.is_some_and(|ad| ad <= now) {
                        actions.push(Action::CloseWs(id, 1008));
                    } else if ws.next_ping <= now {
                        if !ws.alive {
                            actions.push(Action::CloseWs(id, 1001));
                        } else {
                            ws.alive = false;
                            ws.next_ping = now + WS_PING_INTERVAL;
                            actions.push(Action::SendPing(id));
                        }
                    }
                }
            }
        }

        for act in actions {
            match act {
                Action::Drop(id) => self.drop_conn(id),
                Action::CloseWs(id, code) => self.initiate_ws_close(id, code),
                Action::SendPing(id) => {
                    let ping = encode_ping_frame();
                    self.queue_write(id, &ping);
                }
            }
        }
    }

    fn evict_idle_rooms(&mut self) {
        let now = Instant::now();
        let mut referenced: HashSet<&str> = HashSet::new();
        for conn in self.conns.values() {
            if let ConnState::Ws(ws) = &conn.state {
                if let Some(ref r) = ws.room {
                    referenced.insert(r.as_str());
                }
                if let Some(ref r) = ws.behind {
                    referenced.insert(r.as_str());
                }
                if let Some(ref h) = ws.hall {
                    referenced.insert(h.room.as_str());
                }
            }
        }
        // Keep rooms briefly after everyone leaves so in-memory lock updates survive `again` / `cards`.
        self.rooms.retain(|addr, r| {
            if !r.live.is_empty() || !r.wait.is_empty() || referenced.contains(addr.as_str()) {
                r.idle_since = None;
                true
            } else {
                let since = *r.idle_since.get_or_insert(now);
                now.saturating_duration_since(since) < ROOM_IDLE_EVICT
            }
        });
    }

    fn clean_shutdown(&mut self) {
        let addrs: Vec<String> = self.rooms.keys().cloned().collect();
        for addr in addrs {
            if self.rooms.get(&addr).is_some_and(|r| !r.wait.is_empty()) {
                self.flush_room(&addr);
            }
        }

        let ids: Vec<usize> = self.conns.keys().copied().collect();
        let close_frame = encode_close_frame(1001);
        for id in ids {
            if let Some(mut conn) = self.conns.remove(&id) {
                if matches!(conn.state, ConnState::Ws(_)) {
                    let _ = conn.stream.write_all(&close_frame);
                    let _ = conn.stream.shutdown(Shutdown::Write);
                }
                let _ = self.poll.registry().deregister(&mut conn.stream);
            }
        }
        self.rooms.clear();
    }

    fn accept_from(&mut self, primary: bool) {
        loop {
            let res = if primary {
                self.tcp_primary.accept()
            } else if let Some(ref s) = self.tcp_v4 {
                s.accept()
            } else {
                return;
            };

            let (mut stream, peer) = match res {
                Ok(v) => v,
                Err(e) if e.kind() == io::ErrorKind::WouldBlock => break,
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Err(_) => break, // e.g. EMFILE/ENFILE: stop accepting for this turn
            };

            let unauth_count = self.conns.values().filter(|c| c.is_unauth()).count();
            if self.conns.len() >= MAX_TOTAL_CONNS || unauth_count >= MAX_UNAUTH_CONNS {
                drop(stream);
                continue;
            }

            let _ = stream.set_nodelay(true);
            let conn_id = self.alloc_conn_id();
            let token = Token(CONN_TOKEN_BASE + conn_id);
            if self
                .poll
                .registry()
                .register(&mut stream, token, Interest::READABLE)
                .is_err()
            {
                drop(stream);
                continue;
            }

            self.conns.insert(
                conn_id,
                Conn {
                    stream,
                    peer_ip: peer.ip(),
                    state: ConnState::Http {
                        buf: Vec::new(),
                        deadline: Instant::now() + HTTP_HEADER_TIMEOUT,
                    },
                    write_buf: Vec::new(),
                    write_pos: 0,
                    registered_writable: false,
                },
            );
        }
    }

    fn alloc_conn_id(&mut self) -> usize {
        loop {
            let id = self.next_conn_id;
            self.next_conn_id = self.next_conn_id.wrapping_add(1);
            if id <= (usize::MAX - CONN_TOKEN_BASE) && !self.conns.contains_key(&id) {
                return id;
            }
        }
    }

    fn handle_udp(&mut self, primary: bool) {
        let mut pkt = [0u8; 2048];
        loop {
            let Some(socket) = (if primary { &self.udp_primary } else { &self.udp_v4 }) else {
                return;
            };
            let res = socket.recv_from(&mut pkt);

            let (n, peer) = match res {
                Ok(v) => v,
                Err(e) if e.kind() == io::ErrorKind::WouldBlock => break,
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Err(_) => break,
            };

            if let Some((resp, resp_len)) = crate::stun::handle_binding_request(&pkt[..n], peer) {
                // Silently ignore WouldBlock / ICMP unreachable errors on UDP reply.
                let _ = socket.send_to(&resp[..resp_len], peer);
            }
        }
    }

    fn handle_readable(&mut self, conn_id: usize) {
        loop {
            let n = {
                let Some(conn) = self.conns.get_mut(&conn_id) else {
                    return;
                };
                match conn.stream.read(&mut self.read_scratch) {
                    Ok(n) => n,
                    Err(e) if e.kind() == io::ErrorKind::WouldBlock => return,
                    Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                    Err(_) => {
                        self.drop_conn(conn_id);
                        return;
                    }
                }
            };

            if n == 0 {
                // In HttpRespond, client may half-close after sending GET while we still stream the body.
                let keep_for_http_body = matches!(
                    self.conns.get(&conn_id).map(|c| &c.state),
                    Some(ConnState::HttpRespond { .. })
                );
                if !keep_for_http_body {
                    self.drop_conn(conn_id);
                }
                return;
            }

            let state_kind = match self.conns.get(&conn_id).map(|c| &c.state) {
                Some(ConnState::Http { .. }) => 0,
                Some(ConnState::HttpRespond { .. }) => 1,
                Some(ConnState::Ws(_)) => 2,
                Some(ConnState::Closing { .. }) => 3,
                None => return,
            };

            match state_kind {
                0 => {
                    if !self.process_http_bytes(conn_id, n) {
                        return;
                    }
                }
                1 | 3 => {
                    // Discard extra bytes while finishing HTTP response or WS close.
                }
                2 => {
                    if !self.process_ws_bytes(conn_id, n) {
                        return;
                    }
                }
                _ => return,
            }
        }
    }

    /// Processes newly read bytes (`self.read_scratch[..n]`) for an `Http` connection.
    /// Returns `true` if the connection is still alive and should keep reading.
    fn process_http_bytes(&mut self, conn_id: usize, n: usize) -> bool {
        let parse_res = {
            let Some(conn) = self.conns.get_mut(&conn_id) else {
                return false;
            };
            let ConnState::Http { buf, .. } = &mut conn.state else {
                return false;
            };
            if buf.len().saturating_add(n) > http::MAX_HEADER_BYTES + 16_384 {
                ParseResult::Invalid(431)
            } else {
                buf.extend_from_slice(&self.read_scratch[..n]);
                parse_request(buf)
            }
        };

        match parse_res {
            ParseResult::Incomplete => true,
            ParseResult::Invalid(code) => {
                let resp = simple_response(code, b"", "text/plain; charset=utf-8");
                self.finish_http_simple(conn_id, &resp);
                false
            }
            ParseResult::Complete(req, consumed) => {
                let leftover = {
                    let Some(conn) = self.conns.get_mut(&conn_id) else {
                        return false;
                    };
                    if let ConnState::Http { buf, .. } = &mut conn.state {
                        buf.get(consumed..).unwrap_or(&[]).to_vec()
                    } else {
                        Vec::new()
                    }
                };

                if is_ws_upgrade_attempt(&req) {
                    if let Some(resp) = accept_upgrade(&req) {
                        let Ok(nonce) = random_b64url(18) else {
                            let r = simple_response(500, b"", "text/plain; charset=utf-8");
                            self.finish_http_simple(conn_id, &r);
                            return false;
                        };
                        let peer_ip = match self.conns.get(&conn_id) {
                            Some(c) => c.peer_ip,
                            None => return false,
                        };
                        let is_local = !req.forwarded && is_local_ip(peer_ip);
                        let now = Instant::now();
                        let hello_payload = encode_hello(&nonce, &self.config.name, &self.id);
                        let mut initial_out = resp;
                        write_frame(&mut initial_out, OP_TEXT, &hello_payload);

                        if let Some(conn) = self.conns.get_mut(&conn_id) {
                            conn.state = ConnState::Ws(WsConn {
                                decoder: WsDecoder::new(&leftover),
                                nonce,
                                is_local,
                                auth_deadline: Some(now + AUTH_TIMEOUT),
                                next_ping: now + WS_PING_INTERVAL,
                                alive: true,
                                open_tries: 0,
                                card_tries: 0,
                                room: None,
                                me: None,
                                sid: None,
                                tabs: 0,
                                behind: None,
                                hall: None,
                                catchup_from: None,
                            });
                        }

                        if !self.queue_write(conn_id, &initial_out) {
                            return false;
                        }
                        // Drain any pipelined WebSocket frames in `leftover` right away!
                        self.drain_ws_decoder(conn_id)
                    } else {
                        let resp = b"HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n";
                        self.finish_http_simple(conn_id, resp);
                        false
                    }
                } else {
                    self.handle_http_request(conn_id, &req);
                    false
                }
            }
        }
    }

    fn handle_http_request(&mut self, conn_id: usize, req: &http::HttpRequest) {
        if req.method != Method::Get && req.method != Method::Head {
            let resp = b"HTTP/1.1 405 Method Not Allowed\r\nAllow: GET, HEAD\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
            self.finish_http_simple(conn_id, resp);
            return;
        }

        let is_head = req.method == Method::Head;
        if target_path(&req.target) == "/health" {
            let body = encode_health(&self.config.name, &self.id);
            let mut resp = http::health_headers(body.len());
            if !is_head {
                resp.extend_from_slice(&body);
            }
            self.finish_http_simple(conn_id, &resp);
            return;
        }

        let Some(ref web_root) = self.web_root else {
            let resp = simple_response(404, b"Not Found", "text/plain; charset=utf-8");
            self.finish_http_simple(conn_id, &resp);
            return;
        };

        let (path, is_frame) = match resolve_web_file(web_root, &req.target) {
            Ok(v) => v,
            Err(status) => {
                let resp = simple_response(status, b"", "text/plain; charset=utf-8");
                self.finish_http_simple(conn_id, &resp);
                return;
            }
        };

        let file = match File::open(&path) {
            Ok(f) => f,
            Err(_) => {
                let resp = simple_response(404, b"", "text/plain; charset=utf-8");
                self.finish_http_simple(conn_id, &resp);
                return;
            }
        };

        let Ok(meta) = file.metadata() else {
            let resp = simple_response(404, b"", "text/plain; charset=utf-8");
            self.finish_http_simple(conn_id, &resp);
            return;
        };
        if !meta.is_file() {
            let resp = simple_response(404, b"", "text/plain; charset=utf-8");
            self.finish_http_simple(conn_id, &resp);
            return;
        }

        let file_len = meta.len();
        let ctype = content_type_for(&path);
        let headers = file_response_headers(ctype, file_len, is_frame, req.target.contains('?'));

        if is_head || file_len == 0 {
            self.finish_http_simple(conn_id, &headers);
            return;
        }

        if let Some(conn) = self.conns.get_mut(&conn_id) {
            conn.state = ConnState::HttpRespond {
                file: Some(file),
                remaining: file_len,
                deadline: Instant::now() + HTTP_RESPOND_TIMEOUT,
            };
        }
        if self.queue_write(conn_id, &headers) {
            self.pump_http_file(conn_id);
        }
    }

    fn finish_http_simple(&mut self, conn_id: usize, resp: &[u8]) {
        if let Some(conn) = self.conns.get_mut(&conn_id) {
            conn.state = ConnState::HttpRespond {
                file: None,
                remaining: 0,
                deadline: Instant::now() + CLOSE_GRACE_TIMEOUT,
            };
        }
        if self.queue_write(conn_id, resp) {
            if self
                .conns
                .get(&conn_id)
                .is_some_and(|c| c.pending_write_len() == 0)
            {
                if let Some(conn) = self.conns.get(&conn_id) {
                    let _ = conn.stream.shutdown(Shutdown::Write);
                }
                self.drop_conn(conn_id);
            }
        }
    }

    fn pump_http_file(&mut self, conn_id: usize) {
        let mut buf = [0u8; 32_768];
        loop {
            let need = match self.conns.get(&conn_id) {
                Some(conn) => {
                    if conn.pending_write_len() > 0 {
                        return;
                    }
                    match &conn.state {
                        ConnState::HttpRespond {
                            file: Some(_),
                            remaining,
                            ..
                        } if *remaining > 0 => (*remaining).min(buf.len() as u64) as usize,
                        ConnState::HttpRespond { remaining: 0, .. } => {
                            let _ = conn.stream.shutdown(Shutdown::Write);
                            self.drop_conn(conn_id);
                            return;
                        }
                        _ => return,
                    }
                }
                None => return,
            };

            let read_n = {
                let Some(conn) = self.conns.get_mut(&conn_id) else {
                    return;
                };
                let ConnState::HttpRespond {
                    file: Some(f),
                    remaining,
                    ..
                } = &mut conn.state
                else {
                    return;
                };
                match f.read(&mut buf[..need]) {
                    Ok(0) => {
                        *remaining = 0;
                        0
                    }
                    Ok(n) => {
                        *remaining = remaining.saturating_sub(n as u64);
                        n
                    }
                    Err(_) => {
                        self.drop_conn(conn_id);
                        return;
                    }
                }
            };

            if read_n == 0 {
                if let Some(conn) = self.conns.get(&conn_id) {
                    let _ = conn.stream.shutdown(Shutdown::Write);
                }
                self.drop_conn(conn_id);
                return;
            }

            if !self.queue_write(conn_id, &buf[..read_n]) {
                return;
            }
        }
    }

    fn process_ws_bytes(&mut self, conn_id: usize, n: usize) -> bool {
        if let Some(conn) = self.conns.get_mut(&conn_id) {
            if let ConnState::Ws(ws) = &mut conn.state {
                ws.decoder.feed(&self.read_scratch[..n]);
            } else {
                return false;
            }
        } else {
            return false;
        }
        self.drain_ws_decoder(conn_id)
    }

    fn drain_ws_decoder(&mut self, conn_id: usize) -> bool {
        loop {
            let next = {
                let Some(conn) = self.conns.get_mut(&conn_id) else {
                    return false;
                };
                let ConnState::Ws(ws) = &mut conn.state else {
                    return false;
                };
                ws.decoder.next_event()
            };

            match next {
                Ok(None) => return true,
                Err(code) => {
                    self.initiate_ws_close(conn_id, code);
                    return false;
                }
                Ok(Some(WsEvent::Close)) => {
                    self.initiate_ws_close(conn_id, 1000);
                    return false;
                }
                Ok(Some(WsEvent::Ping(data))) => {
                    let mut frame = Vec::with_capacity(data.len() + 4);
                    write_frame(&mut frame, OP_PONG, &data);
                    if !self.queue_write(conn_id, &frame) {
                        return false;
                    }
                }
                Ok(Some(WsEvent::Pong)) => {
                    if let Some(conn) = self.conns.get_mut(&conn_id) {
                        if let ConnState::Ws(ws) = &mut conn.state {
                            ws.alive = true;
                        }
                    }
                }
                Ok(Some(WsEvent::Text(text))) => {
                    if let Some(conn) = self.conns.get_mut(&conn_id) {
                        if let ConnState::Ws(ws) = &mut conn.state {
                            ws.alive = true;
                        }
                    }
                    if !self.handle_ws_text(conn_id, &text) {
                        return false;
                    }
                }
            }
        }
    }

    fn handle_ws_text(&mut self, conn_id: usize, raw: &str) -> bool {
        let parsed = match parse_incoming(raw) {
            Ok(v) => v,
            Err(()) => {
                self.initiate_ws_close(conn_id, 1007);
                return false;
            }
        };

        let fields = match parsed {
            IncomingMsg::NonObject => {
                self.initiate_ws_close(conn_id, 1007);
                return false;
            }
            IncomingMsg::Array => {
                let allow = matches!(
                    self.conns.get(&conn_id).map(|c| &c.state),
                    Some(ConnState::Ws(ws)) if ws.room.is_some() || ws.me.is_some()
                );
                if !allow {
                    self.initiate_ws_close(conn_id, 1008);
                    return false;
                }
                return true;
            }
            IncomingMsg::Object(f) => f,
        };

        let existing_room = match self.conns.get(&conn_id).map(|c| &c.state) {
            Some(ConnState::Ws(ws)) => ws.room.clone(),
            _ => return false,
        };

        if let Some(room_addr) = existing_room {
            // Authenticated message: `put` and/or `say`.
            if let Some(put_list) = fields.put {
                self.handle_put(conn_id, &room_addr, &put_list);
                // Immediate flush may have triggered `again` or closed the connection.
                let still_in = matches!(
                    self.conns.get(&conn_id).map(|c| &c.state),
                    Some(ConnState::Ws(ws)) if ws.room.is_some()
                );
                if !still_in {
                    return matches!(
                        self.conns.get(&conn_id).map(|c| &c.state),
                        Some(ConnState::Ws(_))
                    );
                }
            }
            if let (Some(say), Some(sid), Some(n)) = (fields.say, fields.sid, fields.n) {
                self.handle_say(conn_id, &room_addr, &say, &sid, n, fields.to.as_deref());
            }
            return matches!(
                self.conns.get(&conn_id).map(|c| &c.state),
                Some(ConnState::Ws(_))
            );
        }

        // Before the door (`ws.room` is `None`).
        match fields.open {
            OpenField::Object(open) => {
                return self.handle_open(conn_id, open, fields.door, fields.mine);
            }
            OpenField::InvalidTruthy => {
                self.initiate_ws_close(conn_id, 1008);
                return false;
            }
            OpenField::MissingOrFalsy => {}
        }

        if let Some(cards) = fields.cards {
            let behind_room = match self.conns.get_mut(&conn_id).map(|c| &mut c.state) {
                Some(ConnState::Ws(ws)) if ws.behind.is_some() && ws.card_tries < MAX_CARD_BATCHES => {
                    ws.card_tries += 1;
                    ws.behind.clone()
                }
                _ => None,
            };
            if let Some(room_addr) = behind_room {
                self.handle_cards(&room_addr, &cards);
                return matches!(
                    self.conns.get(&conn_id).map(|c| &c.state),
                    Some(ConnState::Ws(_))
                );
            }
        }

        // Someone who was in until a lock change may still have messages in flight: ignore them.
        let was_in = matches!(
            self.conns.get(&conn_id).map(|c| &c.state),
            Some(ConnState::Ws(ws)) if ws.me.is_some()
        );
        if !was_in {
            self.initiate_ws_close(conn_id, 1008);
            return false;
        }
        true
    }

    fn handle_open(
        &mut self,
        conn_id: usize,
        open: OpenFields,
        door_sig: Option<String>,
        mine_sig: Option<String>,
    ) -> bool {
        let (Some(door_sig), Some(mine_sig)) = (door_sig, mine_sig) else {
            self.initiate_ws_close(conn_id, 1008);
            return false;
        };
        let (Some(room_addr), Some(me), Some(door), Some(sid)) =
            (open.room, open.me, open.door, open.sid)
        else {
            self.initiate_ws_close(conn_id, 1008);
            return false;
        };
        if !is_valid_key(&room_addr)
            || !is_valid_key(&me)
            || !is_valid_key(&door)
            || sid.is_empty()
            || js_len(&sid) > MAX_SID_LEN
        {
            self.initiate_ws_close(conn_id, 1008);
            return false;
        }

        let (nonce, is_local, too_many) = match self.conns.get_mut(&conn_id).map(|c| &mut c.state) {
            Some(ConnState::Ws(ws)) => {
                ws.open_tries = ws.open_tries.saturating_add(1);
                (ws.nonce.clone(), ws.is_local, ws.open_tries > MAX_OPEN_TRIES)
            }
            _ => return false,
        };
        if too_many {
            self.initiate_ws_close(conn_id, 1008);
            return false;
        }

        if !verify_open_signatures(&nonce, &room_addr, &door, &me, &sid, &door_sig, &mine_sig) {
            self.initiate_ws_close(conn_id, 1008);
            return false;
        }

        let began = open
            .first
            .filter(|f| address_of(&f[0], &f[1]) == room_addr);

        if !self.has_room(&room_addr) && !(began.is_some() && self.may_create(&room_addr, is_local))
        {
            self.send_ws_text(conn_id, NO_KEEP_MSG);
            self.initiate_ws_close(conn_id, 1008);
            return false;
        }

        // Ensure room is open on disk.
        if !self.rooms.contains_key(&room_addr) {
            let began_ref = began.as_ref().map(|f| (f[0].as_str(), f[1].as_str()));
            match Room::open(&self.config.dir, &room_addr, began_ref) {
                Ok(room) => {
                    self.rooms.insert(room_addr.clone(), room);
                }
                Err(e) => {
                    eprintln!("visit: {e}");
                    self.initiate_ws_close(conn_id, 1011);
                    return false;
                }
            }
        }

        // Flush any pending writes (and follow their open parts) before checking the door.
        if self
            .rooms
            .get(&room_addr)
            .is_some_and(|r| !r.wait.is_empty())
        {
            self.flush_room(&room_addr);
            if !self.rooms.contains_key(&room_addr) {
                // Disk flush failed and unloaded the room.
                self.initiate_ws_close(conn_id, 1011);
                return false;
            }
        }

        enum DoorCheck {
            Current,
            Former,
            Unknown,
        }
        let check = match self.rooms.get(&room_addr) {
            Some(r) if r.lock.door == door => DoorCheck::Current,
            Some(r) if r.doors.contains(&door) => DoorCheck::Former,
            Some(_) => DoorCheck::Unknown,
            None => {
                self.initiate_ws_close(conn_id, 1011);
                return false;
            }
        };

        match check {
            DoorCheck::Unknown => {
                if let Some(conn) = self.conns.get_mut(&conn_id) {
                    if let ConnState::Ws(ws) = &mut conn.state {
                        ws.behind = Some(room_addr);
                        ws.hall = None;
                    }
                }
                return self.send_ws_text(conn_id, BEHIND_MSG);
            }
            DoorCheck::Former => {
                if let Some(conn) = self.conns.get_mut(&conn_id) {
                    if let ConnState::Ws(ws) = &mut conn.state {
                        ws.hall = Some(HallState {
                            room: room_addr,
                            next_idx: 0,
                        });
                    }
                }
                self.pump_hall(conn_id);
                return matches!(
                    self.conns.get(&conn_id).map(|c| &c.state),
                    Some(ConnState::Ws(_))
                );
            }
            DoorCheck::Current => {}
        }

        // Check if `sid` is already connected in this room.
        let existing_sid_conn = self
            .rooms
            .get(&room_addr)
            .and_then(|r| r.live.get(&sid).copied());
        if let Some(other_id) = existing_sid_conn {
            let other_me = match self.conns.get(&other_id).map(|c| &c.state) {
                Some(ConnState::Ws(ws)) => ws.me.as_deref(),
                _ => None,
            };
            if other_me != Some(me.as_str()) {
                self.initiate_ws_close(conn_id, 1008);
                return false;
            }
            // Same member reconnecting with the same sid: evict old connection cleanly without `{out}`.
            if let Some(room) = self.rooms.get_mut(&room_addr) {
                room.live.remove(&sid);
                room.via.retain(|_, &mut by| by != other_id);
            }
            self.initiate_ws_close(other_id, 1000);
        }

        let (room_log, total_n) = match self.rooms.get(&room_addr) {
            Some(r) => (r.log.clone(), r.entries.len()),
            None => {
                self.initiate_ws_close(conn_id, 1011);
                return false;
            }
        };

        let from = open
            .had
            .get(&room_log)
            .copied()
            .filter(|&h| h <= total_n)
            .unwrap_or(0);

        if let Some(conn) = self.conns.get_mut(&conn_id) {
            if let ConnState::Ws(ws) = &mut conn.state {
                ws.decoder.trust();
                ws.auth_deadline = None;
                ws.behind = None;
                ws.hall = None;
                ws.room = Some(room_addr.clone());
                ws.me = Some(me);
                ws.sid = Some(sid.clone());
                ws.tabs = 0;
                ws.catchup_from = Some(from);
            }
        }

        if let Some(room) = self.rooms.get_mut(&room_addr) {
            room.live.insert(sid, conn_id);
            room.idle_since = None;
        }

        let log_msg = encode_log(&room_log);
        if !self.send_ws_text(conn_id, &log_msg) {
            return false;
        }
        self.pump_catchup(conn_id);
        self.conns.contains_key(&conn_id)
    }

    fn handle_cards(&mut self, room_addr: &str, cards: &[Card]) {
        if self
            .rooms
            .get(room_addr)
            .is_some_and(|r| !r.wait.is_empty())
        {
            self.flush_room(room_addr);
        }
        let changed = match self.rooms.get_mut(room_addr) {
            Some(room) => room.apply_cards(cards),
            None => false,
        };
        if changed {
            self.again_room(room_addr);
        }
    }

    /// The lock's door changed: everyone connected to this canvas gets a fresh hello
    /// and must open again with the new key on the same connection.
    fn again_room(&mut self, room_addr: &str) {
        let visitors: Vec<usize> = match self.rooms.get_mut(room_addr) {
            Some(room) => {
                room.via.clear();
                room.live.drain().map(|(_, id)| id).collect()
            }
            None => return,
        };

        let now = Instant::now();
        for conn_id in visitors {
            let Ok(nonce) = random_b64url(18) else {
                self.initiate_ws_close(conn_id, 1011);
                continue;
            };
            let hello = encode_hello(&nonce, &self.config.name, &self.id);
            if let Some(conn) = self.conns.get_mut(&conn_id) {
                if let ConnState::Ws(ws) = &mut conn.state {
                    // Keep `ws.me` set so messages sent before the visitor saw the new hello are ignored.
                    ws.room = None;
                    ws.catchup_from = None;
                    ws.behind = None;
                    ws.hall = None;
                    ws.tabs = 0;
                    ws.open_tries = 0;
                    ws.card_tries = 0;
                    ws.nonce = nonce;
                    ws.auth_deadline = Some(now + AUTH_TIMEOUT);
                } else {
                    continue;
                }
            } else {
                continue;
            }
            let _ = self.send_ws_text(conn_id, &hello);
        }
    }

    fn pump_hall(&mut self, conn_id: usize) {
        loop {
            let (room_addr, from) = match self.conns.get(&conn_id) {
                Some(conn) => {
                    if conn.pending_write_len() >= CATCHUP_HIGH_WATER {
                        return;
                    }
                    match &conn.state {
                        ConnState::Ws(ws) => match &ws.hall {
                            Some(h) => (h.room.clone(), h.next_idx),
                            None => return,
                        },
                        _ => return,
                    }
                }
                None => return,
            };

            let chunk_res = {
                let Some(room) = self.rooms.get(&room_addr) else {
                    self.initiate_ws_close(conn_id, 1011);
                    return;
                };
                room.read_hall_chunk(from)
            };

            match chunk_res {
                Err(e) => {
                    eprintln!("read hall: {e}");
                    self.initiate_ws_close(conn_id, 1011);
                    return;
                }
                Ok(HallChunk::More(json, next_idx)) => {
                    if let Some(conn) = self.conns.get_mut(&conn_id) {
                        if let ConnState::Ws(ws) = &mut conn.state {
                            ws.hall = Some(HallState {
                                room: room_addr,
                                next_idx,
                            });
                        }
                    }
                    if !self.send_ws_text(conn_id, &json) {
                        return;
                    }
                }
                Ok(HallChunk::End(json)) => {
                    if let Some(conn) = self.conns.get_mut(&conn_id) {
                        if let ConnState::Ws(ws) = &mut conn.state {
                            ws.hall = None;
                        }
                    }
                    let _ = self.send_ws_text(conn_id, &json);
                    return;
                }
            }
        }
    }

    fn has_room(&self, address: &str) -> bool {
        self.rooms.contains_key(address)
            || (is_valid_key(address) && room_file_path(&self.config.dir, address).exists())
    }

    fn may_create(&self, address: &str, is_local: bool) -> bool {
        match &self.config.policy {
            Policy::Only(set) => set.contains(address),
            Policy::Open => true,
            Policy::LocalOnly => is_local,
        }
    }

    fn pump_catchup(&mut self, conn_id: usize) {
        loop {
            let (room_addr, from) = match self.conns.get(&conn_id) {
                Some(conn) => {
                    if conn.pending_write_len() >= CATCHUP_HIGH_WATER {
                        return;
                    }
                    match &conn.state {
                        ConnState::Ws(ws) => match (&ws.room, ws.catchup_from) {
                            (Some(addr), Some(idx)) => (addr.clone(), idx),
                            _ => return,
                        },
                        _ => return,
                    }
                }
                None => return,
            };

            let chunk_res = {
                let Some(room) = self.rooms.get(&room_addr) else {
                    self.initiate_ws_close(conn_id, 1011);
                    return;
                };
                room.read_catchup_chunk(from)
            };

            match chunk_res {
                Err(e) => {
                    eprintln!("read catchup: {e}");
                    self.initiate_ws_close(conn_id, 1011);
                    return;
                }
                Ok(Some((json, next_idx))) => {
                    if let Some(conn) = self.conns.get_mut(&conn_id) {
                        if let ConnState::Ws(ws) = &mut conn.state {
                            ws.catchup_from = Some(next_idx);
                        }
                    }
                    if !self.send_ws_text(conn_id, &json) {
                        return;
                    }
                }
                Ok(None) => {
                    let end_json = {
                        let Some(room) = self.rooms.get(&room_addr) else {
                            self.initiate_ws_close(conn_id, 1011);
                            return;
                        };
                        encode_end(room.entries.len(), room.marks.iter().copied())
                    };
                    if let Some(conn) = self.conns.get_mut(&conn_id) {
                        if let ConnState::Ws(ws) = &mut conn.state {
                            ws.catchup_from = None;
                        }
                    }
                    let _ = self.send_ws_text(conn_id, &end_json);
                    return;
                }
            }
        }
    }

    fn handle_put(&mut self, conn_id: usize, room_addr: &str, list: &[String]) {
        let (hit_limit, flush_now) = {
            let Some(room) = self.rooms.get_mut(room_addr) else {
                return;
            };
            let hit = room.queue_put(list, conn_id, self.config.most);
            if room.flush_at.is_none() {
                room.flush_at = Some(Instant::now() + BATCH_FLUSH_DELAY);
            }
            let immediate = room.pending_bytes.len() >= BATCH_IMMEDIATE_BYTES;
            (hit, immediate)
        };

        if hit_limit {
            let _ = self.send_ws_text(conn_id, NO_ROOM_MSG);
        }
        if flush_now {
            self.flush_room(room_addr);
        }
    }

    fn flush_room(&mut self, room_addr: &str) {
        let flush_res = {
            let Some(room) = self.rooms.get_mut(room_addr) else {
                return;
            };
            room.flush()
        };

        let batch = match flush_res {
            Ok(b) => b,
            Err(e) => {
                self.lost_room(room_addr, &e);
                return;
            }
        };

        let live_targets: Vec<usize> = self
            .rooms
            .get(room_addr)
            .map(|r| r.live.values().copied().collect())
            .unwrap_or_default();

        for item in &batch.wait {
            if item.entry_start < item.entry_end {
                let msg = encode_flushed_changes(&batch, item);
                for &target in &live_targets {
                    if target != item.from_conn
                        && self.conns.get(&target).is_some_and(|c| c.is_ws_ready())
                    {
                        let _ = self.send_ws_text(target, &msg);
                    }
                }
            }
            if !item.full && self.conns.contains_key(&item.from_conn) {
                let ok_msg = encode_ok(item.n);
                let _ = self.send_ws_text(item.from_conn, &ok_msg);
            }
        }

        // Follow machine-readable `open` parts now that the batch is safely on disk.
        if batch.entries.iter().any(|e| e.has_open) {
            let follow_res = match self.rooms.get_mut(room_addr) {
                Some(room) => room.follow_batch(&self.config.dir, &batch),
                None => return,
            };
            match follow_res {
                Ok(true) => self.again_room(room_addr),
                Ok(false) => {}
                Err(e) => self.lost_room(room_addr, &e),
            }
        }
        // `batch` drops here: zero sealed changes retained in memory.
    }

    fn lost_room(&mut self, room_addr: &str, e: &io::Error) {
        eprintln!("This machine could not save: {e}");
        let victims: Vec<usize> = self
            .rooms
            .remove(room_addr)
            .map(|r| r.live.into_values().collect())
            .unwrap_or_default();
        for vid in victims {
            self.initiate_ws_close(vid, 1011);
        }
    }

    fn handle_say(
        &mut self,
        conn_id: usize,
        room_addr: &str,
        say: &str,
        sid: &str,
        n: i64,
        to: Option<&str>,
    ) {
        let own_sid = match self.conns.get(&conn_id).map(|c| &c.state) {
            Some(ConnState::Ws(ws)) => match ws.sid.as_deref() {
                Some(s) => s.to_owned(),
                None => return,
            },
            _ => return,
        };

        if sid != own_sid {
            // Proxied tab speaking through this visitor.
            let can_register = {
                let Some(room) = self.rooms.get(room_addr) else {
                    return;
                };
                if room.live.contains_key(sid) {
                    return;
                }
                match room.via.get(sid) {
                    Some(&by) if by != conn_id => return,
                    Some(_) => false,
                    None => true,
                }
            };
            if can_register {
                if let Some(conn) = self.conns.get_mut(&conn_id) {
                    if let ConnState::Ws(ws) = &mut conn.state {
                        if ws.tabs >= MAX_TABS_PER_CONN {
                            return;
                        }
                        ws.tabs += 1;
                    }
                }
                if let Some(room) = self.rooms.get_mut(room_addr) {
                    room.via.insert(sid.to_owned(), conn_id);
                }
            }
        }

        let payload = encode_say(say, sid, n, to);
        if let Some(dest) = to.filter(|t| !t.is_empty()) {
            let target = self
                .rooms
                .get(room_addr)
                .and_then(|r| r.live.get(dest).or_else(|| r.via.get(dest)).copied());
            if let Some(tid) = target {
                if self.conns.get(&tid).is_some_and(|c| c.is_ws_ready()) {
                    let _ = self.send_ws_text(tid, &payload);
                }
            }
        } else {
            let targets: Vec<usize> = self
                .rooms
                .get(room_addr)
                .map(|r| r.live.values().copied().collect())
                .unwrap_or_default();
            for tid in targets {
                if tid != conn_id && self.conns.get(&tid).is_some_and(|c| c.is_ws_ready()) {
                    let _ = self.send_ws_text(tid, &payload);
                }
            }
        }
    }

    fn send_ws_text(&mut self, conn_id: usize, payload: &[u8]) -> bool {
        let mut frame = Vec::with_capacity(payload.len() + 10);
        write_frame(&mut frame, OP_TEXT, payload);
        self.queue_write(conn_id, &frame)
    }

    /// Writes `data` directly if possible, buffering any unsent remainder.
    /// Drops slow readers once `MAX_WRITE_BUF` (16 MB) is exceeded.
    /// Returns `true` if the connection remains alive.
    fn queue_write(&mut self, conn_id: usize, data: &[u8]) -> bool {
        if data.is_empty() {
            return self.conns.contains_key(&conn_id);
        }

        let Some(conn) = self.conns.get_mut(&conn_id) else {
            return false;
        };

        let pending = conn.pending_write_len();
        if pending.saturating_add(data.len()) > MAX_WRITE_BUF {
            // Slow reader exceeded 16 MB backpressure limit: drop immediately!
            self.drop_conn(conn_id);
            return false;
        }

        let mut offset = 0usize;
        if pending == 0 {
            while offset < data.len() {
                match conn.stream.write(&data[offset..]) {
                    Ok(0) => {
                        self.drop_conn(conn_id);
                        return false;
                    }
                    Ok(w) => offset += w,
                    Err(e) if e.kind() == io::ErrorKind::WouldBlock => break,
                    Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                    Err(_) => {
                        self.drop_conn(conn_id);
                        return false;
                    }
                }
            }
        }

        if offset < data.len() {
            if conn.write_pos == conn.write_buf.len() {
                conn.write_buf.clear();
                conn.write_pos = 0;
            }
            conn.write_buf.extend_from_slice(&data[offset..]);
            if !conn.registered_writable {
                let token = Token(CONN_TOKEN_BASE + conn_id);
                if self
                    .poll
                    .registry()
                    .reregister(
                        &mut conn.stream,
                        token,
                        Interest::READABLE | Interest::WRITABLE,
                    )
                    .is_ok()
                {
                    conn.registered_writable = true;
                }
            }
        }

        true
    }

    fn handle_writable(&mut self, conn_id: usize) {
        let drained = {
            let Some(conn) = self.conns.get_mut(&conn_id) else {
                return;
            };
            while conn.write_pos < conn.write_buf.len() {
                match conn.stream.write(&conn.write_buf[conn.write_pos..]) {
                    Ok(0) => {
                        self.drop_conn(conn_id);
                        return;
                    }
                    Ok(w) => conn.write_pos += w,
                    Err(e) if e.kind() == io::ErrorKind::WouldBlock => break,
                    Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                    Err(_) => {
                        self.drop_conn(conn_id);
                        return;
                    }
                }
            }

            if conn.write_pos == conn.write_buf.len() {
                conn.write_buf.clear();
                conn.write_pos = 0;
                if conn.write_buf.capacity() > 16_384 {
                    conn.write_buf = Vec::new();
                }
                true
            } else {
                if conn.write_pos >= 8192 {
                    conn.write_buf.drain(..conn.write_pos);
                    conn.write_pos = 0;
                }
                false
            }
        };

        if !drained {
            return;
        }

        let state_kind = match self.conns.get(&conn_id).map(|c| &c.state) {
            Some(ConnState::HttpRespond { .. }) => 1,
            Some(ConnState::Ws(ws)) if ws.catchup_from.is_some() => 2,
            Some(ConnState::Ws(ws)) if ws.hall.is_some() => 5,
            Some(ConnState::Closing { fin_sent, .. }) => {
                if !fin_sent {
                    3
                } else {
                    4
                }
            }
            Some(_) => 4,
            None => return,
        };

        match state_kind {
            1 => self.pump_http_file(conn_id),
            2 => self.pump_catchup(conn_id),
            5 => self.pump_hall(conn_id),
            3 => {
                if let Some(conn) = self.conns.get_mut(&conn_id) {
                    let _ = conn.stream.shutdown(Shutdown::Write);
                    if let ConnState::Closing { fin_sent, .. } = &mut conn.state {
                        *fin_sent = true;
                    }
                }
            }
            _ => {}
        }

        // If still alive and write buffer is empty, unregister WRITABLE to prevent busy epoll wakeups.
        if let Some(conn) = self.conns.get_mut(&conn_id) {
            if conn.pending_write_len() == 0 && conn.registered_writable {
                let token = Token(CONN_TOKEN_BASE + conn_id);
                let _ = self
                    .poll
                    .registry()
                    .reregister(&mut conn.stream, token, Interest::READABLE);
                conn.registered_writable = false;
            }
        }
    }

    fn initiate_ws_close(&mut self, conn_id: usize, code: u16) {
        self.detach_from_room(conn_id);

        let close_frame = encode_close_frame(code);
        if let Some(conn) = self.conns.get_mut(&conn_id) {
            if matches!(conn.state, ConnState::Closing { .. }) {
                return;
            }
            conn.state = ConnState::Closing {
                deadline: Instant::now() + CLOSE_GRACE_TIMEOUT,
                fin_sent: false,
            };
        } else {
            return;
        }

        if self.queue_write(conn_id, &close_frame) {
            if let Some(conn) = self.conns.get_mut(&conn_id) {
                if conn.pending_write_len() == 0 {
                    let _ = conn.stream.shutdown(Shutdown::Write);
                    if let ConnState::Closing { fin_sent, .. } = &mut conn.state {
                        *fin_sent = true;
                    }
                }
            }
        }
    }

    fn drop_conn(&mut self, conn_id: usize) {
        self.detach_from_room(conn_id);
        if let Some(mut conn) = self.conns.remove(&conn_id) {
            let _ = self.poll.registry().deregister(&mut conn.stream);
        }
    }

    /// Removes `conn_id` from its room's `live`/`via` maps and notifies remaining members `{out: sid}`.
    fn detach_from_room(&mut self, conn_id: usize) {
        let info = match self.conns.get_mut(&conn_id).map(|c| &mut c.state) {
            Some(ConnState::Ws(ws)) => {
                let was_ready = ws.catchup_from.is_none();
                match (ws.room.take(), ws.sid.take()) {
                    (Some(room_addr), Some(sid)) => Some((room_addr, sid, was_ready)),
                    _ => None,
                }
            }
            _ => None,
        };

        let Some((room_addr, sid, was_ready)) = info else {
            return;
        };

        let (notify_targets, out_sids) = {
            let Some(room) = self.rooms.get_mut(&room_addr) else {
                return;
            };
            if room.live.get(&sid) != Some(&conn_id) {
                return;
            }
            room.live.remove(&sid);
            let mut out = vec![sid];
            let proxied: Vec<String> = room
                .via
                .iter()
                .filter_map(|(k, &by)| if by == conn_id { Some(k.clone()) } else { None })
                .collect();
            for p in proxied {
                room.via.remove(&p);
                out.push(p);
            }
            let targets: Vec<usize> = room.live.values().copied().collect();
            (targets, out)
        };

        if was_ready {
            for target in notify_targets {
                if self.conns.get(&target).is_some_and(|c| c.is_ws_ready()) {
                    for s in &out_sids {
                        let msg = encode_out(s);
                        let _ = self.send_ws_text(target, &msg);
                    }
                }
            }
        }
    }
}

type Listeners = (
    TcpListener,
    Option<TcpListener>,
    Option<UdpSocket>,
    Option<UdpSocket>,
    u16,
);

/// UDP only helps browsers find a direct way to each other. If another program has the port,
/// everything else still works, so that is said and never stops the start.
fn bind_tcp_and_udp(port: u16) -> io::Result<Listeners> {
    let mut left = if port == 0 { 8 } else { 1 };
    loop {
        left -= 1;
        let (tcp_primary, tcp_v4, actual_port) = bind_tcp(port)?;
        match bind_udp(actual_port) {
            Ok((udp, udp_v4)) => return Ok((tcp_primary, tcp_v4, Some(udp), udp_v4, actual_port)),
            Err(_) if left > 0 => continue,
            Err(e) => {
                eprintln!(
                    "holder: UDP port {actual_port} cannot be used ({e}), so browsers get no help in finding a direct way to each other. Everything else works."
                );
                return Ok((tcp_primary, tcp_v4, None, None, actual_port));
            }
        }
    }
}

fn bind_tcp(port: u16) -> io::Result<(TcpListener, Option<TcpListener>, u16)> {
    let v6_addr = SocketAddr::new(IpAddr::V6(Ipv6Addr::UNSPECIFIED), port);
    match TcpListener::bind(v6_addr) {
        Ok(v6) => {
            let actual_port = v6.local_addr()?.port();
            // On dual-stack systems (bindv6only=0), binding IPv4 on the same port returns AddrInUse,
            // which we ignore. On bindv6only=1 systems, binding IPv4 succeeds and we poll both.
            let v4_addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), actual_port);
            let v4 = match TcpListener::bind(v4_addr) {
                Ok(l) => Some(l),
                Err(_) => None,
            };
            Ok((v6, v4, actual_port))
        }
        Err(e) if e.kind() == io::ErrorKind::AddrInUse => Err(e),
        Err(_) => {
            let v4_addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), port);
            let v4 = TcpListener::bind(v4_addr)?;
            let actual_port = v4.local_addr()?.port();
            Ok((v4, None, actual_port))
        }
    }
}

fn bind_udp(port: u16) -> io::Result<(UdpSocket, Option<UdpSocket>)> {
    let v6_addr = SocketAddr::new(IpAddr::V6(Ipv6Addr::UNSPECIFIED), port);
    match UdpSocket::bind(v6_addr) {
        Ok(v6) => {
            let v4_addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), port);
            let v4 = match UdpSocket::bind(v4_addr) {
                Ok(u) => Some(u),
                Err(_) => None,
            };
            Ok((v6, v4))
        }
        Err(e) if e.kind() == io::ErrorKind::AddrInUse => Err(e),
        Err(_) => {
            let v4_addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), port);
            let v4 = UdpSocket::bind(v4_addr)?;
            Ok((v4, None))
        }
    }
}
