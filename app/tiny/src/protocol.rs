//! Holder JSON wire protocol parsing, Ed25519 authentication, and message serialization.

use std::collections::HashMap;
use std::fmt;

use ed25519_dalek::{Signature, VerifyingKey};
use serde::de::{Deserialize, DeserializeSeed, Deserializer, IgnoredAny, MapAccess, SeqAccess, Visitor};

use crate::b64::{decode_url_exact, encode_url_9, encode_url_into, encoded_url_len};
pub use crate::door::{
    is_valid_key, is_valid_sealed_change, is_word_dash_byte, Card, PartName, MAX_CHANGE_LEN,
    MAX_SAFE_INT, MAX_SIG_TEXT_LEN,
};
use crate::door::{OptCardSeed, OptKeySeed, OptPartNameSeed};
use crate::ws::{write_frame_header, OP_TEXT};

pub const MAX_SAY_LEN: usize = 6_000_000;
pub const MAX_SID_LEN: usize = 40;
pub const MAX_CARDS_PER_MSG: usize = 200;
pub const MAX_STOCK_NAMES: usize = 5000;
pub const MAX_KEEP_TEXT_LEN: usize = 2_000_000;
const MAX_HAD_ENTRIES: usize = 1024;

/// Counts UTF-16 code units, matching JavaScript `String.prototype.length`.
#[inline]
pub fn js_len(s: &str) -> usize {
    if s.is_ascii() {
        s.len()
    } else {
        s.encode_utf16().count()
    }
}

#[derive(Debug, Default)]
pub struct OpenFields {
    pub room: Option<String>,
    pub me: Option<String>,
    pub door: Option<String>,
    pub sid: Option<String>,
    pub first: Option<[String; 2]>,
    pub had: HashMap<String, usize>,
}

/// Distinguishes falsy/absent `open` (ignored for previously-connected visitors) from
/// non-object truthy `open` (always rejected with 1008, matching `if (m.open)` in JS).
#[derive(Debug, Default)]
pub enum OpenField {
    #[default]
    MissingOrFalsy,
    InvalidTruthy,
    Object(OpenFields),
}

#[derive(Debug, Default)]
pub struct MsgFields {
    pub open: OpenField,
    pub door: Option<String>,
    pub mine: Option<String>,
    pub cards: Option<Vec<Card>>,
    pub put: Option<Vec<String>>,
    pub stock: Option<Vec<PartName>>,
    pub need: Option<PartName>,
    pub keep: Option<(PartName, String)>,
    pub say: Option<String>,
    pub sid: Option<String>,
    pub n: Option<i64>,
    pub to: Option<String>,
}

#[derive(Debug)]
pub enum IncomingMsg {
    Object(MsgFields),
    /// In JS, `typeof [] === 'object'`: rejected with 1008 if never authed, ignored otherwise.
    Array,
    /// `null`, boolean, number, or string: rejected with 1007.
    NonObject,
}

/// Parses an incoming WebSocket text message using a streaming serde Visitor
/// (avoids building a `serde_json::Value` DOM tree).
pub fn parse_incoming(raw: &str) -> Result<IncomingMsg, ()> {
    let mut de = serde_json::Deserializer::from_str(raw);
    let msg = IncomingMsg::deserialize(&mut de).map_err(|_| ())?;
    de.end().map_err(|_| ())?;
    Ok(msg)
}

impl<'de> Deserialize<'de> for IncomingMsg {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        deserializer.deserialize_any(IncomingVisitor)
    }
}

struct IncomingVisitor;

