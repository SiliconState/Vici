//! On-disk workspace storage (`ADDRESS.space`).
//! Keeps only 9-byte SHA-256 marks and file byte offsets in memory; reads sealed changes
//! back from disk on demand and batches concurrent writes into a single `fdatasync`.

use std::collections::{HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::os::unix::fs::{FileExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::time::Instant;

use sha2::{Digest, Sha256};

use crate::b64::encode_url;
use crate::protocol::{is_valid_sealed_change, is_word_dash_byte};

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
}

#[derive(Debug, Clone, Copy)]
pub struct PendingEntry {
    pub buf_offset: usize,
    pub len: u32,
    pub mark: [u8; 9],
}

#[derive(Debug, Clone, Copy)]
pub struct PendingWait {
    pub from_conn: usize,
    pub entry_start: usize,
    pub entry_end: usize,
    pub n: usize,
}

pub struct FlushedBatch {
    pub wait: Vec<PendingWait>,
    pub entries: Vec<PendingEntry>,
    pub bytes: Vec<u8>,
}

pub struct Room {
    pub address: String,
    pub log: String,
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
}

impl Room {
    /// Opens or creates `ADDRESS.space`, indexing existing lines in streaming fashion
    /// (without loading sealed changes into RAM) and truncating any torn trailing write.
    pub fn open(dir: &Path, address: &str) -> io::Result<Self> {
        let path = room_file_path(dir, address);
        let mut file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .mode(0o600)
            .open(&path)?;

        let meta = file.metadata()?;
        if !meta.is_file() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "workspace path is not a regular file",
            ));
        }
        let total_len = meta.len();
        let mut entries: Vec<Entry> = Vec::new();
        let mut marks: HashSet<[u8; 9]> = HashSet::new();
        let mut size: u64 = 0;
        let mut log: Option<String> = None;

        if total_len == 0 {
            let new_log = random_b64url(9)?;
            let header = format!("log {new_log}\n");
            file.write_all(header.as_bytes())?;
            file.sync_data()?;
            return Ok(Self::new_loaded(
                address.to_owned(),
                new_log,
                file,
                header.len() as u64,
                entries,
                marks,
                size,
            ));
        }

        // Stream-scan file in 64 KB chunks.
        let mut buf = vec![0u8; 65_536];
        let mut pos: u64 = 0;
        let mut line_num: usize = 0;
        let mut line_start: u64 = 0;
        let mut line_len: u64 = 0;
        let mut line_valid = true;
        let mut first_line_head: Vec<u8> = Vec::with_capacity(64);
        let mut hasher = Sha256::new();

        loop {
            let n = file.read(&mut buf)?;
            if n == 0 {
                break;
            }
            let mut slice = &buf[..n];
            while !slice.is_empty() {
                if let Some(nl) = slice.iter().position(|&b| b == b'\n') {
                    let seg = &slice[..nl];
                    if !seg.is_empty() {
                        if line_num == 0 && first_line_head.len() < 256 {
                            let take = (256 - first_line_head.len()).min(seg.len());
                            first_line_head.extend_from_slice(&seg[..take]);
                        }
                        if line_valid && !seg.iter().all(|&b| is_word_dash_byte(b)) {
                            line_valid = false;
                        }
                        if line_valid {
                            hasher.update(seg);
                        }
                        line_len += seg.len() as u64;
                    }
                    let nl_pos = pos + nl as u64;

                    // Process completed line.
                    if line_num == 0
                        && line_len >= 5
                        && line_len <= 256
                        && first_line_head.starts_with(b"log ")
                        && first_line_head[4..].iter().all(|&b| is_word_dash_byte(b))
                    {
                        if let Ok(id) = String::from_utf8(first_line_head[4..].to_vec()) {
                            log = Some(id);
                        }
                    } else if line_len > 0 && line_len <= u32::MAX as u64 && line_valid {
                        let digest = hasher.finalize_reset();
                        let mut mark = [0u8; 9];
                        mark.copy_from_slice(&digest[..9]);
                        if marks.insert(mark) {
                            entries.push(Entry {
                                offset: line_start,
                                len: line_len as u32,
                                mark,
                            });
                            size = size.saturating_add(line_len);
                        }
                    } else {
                        hasher.reset();
                    }

                    line_num += 1;
                    line_start = nl_pos + 1;
                    line_len = 0;
                    line_valid = true;
                    pos = nl_pos + 1;
                    slice = &slice[nl + 1..];
                } else {
                    if line_num == 0 && first_line_head.len() < 256 {
                        let take = (256 - first_line_head.len()).min(slice.len());
                        first_line_head.extend_from_slice(&slice[..take]);
                    }
                    if line_valid && !slice.iter().all(|&b| is_word_dash_byte(b)) {
                        line_valid = false;
                    }
                    if line_valid {
                        hasher.update(slice);
                    }
                    line_len += slice.len() as u64;
                    pos += slice.len() as u64;
                    break;
                }
            }
        }

        // Drop a torn trailing line (write cut off by a crash without '\n').
        let mut file_len = total_len;
        if line_start < total_len {
            file.set_len(line_start)?;
            file.sync_data()?;
            file_len = line_start;
        }

        // Ensure `log <id>\n` header exists (legacy or completely torn file).
        let final_log = match log {
            Some(id) => id,
            None => {
                let new_log = random_b64url(9)?;
                let header = format!("log {new_log}\n");
                if file_len == 0 {
                    file.seek(SeekFrom::Start(0))?;
                    file.write_all(header.as_bytes())?;
                    file.sync_data()?;
                    file_len = header.len() as u64;
                } else {
                    // Rewrite via temp file in streaming fashion so RAM stays bounded.
                    let tmp_path = dir.join(format!(".{address}.space.tmp"));
                    let mut tmp = OpenOptions::new()
                        .write(true)
                        .create(true)
                        .truncate(true)
                        .mode(0o600)
                        .open(&tmp_path)?;
                    tmp.write_all(header.as_bytes())?;
                    let mut new_offset = header.len() as u64;
                    let mut scratch = Vec::new();
                    for e in &mut entries {
                        scratch.resize(e.len as usize, 0);
                        file.read_exact_at(&mut scratch, e.offset)?;
                        tmp.write_all(&scratch)?;
                        tmp.write_all(b"\n")?;
                        e.offset = new_offset;
                        new_offset += e.len as u64 + 1;
                    }
                    tmp.sync_data()?;
                    drop(tmp);
                    drop(file);
                    fs::rename(&tmp_path, &path)?;
                    file = OpenOptions::new()
                        .read(true)
                        .write(true)
                        .mode(0o600)
                        .open(&path)?;
                    file_len = new_offset;
                }
                new_log
            }
        };

        Ok(Self::new_loaded(
            address.to_owned(),
            final_log,
            file,
            file_len,
            entries,
            marks,
            size,
        ))
    }

    fn new_loaded(
        address: String,
        log: String,
        file: File,
        file_len: u64,
        entries: Vec<Entry>,
        marks: HashSet<[u8; 9]>,
        size: u64,
    ) -> Self {
        Self {
            address,
            log,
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
        }
    }

    pub fn has_mark(&self, mark: &[u8; 9]) -> bool {
        self.marks.contains(mark) || self.pending_marks.contains(mark)
    }

    pub fn total_size(&self) -> u64 {
        self.size.saturating_add(self.pending_size)
    }

    /// Queues valid, deduplicated sealed changes for batched write + `fdatasync`.
    /// Returns `true` if the per-workspace `--most` byte limit was hit (caller sends `no`).
    pub fn queue_put(&mut self, list: &[String], from_conn: usize, most: u64) -> bool {
        let entry_start = self.pending_entries.len();
        let mut hit_limit = false;

        for s in list {
            if !is_valid_sealed_change(s) {
                continue;
            }
            let mark = compute_mark(s.as_bytes());
            if self.has_mark(&mark) {
                continue;
            }
            let slen = s.len() as u64;
            if self.total_size().saturating_add(slen) > most {
                hit_limit = true;
                break;
            }
            let buf_offset = self.pending_bytes.len();
            self.pending_bytes.extend_from_slice(s.as_bytes());
            self.pending_bytes.push(b'\n');
            self.pending_marks.insert(mark);
            self.pending_entries.push(PendingEntry {
                buf_offset,
                len: s.len() as u32,
                mark,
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
}

pub fn room_file_path(dir: &Path, address: &str) -> PathBuf {
    dir.join(format!("{address}.space"))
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

    #[test]
    fn test_room_persistence_and_torn_recovery() {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join(format!("holder-store-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let addr = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
        let mut r = Room::open(&dir, addr).unwrap();
        let log_id = r.log.clone();
        assert_eq!(log_id.len(), 12);

        assert!(!r.queue_put(&["changeOne".to_owned(), "changeTwo".to_owned()], 1, 1000));
        let batch = r.flush().unwrap();
        assert_eq!(batch.wait.len(), 1);
        assert_eq!(r.entries.len(), 2);

        // Simulate crash leaving a torn write without newline.
        let path = room_file_path(&dir, addr);
        let mut f = OpenOptions::new().append(true).open(&path).unwrap();
        f.write_all(b"AAAAcutoff").unwrap();
        drop(f);
        drop(r);

        let r2 = Room::open(&dir, addr).unwrap();
        assert_eq!(r2.log, log_id);
        assert_eq!(r2.entries.len(), 2);
        let (chunk, next) = r2.read_catchup_chunk(0).unwrap().unwrap();
        assert_eq!(next, 2);
        assert_eq!(
            std::str::from_utf8(&chunk).unwrap(),
            r#"{"s":["changeOne","changeTwo"],"n":2}"#
        );
        let disk = fs::read_to_string(&path).unwrap();
        assert!(!disk.contains("cutoff"));
        assert!(disk.ends_with('\n'));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_flush_enospc_rolls_back_without_committing() {
        if !Path::new("/dev/full").exists() {
            return;
        }
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join(format!("holder-enospc-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let addr = "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
        let mut r = Room::open(&dir, addr).unwrap();
        assert!(!r.queue_put(&["beforeFull".to_owned()], 1, 10_000));
        r.flush().unwrap();
        assert_eq!(r.entries.len(), 1);
        let size_before = r.size;
        let len_before = r.file_len;

        // Point fd at /dev/full so write_all fails with ENOSPC.
        r.file = OpenOptions::new().read(true).write(true).open("/dev/full").unwrap();
        assert!(!r.queue_put(&["mustNotCommit".to_owned()], 2, 10_000));
        let err = r.flush().err().expect("expected ENOSPC error");
        assert_eq!(err.raw_os_error(), Some(28)); // ENOSPC on Linux
        // Committed state must remain untouched!
        assert_eq!(r.entries.len(), 1);
        assert_eq!(r.size, size_before);
        assert_eq!(r.file_len, len_before);
        assert!(!r.has_mark(&compute_mark(b"mustNotCommit")));

        let _ = fs::remove_dir_all(&dir);
    }
}
