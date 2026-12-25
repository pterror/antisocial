//! Sending a message through a mail server, by `lettre`. A server reached over TLS needs a certificate for its name
//! from an authority this one trusts, on this machine as anywhere else. What fails is said in plain words for whoever
//! set it up.

use crate::config::Config;
use lettre::message::Mailbox;
use lettre::transport::smtp::authentication::{Credentials, Mechanism};
use lettre::transport::smtp::client::{Certificate, Tls as LettreTls, TlsParameters};
use lettre::{Address, AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor};
use rustls::CertificateError;
use std::error::Error;
use std::io;
use std::time::Duration;

#[derive(Clone, Copy, Debug, PartialEq, Eq, clap::ValueEnum)]
pub enum Tls {
    None,
    /// Begins without, and asks for it (RFC 3207)
    Starttls,
    /// From the start (RFC 8314)
    Tls,
}

impl Tls {
    pub fn word(self) -> &'static str {
        match self {
            Tls::None => "none",
            Tls::Starttls => "starttls",
            Tls::Tls => "tls",
        }
    }
    /// None, if it's no such word.
    pub fn from_word(word: Option<&str>) -> Self {
        [Tls::Starttls, Tls::Tls].into_iter().find(|t| Some(t.word()) == word).unwrap_or(Tls::None)
    }
    pub fn port(self) -> u16 {
        match self {
            Tls::None => 25,
            Tls::Starttls => 587,
            Tls::Tls => 465,
        }
    }
}

pub struct Server {
    pub host: String,
    pub port: u16,
    pub tls: Tls,
    /// Empty for one that takes mail without signing in.
    pub user: String,
    pub password: String,
    pub from: String,
}

pub struct Mail<'a> {
    pub to: &'a str,
    pub subject: &'a str,
    pub text: &'a str,
}

pub fn is_address(a: &str) -> bool {
    !a.contains(['<', '>']) && !a.contains(char::is_whitespace) && a.parse::<Address>().is_ok()
}

const TIMEOUT: Duration = Duration::from_secs(10);

pub struct Smtp {
    /// Authorities trusted besides the public ones.
    extra: Vec<Certificate>,
}

impl Smtp {
    pub fn new(config: &Config) -> Result<Self, crate::Error> {
        let extra = config.ca_certs()?.into_iter().map(|der| Certificate::from_der(der.to_vec())).collect::<Result<_, _>>()?;
        Ok(Smtp { extra })
    }

    pub async fn send(&self, s: &Server, mail: Mail<'_>) -> Result<(), String> {
        let address = |a: &str| if is_address(a) { a.parse::<Address>().ok() } else { None };
        let from = address(&s.from).ok_or_else(|| format!("The sender address \"{}\" isn't an email address.", s.from))?;
        let to = address(mail.to).ok_or_else(|| format!("\"{}\" isn't an email address.", mail.to))?;
        let message = Message::builder()
            .from(Mailbox::new(None, from))
            .to(Mailbox::new(None, to))
            .subject(mail.subject)
            .body(mail.text.to_owned())
            .map_err(|e| format!("Sending the email failed: {e}."))?;
        let parameters = || {
            let all = TlsParameters::builder(s.host.clone());
            self.extra.iter().cloned().fold(all, |p, c| p.add_root_certificate(c)).build_rustls().map_err(|e| plain(&e, s))
        };
        let mut server = AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(&s.host).port(s.port).timeout(Some(TIMEOUT)).tls(match s.tls {
            Tls::None => LettreTls::None,
            Tls::Starttls => LettreTls::Required(parameters()?),
            Tls::Tls => LettreTls::Wrapper(parameters()?),
        });
        if !s.user.is_empty() {
            server = server.credentials(Credentials::new(s.user.clone(), s.password.clone())).authentication(vec![Mechanism::Plain]);
        }
        server.build().send(message).await.map(|_| ()).map_err(|e| plain(&e, s))
    }
}

/// The first of these among an error and what caused it.
fn cause<'a, T: Error + 'static>(e: &'a (dyn Error + 'static)) -> Option<&'a T> {
    let mut next = Some(e);
    while let Some(e) = next {
        if let Some(found) = e.downcast_ref::<T>() {
            return Some(found);
        }
        // An I/O error that wraps another gives that one's source as its own, and so passes over it.
        if let Some(found) = e.downcast_ref::<io::Error>().and_then(|e| e.get_ref()).and_then(|e| cause::<T>(e)) {
            return Some(found);
        }
        next = e.source();
    }
    None
}

fn plain(e: &lettre::transport::smtp::Error, s: &Server) -> String {
    let at = format!("{}:{}", s.host, s.port);
    let said = {
        let mut all = e.to_string();
        let mut next = e.source();
        while let Some(e) = next {
            next = e.source();
            let e = e.to_string();
            if !all.contains(&e) {
                all = format!("{all}: {e}");
            }
        }
        all
    };
    if let Some(rustls::Error::InvalidCertificate(c)) = cause::<rustls::Error>(e) {
        return match c {
            CertificateError::NotValidForName | CertificateError::NotValidForNameContext { .. } => {
                format!("The mail server's certificate isn't for {}, so the connection was refused. Use the host name the certificate is for.", s.host)
            }
            CertificateError::Expired | CertificateError::ExpiredContext { .. } => {
                format!("The mail server at {at} has an expired certificate, so the connection was refused.")
            }
            CertificateError::NotValidYet | CertificateError::NotValidYetContext { .. } => {
                format!("The mail server at {at} has a certificate that isn't valid yet, so the connection was refused. Check this machine's clock.")
            }
            _ => format!(
                "The mail server at {at} has a certificate that no authority this node trusts vouches for (it may be self-signed), so the connection was refused. The mail server needs a certificate from a public authority, or whoever runs this node can trust its authority with CA_CERTS."
            ),
        };
    }
    if e.is_timeout() {
        return format!("The mail server at {at} didn't answer.");
    }
    if let Some(code) = e.status() {
        return if u16::from(code) == 535 || u16::from(code) == 534 {
            "The mail server refused the username or password.".into()
        } else {
            format!("The mail server refused the message: \"{said}\".")
        };
    }
    if said.contains("STARTTLS is not supported") {
        return format!("The mail server at {at} doesn't offer STARTTLS. Choose \"TLS\" for port 465, or \"None\" for a server on this machine.");
    }
    if said.contains("No compatible authentication mechanism") {
        let without = if s.tls == Tls::None { " without TLS; choose STARTTLS or TLS" } else { "" };
        return format!("The mail server at {at} doesn't offer signing in with a password here{without}.");
    }
    if let Some(e) = cause::<io::Error>(e) {
        match e.kind() {
            io::ErrorKind::ConnectionRefused => {
                return format!("Nothing is taking mail at {at}. Check the host and port, and that the mail server is running.");
            }
            io::ErrorKind::TimedOut => return format!("The mail server at {at} didn't answer."),
            _ if said.contains("lookup") => return format!("The mail server's name, {}, couldn't be found.", s.host),
            _ => {}
        }
    }
    if e.is_tls() || cause::<rustls::Error>(e).is_some() || s.tls == Tls::Tls {
        return format!("The secure connection to {at} failed ({said}). Check the TLS setting: port 465 is usually \"TLS\", 587 \"STARTTLS\".");
    }
    format!("Couldn't talk to the mail server at {at}: {said}")
}