impl<'de> Visitor<'de> for IncomingVisitor {
    type Value = IncomingMsg;

    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("any JSON value")
    }

    fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> {
        Ok(IncomingMsg::NonObject)
    }
    fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> {
        Ok(IncomingMsg::NonObject)
    }
    fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> {
        Ok(IncomingMsg::NonObject)
    }
    fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> {
        Ok(IncomingMsg::NonObject)
    }
    fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> {
        Ok(IncomingMsg::NonObject)
    }
    fn visit_unit<E>(self) -> Result<Self::Value, E> {
        Ok(IncomingMsg::NonObject)
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(IncomingMsg::Array)
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        let mut fields = MsgFields::default();
        while let Some(key) = map.next_key::<String>()? {
            match key.as_str() {
                "open" => {
                    fields.open = map.next_value_seed(OptOpenSeed)?;
                }
                "door" => {
                    fields.door = map.next_value_seed(OptStringSeed(MAX_SIG_TEXT_LEN))?;
                }
                "mine" => {
                    fields.mine = map.next_value_seed(OptStringSeed(MAX_SIG_TEXT_LEN))?;
                }
                "cards" => {
                    fields.cards = map.next_value_seed(OptCardsSeed)?;
                }
                "put" => {
                    fields.put = map.next_value_seed(OptPutSeed)?;
                }
                "stock" => {
                    fields.stock = map.next_value_seed(OptStockSeed)?;
                }
                "need" => {
                    fields.need = map.next_value_seed(OptPartNameSeed)?;
                }
                "keep" => {
                    fields.keep = map.next_value_seed(OptKeepSeed)?;
                }
                "say" => {
                    fields.say = map.next_value_seed(OptStringSeed(MAX_SAY_LEN))?;
                }
                "sid" => {
                    fields.sid = map.next_value_seed(OptStringSeed(MAX_SID_LEN))?;
                }
                "n" => {
                    fields.n = map.next_value_seed(OptSafeIntSeed)?;
                }
                "to" => {
                    fields.to = map.next_value_seed(OptStringSeed(MAX_SID_LEN))?;
                }
                _ => {
                    let _ = map.next_value::<IgnoredAny>()?;
                }
            }
        }
        Ok(IncomingMsg::Object(fields))
    }
}

/// Accepts a JSON string whose JS UTF-16 length <= `self.0`, returning `None` for any other JSON type or longer string.
struct OptStringSeed(usize);

impl<'de> DeserializeSeed<'de> for OptStringSeed {
    type Value = Option<String>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptStringVisitor(self.0))
    }
}

struct OptStringVisitor(usize);

impl<'de> Visitor<'de> for OptStringVisitor {
    type Value = Option<String>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional string")
    }
    fn visit_str<E>(self, v: &str) -> Result<Self::Value, E> {
        if js_len(v) <= self.0 {
            Ok(Some(v.to_owned()))
        } else {
            Ok(None)
        }
    }
    fn visit_string<E>(self, v: String) -> Result<Self::Value, E> {
        if js_len(&v) <= self.0 {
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

/// Accepts an exact JS safe integer (`Number.isSafeInteger`).
struct OptSafeIntSeed;

impl<'de> DeserializeSeed<'de> for OptSafeIntSeed {
    type Value = Option<i64>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptSafeIntVisitor)
    }
}

struct OptSafeIntVisitor;

impl<'de> Visitor<'de> for OptSafeIntVisitor {
    type Value = Option<i64>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional safe integer")
    }
    fn visit_i64<E>(self, v: i64) -> Result<Self::Value, E> {
        if (-MAX_SAFE_INT..=MAX_SAFE_INT).contains(&v) {
            Ok(Some(v))
        } else {
            Ok(None)
        }
    }
    fn visit_u64<E>(self, v: u64) -> Result<Self::Value, E> {
        if v <= MAX_SAFE_INT as u64 {
            Ok(Some(v as i64))
        } else {
            Ok(None)
        }
    }
    fn visit_f64<E>(self, v: f64) -> Result<Self::Value, E> {
        if v.is_finite()
            && v.fract() == 0.0
            && v >= -(MAX_SAFE_INT as f64)
            && v <= (MAX_SAFE_INT as f64)
        {
            Ok(Some(v as i64))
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

/// Accepts an array for `cards`, inspecting at most `MAX_CARDS_PER_MSG` (200) elements.
struct OptCardsSeed;

impl<'de> DeserializeSeed<'de> for OptCardsSeed {
    type Value = Option<Vec<Card>>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptCardsVisitor)
    }
}

struct OptCardsVisitor;

