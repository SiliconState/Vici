//! Canvas door, lock cards, erase orders, and sealed-change shape.
//! Mirrors `app/src/core/door.mjs`.

use std::fmt;

use ed25519_dalek::{Signature, VerifyingKey};
use serde::de::{DeserializeSeed, Deserializer, IgnoredAny, MapAccess, SeqAccess, Visitor};
use sha2::{Digest, Sha256};

use crate::b64::{decode_url, decode_url_exact, encode_url, encode_url_12, encode_url_32};

pub const MAX_CHANGE_LEN: usize = 6_000_000;
pub const MAX_SAFE_INT: i64 = 9_007_199_254_740_991; // 2^53 - 1
pub const MAX_ADMINS: usize = 200;
pub const MAX_SIG_TEXT_LEN: usize = 200;
pub const MAX_ERASE_HEADS: usize = 250_000;
pub const MAX_DROP_PARTS: usize = 150_000;
const MAX_N_JUMP: u64 = 1000;

/// Validated 43-character base64url file-part name (`[A-Za-z0-9_-]{43}`).
/// Guaranteed safe as a single filename component with zero heap allocation.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub struct PartName([u8; 43]);

impl PartName {
    pub fn parse(s: &str) -> Option<Self> {
        if !is_valid_key(s) {
            return None;
        }
        let mut out = [0u8; 43];
        out.copy_from_slice(s.as_bytes());
        Some(Self(out))
    }

    pub fn from_sha256(bytes: &[u8]) -> Self {
        let digest = Sha256::digest(bytes);
        let mut hash = [0u8; 32];
        hash.copy_from_slice(&digest);
        Self(encode_url_32(&hash))
    }

    #[inline]
    pub fn as_bytes(&self) -> &[u8; 43] {
        &self.0
    }

    #[inline]
    pub fn as_str(&self) -> &str {
        std::str::from_utf8(&self.0).unwrap_or("")
    }
}

impl fmt::Debug for PartName {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

#[inline]
pub fn is_word_dash_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_' || b == b'-'
}

/// Checks `/^[\w-]{43}$/` (Ed25519 32-byte public key or SHA-256 address in base64url).
pub fn is_valid_key(s: &str) -> bool {
    s.len() == 43 && s.bytes().all(is_word_dash_byte)
}

/// Checks `/^[\w-]{16}$/` (12-byte head hash in base64url).
pub fn is_valid_head_str(s: &str) -> bool {
    s.len() == 16 && s.bytes().all(is_word_dash_byte)
}

/// The canvas's address: `base64url(sha256("canvas\n" + root + "\n" + door0))`.
pub fn address_of(root: &str, door0: &str) -> String {
    let mut h = Sha256::new();
    h.update(b"canvas\n");
    h.update(root.as_bytes());
    h.update(b"\n");
    h.update(door0.as_bytes());
    encode_url(&h.finalize())
}

/// What a change is called when its content is to go: first 12 bytes (16 base64url chars)
/// of `sha256(kid + "." + head)`.
#[inline]
pub fn compute_head(kid: &[u8], head: &[u8]) -> [u8; 12] {
    let mut h = Sha256::new();
    h.update(kid);
    h.update(b".");
    h.update(head);
    let digest = h.finalize();
    let mut out = [0u8; 12];
    out.copy_from_slice(&digest[..12]);
    out
}

/// A sealed change split into `kid.head.body[.open]`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ChangeParts<'a> {
    pub kid: &'a [u8],
    pub head: &'a [u8],
    pub body: &'a [u8],
    pub open: &'a [u8],
}

/// Checks `^([\w-]{12})\.([\w-]{40,})\.([\w-]*)(?:\.([\w-]+))?$` and length <= `MAX_CHANGE_LEN`.
pub fn parse_change_parts(bytes: &[u8]) -> Option<ChangeParts<'_>> {
    // Shortest valid change: 12 + '.' + 40 + '.' = 54 bytes.
    if bytes.len() < 54 || bytes.len() > MAX_CHANGE_LEN {
        return None;
    }
    if bytes[12] != b'.' {
        return None;
    }
    let kid = &bytes[..12];
    if !kid.iter().all(|&b| is_word_dash_byte(b)) {
        return None;
    }
    let rest = &bytes[13..];
    let dot2 = rest.iter().position(|&b| b == b'.')?;
    let head = &rest[..dot2];
    if head.len() < 40 || !head.iter().all(|&b| is_word_dash_byte(b)) {
        return None;
    }
    let after_head = &rest[dot2 + 1..];
    match after_head.iter().position(|&b| b == b'.') {
        None => {
            if !after_head.iter().all(|&b| is_word_dash_byte(b)) {
                return None;
            }
            Some(ChangeParts {
                kid,
                head,
                body: after_head,
                open: b"",
            })
        }
        Some(dot3) => {
            let body = &after_head[..dot3];
            let open = &after_head[dot3 + 1..];
            // A 3rd dot requires a non-empty `open` part with no further dots.
            if open.is_empty()
                || !body.iter().all(|&b| is_word_dash_byte(b))
                || !open.iter().all(|&b| is_word_dash_byte(b))
            {
                return None;
            }
            Some(ChangeParts {
                kid,
                head,
                body,
                open,
            })
        }
    }
}

pub fn is_valid_sealed_change(s: &str) -> bool {
    parse_change_parts(s.as_bytes()).is_some()
}

