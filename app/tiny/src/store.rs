//! On-disk canvas storage (`ADDRESS.space`).
//! Keeps only compact per-entry metadata (9-byte mark, 12-byte head hash, byte offset, flags)
//! in memory; reads sealed changes back from disk on demand and batches concurrent writes
//! into a single `fdatasync`.

use std::collections::{HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::os::unix::fs::{FileExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::time::Instant;

use sha2::{Digest, Sha256};

use crate::b64::encode_url;
use crate::door::{
    compute_head, drop_counts, emptied_bytes, follows, is_valid_key, is_word_dash_byte, next_lock,
    order_counts, parse_change_parts, parse_open_part, Card, Lock, PartName, MAX_CHANGE_LEN,
};
use crate::shelf::Shelf;

pub const CATCHUP_CHUNK_BYTES: usize = 500_000;

/// Compute the 9-byte mark (first 9 bytes of SHA-256 -> exact 12-char base64url).
#[inline]
pub fn compute_mark(bytes: &[u8]) -> [u8; 9] {
    let digest = Sha256::digest(bytes);
    let mut out = [0u8; 9];
    out.copy_from_slice(&digest[..9]);
    out
}

/// A name this machine keeps for as long as it keeps its folder, whatever its address becomes.
pub fn machine_id(dir: &Path) -> io::Result<String> {
    let file = dir.join("id");
    if let Ok(text) = std::fs::read_to_string(&file) {
        let id = text.trim();
        if (6..=20).contains(&id.len())
            && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        {
            return Ok(id.to_owned());
        }
    }
    let mut id = random_b64url(9)?;
    id.truncate(10);
    std::fs::write(&file, format!("{id}\n"))?;
    Ok(id)
}

pub fn random_b64url(n_bytes: usize) -> io::Result<String> {
    let mut buf = vec![0u8; n_bytes];
    getrandom::getrandom(&mut buf).map_err(|e| io::Error::other(e.to_string()))?;
    Ok(encode_url(&buf))
}

#[derive(Debug, Clone, Copy)]
pub struct Entry {
    pub offset: u64,
    pub len: u32,
    pub mark: [u8; 9],
    pub head: [u8; 12],
    pub has_body: bool,
    pub has_open: bool,
}

#[derive(Debug, Clone, Copy)]
pub struct PendingEntry {
    pub buf_offset: usize,
    pub len: u32,
    pub mark: [u8; 9],
    pub head: [u8; 12],
    pub has_body: bool,
    pub has_open: bool,
}

#[derive(Debug, Clone, Copy)]
pub struct PendingWait {
    pub from_conn: usize,
    pub entry_start: usize,
    pub entry_end: usize,
    pub n: usize,
    pub full: bool,
}

pub struct FlushedBatch {
    pub wait: Vec<PendingWait>,
    pub entries: Vec<PendingEntry>,
    pub bytes: Vec<u8>,
}

pub enum HallChunk {
    More(Vec<u8>, usize),
    End(Vec<u8>),
}

/// Parses `/^log ([\w-]+) ([\w-]{43}) ([\w-]{43})$/`.
fn parse_top_line(line: &[u8]) -> Option<(String, String, String)> {
    let rest = line.strip_prefix(b"log ")?;
    let mut parts = rest.split(|&b| b == b' ');
    let (Some(name), Some(root), Some(door0), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return None;
    };
    if name.is_empty()
        || !name.iter().all(|&b| is_word_dash_byte(b))
        || root.len() != 43
        || !root.iter().all(|&b| is_word_dash_byte(b))
        || door0.len() != 43
        || !door0.iter().all(|&b| is_word_dash_byte(b))
    {
        return None;
    }
    Some((
        String::from_utf8(name.to_vec()).ok()?,
        String::from_utf8(root.to_vec()).ok()?,
        String::from_utf8(door0.to_vec()).ok()?,
    ))
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum ScanPhase {
    Kid,
    Head,
    Body,
    Open,
    Invalid,
}

/// Streaming validator + hasher for `kid.head.body[.open]` lines on disk.
struct LineScanner {
    phase: ScanPhase,
    kid_len: usize,
    head_len: usize,
    body_len: usize,
    open_len: usize,
    total_len: u64,
    mark_hasher: Sha256,
    head_hasher: Sha256,
}

impl LineScanner {
    fn new() -> Self {
        Self {
            phase: ScanPhase::Kid,
            kid_len: 0,
            head_len: 0,
            body_len: 0,
            open_len: 0,
            total_len: 0,
            mark_hasher: Sha256::new(),
            head_hasher: Sha256::new(),
        }
    }

    fn feed(&mut self, mut seg: &[u8]) {
        self.total_len = self.total_len.saturating_add(seg.len() as u64);
        if self.phase == ScanPhase::Invalid {
            return;
        }
        if self.total_len > MAX_CHANGE_LEN as u64 {
            self.phase = ScanPhase::Invalid;
            return;
        }
        while !seg.is_empty() {
            match self.phase {
                ScanPhase::Invalid => return,
                ScanPhase::Kid => {
                    let (chunk, dot) = match seg.iter().position(|&b| b == b'.') {
                        Some(i) => (&seg[..i], true),
                        None => (seg, false),
                    };
                    if !chunk.iter().all(|&b| is_word_dash_byte(b))
                        || self.kid_len + chunk.len() > 12
                    {
                        self.phase = ScanPhase::Invalid;
                        return;
                    }
                    if !chunk.is_empty() {
                        self.kid_len += chunk.len();
                        self.mark_hasher.update(chunk);
                        self.head_hasher.update(chunk);
                    }
                    if dot {
                        if self.kid_len != 12 {
                            self.phase = ScanPhase::Invalid;
                            return;
                        }
                        self.mark_hasher.update(b".");
                        self.head_hasher.update(b".");
                        self.phase = ScanPhase::Head;
                        seg = &seg[chunk.len() + 1..];
                    } else {
                        return;
                    }
                }
                ScanPhase::Head => {
                    let (chunk, dot) = match seg.iter().position(|&b| b == b'.') {
                        Some(i) => (&seg[..i], true),
                        None => (seg, false),
                    };
                    if !chunk.iter().all(|&b| is_word_dash_byte(b)) {
                        self.phase = ScanPhase::Invalid;
                        return;
                    }
                    if !chunk.is_empty() {
                        self.head_len += chunk.len();
                        self.mark_hasher.update(chunk);
                        self.head_hasher.update(chunk);
                    }
                    if dot {
                        if self.head_len < 40 {
                            self.phase = ScanPhase::Invalid;
                            return;
                        }
                        self.mark_hasher.update(b".");
                        self.phase = ScanPhase::Body;
                        seg = &seg[chunk.len() + 1..];
                    } else {
                        return;
                    }
                }
                ScanPhase::Body => {
                    let (chunk, dot) = match seg.iter().position(|&b| b == b'.') {
                        Some(i) => (&seg[..i], true),
                        None => (seg, false),
                    };
                    if !chunk.iter().all(|&b| is_word_dash_byte(b)) {
                        self.phase = ScanPhase::Invalid;
                        return;
                    }
                    if !chunk.is_empty() {
                        self.body_len += chunk.len();
                        self.mark_hasher.update(chunk);
                    }
                    if dot {
                        self.mark_hasher.update(b".");
                        self.phase = ScanPhase::Open;
                        seg = &seg[chunk.len() + 1..];
                    } else {
                        return;
                    }
                }
                ScanPhase::Open => {
                    if !seg.iter().all(|&b| is_word_dash_byte(b)) {
                        self.phase = ScanPhase::Invalid;
                        return;
                    }
                    self.open_len += seg.len();
                    self.mark_hasher.update(seg);
                    return;
                }
            }
        }
    }

    fn finish_and_reset(&mut self, offset: u64) -> Option<Entry> {
        let valid = (self.phase == ScanPhase::Body
            || (self.phase == ScanPhase::Open && self.open_len > 0))
            && self.total_len <= MAX_CHANGE_LEN as u64;
        let out = if valid {
            let md = self.mark_hasher.finalize_reset();
            let hd = self.head_hasher.finalize_reset();
            let mut mark = [0u8; 9];
            mark.copy_from_slice(&md[..9]);
            let mut head = [0u8; 12];
            head.copy_from_slice(&hd[..12]);
            Some(Entry {
                offset,
                len: self.total_len as u32,
                mark,
                head,
                has_body: self.body_len > 0,
                has_open: self.open_len > 0,
            })
        } else {
            self.mark_hasher.reset();
            self.head_hasher.reset();
            None
        };
        self.phase = ScanPhase::Kid;
        self.kid_len = 0;
        self.head_len = 0;
        self.body_len = 0;
        self.open_len = 0;
        self.total_len = 0;
        out
    }
}

/// Replaces `path` atomically by writing a sibling `.new` file, calling `fsync`, and renaming.
fn replace_file_with<F>(dir: &Path, address: &str, path: &Path, write_fn: F) -> io::Result<()>
where
    F: FnOnce(&mut File) -> io::Result<()>,
{
    let tmp_path = dir.join(format!("{address}.space.new"));
    let res = (|| -> io::Result<()> {
        let mut tmp = OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(&tmp_path)?;
        write_fn(&mut tmp)?;
        tmp.sync_all()?;
        Ok(())
    })();
    if let Err(e) = res {
        let _ = fs::remove_file(&tmp_path);
        return Err(e);
    }
    fs::rename(&tmp_path, path)
}

pub struct Room {
    pub address: String,
    pub log: String,
    pub top: String,
    pub lock: Lock,
    /// Former doors that were once current on this canvas (current door is never in this set).
    pub doors: HashSet<String>,
    /// 12-byte head hashes of changes whose bodies have been erased.
    pub gone: HashSet<[u8; 12]>,
    /// 43-char names of file parts erased for good (never stored again).
    pub freed: HashSet<PartName>,
    /// On-disk file parts in `ADDRESS.files/`.
    pub shelf: Shelf,
    pub file: File,
    pub file_len: u64,
    pub entries: Vec<Entry>,
    pub marks: HashSet<[u8; 9]>,
    pub size: u64,
    /// `sid -> conn_id` for connected visitors.
    pub live: HashMap<String, usize>,
    /// `proxied_sid -> conn_id` for browser tabs speaking through one visitor.
    pub via: HashMap<String, usize>,
    /// Unflushed write batch (short-lived: cleared at every 5ms `flush`).
    pub pending_bytes: Vec<u8>,
    pub pending_entries: Vec<PendingEntry>,
    pub pending_marks: HashSet<[u8; 9]>,
    pub pending_size: u64,
    pub wait: Vec<PendingWait>,
    pub flush_at: Option<Instant>,
    pub idle_since: Option<Instant>,
}

impl Room {
    /// Opens or creates `ADDRESS.space`, indexing existing lines without keeping change bodies
    /// in RAM, migrating files that lack `log NAME ROOT DOOR0`, and replaying lock/erase/drop records.
    pub fn open(
        dir: &Path,
        address: &str,
        began: Option<(&str, &str)>,
        files_limit: u64,
    ) -> io::Result<Self> {
        if !is_valid_key(address) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "invalid canvas address",
            ));
        }
        let path = room_file_path(dir, address);
        let shelf_dir = shelf_dir_path(dir, address);

        if !path.exists() {
            let Some((root, door0)) = began else {
                return Err(io::Error::other("nobody said how this canvas began"));
            };
            let new_log = random_b64url(9)?;
            let top = format!("log {new_log} {root} {door0}\n");
            replace_file_with(dir, address, &path, |f| f.write_all(top.as_bytes()))?;
            let file = OpenOptions::new()
                .read(true)
                .write(true)
                .mode(0o600)
                .open(&path)?;
            let file_len = top.len() as u64;
            return Ok(Self::new_loaded(
                address.to_owned(),
                new_log,
                top,
                Lock::first(root.to_owned(), door0.to_owned()),
                Shelf::open(shelf_dir, files_limit),
                file,
                file_len,
                Vec::new(),
                HashSet::new(),
                0,
            ));
        }

        let mut rf = File::open(&path)?;
        let meta = rf.metadata()?;
        if !meta.is_file() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "canvas path is not a regular file",
            ));
        }
        let total_len = meta.len();

        let mut entries: Vec<Entry> = Vec::new();
        let mut marks: HashSet<[u8; 9]> = HashSet::new();
        let mut size: u64 = 0;
        let mut top_parsed: Option<(String, String, String)> = None;

        // Stream-scan file in 64 KB chunks.
        let mut buf = vec![0u8; 65_536];
        let mut pos: u64 = 0;
        let mut line_num: usize = 0;
        let mut line_start: u64 = 0;
        let mut line_len: u64 = 0;
        let mut first_line_head: Vec<u8> = Vec::with_capacity(128);
        let mut scanner = LineScanner::new();

        loop {
            let n = rf.read(&mut buf)?;
            if n == 0 {
                break;
            }
            let mut slice = &buf[..n];
            while !slice.is_empty() {
                if let Some(nl) = slice.iter().position(|&b| b == b'\n') {
                    let seg = &slice[..nl];
                    if !seg.is_empty() {
                        if line_num == 0 && first_line_head.len() < 512 {
                            let take = (512 - first_line_head.len()).min(seg.len());
                            first_line_head.extend_from_slice(&seg[..take]);
                        }
                        scanner.feed(seg);
                        line_len += seg.len() as u64;
                    }
                    let nl_pos = pos + nl as u64;

                    let entry = scanner.finish_and_reset(line_start);
                    if line_num == 0 && line_len <= 512 {
                        if let Some(parsed) = parse_top_line(&first_line_head) {
                            top_parsed = Some(parsed);
                        } else if let Some(e) = entry {
                            if marks.insert(e.mark) {
                                size = size.saturating_add(e.len as u64);
                                entries.push(e);
                            }
                        }
                    } else if let Some(e) = entry {
                        if marks.insert(e.mark) {
                            size = size.saturating_add(e.len as u64);
                            entries.push(e);
                        }
                    }

                    line_num += 1;
                    line_start = nl_pos + 1;
                    line_len = 0;
                    pos = nl_pos + 1;
                    slice = &slice[nl + 1..];
                } else {
                    if line_num == 0 && first_line_head.len() < 512 {
                        let take = (512 - first_line_head.len()).min(slice.len());
                        first_line_head.extend_from_slice(&slice[..take]);
                    }
                    scanner.feed(slice);
                    line_len += slice.len() as u64;
                    pos += slice.len() as u64;
                    break;
                }
            }
        }

        let (final_log, top, lock, file, file_len) = match top_parsed {
            Some((log_name, root, door0)) => {
                drop(rf);
                let top = format!("log {log_name} {root} {door0}\n");
                let file = OpenOptions::new()
                    .read(true)
                    .write(true)
                    .mode(0o600)
                    .open(&path)?;
                // Drop a torn trailing line (write cut off by a crash without '\n').
                let file_len = if line_start < total_len {
                    file.set_len(line_start)?;
                    file.sync_data()?;
                    line_start
                } else {
                    total_len
                };
                (log_name, top, Lock::first(root, door0), file, file_len)
            }
            None => {
                let Some((root, door0)) = began else {
                    return Err(io::Error::other("nobody said how this canvas began"));
                };
                let new_log = random_b64url(9)?;
                let top = format!("log {new_log} {root} {door0}\n");
                let mut new_offset = top.len() as u64;
                replace_file_with(dir, address, &path, |tmp| {
                    tmp.write_all(top.as_bytes())?;
                    let mut scratch = Vec::new();
                    for e in &mut entries {
                        scratch.resize(e.len as usize, 0);
                        rf.read_exact_at(&mut scratch, e.offset)?;
                        tmp.write_all(&scratch)?;
                        tmp.write_all(b"\n")?;
                        e.offset = new_offset;
                        new_offset += e.len as u64 + 1;
                    }
                    Ok(())
                })?;
                drop(rf);
                let file = OpenOptions::new()
                    .read(true)
                    .write(true)
                    .mode(0o600)
                    .open(&path)?;
                (
                    new_log,
                    top,
                    Lock::first(root.to_owned(), door0.to_owned()),
                    file,
                    new_offset,
                )
            }
        };

        let mut room = Self::new_loaded(
            address.to_owned(),
            final_log,
            top,
            lock,
            Shelf::open(shelf_dir, files_limit),
            file,
            file_len,
            entries,
            marks,
            size,
        );

        // Work out the lock and erased heads again from every open part in file order.
        let mut scratch = Vec::new();
        for i in 0..room.entries.len() {
            if !room.entries[i].has_open {
                continue;
            }
            let e = room.entries[i];
            scratch.resize(e.len as usize, 0);
            room.file.read_exact_at(&mut scratch, e.offset)?;
            if let Some(p) = parse_change_parts(&scratch) {
                room.follow_open(p.open);
            }
        }
        if !room.gone.is_empty() {
            room.empty(dir)?;
        }

        Ok(room)
    }

    #[allow(clippy::too_many_arguments)]
    fn new_loaded(
        address: String,
        log: String,
        top: String,
        lock: Lock,
        shelf: Shelf,
        file: File,
        file_len: u64,
        entries: Vec<Entry>,
        marks: HashSet<[u8; 9]>,
        size: u64,
    ) -> Self {
        Self {
            address,
            log,
            top,
            lock,
            doors: HashSet::new(),
            gone: HashSet::new(),
            freed: HashSet::new(),
            shelf,
            file,
            file_len,
            entries,
            marks,
            size,
            live: HashMap::new(),
            via: HashMap::new(),
            pending_bytes: Vec::new(),
            pending_entries: Vec::new(),
            pending_marks: HashSet::new(),
            pending_size: 0,
            wait: Vec::new(),
            flush_at: None,
            idle_since: None,
        }
    }

    pub fn has_mark(&self, mark: &[u8; 9]) -> bool {
        self.marks.contains(mark) || self.pending_marks.contains(mark)
    }

    pub fn total_size(&self) -> u64 {
        self.size.saturating_add(self.pending_size)
    }

    /// Moves the lock to `next` and remembers the previous door so old members can catch up.
    pub fn turn(&mut self, next: Option<Lock>) {
        if let Some(lock) = next {
            let prev = std::mem::replace(&mut self.lock, lock);
            self.doors.insert(prev.door);
            self.doors.remove(&self.lock.door);
        }
    }

    fn follow_open(&mut self, open_b64: &[u8]) {
        let Some(part) = parse_open_part(open_b64) else {
            return;
        };
        if let Some(ref card) = part.card {
            self.turn(next_lock(&self.address, &self.lock, card));
        }
        if let Some(ref order) = part.erase {
            if order_counts(&self.address, &self.lock, order) {
                for &h in &order.heads {
                    self.gone.insert(h);
                }
            }
        }
        if let Some(ref drop_order) = part.drop {
            if drop_counts(&self.address, &self.lock, drop_order) {
                for &h in &drop_order.parts {
                    self.freed.insert(h);
                }
                self.shelf.drop_parts(&drop_order.parts);
            }
        }
    }

    /// Follows any `open` parts in a freshly flushed batch, emptying erased bodies on disk.
    /// Returns `Ok(true)` if `self.lock.door` changed.
    pub fn follow_batch(&mut self, dir: &Path, batch: &FlushedBatch) -> io::Result<bool> {
        let old_door = self.lock.door.clone();
        let had_gone = self.gone.len();
        for pe in &batch.entries {
            if !pe.has_open {
                continue;
            }
            let start = pe.buf_offset;
            let end = start + pe.len as usize;
            if let Some(bytes) = batch.bytes.get(start..end) {
                if let Some(p) = parse_change_parts(bytes) {
                    self.follow_open(p.open);
                }
            }
        }
        if self.gone.len() > had_gone {
            self.empty(dir)?;
        }
        Ok(self.lock.door != old_door)
    }

    /// Applies cards sent by a visitor whose door is not known here yet. Cards that do not hold
    /// are passed over, at most `most` of them: an older program also brings what somebody else
    /// in the canvas has forged. Returns whether the lock's door changed, and how many were forged.
    pub fn apply_cards(&mut self, cards: &[Card], most: u16) -> (bool, u16) {
        let old_door = self.lock.door.clone();
        let mut forged = 0;
        for c in cards {
            if forged >= most {
                break;
            }
            if !follows(&self.lock, c) {
                continue;
            }
            match next_lock(&self.address, &self.lock, c) {
                None => forged += 1,
                next => self.turn(next),
            }
        }
        (self.lock.door != old_door, forged)
    }

    /// Drops the content of erased changes on disk too, rewriting atomically with the
    /// same order and same number of lines so member cursors stay valid.
    pub fn empty(&mut self, dir: &Path) -> io::Result<()> {
        let any_hit = self
            .entries
            .iter()
            .any(|e| e.has_body && self.gone.contains(&e.head));
        if !any_hit {
            return Ok(());
        }

        let path = room_file_path(dir, &self.address);
        let mut new_entries = Vec::with_capacity(self.entries.len());
        let mut new_size: u64 = 0;
        let mut new_offset = self.top.len() as u64;
        let mut mark_updates: Vec<([u8; 9], [u8; 9])> = Vec::new();

        replace_file_with(dir, &self.address, &path, |tmp| {
            tmp.write_all(self.top.as_bytes())?;
            let mut scratch = Vec::new();
            for &e in &self.entries {
                scratch.resize(e.len as usize, 0);
                self.file.read_exact_at(&mut scratch, e.offset)?;
                if e.has_body && self.gone.contains(&e.head) {
                    if let Some(emptied) = emptied_bytes(&scratch) {
                        tmp.write_all(&emptied)?;
                        tmp.write_all(b"\n")?;
                        let new_mark = compute_mark(&emptied);
                        mark_updates.push((e.mark, new_mark));
                        let len = emptied.len() as u32;
                        new_entries.push(Entry {
                            offset: new_offset,
                            len,
                            mark: new_mark,
                            head: e.head,
                            has_body: false,
                            has_open: e.has_open,
                        });
                        new_offset += len as u64 + 1;
                        new_size = new_size.saturating_add(len as u64);
                        continue;
                    }
                }
                tmp.write_all(&scratch)?;
                tmp.write_all(b"\n")?;
                new_entries.push(Entry {
                    offset: new_offset,
                    ..e
                });
                new_offset += e.len as u64 + 1;
                new_size = new_size.saturating_add(e.len as u64);
            }
            Ok(())
        })?;

        let new_file = OpenOptions::new()
            .read(true)
            .write(true)
            .mode(0o600)
            .open(&path)?;

        self.file = new_file;
        self.file_len = new_offset;
        self.size = new_size;
        self.entries = new_entries;
        for &(old, _) in &mark_updates {
            self.marks.remove(&old);
        }
        for &(_, new) in &mark_updates {
            self.marks.insert(new);
        }
        Ok(())
    }

    /// Queues valid, deduplicated sealed changes for batched write + `fdatasync`.
    /// Returns `true` if the per-canvas `--most` byte limit was hit (caller sends `no`).
    pub fn queue_put(&mut self, list: &[String], from_conn: usize, most: u64) -> bool {
        let entry_start = self.pending_entries.len();
        let mut hit_limit = false;

        for s in list {
            let Some(p) = parse_change_parts(s.as_bytes()) else {
                continue;
            };
            let head = compute_head(p.kid, p.head);
            let has_open = !p.open.is_empty();
            // What was erased does not come back: keep only the emptied form.
            let emptied_buf;
            let kept: &[u8];
            let has_body: bool;
            if !p.body.is_empty() && !self.gone.is_empty() && self.gone.contains(&head) {
                let Some(e) = emptied_bytes(s.as_bytes()) else {
                    continue;
                };
                emptied_buf = e;
                kept = &emptied_buf;
                has_body = false;
            } else {
                kept = s.as_bytes();
                has_body = !p.body.is_empty();
            }

            let mark = compute_mark(kept);
            if self.has_mark(&mark) {
                continue;
            }
            let slen = kept.len() as u64;
            if self.total_size().saturating_add(slen) > most {
                hit_limit = true;
                break;
            }
            let buf_offset = self.pending_bytes.len();
            self.pending_bytes.extend_from_slice(kept);
            self.pending_bytes.push(b'\n');
            self.pending_marks.insert(mark);
            self.pending_entries.push(PendingEntry {
                buf_offset,
                len: kept.len() as u32,
                mark,
                head,
                has_body,
                has_open,
            });
            self.pending_size = self.pending_size.saturating_add(slen);
        }

        let entry_end = self.pending_entries.len();
        let n = self.entries.len() + entry_end;
        self.wait.push(PendingWait {
            from_conn,
            entry_start,
            entry_end,
            n,
            full: hit_limit,
        });
        hit_limit
    }

    /// Writes all queued changes to disk and calls `fdatasync` before updating committed state.
    /// On error, rolls back any partial write on disk and returns `Err` without committing.
    pub fn flush(&mut self) -> io::Result<FlushedBatch> {
        self.flush_at = None;
        let wait = std::mem::take(&mut self.wait);
        let pending_entries = std::mem::take(&mut self.pending_entries);
        let pending_bytes = std::mem::take(&mut self.pending_bytes);
        let pending_size = self.pending_size;
        self.pending_size = 0;
        self.pending_marks.clear();

        if !pending_bytes.is_empty() {
            let start_offset = self.file_len;
            let write_res = (|| -> io::Result<()> {
                self.file.seek(SeekFrom::Start(start_offset))?;
                self.file.write_all(&pending_bytes)?;
                self.file.sync_data()?;
                Ok(())
            })();
            if let Err(e) = write_res {
                // Best-effort rollback of any partially written bytes.
                let _ = self.file.set_len(start_offset);
                return Err(e);
            }

            self.entries.reserve(pending_entries.len());
            for pe in &pending_entries {
                self.marks.insert(pe.mark);
                self.entries.push(Entry {
                    offset: start_offset + pe.buf_offset as u64,
                    len: pe.len,
                    mark: pe.mark,
                    head: pe.head,
                    has_body: pe.has_body,
                    has_open: pe.has_open,
                });
            }
            self.file_len = start_offset + pending_bytes.len() as u64;
            self.size = self.size.saturating_add(pending_size);
        }

        Ok(FlushedBatch {
            wait,
            entries: pending_entries,
            bytes: pending_bytes,
        })
    }

    /// Reads one catch-up batch (up to ~500 KB, at least 1 entry) starting at `from`
    /// directly from disk via `pread` and formats `{"s":[...],"n":<next_from>}`.
    pub fn read_catchup_chunk(&self, from: usize) -> io::Result<Option<(Vec<u8>, usize)>> {
        let total = self.entries.len();
        if from >= total {
            return Ok(None);
        }

        let mut end = from;
        let mut batch_bytes = 0usize;
        while end < total && (batch_bytes < CATCHUP_CHUNK_BYTES || end == from) {
            batch_bytes = batch_bytes.saturating_add(self.entries[end].len as usize);
            end += 1;
        }

        let slice = &self.entries[from..end];
        let first_off = slice[0].offset;
        let last = slice[slice.len() - 1];
        let span_end = last.offset.saturating_add(last.len as u64);
        let span_len = span_end.saturating_sub(first_off);

        let mut json = Vec::with_capacity(batch_bytes + slice.len() * 3 + 32);
        json.extend_from_slice(b"{\"s\":[");

        // Fast path: one `pread` syscall covers the whole contiguous batch on disk.
        let max_span = (batch_bytes as u64).saturating_mul(2).saturating_add(65_536);
        if span_len <= max_span && span_len <= 16 * 1024 * 1024 {
            let mut raw = vec![0u8; span_len as usize];
            self.file.read_exact_at(&mut raw, first_off)?;
            for (i, e) in slice.iter().enumerate() {
                if i > 0 {
                    json.push(b',');
                }
                let rel = e
                    .offset
                    .checked_sub(first_off)
                    .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "offset underflow"))?
                    as usize;
                let end_rel = rel
                    .checked_add(e.len as usize)
                    .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "offset overflow"))?;
                let bytes = raw
                    .get(rel..end_rel)
                    .ok_or_else(|| io::Error::new(io::ErrorKind::UnexpectedEof, "corrupt entry offset"))?;
                json.push(b'"');
                json.extend_from_slice(bytes);
                json.push(b'"');
            }
        } else {
            let mut tmp = Vec::new();
            for (i, e) in slice.iter().enumerate() {
                if i > 0 {
                    json.push(b',');
                }
                tmp.resize(e.len as usize, 0);
                self.file.read_exact_at(&mut tmp, e.offset)?;
                json.push(b'"');
                json.extend_from_slice(&tmp);
                json.push(b'"');
            }
        }

        json.extend_from_slice(b"],\"n\":");
        json.extend_from_slice(end.to_string().as_bytes());
        json.push(b'}');

        Ok(Some((json, end)))
    }

    /// Reads one ~500 KB batch of entries with an `open` part (for visitors with a former door).
    /// The final chunk includes `end: true` and the current `door`.
    pub fn read_hall_chunk(&self, from: usize) -> io::Result<HallChunk> {
        let mut indices = Vec::new();
        let mut batch_bytes = 0usize;
        let mut next_idx = self.entries.len();
        let mut more = false;

        for (i, e) in self.entries.iter().enumerate().skip(from) {
            if !e.has_open {
                continue;
            }
            indices.push(i);
            batch_bytes = batch_bytes.saturating_add(e.len as usize);
            if batch_bytes > CATCHUP_CHUNK_BYTES {
                next_idx = i + 1;
                more = true;
                break;
            }
        }

        let mut json = Vec::with_capacity(batch_bytes + indices.len() * 3 + 96);
        json.extend_from_slice(b"{\"hall\":[");
        let mut tmp = Vec::new();
        for (k, &idx) in indices.iter().enumerate() {
            if k > 0 {
                json.push(b',');
            }
            let e = self.entries[idx];
            tmp.resize(e.len as usize, 0);
            self.file.read_exact_at(&mut tmp, e.offset)?;
            json.push(b'"');
            json.extend_from_slice(&tmp);
            json.push(b'"');
        }
        if more {
            json.extend_from_slice(b"]}");
            Ok(HallChunk::More(json, next_idx))
        } else {
            json.extend_from_slice(b"],\"end\":true,\"door\":\"");
            json.extend_from_slice(self.lock.door.as_bytes());
            json.extend_from_slice(b"\"}");
            Ok(HallChunk::End(json))
        }
    }
}