impl<'de> Visitor<'de> for OptCardsVisitor {
    type Value = Option<Vec<Card>>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional array of lock cards")
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        let mut out = Vec::new();
        let mut seen = 0usize;
        while seen < MAX_CARDS_PER_MSG {
            match seq.next_element_seed(OptCardSeed)? {
                Some(Some(card)) => {
                    out.push(card);
                    seen += 1;
                }
                Some(None) => {
                    seen += 1;
                }
                None => return Ok(Some(out)),
            }
        }
        // Ignore any cards past the first 200 without allocating.
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(Some(out))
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

/// Accepts an array for `put`, retaining only valid sealed change strings.
struct OptPutSeed;

impl<'de> DeserializeSeed<'de> for OptPutSeed {
    type Value = Option<Vec<String>>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptPutVisitor)
    }
}

struct OptPutVisitor;

impl<'de> Visitor<'de> for OptPutVisitor {
    type Value = Option<Vec<String>>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional array of sealed changes")
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        let mut out = Vec::new();
        while let Some(item) = seq.next_element_seed(OptSealedChangeSeed)? {
            if let Some(s) = item {
                out.push(s);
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
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
        Ok(None)
    }
}

struct OptSealedChangeSeed;

impl<'de> DeserializeSeed<'de> for OptSealedChangeSeed {
    type Value = Option<String>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptSealedChangeVisitor)
    }
}

struct OptSealedChangeVisitor;

impl<'de> Visitor<'de> for OptSealedChangeVisitor {
    type Value = Option<String>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional sealed change string")
    }
    fn visit_str<E>(self, v: &str) -> Result<Self::Value, E> {
        if is_valid_sealed_change(v) {
            Ok(Some(v.to_owned()))
        } else {
            Ok(None)
        }
    }
    fn visit_string<E>(self, v: String) -> Result<Self::Value, E> {
        if is_valid_sealed_change(&v) {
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

/// Accepts an array for `stock`, inspecting at most `MAX_STOCK_NAMES` (5000) elements
/// and retaining valid 43-char part names.
struct OptStockSeed;

impl<'de> DeserializeSeed<'de> for OptStockSeed {
    type Value = Option<Vec<PartName>>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptStockVisitor)
    }
}

struct OptStockVisitor;

impl<'de> Visitor<'de> for OptStockVisitor {
    type Value = Option<Vec<PartName>>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional array of part names")
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        let mut out = Vec::new();
        let mut seen = 0usize;
        while seen < MAX_STOCK_NAMES {
            match seq.next_element_seed(OptPartNameSeed)? {
                Some(Some(part)) => {
                    out.push(part);
                    seen += 1;
                }
                Some(None) => {
                    seen += 1;
                }
                None => return Ok(Some(out)),
            }
        }
        // Ignore items past the first 5000 without allocating.
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(Some(out))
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

/// Accepts `[name, base64url_data]` for `keep`, where `name` is a 43-char part name
/// and `data` is a string of at most `MAX_KEEP_TEXT_LEN` (2,000,000) JS characters.
struct OptKeepSeed;

impl<'de> DeserializeSeed<'de> for OptKeepSeed {
    type Value = Option<(PartName, String)>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptKeepVisitor)
    }
}

struct OptKeepVisitor;

impl<'de> Visitor<'de> for OptKeepVisitor {
    type Value = Option<(PartName, String)>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional [part_name, base64url] pair")
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        let Some(first) = seq.next_element_seed(OptPartNameSeed)? else {
            return Ok(None);
        };
        let result = if let Some(name) = first {
            match seq.next_element_seed(OptStringSeed(MAX_KEEP_TEXT_LEN))? {
                Some(Some(data)) => Some((name, data)),
                _ => None,
            }
        } else {
            None
        };
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(result)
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

/// Accepts `[ROOT, DOOR0]` where both elements are valid 43-char keys.
struct OptFirstSeed;

impl<'de> DeserializeSeed<'de> for OptFirstSeed {
    type Value = Option<[String; 2]>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptFirstVisitor)
    }
}

struct OptFirstVisitor;