/// Drops `body` from a sealed change, preserving `kid`, `head`, and any `open` part.
pub fn emptied_bytes(bytes: &[u8]) -> Option<Vec<u8>> {
    let p = parse_change_parts(bytes)?;
    let extra = if p.open.is_empty() { 0 } else { 1 + p.open.len() };
    let mut out = Vec::with_capacity(p.kid.len() + 1 + p.head.len() + 1 + extra);
    out.extend_from_slice(p.kid);
    out.push(b'.');
    out.extend_from_slice(p.head);
    out.push(b'.');
    if !p.open.is_empty() {
        out.push(b'.');
        out.extend_from_slice(p.open);
    }
    Some(out)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Lock {
    pub root: String,
    pub r: u64,
    pub n: u64,
    pub door: String,
    pub admins: Vec<String>,
}

impl Lock {
    pub fn first(root: String, door: String) -> Self {
        Self {
            admins: vec![root.clone()],
            root,
            r: 0,
            n: 0,
            door,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Card {
    pub r: u64,
    pub n: u64,
    pub door: String,
    pub admins: Vec<String>,
    pub by: String,
    pub sig: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EraseOrder {
    pub heads: Vec<[u8; 12]>,
    pub by: String,
    pub sig: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DropOrder {
    pub parts: Vec<PartName>,
    pub by: String,
    pub sig: String,
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct OpenPart {
    pub card: Option<Card>,
    pub erase: Option<EraseOrder>,
    pub drop: Option<DropOrder>,
}

fn verify_ed25519(pub_b64: &str, sig_b64: &str, msg: &[u8]) -> bool {
    let Some(pub_bytes) = decode_url_exact::<32>(pub_b64) else {
        return false;
    };
    let Some(sig_bytes) = decode_url_exact::<64>(sig_b64) else {
        return false;
    };
    let Ok(vk) = VerifyingKey::from_bytes(&pub_bytes) else {
        return false;
    };
    let sig = Signature::from_bytes(&sig_bytes);
    vk.verify_strict(msg, &sig).is_ok()
}

/// Whether this card would come next, if whoever it names has signed it.
/// Whoever started the canvas (`lock.root`) always beats other admins when `c.r > lock.r`.
pub fn follows(lock: &Lock, c: &Card) -> bool {
    if c.r > MAX_SAFE_INT as u64
        || c.n > MAX_SAFE_INT as u64
        || !is_valid_key(&c.door)
        || !is_valid_key(&c.by)
        || c.admins.len() > MAX_ADMINS
        || !c.admins.iter().all(|a| is_valid_key(a))
    {
        return false;
    }

    if c.by == lock.root {
        return c.r > lock.r;
    }
    // Of two made at the same moment, every machine picks the higher door name.
    c.r == lock.r
        && lock.admins.iter().any(|a| a == &c.by)
        && c.n <= lock.n.saturating_add(MAX_N_JUMP)
        && (c.n > lock.n || (c.n == lock.n && c.door > lock.door))
}

/// What the lock is after this card, or `None` when the card does not count.
pub fn next_lock(address: &str, lock: &Lock, c: &Card) -> Option<Lock> {
    if !follows(lock, c) {
        return None;
    }

    let mut said = String::with_capacity(
        5 + address.len() + 48 + c.door.len() + c.admins.len().saturating_mul(44),
    );
    said.push_str("lock\n");
    said.push_str(address);
    said.push('\n');
    said.push_str(&c.r.to_string());
    said.push('\n');
    said.push_str(&c.n.to_string());
    said.push('\n');
    said.push_str(&c.door);
    for a in &c.admins {
        said.push('\n');
        said.push_str(a);
    }

    if verify_ed25519(&c.by, &c.sig, said.as_bytes()) {
        Some(Lock {
            root: lock.root.clone(),
            r: c.r,
            n: c.n,
            door: c.door.clone(),
            admins: c.admins.clone(),
        })
    } else {
        None
    }
}

/// Whether an erase order comes from the canvas starter or a current admin for this canvas.
pub fn order_counts(address: &str, lock: &Lock, o: &EraseOrder) -> bool {
    if !is_valid_key(&o.by) {
        return false;
    }
    if o.by != lock.root && !lock.admins.iter().any(|a| a == &o.by) {
        return false;
    }
    let mut msg = Vec::with_capacity(6 + address.len() + o.heads.len().saturating_mul(17));
    msg.extend_from_slice(b"erase\n");
    msg.extend_from_slice(address.as_bytes());
    for h in &o.heads {
        msg.push(b'\n');
        let enc = encode_url_12(h);
        msg.extend_from_slice(&enc);
    }
    verify_ed25519(&o.by, &o.sig, &msg)
}

/// Whether a drop order for file parts comes from the canvas starter or a current admin.
pub fn drop_counts(address: &str, lock: &Lock, o: &DropOrder) -> bool {
    if !is_valid_key(&o.by) {
        return false;
    }
    if o.by != lock.root && !lock.admins.iter().any(|a| a == &o.by) {
        return false;
    }
    let mut msg = Vec::with_capacity(5 + address.len() + o.parts.len().saturating_mul(44));
    msg.extend_from_slice(b"drop\n");
    msg.extend_from_slice(address.as_bytes());
    for h in &o.parts {
        msg.push(b'\n');
        msg.extend_from_slice(h.as_bytes());
    }
    verify_ed25519(&o.by, &o.sig, &msg)
}

/// Decodes the base64url JSON `open` part of a sealed change without building a DOM tree.
pub fn parse_open_part(open_b64: &[u8]) -> Option<OpenPart> {
    let s = std::str::from_utf8(open_b64).ok()?;
    let decoded = decode_url(s)?;
    let text = std::str::from_utf8(&decoded).ok()?;
    let mut de = serde_json::Deserializer::from_str(text);
    let part = OpenPartSeed.deserialize(&mut de).ok()?;
    de.end().ok()?;
    part
}

// --- Streaming serde seeds (shared by `door` and `protocol`) ---

/// Accepts a JSON safe non-negative integer (`Number.isSafeInteger(x) && x >= 0`).
pub(crate) struct OptWholeIntSeed;

impl<'de> DeserializeSeed<'de> for OptWholeIntSeed {
    type Value = Option<u64>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptWholeIntVisitor)
    }
}

struct OptWholeIntVisitor;

impl<'de> Visitor<'de> for OptWholeIntVisitor {
    type Value = Option<u64>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional whole safe integer")
    }
    fn visit_i64<E>(self, v: i64) -> Result<Self::Value, E> {
        if (0..=MAX_SAFE_INT).contains(&v) {
            Ok(Some(v as u64))
        } else {
            Ok(None)
        }
    }
    fn visit_u64<E>(self, v: u64) -> Result<Self::Value, E> {
        if v <= MAX_SAFE_INT as u64 {
            Ok(Some(v))
        } else {
            Ok(None)
        }
    }
    fn visit_f64<E>(self, v: f64) -> Result<Self::Value, E> {
        if v.is_finite() && v.fract() == 0.0 && v >= 0.0 && v <= (MAX_SAFE_INT as f64) {
            Ok(Some(v as u64))
        } else {
            Ok(None)
        }
    }
    fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> { Ok(None) }
    fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> { Ok(None) }
    fn visit_unit<E>(self) -> Result<Self::Value, E> { Ok(None) }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(None)
    }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
        Ok(None)
    }
}

/// Accepts a 43-char base64url key string, returning `None` for any other type or invalid key.
pub(crate) struct OptKeySeed;

impl<'de> DeserializeSeed<'de> for OptKeySeed {
    type Value = Option<String>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptKeyVisitor)
    }
}

