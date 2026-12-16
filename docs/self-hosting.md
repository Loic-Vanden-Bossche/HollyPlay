# HollyPlay server guide

[Quick start](../README.md#quick-start) · [Certificate trust](#trust-the-server-certificate) · [Recovery](#backup-and-restore) · [Troubleshooting](#troubleshooting)

## What runs where

| Component | Purpose | Reachability |
| --- | --- | --- |
| Browser | Library, playback and input | Connects to the portal over HTTPS and secure WebSockets |
| Caddy | Local certificates, static UI and reverse proxy | Only published service, TCP 8443 on the selected address by default |
| API | Owner authentication, history, stream access, app and image requests | Private Docker network |
| Moonlight Web | Pairs with Sunshine and transports the stream | Private Docker network with access to the gaming PC |
| PostgreSQL 18 | Owner identity, sessions, seat and play history | Private Docker network |
| Sunshine | Launches your applications, captures the display and encodes video | Runs on the gaming PC |

Use a Linux x86-64 Docker host with a local Docker Engine, a current [Compose plugin](https://docs.docker.com/compose/install/), Git and Python 3.10+ with OpenSSL. Run commands as the same user from the checkout. The build downloads containers, Rust crates and JavaScript packages, and needs free disk space and memory to compile the gateway. The gaming GPU is on the Sunshine PC. The server needs no GPU passthrough.

### Two deployment profiles

The [Compose project](../deploy/compose.yaml) supports **one owner and one Sunshine host**. It uses the full captured display. Anyone who can sign in may see notifications and access the desktop, even if you only publish games. Keep the password private. Avoid connecting another Moonlight client while streaming. The portal can arbitrate its own browser streams, but cannot count unrelated native clients.

The repository also preserves an existing Kubernetes and Windows installation. Its site, network, game and release manifests describe that installation. Do not apply those files to your server. Compose shares the application code, database migrations and SQL permissions. It never imports that site's accounts, library, DNS, approved players or network settings. The Windows session controller, user approval queue, advanced DualSense relay, enhanced metadata, Wake-on-LAN and separate save profiles belong to that deployment. There is no automatic shutdown of your Sunshine PC in Compose mode.

## First run

1. Set aside a stable private IPv4 address for each machine. Both addresses must be reachable on your trusted LAN. If running Sunshine on the same host, use its LAN IP so the gateway container can reach it.
2. Follow the [Sunshine setup guide](https://docs.lizardbyte.dev/projects/sunshine/latest/md_docs_2getting__started.html). Use the default ports. Make sure the gaming desktop has an active display and your applications launch successfully. Give each application a unique name. Configure its PNG cover in Sunshine if desired.
3. Run `python3 hollyplay.py install`. Enter the address of the Docker host first, choose a unique password of at least 12 characters, then supply the gaming PC address. The gateway's one-time administrator setup finishes before the web portal starts. Enter the displayed PIN in Sunshine and confirm that the request belongs to your server.
4. Trust the certificate below and open the printed URL. Select a game, check audio and input, then press **F2**. **Library** disconnects the stream. **Quit game** asks Sunshine to end the application. Save first.

Run `python3 hollyplay.py install --server localhost --skip-pairing` for a local preview with an empty library. You can later run `python3 hollyplay.py address SERVER_IP` and `python3 hollyplay.py pair PC_IP`, replacing both placeholders with private IPv4 addresses. Use `--port 9443` with `install` or `address` to change the listening port. Only the exact printed origin is accepted for sign-in and stream requests.

For unattended installs, supply `--server`, `--skip-pairing` and `--password-stdin`. Pipe one line from your secret manager. Keep plaintext credentials out of arguments, shell history and Git. Pair interactively when you have access to Sunshine.

## Trust the server certificate

[Caddy's local HTTPS](https://caddyserver.com/docs/automatic-https#local-https) creates a private certificate authority for this installation and renews the portal certificate while Caddy is running. It needs no public DNS or inbound internet access. Keeping the `hollyplay_tls` volume preserves the issuer across updates.

1. Copy **only** `.hollyplay/root.crt` from the server to the client using a trusted channel such as SSH. Never copy a private CA key to a client. A trusted root can authenticate other sites too, so install it only on devices you manage and only if you control the server.
2. Compare the certificate's SHA-256 fingerprint with the one printed on the server. With OpenSSL run `openssl x509 -in root.crt -noout -fingerprint -sha256`. Ignore case and colon separators. On Windows PowerShell use `([System.Security.Cryptography.X509Certificates.X509Certificate2]::new((Resolve-Path .\root.crt).Path)).GetCertHashString('SHA256')`. Stop if the values differ.
3. Import the verified certificate into your client trust store, then restart your browser and open the printed address. Never bypass a certificate warning.

| Client | How to trust the verified root |
| --- | --- |
| Windows | From the download directory in PowerShell, run [Import-Certificate](https://learn.microsoft.com/en-us/powershell/module/pki/import-certificate) with `Import-Certificate -FilePath .\root.crt -CertStoreLocation Cert:\CurrentUser\Root`. |
| macOS | Import `root.crt` into Keychain Access. Open the certificate and [set SSL trust](https://support.apple.com/guide/keychain-access/change-the-trust-settings-of-a-certificate-kyca11871/mac). |
| Ubuntu | Follow the [system CA guide](https://ubuntu.com/server/docs/how-to/security/install-a-root-ca-certificate-in-the-trust-store/). Run `sudo cp root.crt /usr/local/share/ca-certificates/hollyplay.crt` and `sudo update-ca-certificates`. Some browsers also maintain their own authorities list. |

If the CA changes, independently verify its new fingerprint before replacing the old root. Remove the old trust entry when retiring the installation. The local portal certificate is separate from the public and relay certificates used by the Kubernetes profile.

## Day-to-day operation

Run maintenance when nobody is playing. Pairing, syncing, resetting the password and updating may interrupt active streams.

| Situation | Action |
| --- | --- |
| Check containers | `python3 hollyplay.py status` |
| Add games or change covers | Edit Sunshine, run `python3 hollyplay.py sync` and refresh the browser. History and favorites use the app name as the stable identifier, so renaming creates a new entry. |
| Replace the PC | Run `python3 hollyplay.py pair`. Revoke the old pairing on the previous Sunshine host. |
| Change the server IP | Run `python3 hollyplay.py address SERVER_IP`. Use the new URL and sign in again. |
| Lost password | With the database running, run `python3 hollyplay.py password`. It revokes all browser sessions. |
| Inspect logs | Run `docker compose -p hollyplay --env-file .hollyplay/server.env -f deploy/compose.yaml logs --tail 60 api web`. Redact personal data before sharing logs. |
| Restart | Run `python3 hollyplay.py stop` and then `python3 hollyplay.py start`. |
| Update | Back up first. Run `git pull --ff-only`, then `python3 hollyplay.py update`. |
| Remove containers and network | Run `python3 hollyplay.py down`. The private directory and named volumes remain. Run `python3 hollyplay.py start` to bring them back. |

The installer creates `.hollyplay/server.env` with random database and gateway credentials and a salted scrypt hash of the owner password. The directory is ignored by Git and excluded from image builds. Protect access to Docker and the host account. Never publish this directory, resolved Compose configuration, Docker inspection output or backups. The browser session lasts up to eight hours. Favorites and control preferences are browser-local.

## Backup and restore

Keep a protected, encrypted copy of **both** `.hollyplay/` and the three [Docker volumes](https://docs.docker.com/engine/storage/volumes/#back-up-restore-or-migrate-data-volumes). The TLS volume includes a signing key. The pairing volume contains client credentials. Back up your game saves and Sunshine configuration on the PC separately.

For a cold backup on Linux, run this from the checkout. Use a protected storage location outside the repository. The commands stop the platform while taking the snapshots.

```sh
(
  set -eu
  umask 077
  backup="$HOME/hollyplay-$(date +%Y%m%d-%H%M%S)"
  mkdir "$backup"
  git rev-parse HEAD > "$backup/revision"
  python3 hollyplay.py stop
  trap 'python3 hollyplay.py start' EXIT
  tar czf "$backup/settings.tgz" .hollyplay
  for volume in database pairing tls; do
    docker volume inspect "hollyplay_$volume" >/dev/null
    docker run --rm --network none -v "hollyplay_$volume:/source:ro" \
      postgres:18.7-alpine tar -C /source -czf - . > "$backup/$volume.tgz"
  done
  printf 'Backup saved to %s\n' "$backup"
)
```

To recover on a **fresh** server, clone the repository, check out the saved revision and restore `settings.tgz` into its root. Keep the same PostgreSQL major version. Use the following in a fresh checkout with no pre-existing HollyPlay volumes. Set `backup` to the absolute path of your trusted backup.

```sh
(
  set -eu
  test ! -e .hollyplay
  for volume in database pairing tls; do
    if docker volume inspect "hollyplay_$volume" >/dev/null 2>&1; then
      echo "Existing volume found. Restore on a clean server."
      exit 1
    fi
    tar tzf "$backup/$volume.tgz" >/dev/null
  done
  tar xzf "$backup/settings.tgz"
  for volume in database pairing tls; do
    docker volume create --label com.docker.compose.project=hollyplay \
      --label "com.docker.compose.volume=$volume" "hollyplay_$volume"
    docker run --rm -i --network none -v "hollyplay_$volume:/restore" \
      postgres:18.7-alpine tar -C /restore -xzf - < "$backup/$volume.tgz"
  done
  python3 hollyplay.py update
)
```

Use the original server LAN address for the first start. If it changed, run `python3 hollyplay.py address SERVER_IP` after the images build. Verify the root fingerprint, change the owner password to invalidate restored sessions, check the library and launch a game before retiring the backup. For a permanent uninstall, remove the verified project volumes and private directory only after you have a recoverable backup, revoke the Sunshine pairing and remove the trusted root from clients.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Build stopped or was killed | Confirm Docker is running, the server has free disk and memory, and outbound HTTPS works. Rerun `install` from the same directory to reuse the generated secrets. |
| Another device cannot connect | A blank server address selects localhost. Run `address` with the Docker host's LAN IP and allow the selected TCP port only from trusted devices. |
| Certificate warning or failed sign-in | Use the exact printed URL, check both clocks and verify the root. Allow cookies. After eight failed attempts wait a minute. |
| No PIN or no apps | Keep Sunshine awake on the default ports. Check its firewall and the route from Docker to the gaming PC. Retry `python3 hollyplay.py pair`. A paired device with no published apps needs an app in Sunshine and a sync. |
| Black screen or poor playback | Check the PC display and encoder. Try H.264, 720p and a lower bitrate in the video settings, then reconnect. |
| Another app is running | Resume it, save and quit before switching. If it has been removed from the library, close it on the PC. |
| Missing configuration with existing volumes | Restore the matching private directory. Generating new credentials would break access to the existing data. |