impl<'de> Visitor<'de> for OptFirstVisitor {
    type Value = Option<[String; 2]>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional [root, door0] pair")
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        let first = seq.next_element_seed(OptKeySeed)?;
        let second = match first {
            Some(_) => seq.next_element_seed(OptKeySeed)?,
            None => return Ok(None),
        };
        let mut extra = false;
        while seq.next_element::<IgnoredAny>()?.is_some() {
            extra = true;
        }
        if extra {
            return Ok(None);
        }
        match (first, second) {
            (Some(Some(root)), Some(Some(door0))) => Ok(Some([root, door0])),
            _ => Ok(None),
        }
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

struct OptOpenSeed;

impl<'de> DeserializeSeed<'de> for OptOpenSeed {
    type Value = OpenField;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptOpenVisitor)
    }
}

struct OptOpenVisitor;

impl<'de> Visitor<'de> for OptOpenVisitor {
    type Value = OpenField;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional open object")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        let mut o = OpenFields::default();
        while let Some(key) = map.next_key::<String>()? {
            match key.as_str() {
                "room" => o.room = map.next_value_seed(OptStringSeed(64))?,
                "me" => o.me = map.next_value_seed(OptStringSeed(64))?,
                "door" => o.door = map.next_value_seed(OptStringSeed(64))?,
                "sid" => o.sid = map.next_value_seed(OptStringSeed(MAX_SID_LEN))?,
                "first" => o.first = map.next_value_seed(OptFirstSeed)?,
                "had" => o.had = map.next_value_seed(OptHadSeed)?,
                _ => {
                    let _ = map.next_value::<IgnoredAny>()?;
                }
            }
        }
        Ok(OpenField::Object(o))
    }
    fn visit_bool<E>(self, v: bool) -> Result<Self::Value, E> {
        Ok(if v { OpenField::InvalidTruthy } else { OpenField::MissingOrFalsy })
    }
    fn visit_i64<E>(self, v: i64) -> Result<Self::Value, E> {
        Ok(if v != 0 { OpenField::InvalidTruthy } else { OpenField::MissingOrFalsy })
    }
    fn visit_u64<E>(self, v: u64) -> Result<Self::Value, E> {
        Ok(if v != 0 { OpenField::InvalidTruthy } else { OpenField::MissingOrFalsy })
    }
    fn visit_f64<E>(self, v: f64) -> Result<Self::Value, E> {
        Ok(if v != 0.0 && !v.is_nan() {
            OpenField::InvalidTruthy
        } else {
            OpenField::MissingOrFalsy
        })
    }
    fn visit_str<E>(self, v: &str) -> Result<Self::Value, E> {
        Ok(if !v.is_empty() { OpenField::InvalidTruthy } else { OpenField::MissingOrFalsy })
    }
    fn visit_unit<E>(self) -> Result<Self::Value, E> {
        Ok(OpenField::MissingOrFalsy)
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(OpenField::InvalidTruthy)
    }
}

struct OptHadSeed;

impl<'de> DeserializeSeed<'de> for OptHadSeed {
    type Value = HashMap<String, usize>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptHadVisitor)
    }
}

struct OptHadVisitor;

impl<'de> Visitor<'de> for OptHadVisitor {
    type Value = HashMap<String, usize>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional had cursor map")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        let mut out = HashMap::new();
        while let Some(key) = map.next_key::<String>()? {
            let val = map.next_value_seed(OptSafeIntSeed)?;
            if key.len() <= 64 {
                if let Some(n) = val {
                    if n >= 0 {
                        if let Ok(u) = usize::try_from(n) {
                            if out.len() < MAX_HAD_ENTRIES || out.contains_key(&key) {
                                out.insert(key, u);
                            }
                        }
                    } else {
                        out.remove(&key);
                    }
                } else {
                    out.remove(&key);
                }
            }
        }
        Ok(out)
    }
    fn visit_bool<E>(self, _: bool) -> Result<Self::Value, E> { Ok(HashMap::new()) }
    fn visit_i64<E>(self, _: i64) -> Result<Self::Value, E> { Ok(HashMap::new()) }
    fn visit_u64<E>(self, _: u64) -> Result<Self::Value, E> { Ok(HashMap::new()) }
    fn visit_f64<E>(self, _: f64) -> Result<Self::Value, E> { Ok(HashMap::new()) }
    fn visit_str<E>(self, _: &str) -> Result<Self::Value, E> { Ok(HashMap::new()) }
    fn visit_unit<E>(self) -> Result<Self::Value, E> { Ok(HashMap::new()) }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        while seq.next_element::<IgnoredAny>()?.is_some() {}
        Ok(HashMap::new())
    }
}