struct OptKeyVisitor;

impl<'de> Visitor<'de> for OptKeyVisitor {
    type Value = Option<String>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional 43-char key")
    }
    fn visit_str<E>(self, v: &str) -> Result<Self::Value, E> {
        if is_valid_key(v) {
            Ok(Some(v.to_owned()))
        } else {
            Ok(None)
        }
    }
    fn visit_string<E>(self, v: String) -> Result<Self::Value, E> {
        if is_valid_key(&v) {
            Ok(Some(v))
        } else {
            Ok(None)
        }
    }
    fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> { Ok(None) }
    fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_unit<E>(self) -> Result<Self::Value, E> { Ok(None) }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(None)
    }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
        Ok(None)
    }
}

struct OptBoundedStrSeed(usize);

impl<'de> DeserializeSeed<'de> for OptBoundedStrSeed {
    type Value = Option<String>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptBoundedStrVisitor(self.0))
    }
}

struct OptBoundedStrVisitor(usize);

impl<'de> Visitor<'de> for OptBoundedStrVisitor {
    type Value = Option<String>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional bounded string")
    }
    fn visit_str<E>(self, v: &str) -> Result<Self::Value, E> {
        if v.len() <= self.0 {
            Ok(Some(v.to_owned()))
        } else {
            Ok(None)
        }
    }
    fn visit_string<E>(self, v: String) -> Result<Self::Value, E> {
        if v.len() <= self.0 {
            Ok(Some(v))
        } else {
            Ok(None)
        }
    }
    fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> { Ok(None) }
    fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_unit<E>(self) -> Result<Self::Value, E> { Ok(None) }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(None)
    }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
        Ok(None)
    }
}

/// Accepts an array of at most `MAX_ADMINS` valid keys; any invalid item rejects the whole array.
struct OptAdminsSeed;

impl<'de> DeserializeSeed<'de> for OptAdminsSeed {
    type Value = Option<Vec<String>>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptAdminsVisitor)
    }
}

struct OptAdminsVisitor;

impl<'de> Visitor<'de> for OptAdminsVisitor {
    type Value = Option<Vec<String>>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional admin key list")
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        let mut out = Vec::new();
        let mut valid = true;
        while let Some(item) = seq.next_element_seed(OptKeySeed)? {
            if !valid {
                continue;
            }
            if out.len() >= MAX_ADMINS {
                valid = false;
                out.clear();
                continue;
            }
            match item {
                Some(k) => out.push(k),
                None => {
                    valid = false;
                    out.clear();
                }
            }
        }
        if valid { Ok(Some(out)) } else { Ok(None) }
    }
    fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> { Ok(None) }
    fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> { Ok(None) }
    fn visit_unit<E>(self) -> Result<Self::Value, E> { Ok(None) }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
        Ok(None)
    }
}

/// Accepts a lock card object, returning `None` for malformed or non-object values.
pub(crate) struct OptCardSeed;

impl<'de> DeserializeSeed<'de> for OptCardSeed {
    type Value = Option<Card>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptCardVisitor)
    }
}

struct OptCardVisitor;

impl<'de> Visitor<'de> for OptCardVisitor {
    type Value = Option<Card>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional lock card")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        let mut r = None;
        let mut n = None;
        let mut door = None;
        let mut admins = None;
        let mut by = None;
        let mut sig = None;

