//! On-disk file-part storage (`ADDRESS.files/NAME`).
//! Mirrors `app/src/home/shelf.mjs`: keeps only names and sizes in memory,
//! writes atomically via `NAME.N.new` + `fsync` + `rename`, and cleans leftover `.new` files on open.

use std::collections::HashMap;
use std::fs::{self, DirBuilder, File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
use std::path::PathBuf;

use crate::door::{is_valid_key, PartName};

pub const DEFAULT_FILES_LIMIT: u64 = 50_000_000_000;
/// Hard ceiling on a single part read from disk (protocol `keep` caps at 2,000,000 base64url chars = 1,500,000 bytes).
pub const MAX_PART_DISK_BYTES: usize = 2_000_000;
/// So much of the disk stays free, whatever people add: a small device has to go on working.
pub const KEEP_FREE: u64 = 500_000_000;

pub struct Shelf {
    dir: PathBuf,
    most: u64,
    all: HashMap<PartName, u64>,
    size: u64,
    n: u64,
    keep_free: u64,
    /// Erased, but the disk refused to delete it: tried again until it is gone.
    doomed: Vec<PartName>,
}

impl Shelf {
    /// Opens an existing `ADDRESS.files/` directory if present without creating it.
    /// Indexes valid 43-char part files and removes leftover `*.new` temporary files.
    pub fn open(dir: PathBuf, most: u64) -> Self {
        let mut shelf = Self {
            dir,
            most,
            all: HashMap::new(),
            size: 0,
            n: 0,
            keep_free: KEEP_FREE,
            doomed: Vec::new(),
        };
        let Ok(entries) = fs::read_dir(&shelf.dir) else {
            return shelf;
        };
        for entry in entries.flatten() {
            let fname = entry.file_name();
            let Some(name) = fname.to_str() else {
                continue;
            };
            let path = entry.path();
            if let Some(part) = PartName::parse(name) {
                if let Ok(meta) = fs::symlink_metadata(&path) {
                    if meta.is_file() {
                        let len = meta.len();
                        shelf.all.insert(part, len);
                        shelf.size = shelf.size.saturating_add(len);
                    }
                }
            } else if name.ends_with(".new") {
                let _ = fs::remove_file(&path);
            }
        }
        shelf
    }

    #[inline]
    pub fn has(&self, h: &PartName) -> bool {
        self.all.contains_key(h)
    }

    #[inline]
    pub fn size(&self) -> u64 {
        self.size
    }

    #[inline]
    pub fn len(&self) -> usize {
        self.all.len()
    }

    #[inline]
    pub fn is_empty(&self) -> bool {
        self.all.is_empty()
    }

    /// Reads one sealed part from disk on demand. Never caches bytes in memory.
    /// If the file disappeared externally, removes it from the index and size total.
    pub fn get(&mut self, h: &PartName) -> Option<Vec<u8>> {
        if !self.all.contains_key(h) {
            return None;
        }
        let name = h.as_str();
        if !is_valid_key(name) {
            return None;
        }
        let path = self.dir.join(name);
        let meta = match fs::symlink_metadata(&path) {
            Ok(m) if m.is_file() => m,
            Ok(_) => {
                self.away(h);
                return None;
            }
            // Only a file that is not there is lost. Any other trouble may pass.
            Err(e) => {
                if e.kind() == io::ErrorKind::NotFound {
                    self.away(h);
                }
                return None;
            }
        };
        if meta.len() > MAX_PART_DISK_BYTES as u64 {
            return None;
        }
        let file = match File::open(&path) {
            Ok(f) => f,
            Err(_) => return None,
        };
        let mut buf = Vec::with_capacity(meta.len() as usize);
        if file
            .take(MAX_PART_DISK_BYTES as u64 + 1)
            .read_to_end(&mut buf)
            .is_err()
        {
            return None;
        }
        if buf.len() > MAX_PART_DISK_BYTES {
            return None;
        }
        Some(buf)
    }

    /// Writes one part atomically (`NAME.N.new`, `fsync`, `rename`), checking the byte limit first.
    pub fn put(&mut self, h: PartName, bytes: &[u8]) -> io::Result<()> {
        let name = h.as_str();
        if !is_valid_key(name) {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "bad part name"));
        }
        if self.all.contains_key(&h) {
            return Ok(());
        }
        let len = bytes.len() as u64;
        let Some(next_size) = self.size.checked_add(len) else {
            return Err(io::Error::other("There is no more room for files here."));
        };
        if next_size > self.most || self.tight(len) {
            return Err(io::Error::other("There is no more room for files here."));
        }
        self.sweep();

        // Counted before writing; rolled back on any failure.
        self.size = next_size;
        self.n = self.n.wrapping_add(1);
        let tmp_path = self.dir.join(format!("{name}.{}.new", self.n));
        let final_path = self.dir.join(name);

        let write_res = (|| -> io::Result<()> {
            DirBuilder::new()
                .recursive(true)
                .mode(0o700)
                .create(&self.dir)?;
            let mut f = OpenOptions::new()
                .write(true)
                .create(true)
                .truncate(true)
                .mode(0o600)
                .open(&tmp_path)?;
            f.write_all(bytes)?;
            f.sync_all()?;
            drop(f);
            fs::rename(&tmp_path, &final_path)?;
            Ok(())
        })();

        if let Err(e) = write_res {
            let _ = fs::remove_file(&tmp_path);
            self.size = self.size.saturating_sub(len);
            return Err(e);
        }

        self.all.insert(h, len);
        Ok(())
    }

    /// Removes erased parts from disk and frees their quota.
    pub fn drop_parts(&mut self, list: &[PartName]) {
        for h in list {
            if !self.all.contains_key(h) {
                continue;
            }
            self.away(h);
            self.doomed.push(*h);
        }
        self.sweep();
    }

    /// Deletes what was erased, and keeps in mind what the disk would not delete yet.
    pub fn sweep(&mut self) {
        let mut left = std::mem::take(&mut self.doomed);
        left.retain(|h| {
            !self.all.contains_key(h)
                && matches!(fs::remove_file(self.dir.join(h.as_str())), Err(e) if e.kind() != io::ErrorKind::NotFound)
        });
        self.doomed = left;
    }

    /// Whether this part would take some of the room that has to stay free on the disk.
    fn tight(&self, len: u64) -> bool {
        let there = if self.dir.exists() { Some(self.dir.as_path()) } else { self.dir.parent() };
        let Some(Ok(s)) = there.map(rustix::fs::statvfs) else {
            return false;
        };
        s.f_bavail.saturating_mul(s.f_frsize) < self.keep_free.saturating_add(len)
    }

    fn away(&mut self, h: &PartName) {
        if let Some(sz) = self.all.remove(h) {
            self.size = self.size.saturating_sub(sz);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join(format!("holder-shelf-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn test_shelf_leaves_room_on_the_disk_and_forgets_only_what_is_gone() {
        use std::os::unix::fs::PermissionsExt;
        let base = temp_dir("free");
        let dir = base.join("canvas.files");
        let ha = PartName::from_sha256(b"a");
        let hb = PartName::from_sha256(b"b");
        let mut s = Shelf::open(dir.clone(), 100);
        s.keep_free = u64::MAX / 2;
        assert!(s.put(ha, b"a").is_err());
        assert_eq!((s.size(), s.len()), (0, 0));
        s.keep_free = 0;
        s.put(ha, b"a").unwrap();
        s.put(hb, b"b").unwrap();

        // The file cannot be read for a moment: it is still ours, and there again afterwards.
        fs::set_permissions(dir.join(ha.as_str()), fs::Permissions::from_mode(0o000)).unwrap();
        if File::open(dir.join(ha.as_str())).is_err() {
            assert!(s.get(&ha).is_none());
        }
        assert!(s.has(&ha));
        fs::set_permissions(dir.join(ha.as_str()), fs::Permissions::from_mode(0o600)).unwrap();
        assert_eq!(s.get(&ha).as_deref(), Some(b"a".as_slice()));

        // The disk will not delete just now: it is out of the list at once, and off the disk as soon as that works.
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o500)).unwrap();
        s.drop_parts(&[ha]);
        assert!(!s.has(&ha));
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o700)).unwrap();
        s.sweep();
        assert!(!dir.join(ha.as_str()).exists());
        assert!(dir.join(hb.as_str()).exists());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn test_shelf_lazy_dir_atomic_put_quota_and_cleanup() {
        let base = temp_dir("basic");
        let dir = base.join("canvas.files");

        // Opening a non-existent folder does NOT create it.
        let mut s = Shelf::open(dir.clone(), 100);
        assert!(!dir.exists());
        assert_eq!(s.size(), 0);
        assert!(s.is_empty());

        let ha = PartName::from_sha256(b"a");
        let hb = PartName::from_sha256(b"b");
        let hc = PartName::from_sha256(b"c");

        // First put creates the folder and writes the part.
        s.put(ha, b"a").unwrap();
        assert!(dir.exists());
        assert!(s.has(&ha));
        assert_eq!(s.size(), 1);
        assert_eq!(s.get(&ha).as_deref(), Some(b"a".as_slice()));

        // Re-putting an existing part is idempotent and does not double-count size.
        s.put(ha, b"a").unwrap();
        assert_eq!(s.size(), 1);
        assert_eq!(s.len(), 1);

        // Over-limit put fails cleanly without creating a file or changing size.
        assert!(s.put(hb, &[0u8; 200]).is_err());
        assert!(!s.has(&hb));
        assert_eq!(s.size(), 1);
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);

        // Exact limit succeeds, and re-putting an existing part still succeeds at full quota.
        let fill = vec![7u8; 99];
        let h_fill = PartName::from_sha256(&fill);
        s.put(h_fill, &fill).unwrap();
        assert_eq!(s.size(), 100);
        s.put(ha, b"a").unwrap();

        // Simulate crash leftover `.new` file and a symlink with a valid 43-char name.
        fs::write(dir.join(format!("{}.1.new", hc.as_str())), b"half").unwrap();
        let outside = base.join("outside.txt");
        fs::write(&outside, b"secret").unwrap();
        symlink(&outside, dir.join(hb.as_str())).unwrap();

        let mut t = Shelf::open(dir.clone(), 100);
        assert!(t.has(&ha));
        assert!(t.has(&h_fill));
        assert!(!t.has(&hb), "symlinks must not be indexed");
        assert!(!t.has(&hc));
        assert_eq!(t.size(), 100);
        assert!(!dir.join(format!("{}.1.new", hc.as_str())).exists());

        // External deletion is detected on `get` and adjusts `size`.
        fs::remove_file(dir.join(ha.as_str())).unwrap();
        assert_eq!(t.get(&ha), None);
        assert!(!t.has(&ha));
        assert_eq!(t.size(), 99);

        // Dropping parts removes from disk and frees quota.
        t.drop_parts(&[ha, h_fill, hc]);
        assert_eq!(t.size(), 0);
        assert!(t.is_empty());
        assert!(!dir.join(h_fill.as_str()).exists());

        // Quota is free again after drop.
        let fresh = vec![9u8; 100];
        let h_fresh = PartName::from_sha256(&fresh);
        t.put(h_fresh, &fresh).unwrap();
        assert_eq!(t.size(), 100);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn test_shelf_put_failure_rolls_back_size_and_temp_file() {
        let base = temp_dir("fail");
        // Make the shelf path a regular file so `mkdir` inside `put` fails.
        let bad_dir = base.join("not-a-dir.files");
        fs::write(&bad_dir, b"blocker").unwrap();

        let mut s = Shelf::open(bad_dir, 1000);
        let h = PartName::from_sha256(b"hello");
        assert!(s.put(h, b"hello").is_err());
        assert_eq!(s.size(), 0);
        assert!(!s.has(&h));

        let _ = fs::remove_dir_all(&base);
    }
}