/// Verifies both Ed25519 signatures on `${nonce}|${room}|${door}|${me}|${sid}`:
/// `door_sig` under `door` and `mine_sig` under `me`.
pub fn verify_open_signatures(
    nonce: &str,
    room: &str,
    door: &str,
    me: &str,
    sid: &str,
    door_sig: &str,
    mine_sig: &str,
) -> bool {
    let Some(door_bytes) = decode_url_exact::<32>(door) else {
        return false;
    };
    let Some(me_bytes) = decode_url_exact::<32>(me) else {
        return false;
    };
    let Some(door_sig_bytes) = decode_url_exact::<64>(door_sig) else {
        return false;
    };
    let Some(mine_sig_bytes) = decode_url_exact::<64>(mine_sig) else {
        return false;
    };
    let Ok(door_vk) = VerifyingKey::from_bytes(&door_bytes) else {
        return false;
    };
    let Ok(me_vk) = VerifyingKey::from_bytes(&me_bytes) else {
        return false;
    };
    let said = format!("{nonce}|{room}|{door}|{me}|{sid}");
    let d_sig = Signature::from_bytes(&door_sig_bytes);
    let m_sig = Signature::from_bytes(&mine_sig_bytes);
    door_vk.verify_strict(said.as_bytes(), &d_sig).is_ok()
        && me_vk.verify_strict(said.as_bytes(), &m_sig).is_ok()
}

// --- Outgoing JSON encoders ---

fn push_json_str(out: &mut Vec<u8>, s: &str) {
    out.push(b'"');
    for b in s.bytes() {
        match b {
            b'"' => out.extend_from_slice(b"\\\""),
            b'\\' => out.extend_from_slice(b"\\\\"),
            0x08 => out.extend_from_slice(b"\\b"),
            0x0c => out.extend_from_slice(b"\\f"),
            b'\n' => out.extend_from_slice(b"\\n"),
            b'\r' => out.extend_from_slice(b"\\r"),
            b'\t' => out.extend_from_slice(b"\\t"),
            0x00..=0x1f => {
                const HEX: &[u8; 16] = b"0123456789abcdef";
                out.extend_from_slice(b"\\u00");
                out.push(HEX[(b >> 4) as usize]);
                out.push(HEX[(b & 0xf) as usize]);
            }
            _ => out.push(b),
        }
    }
    out.push(b'"');
}

pub fn encode_hello(nonce: &str, name: &str, id: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(48 + nonce.len() + name.len() + id.len());
    out.extend_from_slice(b"{\"hello\":{\"nonce\":\"");
    out.extend_from_slice(nonce.as_bytes());
    out.extend_from_slice(b"\",\"name\":");
    push_json_str(&mut out, name);
    out.extend_from_slice(b",\"id\":");
    push_json_str(&mut out, id);
    out.extend_from_slice(b"}}");
    out
}

/// What `/health` says: that this program holds spaces, and which one it is.
pub fn encode_health(name: &str, id: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(48 + name.len() + id.len());
    out.extend_from_slice(b"{\"ok\":true,\"holds\":true,\"id\":");
    push_json_str(&mut out, id);
    out.extend_from_slice(b",\"name\":");
    push_json_str(&mut out, name);
    out.extend_from_slice(b"}");
    out
}

pub fn encode_log(log: &str) -> Vec<u8> {
    format!("{{\"log\":\"{log}\"}}").into_bytes()
}

pub fn encode_ok(n: usize) -> Vec<u8> {
    format!("{{\"ok\":{n}}}").into_bytes()
}

pub const NO_KEEP_MSG: &[u8] = br#"{"no":"This machine does not keep this canvas."}"#;
pub const NO_ROOM_MSG: &[u8] = br#"{"no":"This machine has no more room for this canvas."}"#;
pub const BEHIND_MSG: &[u8] = br#"{"behind":true}"#;

pub fn encode_out(sid: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(12 + sid.len());
    out.extend_from_slice(b"{\"out\":");
    push_json_str(&mut out, sid);
    out.push(b'}');
    out
}

