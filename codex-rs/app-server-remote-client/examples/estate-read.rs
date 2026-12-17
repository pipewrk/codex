// A local integration probe using upstream's typed remote client, not an RPC gateway.
// The trusted host selects the native home and project before invoking this adapter.
use codex_app_server_protocol::{ClientRequest, ProjectReadParams, ProjectReadResponse, RequestId};
use codex_app_server_remote_client::{
    AppServerEvent, RemoteAppServerClient, RemoteAppServerConnectArgs, RemoteAppServerEndpoint,
};
use codex_utils_absolute_path::AbsolutePathBuf;
use serde_json::{Value, json};
use std::io::{Error, Result};
use std::os::unix::fs::{FileTypeExt, MetadataExt};
use std::path::Path;
use std::time::Duration;

async fn inspect(home: &Path, project_id: Option<&str>) -> Result<Value> {
    let home = home.canonicalize()?;
    let rendezvous = home.join("app-server-control/app-server-control.sock");
    let owner = home.metadata()?.uid();
    let alias = rendezvous.symlink_metadata()?;
    let socket = rendezvous.canonicalize()?;
    let metadata = socket.symlink_metadata()?;
    let parent = socket.parent().ok_or_else(|| Error::other("invalid socket parent"))?;
    let directory = parent.symlink_metadata()?;
    let native_directory = codex_uds::shared_daemon_socket_directory()?;
    if alias.uid() != owner
        || !metadata.file_type().is_socket()
        || metadata.uid() != owner
        || metadata.mode() & 0o777 != 0o600
        || !directory.is_dir()
        || directory.uid() != owner
        || directory.mode() & 0o777 != 0o700
        || (socket != rendezvous && parent != native_directory)
    {
        return Err(Error::other("invalid native socket ownership"));
    }
    let mut client = RemoteAppServerClient::connect(RemoteAppServerConnectArgs {
        endpoint: RemoteAppServerEndpoint::UnixSocket {
            socket_path: AbsolutePathBuf::from_absolute_path(socket)?,
        },
        client_name: "estate-native-read".into(),
        client_version: env!("CARGO_PKG_VERSION").into(),
        experimental_api: true,
        required_human_approval: false,
        mcp_server_openai_form_elicitation: false,
        opt_out_notification_methods: vec![],
        channel_capacity: 8,
    })
    .await?;
    if client.codex_home() != home.to_str() {
        return Err(Error::other("native home mismatch"));
    }

    let value = if let Some(project_id) = project_id {
        if project_id.is_empty() || project_id.len() > 128 {
            return Err(Error::other("invalid project identifier"));
        }
        let handle = client.request_handle();
        let read = handle.request_typed::<ProjectReadResponse>(ClientRequest::ProjectRead {
            request_id: RequestId::Integer(1),
            params: ProjectReadParams { project_id: project_id.into() },
        });
        tokio::pin!(read);
        let result = loop {
            tokio::select! {
                biased;
                event = client.next_event() => match event {
                    Some(AppServerEvent::ServerNotification(_)) => {},
                    _ => return Err(Error::other("unexpected native event")),
                },
                result = &mut read => break result.map_err(|_| Error::other("native project read failed"))?,
            }
        };
        if result.project.id != project_id {
            return Err(Error::other("native project mismatch"));
        }
        // Native shape, restricted to project identity and roots. Local only.
        json!({"project": {"id": result.project.id, "roots": result.project.roots}})
    } else {
        json!({
            "online": true,
            "version": client.server_version(),
            "platform": client.platform_os(),
        })
    };
    client.shutdown().await?;
    Ok(value)
}

#[tokio::main(flavor = "current_thread")]
async fn main() {
    let args: Vec<_> = std::env::args().collect();
    let project = match args.as_slice() {
        [_, _, command] if command == "health" => None,
        [_, _, command, id] if command == "project-read" => Some(id.as_str()),
        _ => {
            eprintln!("usage: estate-read ABSOLUTE_CODEX_HOME health|project-read [PROJECT_ID]");
            std::process::exit(2);
        }
    };
    if !Path::new(&args[1]).is_absolute() {
        eprintln!("absolute native home required");
        std::process::exit(2);
    }
    match tokio::time::timeout(Duration::from_secs(25), inspect(Path::new(&args[1]), project)).await {
        Ok(Ok(value)) => println!("{value}"),
        _ => {
            // Do not disclose native errors, paths, private content or credentials.
            eprintln!("native read unavailable");
            std::process::exit(1);
        }
    }
}
