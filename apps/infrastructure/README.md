# HollyPlay infrastructure

For a new server, follow the [English quick start](../../README.md#quick-start) and [server guide](../../docs/self-hosting.md). The Docker Compose installer uses the SQL grants in this directory. It does not apply Terraform or copy any site settings.

## Existing Kubernetes deployment

This directory preserves a specific Windows and Kubernetes installation. Review the site profile, network routes, app list and image references in `site.json`, `network.json`, `games.json` and `release.json` before operating that installation. These files are not templates for new users.

| Location | Responsibility |
| --- | --- |
| Root | Namespace, variables, modules and outputs |
| `app/` | Moonlight gateway, Nginx, Fastify API, catalog, wake service, volumes and network policies |
| `domain/` | Portal and administrator ingress, including cert-manager certificates |
| `portal-database/` | Private PostgreSQL database, storage, credentials and grants |
| `access-secrets/`, `catalog-secrets/`, `notification-secrets/` | Separate provisioning of authentication, catalog and notification secrets |
| `registry/` | Node-local registry and user systemd service |
| `scripts/`, `tests/` | Windows host configuration, diagnostics and validation |

Keep local Terraform state and credentials outside Git and back them up securely. The root image publication script generates the deployment digests in `images.auto.tfvars.json`. The catalog and portal database use separate volumes. Both former SQLite volumes remain protected and disconnected.

## Pre-deployment checks for the existing site

1. Validate Terraform formatting and configuration offline. Test the plan against an explicit cluster context. Review any volume replacement or newly exposed service.
2. In a test namespace, confirm that a failed migration blocks rollout. Restart and verify persistence, then restore a backup into an empty database.
3. Check DNS, TLS, Google sign-in, health probes and network policies with separate player and administrator accounts. Check signaling and media paths independently.
4. Use session correlation IDs to trace faults through the portal, API, database, Windows agent and streaming service.

The original French operational records cover [delivery](../../docs/monorepo.md), [host configuration](../../docs/hollyplay.md), [certificate rotation](../../docs/rotation-tls.md), [reconstruction](../../docs/reconstruction.md) and [validation](../../docs/feasibility.md).