        while let Some(key) = map.next_key::<String>()? {
            match key.as_str() {
                "r" => r = map.next_value_seed(OptWholeIntSeed)?,
                "n" => n = map.next_value_seed(OptWholeIntSeed)?,
                "door" => door = map.next_value_seed(OptKeySeed)?,
                "admins" => admins = map.next_value_seed(OptAdminsSeed)?,
                "by" => by = map.next_value_seed(OptKeySeed)?,
                "sig" => sig = map.next_value_seed(OptBoundedStrSeed(MAX_SIG_TEXT_LEN))?,
                _ => {
                    let _ = map.next_value::<IgnoredAny>()?;
                }
            }
        }
        match (r, n, door, admins, by, sig) {
            (Some(r), Some(n), Some(door), Some(admins), Some(by), Some(sig)) => Ok(Some(Card {
                r,
                n,
                door,
                admins,
                by,
                sig,
            })),
            _ => Ok(None),
        }
    }
    fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> { Ok(None) }
    fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> { Ok(None) }
    fn visit_unit<E>(self) -> Result<Self::Value, E> { Ok(None) }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(None)
    }
}

struct OptHeadSeed;

impl<'de> DeserializeSeed<'de> for OptHeadSeed {
    type Value = Option<[u8; 12]>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptHeadVisitor)
    }
}

struct OptHeadVisitor;

impl<'de> Visitor<'de> for OptHeadVisitor {
    type Value = Option<[u8; 12]>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional 16-char head")
    }
    fn visit_str<E>(self, v: &str) -> Result<Self::Value, E> {
        if is_valid_head_str(v) {
            Ok(decode_url_exact::<12>(v))
        } else {
            Ok(None)
        }
    }
    fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> { Ok(None) }
    fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_unit<E>(self) -> Result<Self::Value, E> { Ok(None) }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(None)
    }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
        Ok(None)
    }
}

/// Accepts an array of 16-char heads; any invalid item rejects the whole list.
struct OptHeadsSeed;

impl<'de> DeserializeSeed<'de> for OptHeadsSeed {
    type Value = Option<Vec<[u8; 12]>>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptHeadsVisitor)
    }
}

struct OptHeadsVisitor;

impl<'de> Visitor<'de> for OptHeadsVisitor {
    type Value = Option<Vec<[u8; 12]>>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional erase head list")
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        let mut out = Vec::new();
        let mut valid = true;
        while let Some(item) = seq.next_element_seed(OptHeadSeed)? {
            if !valid {
                continue;
            }
            if out.len() >= MAX_ERASE_HEADS {
                valid = false;
                out.clear();
                continue;
            }
            match item {
                Some(h) => out.push(h),
                None => {
                    valid = false;
                    out.clear();
                }
            }
        }
        if valid { Ok(Some(out)) } else { Ok(None) }
    }
    fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> { Ok(None) }
    fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> { Ok(None) }
    fn visit_unit<E>(self) -> Result<Self::Value, E> { Ok(None) }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
        Ok(None)
    }
}

struct OptEraseSeed;

impl<'de> DeserializeSeed<'de> for OptEraseSeed {
    type Value = Option<EraseOrder>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptEraseVisitor)
    }
}

struct OptEraseVisitor;

impl<'de> Visitor<'de> for OptEraseVisitor {
    type Value = Option<EraseOrder>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional erase order")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        let mut heads = None;
        let mut by = None;
        let mut sig = None;
        while let Some(key) = map.next_key::<String>()? {
            match key.as_str() {
                "heads" => heads = map.next_value_seed(OptHeadsSeed)?,
                "by" => by = map.next_value_seed(OptKeySeed)?,
                "sig" => sig = map.next_value_seed(OptBoundedStrSeed(MAX_SIG_TEXT_LEN))?,
                _ => {
                    let _ = map.next_value::<IgnoredAny>()?;
                }
            }
        }
        match (heads, by, sig) {
            (Some(heads), Some(by), Some(sig)) => Ok(Some(EraseOrder { heads, by, sig })),
            _ => Ok(None),
        }
    }
    fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> { Ok(None) }
    fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> { Ok(None) }
    fn visit_unit<E>(self) -> Result<Self::Value, E> { Ok(None) }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(None)
    }
}

/// Accepts a 43-char base64url part name string, returning `None` for any other type or invalid name.
pub(crate) struct OptPartNameSeed;

impl<'de> DeserializeSeed<'de> for OptPartNameSeed {
    type Value = Option<PartName>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptPartNameVisitor)
    }
}

struct OptPartNameVisitor;

impl<'de> Visitor<'de> for OptPartNameVisitor {
    type Value = Option<PartName>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional 43-char part name")
    }
    fn visit_str<E>(self, v: &str) -> Result<Self::Value, E> {
        Ok(PartName::parse(v))
    }
    fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> { Ok(None) }
    fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_unit<E>(self) -> Result<Self::Value, E> { Ok(None) }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(None)
    }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
        Ok(None)
    }
}

/// Accepts an array of 43-char part names; any invalid item rejects the whole list.
struct OptDropPartsSeed;

impl<'de> DeserializeSeed<'de> for OptDropPartsSeed {
    type Value = Option<Vec<PartName>>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptDropPartsVisitor)
    }
}

struct OptDropPartsVisitor;

impl<'de> Visitor<'de> for OptDropPartsVisitor {
    type Value = Option<Vec<PartName>>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional drop part name list")
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        let mut out = Vec::new();
        let mut valid = true;
        while let Some(item) = seq.next_element_seed(OptPartNameSeed)? {
            if !valid {
                continue;
            }
            if out.len() >= MAX_DROP_PARTS {
                valid = false;
                out.clear();
                continue;
            }
            match item {
                Some(h) => out.push(h),
                None => {
                    valid = false;
                    out.clear();
                }
            }
        }
        if valid { Ok(Some(out)) } else { Ok(None) }
    }
    fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> { Ok(None) }
    fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> { Ok(None) }
    fn visit_unit<E>(self) -> Result<Self::Value, E> { Ok(None) }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
        Ok(None)
    }
}

