"""Tests of the real verify_google_id_token() code path.

Tokens are signed locally with a throwaway RSA key and Google's key endpoint is replaced,
so signature, audience, issuer and expiry are checked by the real google-auth code.
This is still NOT a real Google login: see README for the manual end-to-end check.
"""
import datetime as dt

import jwt
import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
from google.auth import exceptions as google_exceptions
from google.oauth2 import id_token

from app.core.config import get_settings
from app.services.google_auth import (
    GoogleVerificationUnavailable,
    InvalidGoogleCredential,
    verify_google_id_token,
)

KID = "test-key-1"


def _make_key_and_cert():
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "test")])
    now = dt.datetime.now(dt.timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - dt.timedelta(days=1))
        .not_valid_after(now + dt.timedelta(days=1))
        .sign(key, hashes.SHA256())
    )
    private_pem = key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    )
    return private_pem, cert.public_bytes(serialization.Encoding.PEM).decode()


@pytest.fixture(scope="module")
def signing():
    return _make_key_and_cert()


@pytest.fixture(autouse=True)
def fake_google_certs(monkeypatch, signing):
    _, cert_pem = signing
    monkeypatch.setattr(id_token, "_fetch_certs", lambda request, url: {KID: cert_pem})


def _token(private_pem, **overrides):
    now = dt.datetime.now(dt.timezone.utc)
    claims = {
        "iss": "https://accounts.google.com",
        "aud": get_settings().google_client_id,
        "sub": "google-sub-123",
        "email": "user@example.com",
        "email_verified": True,
        "name": "Test User",
        "picture": "https://pic/x.png",
        "iat": now,
        "exp": now + dt.timedelta(minutes=10),
    }
    claims.update(overrides)
    claims = {k: v for k, v in claims.items() if v is not None}
    return jwt.encode(claims, private_pem, algorithm="RS256", headers={"kid": KID})


def test_valid_token_is_accepted(signing):
    identity = verify_google_id_token(_token(signing[0]))
    assert identity.sub == "google-sub-123"
    assert identity.email == "user@example.com"
    assert identity.name == "Test User"


def test_wrong_audience_is_rejected(signing):
    with pytest.raises(InvalidGoogleCredential):
        verify_google_id_token(_token(signing[0], aud="someone-elses-client-id"))


def test_expired_token_is_rejected(signing):
    past = dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=2)
    with pytest.raises(InvalidGoogleCredential):
        verify_google_id_token(_token(signing[0], iat=past, exp=past + dt.timedelta(minutes=10)))


def test_wrong_issuer_is_rejected(signing):
    with pytest.raises(InvalidGoogleCredential):
        verify_google_id_token(_token(signing[0], iss="https://evil.example.com"))


def test_token_signed_with_other_key_is_rejected():
    other_private, _ = _make_key_and_cert()
    with pytest.raises(InvalidGoogleCredential):
        verify_google_id_token(_token(other_private))


def test_unverified_email_is_rejected(signing):
    with pytest.raises(InvalidGoogleCredential):
        verify_google_id_token(_token(signing[0], email_verified=False))


def test_missing_email_is_rejected(signing):
    with pytest.raises(InvalidGoogleCredential):
        verify_google_id_token(_token(signing[0], email=None))


def test_malformed_token_is_rejected():
    with pytest.raises(InvalidGoogleCredential):
        verify_google_id_token("not.a.jwt")


def test_unreachable_google_keys_raise_unavailable(monkeypatch, signing):
    def boom(request, url):
        raise google_exceptions.TransportError("network down")

    monkeypatch.setattr(id_token, "_fetch_certs", boom)
    with pytest.raises(GoogleVerificationUnavailable):
        verify_google_id_token(_token(signing[0]))
