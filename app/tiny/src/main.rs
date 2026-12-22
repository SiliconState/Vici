#![forbid(unsafe_code)]

use std::collections::HashSet;
use std::path::PathBuf;
use std::process::ExitCode;

use holder::server::{Config, Policy, Server};
use holder::shelf::DEFAULT_FILES_LIMIT;

fn parse_args() -> Result<Config, String> {
    let mut port: u16 = 4747;
    let mut dir = PathBuf::from("./spaces");
    let mut web: Option<PathBuf> = None;
    let mut only: Option<HashSet<String>> = None;
    let mut open = false;
    let mut most: u64 = 1_000_000_000;
    let mut files: u64 = DEFAULT_FILES_LIMIT;
    let mut name = String::from("Holder");

    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        let (flag, inline_val) = match arg.split_once('=') {
            Some((f, v)) => (f, Some(v.to_owned())),
            None => (arg.as_str(), None),
        };

        let mut next_val = |flag_name: &str| -> Result<String, String> {
            match inline_val.clone() {
                Some(v) => Ok(v),
                None => args
                    .next()
                    .ok_or_else(|| format!("missing value for {flag_name}")),
            }
        };

        match flag {
            "--port" => {
                let v = next_val("--port")?;
                port = v
                    .parse::<u16>()
                    .map_err(|_| format!("invalid --port: {v}"))?;
            }
            "--dir" => {
                dir = PathBuf::from(next_val("--dir")?);
            }
            "--web" => {
                web = Some(PathBuf::from(next_val("--web")?));
            }
            "--only" => {
                let v = next_val("--only")?;
                let set = only.get_or_insert_with(HashSet::new);
                for part in v.split(',') {
                    let trimmed = part.trim();
                    if !trimmed.is_empty() {
                        set.insert(trimmed.to_owned());
                    }
                }
            }
            "--open" => {
                open = true;
            }
            "--most" => {
                let v = next_val("--most")?;
                most = v
                    .parse::<u64>()
                    .map_err(|_| format!("invalid --most: {v}"))?;
            }
            "--files" => {
                let v = next_val("--files")?;
                files = v
                    .parse::<u64>()
                    .map_err(|_| format!("invalid --files: {v}"))?;
            }
            "--name" => {
                name = next_val("--name")?;
            }
            "-h" | "--help" => {
                eprintln!(
                    "Usage: holder [--port N] [--dir DIR] [--web DIR] [--only ADDR,ADDR] [--open] [--most BYTES] [--files BYTES] [--name TEXT]"
                );
                std::process::exit(0);
            }
            other => {
                return Err(format!("unknown flag: {other}"));
            }
        }
    }

    let policy = if let Some(set) = only {
        Policy::Only(set)
    } else if open {
        Policy::Open
    } else {
        Policy::LocalOnly
    };

    Ok(Config {
        port,
        dir,
        web,
        policy,
        most,
        files,
        name,
    })
}

fn main() -> ExitCode {
    let config = match parse_args() {
        Ok(c) => c,
        Err(e) => {
            eprintln!("holder: {e}");
            return ExitCode::from(2);
        }
    };

    let port = config.port;
    let mut server = match Server::bind(config) {
        Ok(s) => s,
        Err(e) => {
            eprintln!("holder: failed to start on port {}: {e}", port);
            return ExitCode::from(1);
        }
    };

    eprintln!("holder listening on port {}", server.local_port());

    if let Err(e) = server.run() {
        eprintln!("holder: error: {e}");
        return ExitCode::from(1);
    }

    ExitCode::SUCCESS
}
