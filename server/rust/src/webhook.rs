use hmac::{Hmac, Mac};
use sha2::Sha256;
use subtle::ConstantTimeEq;

/// X-MailMigrata-Signature is sha256=hex(HMAC_SHA256(secret, "{timestamp}.{body}")).
/// A timestamp more than 5 minutes from `now` (Unix seconds) is refused.
pub fn verify_signature(body: &[u8], timestamp: Option<&str>, signature: Option<&str>, secret: &str, now: i64) -> bool {
    let (Some(timestamp), Some(signature)) = (timestamp, signature) else { return false };
    if secret.is_empty() {
        return false;
    }
    let Ok(ts) = timestamp.parse::<i64>() else { return false };
    if (now - ts).abs() > 300 {
        return false;
    }
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).expect("any key length");
    mac.update(timestamp.as_bytes());
    mac.update(b".");
    mac.update(body);
    let expected = format!("sha256={}", hex::encode(mac.finalize().into_bytes()));
    expected.as_bytes().ct_eq(signature.as_bytes()).into()
}

#[cfg(test)]
mod tests {
    use super::*;

    // Vector shared with the other languages: see tools/README.md.
    const SECRET: &str = "whsec_local_test";
    const BODY: &[u8] = br#"{"event":"migration.completed","data":{"id":"mig_123","status":"Completed"}}"#;
    const SIG: &str = "sha256=fc8b4b479d9da5ab3102c1873ce2398becb8b7abc2454cba6ad2c253edcff70e";

    #[test]
    fn accepts_the_shared_vector() {
        assert!(verify_signature(BODY, Some("1700000000"), Some(SIG), SECRET, 1_700_000_100));
    }

    #[test]
    fn rejects_wrong_secret_and_stale_time() {
        let ok = verify_signature(BODY, Some("1700000000"), Some(SIG), "wrong", 1_700_000_000);
        assert!(!ok);
        assert!(!verify_signature(BODY, Some("1700000000"), Some(SIG), SECRET, 1_700_009_999));
        assert!(!verify_signature(BODY, None, Some(SIG), SECRET, 1_700_000_000));
    }
}
