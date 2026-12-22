//! Holder JSON wire protocol parsing, Ed25519 authentication, and message serialization.

use std::collections::HashMap;
use std::fmt;

use ed25519_dalek::{Signature, VerifyingKey};
use serde::de::{Deserialize, DeserializeSeed, Deserializer, IgnoredAny, MapAccess, SeqAccess, Visitor};

use crate::b64::{decode_url_exact, encode_url_9};

pub const MAX_CHANGE_LEN: usize = 6_000_000;
pub const MAX_SAY_LEN: usize = 6_000_000;
pub const MAX_SID_LEN: usize = 40;
pub const MAX_SIG_TEXT_LEN: usize = 200;
pub const MAX_SAFE_INT: i64 = 9_007_199_254_740_991; // 2^53 - 1
const MAX_HAD_ENTRIES: usize = 1024;

#[inline]
pub fn is_word_dash_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_' || b == b'-'
}

/// Checks `/^[\w-]{43}$/` (Ed25519 32-byte public key in base64url).
pub fn is_valid_key(s: &str) -> bool {
    s.len() == 43 && s.bytes().all(is_word_dash_byte)
}

/// Checks `/^[\w-]+$/` and length <= `MAX_CHANGE_LEN`.
pub fn is_valid_sealed_change(s: &str) -> bool {
    !s.is_empty() && s.len() <= MAX_CHANGE_LEN && s.bytes().all(is_word_dash_byte)
}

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
    pub sid: Option<String>,
    pub had: HashMap<String, usize>,
}

#[derive(Debug, Default)]
pub struct MsgFields {
    pub open: Option<OpenFields>,
    pub door: Option<String>,
    pub mine: Option<String>,
    pub put: Option<Vec<String>>,
    pub say: Option<String>,
    pub sid: Option<String>,
    pub n: Option<i64>,
    pub to: Option<String>,
}

#[derive(Debug)]
pub enum IncomingMsg {
    Object(MsgFields),
    /// In JS, `typeof [] === 'object'`: rejected with 1008 before auth, ignored after auth.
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
                "put" => {
                    fields.put = map.next_value_seed(OptPutSeed)?;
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

/// Accepts an array for `put`, retaining only valid sealed change strings (`^[\w-]+$`, len <= 6MB).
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

struct OptOpenSeed;

impl<'de> DeserializeSeed<'de> for OptOpenSeed {
    type Value = Option<OpenFields>;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Self::Value, D::Error> {
        de.deserialize_any(OptOpenVisitor)
    }
}

struct OptOpenVisitor;

impl<'de> Visitor<'de> for OptOpenVisitor {
    type Value = Option<OpenFields>;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("optional open object")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        let mut o = OpenFields::default();
        while let Some(key) = map.next_key::<String>()? {
            match key.as_str() {
                "room" => o.room = map.next_value_seed(OptStringSeed(64))?,
                "me" => o.me = map.next_value_seed(OptStringSeed(64))?,
                "sid" => o.sid = map.next_value_seed(OptStringSeed(MAX_SID_LEN))?,
                "had" => o.had = map.next_value_seed(OptHadSeed)?,
                _ => {
                    let _ = map.next_value::<IgnoredAny>()?;
                }
            }
        }
        Ok(Some(o))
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

/// Verifies both Ed25519 signatures on `${nonce}|${room}|${me}|${sid}`:
/// `door_sig` under `room` and `mine_sig` under `me`.
pub fn verify_open_signatures(
    nonce: &str,
    room: &str,
    me: &str,
    sid: &str,
    door_sig: &str,
    mine_sig: &str,
) -> bool {
    let Some(room_bytes) = decode_url_exact::<32>(room) else {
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
    let Ok(room_vk) = VerifyingKey::from_bytes(&room_bytes) else {
        return false;
    };
    let Ok(me_vk) = VerifyingKey::from_bytes(&me_bytes) else {
        return false;
    };
    let said = format!("{nonce}|{room}|{me}|{sid}");
    let d_sig = Signature::from_bytes(&door_sig_bytes);
    let m_sig = Signature::from_bytes(&mine_sig_bytes);
    room_vk.verify_strict(said.as_bytes(), &d_sig).is_ok()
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

pub const NO_KEEP_MSG: &[u8] = br#"{"no":"This machine does not keep this workspace."}"#;
pub const NO_ROOM_MSG: &[u8] = br#"{"no":"This machine has no more room for this workspace."}"#;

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

        let m = match parse_incoming(r#"{"put":[null,5,{},"../x","a b","","Abc_123-"]}"#).unwrap() {
            IncomingMsg::Object(f) => f,
            _ => panic!("expected object"),
        };
        assert_eq!(m.put, Some(vec!["Abc_123-".to_owned()]));

        let m2 = match parse_incoming(r#"{"open":{"room":"r","me":"m","sid":"s","had":{"log1":5,"bad":-1,"f":1.5,"okf":3.0}},"door":"d","mine":"k"}"#).unwrap() {
            IncomingMsg::Object(f) => f,
            _ => panic!("expected object"),
        };
        let o = m2.open.unwrap();
        assert_eq!(o.had.get("log1"), Some(&5));
        assert_eq!(o.had.get("okf"), Some(&3));
        assert_eq!(o.had.get("bad"), None);
        assert_eq!(o.had.get("f"), None);
    }
}