pub fn encode_say(say: &str, sid: &str, n: i64, to: Option<&str>) -> Vec<u8> {
    let mut out = Vec::with_capacity(say.len() + sid.len() + 48);
    out.extend_from_slice(b"{\"say\":");
    push_json_str(&mut out, say);
    out.extend_from_slice(b",\"sid\":");
    push_json_str(&mut out, sid);
    out.extend_from_slice(b",\"n\":");
    out.extend_from_slice(n.to_string().as_bytes());
    if let Some(t) = to {
        out.extend_from_slice(b",\"to\":");
        push_json_str(&mut out, t);
    }
    out.push(b'}');
    out
}

/// Encodes `{"end":{"n":<n>,"have":["mark1",...]}}` using stack-encoded 12-byte base64url marks.
pub fn encode_end(n: usize, marks: impl ExactSizeIterator<Item = [u8; 9]>) -> Vec<u8> {
    let count = marks.len();
    let mut out = Vec::with_capacity(32 + count.saturating_mul(15));
    out.extend_from_slice(b"{\"end\":{\"n\":");
    out.extend_from_slice(n.to_string().as_bytes());
    out.extend_from_slice(b",\"have\":[");
    for (i, mark) in marks.enumerate() {
        if i > 0 {
            out.push(b',');
        }
        out.push(b'"');
        let enc = encode_url_9(&mark);
        out.extend_from_slice(&enc);
        out.push(b'"');
    }
    out.extend_from_slice(b"]}}");
    out
}

pub fn encode_stocked(names: &[PartName]) -> Vec<u8> {
    let mut out = Vec::with_capacity(16 + names.len().saturating_mul(46));
    out.extend_from_slice(b"{\"stocked\":[");
    for (i, h) in names.iter().enumerate() {
        if i > 0 {
            out.push(b',');
        }
        out.push(b'"');
        out.extend_from_slice(h.as_bytes());
        out.push(b'"');
    }
    out.extend_from_slice(b"]}");
    out
}

pub fn encode_kept(name: &PartName) -> Vec<u8> {
    let mut out = Vec::with_capacity(54);
    out.extend_from_slice(b"{\"kept\":\"");
    out.extend_from_slice(name.as_bytes());
    out.extend_from_slice(b"\"}");
    out
}

pub fn encode_full(name: &PartName) -> Vec<u8> {
    let mut out = Vec::with_capacity(54);
    out.extend_from_slice(b"{\"full\":\"");
    out.extend_from_slice(name.as_bytes());
    out.extend_from_slice(b"\"}");
    out
}