struct OptDropSeed;

impl<'de> DeserializeSeed<'de> for OptDropSeed {
    type Value = Option<DropOrder>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptDropVisitor)
    }
}

struct OptDropVisitor;

impl<'de> Visitor<'de> for OptDropVisitor {
    type Value = Option<DropOrder>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional drop order")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        let mut parts = None;
        let mut by = None;
        let mut sig = None;
        while let Some(key) = map.next_key::<String>()? {
            match key.as_str() {
                "parts" => parts = map.next_value_seed(OptDropPartsSeed)?,
                "by" => by = map.next_value_seed(OptKeySeed)?,
                "sig" => sig = map.next_value_seed(OptBoundedStrSeed(MAX_SIG_TEXT_LEN))?,
                _ => {
                    let _ = map.next_value::<IgnoredAny>()?;
                }
            }
        }
        match (parts, by, sig) {
            (Some(parts), Some(by), Some(sig)) => Ok(Some(DropOrder { parts, by, sig })),
            _ => Ok(None),
        }
    }
    fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> { Ok(None) }
    fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> { Ok(None) }
    fn visit_unit<E>(self) -> Result<Self::Value, E> { Ok(None) }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(None)
    }
}

struct OpenPartSeed;

impl<'de> DeserializeSeed<'de> for OpenPartSeed {
    type Value = Option<OpenPart>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OpenPartVisitor)
    }
}

struct OpenPartVisitor;