pub fn room_file_path(dir: &Path, address: &str) -> PathBuf {
    dir.join(format!("{address}.space"))
}

pub fn shelf_dir_path(dir: &Path, address: &str) -> PathBuf {
    dir.join(format!("{address}.files"))
}

pub fn encode_flushed_changes(batch: &FlushedBatch, item: &PendingWait) -> Vec<u8> {
    let slice = &batch.entries[item.entry_start..item.entry_end];
    let total_data: usize = slice.iter().map(|e| e.len as usize).sum();
    let mut out = Vec::with_capacity(total_data + slice.len() * 3 + 32);
    out.extend_from_slice(b"{\"s\":[");
    for (i, e) in slice.iter().enumerate() {
        if i > 0 {
            out.push(b',');
        }
        out.push(b'"');
        let start = e.buf_offset;
        let end = start + e.len as usize;
        if let Some(bytes) = batch.bytes.get(start..end) {
            out.extend_from_slice(bytes);
        }
        out.push(b'"');
    }
    out.extend_from_slice(b"],\"n\":");
    out.extend_from_slice(item.n.to_string().as_bytes());
    out.push(b'}');
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::b64::encode_url_12;
    use crate::door::address_of;
    use crate::shelf::DEFAULT_FILES_LIMIT;
    use ed25519_dalek::{Signer, SigningKey};

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join(format!("holder-store-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn keypair(seed_byte: u8) -> (SigningKey, String) {
        let sk = SigningKey::from_bytes(&[seed_byte; 32]);
        let pub_b64 = encode_url(sk.verifying_key().as_bytes());
        (sk, pub_b64)
    }

    fn make_change(tag: u8, body: &str, open_json: Option<&str>) -> String {
        let kid = format!("kid0000000{:02x}", tag);
        let head = format!("{}{:02x}", "H".repeat(38), tag);
        match open_json {
            Some(j) => format!("{kid}.{head}.{body}.{}", encode_url(j.as_bytes())),
            None => format!("{kid}.{head}.{body}"),
        }
    }

    fn sign_card_json(
        addr: &str,
        sk: &SigningKey,
        r: u64,
        n: u64,
        door: &str,
        admins: &[String],
    ) -> String {
        let mut said = format!("lock\n{addr}\n{r}\n{n}\n{door}");
        for a in admins {
            said.push('\n');
            said.push_str(a);
        }
        let by = encode_url(sk.verifying_key().as_bytes());
        let sig = encode_url(&sk.sign(said.as_bytes()).to_bytes());
        let admins_json: Vec<String> = admins.iter().map(|a| format!("\"{a}\"")).collect();
        format!(
            r#"{{"card":{{"r":{r},"n":{n},"door":"{door}","admins":[{}],"by":"{by}","sig":"{sig}"}}}}"#,
            admins_json.join(",")
        )
    }

    fn sign_erase_json(addr: &str, sk: &SigningKey, heads: &[[u8; 12]]) -> String {
        let mut msg = format!("erase\n{addr}").into_bytes();
        let mut head_strs = Vec::new();
        for h in heads {
            let enc = encode_url_12(h);
            msg.push(b'\n');
            msg.extend_from_slice(&enc);
            head_strs.push(format!("\"{}\"", std::str::from_utf8(&enc).unwrap()));
        }
        let by = encode_url(sk.verifying_key().as_bytes());
        let sig = encode_url(&sk.sign(&msg).to_bytes());
        format!(
            r#"{{"erase":{{"heads":[{}],"by":"{by}","sig":"{sig}"}}}}"#,
            head_strs.join(",")
        )
    }

    fn sign_drop_json(addr: &str, sk: &SigningKey, parts: &[PartName]) -> String {
        let mut msg = format!("drop\n{addr}").into_bytes();
        let mut part_strs = Vec::new();
        for p in parts {
            msg.push(b'\n');
            msg.extend_from_slice(p.as_bytes());
            part_strs.push(format!("\"{}\"", p.as_str()));
        }
        let by = encode_url(sk.verifying_key().as_bytes());
        let sig = encode_url(&sk.sign(&msg).to_bytes());
        format!(
            r#"{{"drop":{{"parts":[{}],"by":"{by}","sig":"{sig}"}}}}"#,
            part_strs.join(",")
        )
    }

    /// What is on the disk is read a piece at a time, and what comes over the net as a whole. Both have to find the same in it.
    #[test]
    fn test_the_scanner_and_the_parser_agree() {
        let mut seed = 0x1234_5678_9abc_def1u64;
        let mut next = move |max: usize| {
            seed ^= seed >> 12;
            seed ^= seed << 25;
            seed ^= seed >> 27;
            (seed.wrapping_mul(0x2545_f491_4f6c_dd1d) >> 33) as usize % max
        };
        let whole = format!("{}.{}.{}.{}", "k".repeat(12), "h".repeat(44), "b".repeat(20), "o".repeat(9)).into_bytes();
        let (mut good, mut bad) = (0, 0);
        for _ in 0..60_000 {
            let mut line = whole.clone();
            for _ in 0..next(4) {
                if line.is_empty() {
                    break;
                }
                let at = next(line.len());
                match next(5) {
                    0 => line[at] = b'.',
                    1 => {
                        line.remove(at);
                    }
                    2 => line.insert(at, b"._-aZ9 \r\xc3"[next(9)]),
                    3 => line.truncate(at.max(1)),
                    _ => line[at] = b'x',
                }
            }
            if line.contains(&b'\n') {
                continue;
            }
            let mut s = LineScanner::new();
            let mut at = 0;
            while at < line.len() {
                let to = (at + 1 + next(30)).min(line.len());
                s.feed(&line[at..to]);
                at = to;
            }
            let (found, parsed) = (s.finish_and_reset(7), parse_change_parts(&line));
            assert_eq!(found.is_some(), parsed.is_some(), "{}", String::from_utf8_lossy(&line));
            if let (Some(e), Some(p)) = (found, parsed) {
                good += 1;
                assert_eq!((e.len as usize, e.has_body, e.has_open), (line.len(), !p.body.is_empty(), !p.open.is_empty()));
                assert_eq!(e.head, compute_head(p.kid, p.head));
            } else {
                bad += 1;
            }
        }
        assert!(good > 5_000 && bad > 5_000, "{good} {bad}");
    }

    #[test]
    fn test_line_scanner_matches_parser_across_splits() {
        let c1 = make_change(1, "bodydata", None);
        let c2 = make_change(2, "", None);
        let c3 = make_change(3, "bodydata", Some(r#"{"give":true}"#));
        let c4 = make_change(4, "", Some(r#"{"give":true}"#));
        let bad1 = format!("{}.{}.body.", "A".repeat(12), "B".repeat(40));
        let bad2 = format!("{}.{}..", "A".repeat(12), "B".repeat(40));
        let bad3 = "log abcdef".to_owned();

        for s in [&c1, &c2, &c3, &c4, &bad1, &bad2, &bad3] {
            let expected = parse_change_parts(s.as_bytes());
            // Feed 1 byte at a time AND all at once.
            for step in [1usize, 7, s.len().max(1)] {
                let mut sc = LineScanner::new();
                for chunk in s.as_bytes().chunks(step) {
                    sc.feed(chunk);
                }
                let got = sc.finish_and_reset(42);
                match expected {
                    Some(p) => {
                        let e = got.expect("expected valid scan");
                        assert_eq!(e.offset, 42);
                        assert_eq!(e.len as usize, s.len());
                        assert_eq!(e.mark, compute_mark(s.as_bytes()));
                        assert_eq!(e.head, compute_head(p.kid, p.head));
                        assert_eq!(e.has_body, !p.body.is_empty());
                        assert_eq!(e.has_open, !p.open.is_empty());
                    }
                    None => assert!(got.is_none(), "expected invalid scan for {s}"),
                }
            }
        }
    }

    #[test]
    fn test_room_persistence_torn_recovery_and_old_header_migration() {
        let dir = temp_dir("persist");
        let (_, root) = keypair(1);
        let (_, d0) = keypair(10);
        let addr = address_of(&root, &d0);
        let c1 = make_change(1, "changeOne", None);
        let c2 = make_change(2, "changeTwo", None);

        // Creating a room without `began` fails.
        assert!(Room::open(&dir, &addr, None, DEFAULT_FILES_LIMIT).is_err());

        let mut r = Room::open(&dir, &addr, Some((&root, &d0)), DEFAULT_FILES_LIMIT).unwrap();
        let log_id = r.log.clone();
        assert_eq!(log_id.len(), 12);

        assert!(!r.queue_put(&[c1.clone(), c2.clone()], 1, 10_000));
        let batch = r.flush().unwrap();
        assert_eq!(batch.wait.len(), 1);
        assert_eq!(r.entries.len(), 2);

        // Simulate crash leaving a torn write without newline.
        let path = room_file_path(&dir, &addr);
        let mut f = OpenOptions::new().append(true).open(&path).unwrap();
        f.write_all(b"AAAAcutoff").unwrap();
        drop(f);
        drop(r);

        // Reloading with `began = None` works because first line has `log NAME ROOT DOOR0`.
        let r2 = Room::open(&dir, &addr, None, DEFAULT_FILES_LIMIT).unwrap();
        assert_eq!(r2.log, log_id);
        assert_eq!(r2.entries.len(), 2);
        let (chunk, next) = r2.read_catchup_chunk(0).unwrap().unwrap();
        assert_eq!(next, 2);
        assert_eq!(
            std::str::from_utf8(&chunk).unwrap(),
            format!(r#"{{"s":["{c1}","{c2}"],"n":2}}"#)
        );
        let disk = fs::read_to_string(&path).unwrap();
        assert!(!disk.contains("cutoff"));
        assert!(disk.ends_with('\n'));
        drop(r2);

        // Old-format file (`log oldname` without ROOT DOOR0): needs `began`, replaces first line, keeps changes.
        fs::write(&path, format!("log oldname\n{c1}\n{c2}\n")).unwrap();
        assert!(Room::open(&dir, &addr, None, DEFAULT_FILES_LIMIT).is_err());
        let r3 = Room::open(&dir, &addr, Some((&root, &d0)), DEFAULT_FILES_LIMIT).unwrap();
        assert_ne!(r3.log, "oldname");
        assert_eq!(r3.entries.len(), 2);
        let migrated = fs::read_to_string(&path).unwrap();
        let lines: Vec<&str> = migrated.lines().collect();
        assert_eq!(lines.len(), 3);
        assert_eq!(lines[0], format!("log {} {root} {d0}", r3.log));
        assert_eq!(lines[1], c1);
        assert_eq!(lines[2], c2);
        drop(r3);

        // Empty file also migrates when `began` is given.
        fs::write(&path, b"").unwrap();
        assert!(Room::open(&dir, &addr, None, DEFAULT_FILES_LIMIT).is_err());
        let r4 = Room::open(&dir, &addr, Some((&root, &d0)), DEFAULT_FILES_LIMIT).unwrap();
        assert_eq!(r4.entries.len(), 0);
        assert_eq!(
            fs::read_to_string(&path).unwrap(),
            format!("log {} {root} {d0}\n", r4.log)
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_erasing_rewrites_disk_updates_marks_and_blocks_resurrection() {
        let dir = temp_dir("erase");
        let (root_sk, root) = keypair(1);
        let (other_sk, _) = keypair(2);
        let (_, d0) = keypair(10);
        let (_, d1) = keypair(11);
        let addr = address_of(&root, &d0);

        let mut r = Room::open(&dir, &addr, Some((&root, &d0)), DEFAULT_FILES_LIMIT).unwrap();
        let secret = make_change(1, &"S".repeat(500), None);
        let keep = make_change(2, "keep_this_body", None);
        let with_open = make_change(3, &"X".repeat(300), Some(r#"{"give":true}"#));
        let p_secret = parse_change_parts(secret.as_bytes()).unwrap();
        let p_with_open = parse_change_parts(with_open.as_bytes()).unwrap();
        let h_secret = compute_head(p_secret.kid, p_secret.head);
        let h_with_open = compute_head(p_with_open.kid, p_with_open.head);

        r.queue_put(&[secret.clone(), keep.clone(), with_open.clone()], 1, 1_000_000);
        let b1 = r.flush().unwrap();
        assert!(!r.follow_batch(&dir, &b1).unwrap());
        let mark_secret_before = r.entries[0].mark;
        let mark_open_before = r.entries[2].mark;
        let size_before = r.size;

        // Forged erase order from non-admin does nothing.
        let fake_erase = make_change(4, "b", Some(&sign_erase_json(&addr, &other_sk, &[h_secret])));
        r.queue_put(&[fake_erase.clone()], 1, 1_000_000);
        let b_fake = r.flush().unwrap();
        assert!(!r.follow_batch(&dir, &b_fake).unwrap());
        assert!(r.gone.is_empty());
        assert!(r.entries[0].has_body);

        // Real erase order from root empties both `secret` (no open) and `with_open` (keeps .open!).
        let erase_change = make_change(
            5,
            "b",
            Some(&sign_erase_json(&addr, &root_sk, &[h_secret, h_with_open])),
        );
        r.queue_put(&[erase_change.clone()], 1, 1_000_000);
        let b_erase = r.flush().unwrap();
        assert!(!r.follow_batch(&dir, &b_erase).unwrap());

        let expected_secret = String::from_utf8(emptied_bytes(secret.as_bytes()).unwrap()).unwrap();
        let expected_open = String::from_utf8(emptied_bytes(with_open.as_bytes()).unwrap()).unwrap();
        assert!(expected_secret.ends_with('.'));
        assert!(expected_open.contains(".."));

        // Same number of lines, same order, bodies gone on disk, marks updated, size shrunk!
        assert_eq!(r.entries.len(), 5);
        assert!(!r.entries[0].has_body);
        assert!(r.entries[1].has_body);
        assert!(!r.entries[2].has_body);
        assert!(r.entries[2].has_open);
        assert_ne!(r.entries[0].mark, mark_secret_before);
        assert_eq!(r.entries[0].mark, compute_mark(expected_secret.as_bytes()));
        assert_ne!(r.entries[2].mark, mark_open_before);
        assert_eq!(r.entries[2].mark, compute_mark(expected_open.as_bytes()));
        assert!(!r.marks.contains(&mark_secret_before));
        assert!(r.marks.contains(&r.entries[0].mark));
        assert!(r.size < size_before);

        let disk_lines: Vec<String> = fs::read_to_string(room_file_path(&dir, &addr))
            .unwrap()
            .lines()
            .map(str::to_owned)
            .collect();
        assert_eq!(disk_lines.len(), 6); // top + 5 entries
        assert_eq!(disk_lines[1], expected_secret);
        assert_eq!(disk_lines[2], keep);
        assert_eq!(disk_lines[3], expected_open);

        // Re-putting the erased change with its old body is deduplicated against the emptied mark!
        r.queue_put(&[secret.clone()], 2, 1_000_000);
        let b_dup = r.flush().unwrap();
        assert!(b_dup.entries.is_empty());
        assert_eq!(r.entries.len(), 5);

        // Putting a brand-new change whose head was already ordered erased keeps ONLY the emptied form.
        let future = make_change(6, &"Z".repeat(200), None);
        let p_future = parse_change_parts(future.as_bytes()).unwrap();
        let h_future = compute_head(p_future.kid, p_future.head);
        let erase_future = make_change(7, "b", Some(&sign_erase_json(&addr, &root_sk, &[h_future])));
        r.queue_put(&[erase_future], 1, 1_000_000);
        let b_ef = r.flush().unwrap();
        r.follow_batch(&dir, &b_ef).unwrap();

        r.queue_put(&[future.clone()], 2, 1_000_000);
        let b_fut = r.flush().unwrap();
        assert_eq!(b_fut.entries.len(), 1);
        assert!(!b_fut.entries[0].has_body);
        let expected_future = String::from_utf8(emptied_bytes(future.as_bytes()).unwrap()).unwrap();
        assert_eq!(
            &b_fut.bytes[..b_fut.entries[0].len as usize],
            expected_future.as_bytes()
        );

        // Card in open part turns the lock, remembers former door, and `read_hall_chunk` returns only open entries.
        let turn_change = make_change(
            8,
            "b",
            Some(&sign_card_json(&addr, &root_sk, 1, 1, &d1, &[root.clone()])),
        );
        r.queue_put(&[turn_change.clone()], 1, 1_000_000);
        let b_turn = r.flush().unwrap();
        assert!(r.follow_batch(&dir, &b_turn).unwrap());
        assert_eq!(r.lock.door, d1);
        assert!(r.doors.contains(&d0));
        assert!(!r.doors.contains(&d1));

        match r.read_hall_chunk(0).unwrap() {
            HallChunk::End(json) => {
                let s = std::str::from_utf8(&json).unwrap();
                assert!(s.contains(&expected_open));
                assert!(s.contains(&turn_change));
                assert!(!s.contains(&keep));
                assert!(s.ends_with(&format!(r#","end":true,"door":"{d1}"}}"#)));
            }
            HallChunk::More(..) => panic!("expected single hall chunk"),
        }

        // Reopening from disk replays both lock cards and erase orders (crash recovery).
        let unemptied_crash = make_change(9, &"Q".repeat(200), None);
        let p_crash = parse_change_parts(unemptied_crash.as_bytes()).unwrap();
        let h_crash = compute_head(p_crash.kid, p_crash.head);
        let erase_crash = make_change(10, "b", Some(&sign_erase_json(&addr, &root_sk, &[h_crash])));
        drop(r);
        let mut f = OpenOptions::new().append(true).open(room_file_path(&dir, &addr)).unwrap();
        writeln!(f, "{unemptied_crash}").unwrap();
        writeln!(f, "{erase_crash}").unwrap();
        drop(f);

        let r2 = Room::open(&dir, &addr, None, DEFAULT_FILES_LIMIT).unwrap();
        assert_eq!(r2.lock.door, d1);
        assert!(r2.doors.contains(&d0));
        assert!(r2.gone.contains(&h_crash));
        let disk_after = fs::read_to_string(room_file_path(&dir, &addr)).unwrap();
        assert!(!disk_after.contains(&"Q".repeat(200)));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_hall_multi_chunk_and_card_erase_ordering() {
        let dir = temp_dir("hall-order");
        let (root_sk, root) = keypair(1);
        let (bo_sk, bo) = keypair(2);
        let (_, d0) = keypair(10);
        let (_, d1) = keypair(11);
        let addr = address_of(&root, &d0);

        let mut r = Room::open(&dir, &addr, Some((&root, &d0)), DEFAULT_FILES_LIMIT).unwrap();
        let target = make_change(1, &"B".repeat(400), None);
        let p_t = parse_change_parts(target.as_bytes()).unwrap();
        let h_t = compute_head(p_t.kid, p_t.head);

        // One open part with BOTH a card promoting Bo AND an erase signed by Bo:
        // card runs before erase, so Bo's erase counts immediately.
        let card_obj = sign_card_json(&addr, &root_sk, 1, 1, &d1, &[root.clone(), bo.clone()]);
        let erase_obj = sign_erase_json(&addr, &bo_sk, &[h_t]);
        let combined = format!(
            "{{{},{}}}",
            &card_obj[1..card_obj.len() - 1],
            &erase_obj[1..erase_obj.len() - 1]
        );
        let combo_change = make_change(2, "b", Some(&combined));
        r.queue_put(&[target.clone(), combo_change.clone()], 1, 10_000_000);
        let batch = r.flush().unwrap();
        assert!(r.follow_batch(&dir, &batch).unwrap());
        assert_eq!(r.lock.door, d1);
        assert!(r.gone.contains(&h_t));
        assert!(!r.entries[0].has_body);

        // Turning back to a former door removes the new current door from `doors`.
        let back_to_d0 = make_change(
            3,
            "b",
            Some(&sign_card_json(&addr, &root_sk, 2, 2, &d0, &[root.clone()])),
        );
        r.queue_put(&[back_to_d0], 1, 10_000_000);
        let b_back = r.flush().unwrap();
        assert!(r.follow_batch(&dir, &b_back).unwrap());
        assert_eq!(r.lock.door, d0);
        assert!(r.doors.contains(&d1));
        assert!(!r.doors.contains(&d0));

        // Large open entry (> 500 KB) produces a `More` chunk followed by an empty `End` chunk.
        let huge_open = make_change(4, &"Z".repeat(520_000), Some(r#"{"give":true}"#));
        r.queue_put(&[huge_open], 1, 10_000_000);
        let b_huge = r.flush().unwrap();
        assert!(!r.follow_batch(&dir, &b_huge).unwrap());

        let (chunk1, next_idx) = match r.read_hall_chunk(0).unwrap() {
            HallChunk::More(j, next) => (j, next),
            HallChunk::End(_) => panic!("expected More chunk when > 500 KB"),
        };
        let s1 = std::str::from_utf8(&chunk1).unwrap();
        assert!(!s1.contains("\"end\""));
        assert!(!s1.contains("\"door\""));
        assert_eq!(next_idx, r.entries.len());

        match r.read_hall_chunk(next_idx).unwrap() {
            HallChunk::End(j2) => {
                assert_eq!(
                    std::str::from_utf8(&j2).unwrap(),
                    format!(r#"{{"hall":[],"end":true,"door":"{d0}"}}"#)
                );
            }
            HallChunk::More(..) => panic!("expected final End chunk"),
        }

        // Duplicate bare + full entry before erase keeps same line count and unique `marks`.
        let bare = make_change(5, "", None);
        let full = make_change(5, "payload", None);
        let p_full = parse_change_parts(full.as_bytes()).unwrap();
        let h_full = compute_head(p_full.kid, p_full.head);
        let erase_full = make_change(6, "b", Some(&sign_erase_json(&addr, &root_sk, &[h_full])));
        let count_before = r.entries.len();
        r.queue_put(&[bare.clone(), full.clone(), erase_full], 1, 10_000_000);
        let b_dup = r.flush().unwrap();
        assert!(!r.follow_batch(&dir, &b_dup).unwrap());
        assert_eq!(r.entries.len(), count_before + 3);
        assert!(r.marks.contains(&compute_mark(bare.as_bytes())));
        assert!(!r.marks.contains(&compute_mark(full.as_bytes())));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_flush_enospc_rolls_back_without_committing() {
        if !Path::new("/dev/full").exists() {
            return;
        }
        let dir = temp_dir("enospc");
        let (_, root) = keypair(1);
        let (_, d0) = keypair(10);
        let addr = address_of(&root, &d0);
        let c1 = make_change(1, "beforeFull", None);
        let c2 = make_change(2, "mustNotCommit", None);

        let mut r = Room::open(&dir, &addr, Some((&root, &d0)), DEFAULT_FILES_LIMIT).unwrap();
        assert!(!r.queue_put(&[c1], 1, 10_000));
        r.flush().unwrap();
        assert_eq!(r.entries.len(), 1);
        let size_before = r.size;
        let len_before = r.file_len;

        // Point fd at /dev/full so write_all fails with ENOSPC.
        r.file = OpenOptions::new().read(true).write(true).open("/dev/full").unwrap();
        assert!(!r.queue_put(&[c2.clone()], 2, 10_000));
        let err = r.flush().err().expect("expected ENOSPC error");
        assert_eq!(err.raw_os_error(), Some(28)); // ENOSPC on Linux
        // Committed state must remain untouched!
        assert_eq!(r.entries.len(), 1);
        assert_eq!(r.size, size_before);
        assert_eq!(r.file_len, len_before);
        assert!(!r.has_mark(&compute_mark(c2.as_bytes())));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_drop_parts_ordering_and_restart_recovery() {
        let dir = temp_dir("drop");
        let (root_sk, root) = keypair(1);
        let (bo_sk, bo) = keypair(2);
        let (_, d0) = keypair(10);
        let (_, d1) = keypair(11);
        let (_, d2) = keypair(12);
        let addr = address_of(&root, &d0);

        let mut r = Room::open(&dir, &addr, Some((&root, &d0)), 10_000).unwrap();
        let b1 = b"part-one-bytes";
        let b2 = b"part-two-bytes";
        let b3 = b"part-three-keep";
        let p1 = PartName::from_sha256(b1);
        let p2 = PartName::from_sha256(b2);
        let p3 = PartName::from_sha256(b3);
        r.shelf.put(p1, b1).unwrap();
        r.shelf.put(p2, b2).unwrap();
        r.shelf.put(p3, b3).unwrap();

        // Forged drop from non-admin Bo does nothing.
        let fake = make_change(1, "b", Some(&sign_drop_json(&addr, &bo_sk, &[p1])));
        r.queue_put(&[fake], 1, 1_000_000);
        let batch = r.flush().unwrap();
        assert!(!r.follow_batch(&dir, &batch).unwrap());
        assert!(r.shelf.has(&p1));
        assert!(!r.freed.contains(&p1));

        // Single open part with card (promoting Bo) + erase + drop (signed by Bo):
        // card runs before erase and drop, so Bo's erase AND drop count immediately.
        let target = make_change(2, &"E".repeat(200), None);
        let pt = parse_change_parts(target.as_bytes()).unwrap();
        let ht = compute_head(pt.kid, pt.head);
        let card_obj = sign_card_json(&addr, &root_sk, 1, 1, &d1, &[root.clone(), bo.clone()]);
        let erase_obj = sign_erase_json(&addr, &bo_sk, &[ht]);
        let drop_obj = sign_drop_json(&addr, &bo_sk, &[p1]);
        let combined = format!(
            "{{{},{},{}}}",
            &card_obj[1..card_obj.len() - 1],
            &erase_obj[1..erase_obj.len() - 1],
            &drop_obj[1..drop_obj.len() - 1]
        );
        let combo = make_change(3, "b", Some(&combined));
        r.queue_put(&[target, combo], 1, 1_000_000);
        let batch = r.flush().unwrap();
        assert!(r.follow_batch(&dir, &batch).unwrap());
        assert_eq!(r.lock.door, d1);
        assert!(r.gone.contains(&ht));
        assert!(r.freed.contains(&p1));
        assert!(!r.shelf.has(&p1));
        assert!(!shelf_dir_path(&dir, &addr).join(p1.as_str()).exists());
        assert!(r.shelf.has(&p2));
        assert!(r.shelf.has(&p3));

        // Card demoting Bo + drop signed by Bo in the same open part: card runs first, so Bo's drop is rejected.
        let demote_obj = sign_card_json(&addr, &root_sk, 2, 2, &d2, &[root.clone()]);
        let drop_p2 = sign_drop_json(&addr, &bo_sk, &[p2]);
        let demote_combo = format!(
            "{{{},{}}}",
            &demote_obj[1..demote_obj.len() - 1],
            &drop_p2[1..drop_p2.len() - 1]
        );
        let c_demote = make_change(4, "b", Some(&demote_combo));
        r.queue_put(&[c_demote], 1, 1_000_000);
        let batch = r.flush().unwrap();
        assert!(r.follow_batch(&dir, &batch).unwrap());
        assert!(!r.freed.contains(&p2));
        assert!(r.shelf.has(&p2));

        // Simulate crash: p1 reappears on disk and a root drop for p2 was written to .space before unlink.
        let root_drop_p2 = make_change(5, "b", Some(&sign_drop_json(&addr, &root_sk, &[p2])));
        drop(r);
        fs::write(shelf_dir_path(&dir, &addr).join(p1.as_str()), b1).unwrap();
        let mut f = OpenOptions::new()
            .append(true)
            .open(room_file_path(&dir, &addr))
            .unwrap();
        writeln!(f, "{root_drop_p2}").unwrap();
        drop(f);

        // Reopening recovers `freed` for both p1 and p2, deletes both from disk, and keeps p3.
        let r2 = Room::open(&dir, &addr, None, 10_000).unwrap();
        assert!(r2.freed.contains(&p1));
        assert!(r2.freed.contains(&p2));
        assert!(!r2.freed.contains(&p3));
        assert!(!r2.shelf.has(&p1));
        assert!(!r2.shelf.has(&p2));
        assert!(r2.shelf.has(&p3));
        assert!(!shelf_dir_path(&dir, &addr).join(p1.as_str()).exists());
        assert!(!shelf_dir_path(&dir, &addr).join(p2.as_str()).exists());
        assert!(shelf_dir_path(&dir, &addr).join(p3.as_str()).exists());

        let _ = fs::remove_dir_all(&dir);
    }
}