/// Encodes `{"file":["<name>","<base64url>"]}` or `{"file":["<name>",null]}` directly into
/// a single WebSocket `OP_TEXT` frame without intermediate payload copies.
pub fn encode_file_frame(name: &PartName, bytes: Option<&[u8]>) -> Vec<u8> {
    match bytes {
        Some(data) => {
            let payload_len = 59usize.saturating_add(encoded_url_len(data.len()));
            let mut out = Vec::with_capacity(10 + payload_len);
            write_frame_header(&mut out, OP_TEXT, payload_len);
            let start = out.len();
            out.extend_from_slice(b"{\"file\":[\"");
            out.extend_from_slice(name.as_bytes());
            out.extend_from_slice(b"\",\"");
            encode_url_into(data, &mut out);
            out.extend_from_slice(b"\"]}");
            debug_assert_eq!(out.len() - start, payload_len);
            out
        }
        None => {
            let payload_len = 61;
            let mut out = Vec::with_capacity(10 + payload_len);
            write_frame_header(&mut out, OP_TEXT, payload_len);
            let start = out.len();
            out.extend_from_slice(b"{\"file\":[\"");
            out.extend_from_slice(name.as_bytes());
            out.extend_from_slice(b"\",null]}");
            debug_assert_eq!(out.len() - start, payload_len);
            out
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_variants() {
        assert!(parse_incoming("{").is_err());
        assert!(matches!(parse_incoming("null").unwrap(), IncomingMsg::NonObject));
        assert!(matches!(parse_incoming("5").unwrap(), IncomingMsg::NonObject));
        assert!(matches!(parse_incoming("\"x\"").unwrap(), IncomingMsg::NonObject));
        assert!(matches!(parse_incoming("[]").unwrap(), IncomingMsg::Array));

        let valid = format!("{}.{}.body", "A".repeat(12), "B".repeat(40));
        let bare = format!("{}.{}.", "A".repeat(12), "B".repeat(40));
        let with_open = format!("{}.{}.body.open1", "A".repeat(12), "B".repeat(40));
        let raw_put = format!(
            r#"{{"put":[null,5,{{}},"../x","a b","","Abc_123-","{valid}","{bare}","{with_open}","{bare}."]}}"#
        );
        let m = match parse_incoming(&raw_put).unwrap() {
            IncomingMsg::Object(f) => f,
            _ => panic!("expected object"),
        };
        assert_eq!(m.put, Some(vec![valid, bare, with_open]));

        let k1 = "A".repeat(43);
        let k2 = "B".repeat(43);
        let raw_open = format!(
            r#"{{"open":{{"room":"{k1}","me":"{k2}","door":"{k2}","sid":"s","first":["{k1}","{k2}"],"had":{{"log1":5,"bad":-1,"f":1.5,"okf":3.0}}}},"door":"d","mine":"k"}}"#
        );
        let m2 = match parse_incoming(&raw_open).unwrap() {
            IncomingMsg::Object(f) => f,
            _ => panic!("expected object"),
        };
        let o = match m2.open {
            OpenField::Object(o) => o,
            other => panic!("expected open object, got {other:?}"),
        };
        assert_eq!(o.door.as_deref(), Some(k2.as_str()));
        assert_eq!(o.first, Some([k1.clone(), k2.clone()]));
        assert_eq!(o.had.get("log1"), Some(&5));
        assert_eq!(o.had.get("okf"), Some(&3));
        assert_eq!(o.had.get("bad"), None);
        assert_eq!(o.had.get("f"), None);

        // OpenField truthiness matches JS `if (m.open)`.
        let m3 = match parse_incoming(r#"{"open":1}"#).unwrap() {
            IncomingMsg::Object(f) => f,
            _ => panic!("expected object"),
        };
        assert!(matches!(m3.open, OpenField::InvalidTruthy));
        let m4 = match parse_incoming(r#"{"open":null}"#).unwrap() {
            IncomingMsg::Object(f) => f,
            _ => panic!("expected object"),
        };
        assert!(matches!(m4.open, OpenField::MissingOrFalsy));

        // Cards array keeps valid candidates, skips junk, caps at 200.
        let mut cards_json = String::from(r#"{"cards":[null,5,{}"#);
        for i in 0..205 {
            cards_json.push_str(&format!(
                r#",{{"r":0,"n":{i},"door":"{k1}","admins":["{k1}"],"by":"{k2}","sig":"sig"}}"#
            ));
        }
        cards_json.push_str("]}");
        let m5 = match parse_incoming(&cards_json).unwrap() {
            IncomingMsg::Object(f) => f,
            _ => panic!("expected object"),
        };
        // First 3 items are junk (counted toward the 200 slice!), so 197 valid cards remain.
        assert_eq!(m5.cards.unwrap().len(), 197);
    }

    #[test]
    fn test_parse_and_encode_file_messages() {
        let p1 = PartName::from_sha256(b"one");
        let p2 = PartName::from_sha256(b"two");

        // Combined stock + need + keep in one message.
        let combo = format!(
            r#"{{"stock":["{}",null,5,"../bad","{}"],"need":"{}","keep":["{}","AAAA"]}}"#,
            p1.as_str(),
            p2.as_str(),
            p1.as_str(),
            p2.as_str()
        );
        let f = match parse_incoming(&combo).unwrap() {
            IncomingMsg::Object(f) => f,
            _ => panic!("expected object"),
        };
        assert_eq!(f.stock, Some(vec![p1, p2]));
        assert_eq!(f.need, Some(p1));
        assert_eq!(f.keep, Some((p2, "AAAA".to_owned())));

        // Stock cap at 5000 counts invalid items too; 5001st valid item is ignored.
        let mut big_stock = String::from(r#"{"stock":[null,5,"x""#);
        for _ in 0..4997 {
            big_stock.push_str(&format!(r#","{}""#, p1.as_str()));
        }
        big_stock.push_str(&format!(r#","{}""#, p2.as_str()));
        big_stock.push_str("]}");
        let f_big = match parse_incoming(&big_stock).unwrap() {
            IncomingMsg::Object(f) => f,
            _ => panic!("expected object"),
        };
        let stocked = f_big.stock.unwrap();
        assert_eq!(stocked.len(), 4997);
        assert!(!stocked.contains(&p2));

        // Empty stock array stays Some(vec![]); non-array becomes None.
        let f_empty = match parse_incoming(r#"{"stock":[]}"#).unwrap() {
            IncomingMsg::Object(f) => f,
            _ => panic!("expected object"),
        };
        assert_eq!(f_empty.stock, Some(vec![]));
        let f_bad_stock = match parse_incoming(r#"{"stock":"x"}"#).unwrap() {
            IncomingMsg::Object(f) => f,
            _ => panic!("expected object"),
        };
        assert!(f_bad_stock.stock.is_none());

        // Malformed need and keep variants are ignored (None), not parse errors.
        for bad in [
            r#"{"need":"../../etc/passwd"}"#.to_owned(),
            r#"{"need":null}"#.to_owned(),
            r#"{"keep":["../../x","aa"]}"#.to_owned(),
            format!(r#"{{"keep":["{}"]}}"#, p1.as_str()),
            r#"{"keep":[null,null]}"#.to_owned(),
            format!(r#"{{"keep":["{}",5]}}"#, p1.as_str()),
            format!(r#"{{"keep":["{}","{}"]}}"#, p1.as_str(), "A".repeat(2_000_001)),
        ] {
            let m = match parse_incoming(&bad).unwrap() {
                IncomingMsg::Object(f) => f,
                _ => panic!("expected object"),
            };
            assert!(m.need.is_none(), "bad={}", &bad[..bad.len().min(60)]);
            assert!(m.keep.is_none(), "bad={}", &bad[..bad.len().min(60)]);
        }

        // Exact 2,000,000 char keep string and empty string are accepted.
        let exact = format!(r#"{{"keep":["{}","{}"]}}"#, p1.as_str(), "A".repeat(2_000_000));
        let f_exact = match parse_incoming(&exact).unwrap() {
            IncomingMsg::Object(f) => f,
            _ => panic!("expected object"),
        };
        assert_eq!(f_exact.keep.unwrap().1.len(), 2_000_000);

        let empty_keep = format!(r#"{{"keep":["{}",""]}}"#, p1.as_str());
        let f_ek = match parse_incoming(&empty_keep).unwrap() {
            IncomingMsg::Object(f) => f,
            _ => panic!("expected object"),
        };
        assert_eq!(f_ek.keep, Some((p1, String::new())));

        // Encoders produce exact wire JSON and valid WS frame headers.
        assert_eq!(
            std::str::from_utf8(&encode_stocked(&[p1, p2])).unwrap(),
            format!(r#"{{"stocked":["{}","{}"]}}"#, p1.as_str(), p2.as_str())
        );
        assert_eq!(
            std::str::from_utf8(&encode_kept(&p1)).unwrap(),
            format!(r#"{{"kept":"{}"}}"#, p1.as_str())
        );
        assert_eq!(
            std::str::from_utf8(&encode_full(&p1)).unwrap(),
            format!(r#"{{"full":"{}"}}"#, p1.as_str())
        );

        let null_frame = encode_file_frame(&p1, None);
        assert_eq!(null_frame[0], 0x80 | OP_TEXT);
        assert_eq!(null_frame[1], 61);
        assert_eq!(
            std::str::from_utf8(&null_frame[2..]).unwrap(),
            format!(r#"{{"file":["{}",null]}}"#, p1.as_str())
        );

        let data_frame = encode_file_frame(&p1, Some(b"hello"));
        assert_eq!(data_frame[0], 0x80 | OP_TEXT);
        assert_eq!(data_frame[1] as usize, data_frame.len() - 2);
        assert_eq!(
            std::str::from_utf8(&data_frame[2..]).unwrap(),
            format!(r#"{{"file":["{}","aGVsbG8"]}}"#, p1.as_str())
        );
    }
}