impl<'de> Visitor<'de> for OpenPartVisitor {
    type Value = Option<OpenPart>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional machine-readable open object")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        let mut out = OpenPart::default();
        while let Some(key) = map.next_key::<String>()? {
            match key.as_str() {
                "card" => out.card = map.next_value_seed(OptCardSeed)?,
                "erase" => out.erase = map.next_value_seed(OptEraseSeed)?,
                "drop" => out.drop = map.next_value_seed(OptDropSeed)?,
                _ => {
                    let _ = map.next_value::<IgnoredAny>()?;
                }
            }
        }
        Ok(Some(out))
    }
    fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> { Ok(None) }
    fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> { Ok(None) }
    fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> { Ok(None) }
    fn visit_unit<E>(self) -> Result<Self::Value, E> { Ok(None) }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};

    fn keypair(seed_byte: u8) -> (SigningKey, String) {
        let sk = SigningKey::from_bytes(&[seed_byte; 32]);
        let pub_b64 = encode_url(sk.verifying_key().as_bytes());
        (sk, pub_b64)
    }

    /// The same signatures as in test/core.mjs. A machine that took one of these where the members do not, or the
    /// other way round, would count another door than they do.
    #[test]
    fn odd_signatures_hold_here_when_they_hold_with_the_members() {
        let all: serde_json::Value =
            serde_json::from_str(include_str!("../../test/signatures.json")).unwrap();
        let hex = |v: &serde_json::Value| -> Vec<u8> {
            let s = v.as_str().unwrap();
            (0..s.len())
                .step_by(2)
                .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
                .collect()
        };
        let mut seen = 0;
        for x in all.as_array().unwrap() {
            let holds = verify_ed25519(
                &encode_url(&hex(&x["pub"])),
                &encode_url(&hex(&x["sig"])),
                &hex(&x["msg"]),
            );
            assert_eq!(holds, x["ok"].as_bool().unwrap(), "{}", x["name"]);
            seen += 1;
        }
        assert!(seen > 14);
    }

    fn sign_card(
        address: &str,
        sk: &SigningKey,
        r: u64,
        n: u64,
        door: &str,
        admins: Vec<String>,
    ) -> Card {
        let mut said = format!("lock\n{address}\n{r}\n{n}\n{door}");
        for a in &admins {
            said.push('\n');
            said.push_str(a);
        }
        let sig = encode_url(&sk.sign(said.as_bytes()).to_bytes());
        Card {
            r,
            n,
            door: door.to_owned(),
            admins,
            by: encode_url(sk.verifying_key().as_bytes()),
            sig,
        }
    }

    fn sign_erase(address: &str, sk: &SigningKey, heads: Vec<[u8; 12]>) -> EraseOrder {
        let mut msg = format!("erase\n{address}").into_bytes();
        for h in &heads {
            msg.push(b'\n');
            msg.extend_from_slice(&encode_url_12(h));
        }
        let sig = encode_url(&sk.sign(&msg).to_bytes());
        EraseOrder {
            heads,
            by: encode_url(sk.verifying_key().as_bytes()),
            sig,
        }
    }

    #[test]
    fn test_change_parts_and_emptied() {
        let kid = "0123456789ab";
        let head = "H".repeat(40);
        let full = format!("{kid}.{head}.body123");
        let p = parse_change_parts(full.as_bytes()).unwrap();
        assert_eq!(p.kid, kid.as_bytes());
        assert_eq!(p.head, head.as_bytes());
        assert_eq!(p.body, b"body123");
        assert_eq!(p.open, b"");
        assert_eq!(
            emptied_bytes(full.as_bytes()).unwrap(),
            format!("{kid}.{head}.").into_bytes()
        );

        let with_open = format!("{kid}.{head}.body123.eyJnaXZlIjp0cnVlfQ");
        let p2 = parse_change_parts(with_open.as_bytes()).unwrap();
        assert_eq!(p2.body, b"body123");
        assert_eq!(p2.open, b"eyJnaXZlIjp0cnVlfQ");
        let emp2 = emptied_bytes(with_open.as_bytes()).unwrap();
        assert_eq!(emp2, format!("{kid}.{head}..eyJnaXZlIjp0cnVlfQ").into_bytes());
        let p2e = parse_change_parts(&emp2).unwrap();
        assert_eq!(p2e.body, b"");
        assert_eq!(p2e.open, b"eyJnaXZlIjp0cnVlfQ");

        // Bare without open is valid; trailing dot with empty open is invalid.
        assert!(is_valid_sealed_change(&format!("{kid}.{head}.")));
        assert!(!is_valid_sealed_change(&format!("{kid}.{head}..")));
        assert!(!is_valid_sealed_change(&format!("{kid}.{head}.b.")));
        assert!(!is_valid_sealed_change(&format!("{kid}.{head}.b.o.extra")));
        assert!(!is_valid_sealed_change(&format!("short.{head}.b")));
        assert!(!is_valid_sealed_change(&format!("{kid}.{}.b", "H".repeat(39))));
        assert!(!is_valid_sealed_change("no_dots_at_all"));
    }

    #[test]
    fn test_next_lock_rules_and_limits() {
        let (root_sk, root) = keypair(1);
        let (bo_sk, bo) = keypair(2);
        let (cy_sk, cy) = keypair(3);
        let (_, d0) = keypair(10);
        let (_, d1) = keypair(11);
        let (_, d2) = keypair(12);
        let (_, d3) = keypair(13);
        let addr = address_of(&root, &d0);
        let lock0 = Lock::first(root.clone(), d0.clone());

        // Non-admin cannot move lock.
        let bad_non_admin = sign_card(&addr, &bo_sk, 0, 1, &d1, vec![root.clone(), bo.clone()]);
        assert!(next_lock(&addr, &lock0, &bad_non_admin).is_none());

        // Root must strictly increase r (r == 0 rejected even if n increases).
        let bad_root_r0 = sign_card(&addr, &root_sk, 0, 1, &d1, vec![root.clone(), bo.clone()]);
        assert!(next_lock(&addr, &lock0, &bad_root_r0).is_none());

        // Root moves lock with r=1, n=1 and adds Bo as admin.
        let c1 = sign_card(&addr, &root_sk, 1, 1, &d1, vec![root.clone(), bo.clone()]);
        let lock1 = next_lock(&addr, &lock0, &c1).unwrap();
        assert_eq!(lock1.r, 1);
        assert_eq!(lock1.n, 1);
        assert_eq!(lock1.door, d1);

        // Card from another canvas address does not count.
        assert!(next_lock(&address_of(&bo, &d0), &lock0, &c1).is_none());

        // Admin cannot change r (neither up nor down).
        let bad_r_up = sign_card(&addr, &bo_sk, 2, 2, &d2, vec![bo.clone()]);
        assert!(next_lock(&addr, &lock1, &bad_r_up).is_none());
        let bad_r_down = sign_card(&addr, &bo_sk, 0, 2, &d2, vec![bo.clone()]);
        assert!(next_lock(&addr, &lock1, &bad_r_down).is_none());

        // Admin cannot jump n by > 1000, but exactly +1000 is allowed.
        let too_far = sign_card(&addr, &bo_sk, 1, 1002, &d2, vec![bo.clone()]);
        assert!(next_lock(&addr, &lock1, &too_far).is_none());
        let exact_jump = sign_card(&addr, &bo_sk, 1, 1001, &d2, vec![bo.clone()]);
        assert!(next_lock(&addr, &lock1, &exact_jump).is_some());

        // Tie-break when two admins emit cards at the same n: higher door string wins.
        let (lo, hi) = if d2 < d3 { (d2.clone(), d3.clone()) } else { (d3.clone(), d2.clone()) };
        let c_lo = sign_card(&addr, &bo_sk, 1, 2, &lo, vec![root.clone(), bo.clone()]);
        let c_hi = sign_card(&addr, &bo_sk, 1, 2, &hi, vec![root.clone(), bo.clone()]);
        let lock_lo = next_lock(&addr, &lock1, &c_lo).unwrap();
        let lock_hi = next_lock(&addr, &lock_lo, &c_hi).unwrap();
        assert_eq!(lock_hi.door, hi);
        // Applying lo after hi is ignored; re-applying hi with same door is ignored; smaller n is ignored.
        assert!(next_lock(&addr, &lock_hi, &c_lo).is_none());
        assert!(next_lock(&addr, &lock_hi, &c_hi).is_none());
        let smaller_n = sign_card(&addr, &bo_sk, 1, 1, &hi, vec![root.clone(), bo.clone()]);
        assert!(next_lock(&addr, &lock_hi, &smaller_n).is_none());

        // Rogue admin removes root from admins and pushes n high; root still overrides with r+1 and smaller n.
        let rogue = sign_card(&addr, &bo_sk, 1, 500, &d2, vec![bo.clone()]);
        let lock_rogue = next_lock(&addr, &lock_hi, &rogue).unwrap();
        assert!(!lock_rogue.admins.contains(&root));
        let rescue = sign_card(&addr, &root_sk, 2, 2, &d3, vec![root.clone(), cy.clone()]);
        let lock_rescued = next_lock(&addr, &lock_rogue, &rescue).unwrap();
        assert_eq!(lock_rescued.r, 2);
        assert_eq!(lock_rescued.n, 2);
        assert_eq!(lock_rescued.door, d3);
        assert_eq!(lock_rescued.admins, vec![root.clone(), cy.clone()]);

        // Removed admin (Bo) can no longer move the lock; newly added admin (Cy) can.
        let bo_removed = sign_card(&addr, &bo_sk, 2, 3, &d1, vec![bo.clone()]);
        assert!(next_lock(&addr, &lock_rescued, &bo_removed).is_none());
        let cy_ok = sign_card(&addr, &cy_sk, 2, 3, &d1, vec![root.clone(), cy.clone()]);
        assert!(next_lock(&addr, &lock_rescued, &cy_ok).is_some());

        // Root is not bound by the +1000 jump limit on n when r increases.
        let root_big_n = sign_card(&addr, &root_sk, 3, 50_000, &d1, vec![root.clone()]);
        assert!(next_lock(&addr, &lock_rescued, &root_big_n).is_some());

        // Unsafe integers (> 2^53 - 1) are rejected.
        let unsafe_r = sign_card(&addr, &root_sk, MAX_SAFE_INT as u64 + 1, 3, &d1, vec![root.clone()]);
        assert!(next_lock(&addr, &lock_rescued, &unsafe_r).is_none());
        let unsafe_n = sign_card(&addr, &root_sk, 3, MAX_SAFE_INT as u64 + 1, &d1, vec![root.clone()]);
        assert!(next_lock(&addr, &lock_rescued, &unsafe_n).is_none());

        // Admin list limit: 200 accepted, 201 rejected, 0 accepted.
        let admins_200 = vec![root.clone(); 200];
        let c_200 = sign_card(&addr, &root_sk, 3, 3, &d1, admins_200);
        assert!(next_lock(&addr, &lock_rescued, &c_200).is_some());
        let admins_201 = vec![root.clone(); 201];
        let c_201 = sign_card(&addr, &root_sk, 3, 3, &d1, admins_201);
        assert!(next_lock(&addr, &lock_rescued, &c_201).is_none());
        let c_0 = sign_card(&addr, &root_sk, 3, 3, &d1, vec![]);
        assert!(next_lock(&addr, &lock_rescued, &c_0).is_some());

        // Tampered signature rejected.
        let mut tampered = c_0;
        tampered.door = d2;
        assert!(next_lock(&addr, &lock_rescued, &tampered).is_none());
    }

    #[test]
    fn test_open_part_adversarial_json_limits() {
        let (_, k) = keypair(7);
        // Any bad key in `admins` rejects the whole card (never silently drops it).
        let bad_admin = format!(
            r#"{{"card":{{"r":1,"n":1,"door":"{k}","admins":["{k}","short"],"by":"{k}","sig":"sig"}}}}"#
        );
        assert!(parse_open_part(encode_url(bad_admin.as_bytes()).as_bytes()).unwrap().card.is_none());

        // Over 200 admins rejects the whole card.
        let many_admins = vec![format!("\"{k}\""); 201].join(",");
        let over_admins = format!(
            r#"{{"card":{{"r":1,"n":1,"door":"{k}","admins":[{many_admins}],"by":"{k}","sig":"sig"}}}}"#
        );
        assert!(parse_open_part(encode_url(over_admins.as_bytes()).as_bytes()).unwrap().card.is_none());

        // Fractional, negative, or unsafe numbers reject the card; exact `.0` float integer is accepted like JS.
        for bad_r in ["-1", "1.5", "9007199254740992", "\"1\"", "null", "true"] {
            let j = format!(
                r#"{{"card":{{"r":{bad_r},"n":1,"door":"{k}","admins":["{k}"],"by":"{k}","sig":"sig"}}}}"#
            );
            assert!(parse_open_part(encode_url(j.as_bytes()).as_bytes()).unwrap().card.is_none(), "should reject r={bad_r}");
        }
        let float_int = format!(
            r#"{{"card":{{"r":2.0,"n":3.0,"door":"{k}","admins":["{k}"],"by":"{k}","sig":"sig"}}}}"#
        );
        let parsed_f = parse_open_part(encode_url(float_int.as_bytes()).as_bytes()).unwrap().card.unwrap();
        assert_eq!((parsed_f.r, parsed_f.n), (2, 3));

        // Deeply nested JSON does not overflow stack.
        let deep = format!("{}{}", "[".repeat(500), "]".repeat(500));
        assert!(parse_open_part(encode_url(deep.as_bytes()).as_bytes()).is_none());
    }

    #[test]
    fn test_order_counts_and_open_part_parsing() {
        let (root_sk, root) = keypair(1);
        let (bo_sk, bo) = keypair(2);
        let (cy_sk, cy) = keypair(3);
        let (_, d0) = keypair(10);
        let addr = address_of(&root, &d0);
        // Lock where root is NOT in admins (rogue admin removed root), only bo is in admins.
        let lock = Lock {
            root: root.clone(),
            r: 1,
            n: 5,
            door: d0.clone(),
            admins: vec![bo.clone()],
        };

        let h1 = compute_head(b"0123456789ab", &"H".repeat(40).into_bytes());
        let h2 = compute_head(b"0123456789ac", &"J".repeat(40).into_bytes());

        // Both admin (bo) and root (even when not in admins) count; non-admin (cy) does not.
        let o_bo = sign_erase(&addr, &bo_sk, vec![h1, h2]);
        let o_root = sign_erase(&addr, &root_sk, vec![h1]);
        let o_cy = sign_erase(&addr, &cy_sk, vec![h1]);
        assert!(order_counts(&addr, &lock, &o_bo));
        assert!(order_counts(&addr, &lock, &o_root));
        assert!(!order_counts(&addr, &lock, &o_cy));

        // Wrong canvas address or tampered heads rejected.
        assert!(!order_counts(&address_of(&cy, &d0), &lock, &o_bo));
        let mut swapped = o_bo.clone();
        swapped.heads.reverse();
        assert!(!order_counts(&addr, &lock, &swapped));

        // Empty heads validly signed counts (harmless no-op).
        let o_empty = sign_erase(&addr, &bo_sk, vec![]);
        assert!(order_counts(&addr, &lock, &o_empty));

        // Parsing open_part JSON rejects an erase order if ANY head is malformed.
        let h1_s = std::str::from_utf8(&encode_url_12(&h1)).unwrap().to_owned();
        let bad_json = format!(
            r#"{{"erase":{{"heads":["{h1_s}","short"],"by":"{bo}","sig":"{}"}}}}"#,
            o_bo.sig
        );
        let bad_b64 = encode_url(bad_json.as_bytes());
        let parsed = parse_open_part(bad_b64.as_bytes()).unwrap();
        assert!(parsed.erase.is_none());

        let good_json = format!(
            r#"{{"erase":{{"heads":["{h1_s}"],"by":"{root}","sig":"{}"}}}}"#,
            o_root.sig
        );
        let good_b64 = encode_url(good_json.as_bytes());
        let parsed_ok = parse_open_part(good_b64.as_bytes()).unwrap();
        assert_eq!(parsed_ok.erase, Some(o_root));

        // Non-object JSON or bad base64 returns None without panicking.
        assert!(parse_open_part(b"!!!").is_none());
        assert!(parse_open_part(encode_url(b"null").as_bytes()).is_none());
        assert!(parse_open_part(encode_url(b"[]").as_bytes()).is_none());
        assert!(parse_open_part(encode_url(b"{").as_bytes()).is_none());
    }

    fn sign_drop(address: &str, sk: &SigningKey, parts: Vec<PartName>) -> DropOrder {
        let mut msg = format!("drop\n{address}").into_bytes();
        for p in &parts {
            msg.push(b'\n');
            msg.extend_from_slice(p.as_bytes());
        }
        let sig = encode_url(&sk.sign(&msg).to_bytes());
        DropOrder {
            parts,
            by: encode_url(sk.verifying_key().as_bytes()),
            sig,
        }
    }

    #[test]
    fn test_part_name_and_drop_counts() {
        let p_empty = PartName::from_sha256(b"");
        assert_eq!(p_empty.as_str(), "47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU");
        assert_eq!(PartName::parse(p_empty.as_str()), Some(p_empty));
        assert!(PartName::parse("../../etc/passwd").is_none());
        assert!(PartName::parse(&"A".repeat(42)).is_none());
        assert!(PartName::parse(&"A".repeat(44)).is_none());
        assert!(PartName::parse(&format!("{}!", "A".repeat(42))).is_none());

        let (root_sk, root) = keypair(1);
        let (bo_sk, bo) = keypair(2);
        let (cy_sk, cy) = keypair(3);
        let (_, d0) = keypair(10);
        let addr = address_of(&root, &d0);
        // Root not in admins still counts; present admin Bo counts; non-admin Cy does not.
        let lock = Lock {
            root: root.clone(),
            r: 1,
            n: 5,
            door: d0.clone(),
            admins: vec![bo.clone()],
        };

        let p1 = PartName::from_sha256(b"part one");
        let p2 = PartName::from_sha256(b"part two");
        let d_bo = sign_drop(&addr, &bo_sk, vec![p1, p2]);
        let d_root = sign_drop(&addr, &root_sk, vec![p1]);
        let d_cy = sign_drop(&addr, &cy_sk, vec![p1]);
        assert!(drop_counts(&addr, &lock, &d_bo));
        assert!(drop_counts(&addr, &lock, &d_root));
        assert!(!drop_counts(&addr, &lock, &d_cy));

        // Wrong address or reordered parts rejected.
        assert!(!drop_counts(&address_of(&cy, &d0), &lock, &d_bo));
        let mut swapped = d_bo.clone();
        swapped.parts.reverse();
        assert!(!drop_counts(&addr, &lock, &swapped));

        // Empty parts validly signed counts (no-op).
        let d_empty = sign_drop(&addr, &bo_sk, vec![]);
        assert!(drop_counts(&addr, &lock, &d_empty));

        // OpenPart parsing: any invalid part rejects the whole drop order.
        let bad_drop = format!(
            r#"{{"drop":{{"parts":["{}","../bad"],"by":"{bo}","sig":"{}"}}}}"#,
            p1.as_str(),
            d_bo.sig
        );
        assert!(parse_open_part(encode_url(bad_drop.as_bytes()).as_bytes())
            .unwrap()
            .drop
            .is_none());

        // OpenPart can hold card, erase, and drop together.
        let h1 = compute_head(b"0123456789ab", &"H".repeat(40).into_bytes());
        let h1_s = std::str::from_utf8(&encode_url_12(&h1)).unwrap().to_owned();
        let c1 = sign_card(&addr, &root_sk, 2, 6, &d0, vec![root.clone(), bo.clone()]);
        let e1 = sign_erase(&addr, &bo_sk, vec![h1]);
        let combo = format!(
            r#"{{"card":{{"r":2,"n":6,"door":"{d0}","admins":["{root}","{bo}"],"by":"{root}","sig":"{}"}},"erase":{{"heads":["{h1_s}"],"by":"{bo}","sig":"{}"}},"drop":{{"parts":["{}","{}"],"by":"{bo}","sig":"{}"}}}}"#,
            c1.sig,
            e1.sig,
            p1.as_str(),
            p2.as_str(),
            d_bo.sig
        );
        let parsed = parse_open_part(encode_url(combo.as_bytes()).as_bytes()).unwrap();
        assert_eq!(parsed.card, Some(c1));
        assert_eq!(parsed.erase, Some(e1));
        assert_eq!(parsed.drop, Some(d_bo));
    }
}
